begin;

-- Durable command budgets, one active administrator command, circuit breaker,
-- and exactly-once claims for already-proposed administrative actions.
create table if not exists public.mirian_ai_command_runs (
    command_id uuid primary key,
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    is_admin boolean not null default false,
    status text not null default 'running'
        check (status in ('running', 'completed', 'cancelled', 'failed', 'limited', 'timed_out')),
    started_at timestamptz not null default now(),
    expires_at timestamptz not null default (now() + interval '60 seconds'),
    cancel_requested_at timestamptz,
    finished_at timestamptz,
    reserved_neurons integer not null default 0 check (reserved_neurons >= 0),
    actual_neurons integer not null default 0 check (actual_neurons >= 0),
    llm_calls integer not null default 0 check (llm_calls between 0 and 5),
    embedding_calls integer not null default 0 check (embedding_calls between 0 and 12),
    tool_executions integer not null default 0 check (tool_executions between 0 and 10),
    rag_queries integer not null default 0 check (rag_queries between 0 and 2),
    retries integer not null default 0 check (retries between 0 and 1)
);

create unique index if not exists mirian_ai_one_running_admin_command_idx
    on public.mirian_ai_command_runs (owner_user_id)
    where is_admin and status = 'running';
create index if not exists mirian_ai_command_runs_owner_started_idx
    on public.mirian_ai_command_runs (owner_user_id, started_at desc);

alter table public.mirian_ai_neuron_reservations
    add column if not exists command_id uuid references public.mirian_ai_command_runs(command_id) on delete set null;
alter table public.mirian_ai_neuron_reservations
    add column if not exists call_kind text;

alter table public.mirian_ai_pending_actions
    add column if not exists status text not null default 'pending'
        check (status in ('pending', 'processing', 'succeeded', 'failed', 'indeterminate', 'dismissed', 'expired'));
alter table public.mirian_ai_pending_actions
    add column if not exists idempotency_key text;
alter table public.mirian_ai_pending_actions
    add column if not exists completion_result jsonb;
alter table public.mirian_ai_pending_actions
    add column if not exists completion_message text;
alter table public.mirian_ai_pending_actions
    add column if not exists completed_at timestamptz;
create unique index if not exists mirian_ai_pending_action_idempotency_idx
    on public.mirian_ai_pending_actions (owner_user_id, idempotency_key)
    where idempotency_key is not null and status not in ('dismissed', 'expired');

create table if not exists public.mirian_ai_provider_circuit (
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    circuit_key text not null check (circuit_key = 'cloudflare-workers-ai'),
    failure_count integer not null default 0 check (failure_count >= 0),
    window_started_at timestamptz,
    open_until timestamptz,
    permanent_block boolean not null default false,
    last_failure_class text,
    updated_at timestamptz not null default now(),
    primary key (owner_user_id, circuit_key)
);

alter table public.mirian_ai_command_runs enable row level security;
alter table public.mirian_ai_provider_circuit enable row level security;
revoke all on public.mirian_ai_command_runs from public, anon, authenticated;
revoke all on public.mirian_ai_provider_circuit from public, anon, authenticated;
revoke all on public.mirian_ai_neuron_reservations from authenticated;
revoke insert, delete on public.mirian_ai_pending_actions from authenticated;
revoke all on function public.reserve_mirian_ai_neuron_budget(integer) from authenticated;
revoke all on function public.record_mirian_ai_neuron_usage(uuid, integer) from authenticated;

create or replace function public.start_mirian_ai_command(p_command_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_admin boolean;
    v_inserted integer;
begin
    if v_user_id is null or p_command_id is null then
        raise exception 'authentication required';
    end if;
    v_admin := coalesce(public.is_admin(), false);
    update public.mirian_ai_command_runs
       set status = 'timed_out', finished_at = now()
     where status = 'running' and expires_at <= now();
    delete from public.mirian_ai_command_runs
     where status <> 'running' and started_at < now() - interval '30 days';
    insert into public.mirian_ai_command_runs (command_id, owner_user_id, is_admin)
    values (p_command_id, v_user_id, v_admin)
    on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then
        if exists (select 1 from public.mirian_ai_command_runs
                   where owner_user_id = v_user_id and is_admin and status = 'running') then
            return jsonb_build_object('allowed', false, 'reason', 'administrator_command_already_running');
        end if;
        return jsonb_build_object('allowed', false, 'reason', 'command_id_already_used');
    end if;
    return jsonb_build_object('allowed', true, 'administrator', v_admin,
        'command_id', p_command_id, 'expires_at', now() + interval '60 seconds');
end;
$$;

create or replace function public.reserve_mirian_ai_execution(
    p_command_id uuid,
    p_reserve_neurons integer,
    p_call_kind text,
    p_is_retry boolean default false
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_day date := (now() at time zone 'utc')::date;
    v_command public.mirian_ai_command_runs%rowtype;
    v_daily_reserved integer;
    v_daily_actual integer;
    v_budget constant integer := 7000;
    v_command_budget constant integer := 250;
    v_reservation_id uuid;
begin
    if v_user_id is null then raise exception 'authentication required'; end if;
    if p_reserve_neurons is null or p_reserve_neurons < 0 or p_reserve_neurons > 250
       or p_call_kind is null or p_call_kind not in ('llm', 'embedding', 'tool', 'rag') then
        raise exception 'invalid command reservation';
    end if;
    select * into v_command from public.mirian_ai_command_runs
     where command_id = p_command_id and owner_user_id = v_user_id
       and status = 'running' and cancel_requested_at is null and expires_at > now()
     for update;
    if not found then return jsonb_build_object('allowed', false, 'reason', 'command_missing_or_expired'); end if;
    if p_is_retry and v_command.retries >= 1 then
        return jsonb_build_object('allowed', false, 'reason', 'retry_limit');
    end if;
    if p_call_kind = 'llm' and v_command.llm_calls >= 5 then
        return jsonb_build_object('allowed', false, 'reason', 'llm_call_limit');
    elsif p_call_kind = 'embedding' and v_command.embedding_calls >= 12 then
        return jsonb_build_object('allowed', false, 'reason', 'embedding_call_limit');
    elsif p_call_kind = 'tool' and v_command.tool_executions >= 10 then
        return jsonb_build_object('allowed', false, 'reason', 'tool_execution_limit');
    elsif p_call_kind = 'rag' and v_command.rag_queries >= 2 then
        return jsonb_build_object('allowed', false, 'reason', 'rag_query_limit');
    end if;
    if v_command.reserved_neurons + v_command.actual_neurons + p_reserve_neurons > v_command_budget then
        return jsonb_build_object('allowed', false, 'reason', 'command_neuron_budget_exhausted',
            'command_remaining', greatest(0, v_command_budget - v_command.reserved_neurons - v_command.actual_neurons));
    end if;
    if p_reserve_neurons > 0 then
        -- A request may outlive the UTC quota boundary. Do not start paid-metered
        -- work in the final 45 seconds of the current Cloudflare allocation day.
        if ((now() + interval '45 seconds') at time zone 'utc')::date <> v_day then
            return jsonb_build_object('allowed', false, 'reason', 'daily_reset_window');
        end if;
        insert into public.mirian_ai_neuron_daily_usage (usage_date) values (v_day)
        on conflict (usage_date) do nothing;
        select reserved_neurons, actual_neurons into v_daily_reserved, v_daily_actual
          from public.mirian_ai_neuron_daily_usage where usage_date = v_day for update;
        if v_daily_reserved + v_daily_actual + p_reserve_neurons > v_budget then
            return jsonb_build_object('allowed', false, 'reason', 'daily_neuron_budget_exhausted',
                'daily_remaining', greatest(0, v_budget - v_daily_reserved - v_daily_actual));
        end if;
        update public.mirian_ai_neuron_daily_usage
           set reserved_neurons = reserved_neurons + p_reserve_neurons,
               request_count = request_count + 1, updated_at = now()
         where usage_date = v_day;
        insert into public.mirian_ai_neuron_reservations
            (usage_date, owner_user_id, reserved_neurons, command_id, call_kind)
        values (v_day, v_user_id, p_reserve_neurons, p_command_id, p_call_kind)
        returning id into v_reservation_id;
    end if;
    update public.mirian_ai_command_runs
       set reserved_neurons = reserved_neurons + p_reserve_neurons,
           llm_calls = llm_calls + case when p_call_kind = 'llm' then 1 else 0 end,
           embedding_calls = embedding_calls + case when p_call_kind = 'embedding' then 1 else 0 end,
           tool_executions = tool_executions + case when p_call_kind = 'tool' then 1 else 0 end,
           rag_queries = rag_queries + case when p_call_kind = 'rag' then 1 else 0 end,
           retries = retries + case when p_is_retry then 1 else 0 end
     where command_id = p_command_id;
    return jsonb_build_object('allowed', true, 'reservation_id', v_reservation_id,
        'command_remaining', greatest(0, v_command_budget - v_command.reserved_neurons - v_command.actual_neurons - p_reserve_neurons),
        'daily_remaining', case when p_reserve_neurons = 0 then null else greatest(0, v_budget - v_daily_reserved - v_daily_actual - p_reserve_neurons) end);
end;
$$;

create or replace function public.settle_mirian_ai_execution(p_reservation_id uuid, p_actual_neurons integer)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_reservation public.mirian_ai_neuron_reservations%rowtype;
    v_charge integer;
begin
    if auth.uid() is null or p_actual_neurons is null or p_actual_neurons < 0 then
        raise exception 'invalid neuron usage';
    end if;
    select * into v_reservation from public.mirian_ai_neuron_reservations
     where id = p_reservation_id and owner_user_id = auth.uid() and settled_at is null for update;
    if not found then return false; end if;
    if p_actual_neurons > v_reservation.reserved_neurons then
        -- Keep the full reservation when telemetry exceeds its conservative estimate.
        -- This is fail-closed and does not release the command/day budget.
        return false;
    end if;
    -- An unknown/underreported response never releases more than the provider-confirmed usage.
    v_charge := greatest(p_actual_neurons, 0);
    update public.mirian_ai_neuron_daily_usage
       set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons),
           actual_neurons = actual_neurons + v_charge, updated_at = now()
     where usage_date = v_reservation.usage_date;
    if v_reservation.command_id is not null then
        update public.mirian_ai_command_runs
           set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons),
               actual_neurons = actual_neurons + v_charge
         where command_id = v_reservation.command_id;
    end if;
    update public.mirian_ai_neuron_reservations
       set actual_neurons = v_charge, settled_at = now() where id = p_reservation_id;
    return true;
end;
$$;

create or replace function public.finish_mirian_ai_command(p_command_id uuid, p_status text)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if auth.uid() is null or p_status is null or p_status not in ('completed', 'cancelled', 'failed', 'limited', 'timed_out') then
        raise exception 'invalid command completion';
    end if;
    update public.mirian_ai_command_runs
       set status = p_status, finished_at = now()
     where command_id = p_command_id and owner_user_id = auth.uid() and status = 'running';
    return found;
end;
$$;

create or replace function public.cancel_mirian_ai_command(p_command_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if auth.uid() is null then raise exception 'authentication required'; end if;
    update public.mirian_ai_command_runs set cancel_requested_at = now()
     where command_id = p_command_id and owner_user_id = auth.uid()
       and status = 'running' and cancel_requested_at is null;
    return found;
end;
$$;

create or replace function public.create_mirian_ai_pending_action(p_payload jsonb, p_idempotency_key text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_name text := p_payload ->> 'name';
    v_admin boolean;
    v_id uuid;
    v_expires_at timestamptz;
begin
    if v_user_id is null or p_idempotency_key is null or v_name is null or jsonb_typeof(p_payload) <> 'object'
       or jsonb_typeof(p_payload -> 'args') <> 'object'
       or p_idempotency_key !~ '^[a-f0-9]{64}$' then
        raise exception 'invalid pending action';
    end if;
    v_admin := coalesce(public.is_admin(), false);
    if v_name not in (
        'create_appointment', 'update_appointment', 'cancel_appointment', 'delete_appointment',
        'set_appointment_paid', 'restore_appointment_as_completed', 'swap_appointments',
        'create_waitlist_request', 'cancel_waitlist_request', 'create_schedule_block',
        'remove_schedule_block', 'set_schedule_time_override', 'create_service', 'update_service',
        'delete_service', 'update_client_profile', 'hide_client_from_admin_list',
        'mark_confirmation_sent', 'update_client_anamnesis', 'reset_client_password',
        'set_client_profile_photo', 'remove_client_profile_photo', 'create_nail_record',
        'update_my_profile', 'mark_my_notifications_read', 'set_my_profile_photo',
        'remove_my_profile_photo'
    ) then raise exception 'tool is not a mutation'; end if;
    if not v_admin and v_name not in (
        'create_appointment', 'update_appointment', 'cancel_appointment',
        'create_waitlist_request', 'cancel_waitlist_request', 'update_my_profile',
        'mark_my_notifications_read', 'set_my_profile_photo', 'remove_my_profile_photo'
    ) then raise exception 'admin access required'; end if;
    insert into public.mirian_ai_pending_actions (owner_user_id, payload, idempotency_key, status)
    values (v_user_id, p_payload, p_idempotency_key, 'pending')
    on conflict do nothing returning id, expires_at into v_id, v_expires_at;
    if v_id is null then
        select id, expires_at into v_id, v_expires_at
          from public.mirian_ai_pending_actions
         where owner_user_id = v_user_id and idempotency_key = p_idempotency_key
           and status not in ('dismissed', 'expired');
    end if;
    if v_id is null then raise exception 'could not persist pending action'; end if;
    return jsonb_build_object('id', v_id, 'expires_at', v_expires_at);
end;
$$;

create or replace function public.claim_mirian_ai_pending_action(p_action_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_row public.mirian_ai_pending_actions%rowtype;
begin
    if auth.uid() is null then raise exception 'authentication required'; end if;
    select * into v_row from public.mirian_ai_pending_actions
     where id = p_action_id and owner_user_id = auth.uid() for update;
    if not found then return jsonb_build_object('status', 'missing'); end if;
    if v_row.status = 'succeeded' then
        return jsonb_build_object('status', 'succeeded', 'result', v_row.completion_result,
            'message', v_row.completion_message);
    end if;
    if v_row.status in ('processing', 'indeterminate') then
        return jsonb_build_object('status', v_row.status, 'message', v_row.completion_message);
    end if;
    if v_row.status in ('failed', 'dismissed', 'expired') then
        return jsonb_build_object('status', v_row.status, 'message', v_row.completion_message);
    end if;
    if v_row.expires_at <= now() then
        update public.mirian_ai_pending_actions set status = 'expired', completed_at = now()
         where id = p_action_id;
        return jsonb_build_object('status', 'expired');
    end if;
    update public.mirian_ai_pending_actions set status = 'processing'
     where id = p_action_id;
    return jsonb_build_object('status', 'claimed', 'payload', v_row.payload);
end;
$$;

create or replace function public.finish_mirian_ai_pending_action(
    p_action_id uuid, p_status text, p_result jsonb, p_message text
)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if auth.uid() is null or p_status is null or p_status not in ('pending', 'succeeded', 'failed', 'indeterminate') then
        raise exception 'invalid action completion';
    end if;
    update public.mirian_ai_pending_actions
       set status = p_status, completion_result = p_result,
           completion_message = left(p_message, 500), completed_at = now()
     where id = p_action_id and owner_user_id = auth.uid() and status = 'processing';
    return found;
end;
$$;

create or replace function public.dismiss_mirian_ai_pending_action(p_action_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if auth.uid() is null then raise exception 'authentication required'; end if;
    update public.mirian_ai_pending_actions set status = 'dismissed', completed_at = now()
     where id = p_action_id and owner_user_id = auth.uid() and status = 'pending';
    return found;
end;
$$;

create or replace function public.mirian_ai_provider_circuit_gate()
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare v_circuit public.mirian_ai_provider_circuit%rowtype;
begin
    if auth.uid() is null then raise exception 'authentication required'; end if;
    if auth.uid() is null then raise exception 'authentication required'; end if;
    insert into public.mirian_ai_provider_circuit (owner_user_id, circuit_key)
    values (auth.uid(), 'cloudflare-workers-ai') on conflict do nothing;
    select * into v_circuit from public.mirian_ai_provider_circuit
     where owner_user_id = auth.uid() and circuit_key = 'cloudflare-workers-ai';
    return jsonb_build_object('allowed', not coalesce(v_circuit.permanent_block, false)
       and coalesce(v_circuit.open_until <= now(), true),
       'open_until', v_circuit.open_until, 'last_failure_class', v_circuit.last_failure_class);
end;
$$;

create or replace function public.record_mirian_ai_provider_failure(p_failure_class text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_now timestamptz := now();
    v_next_count integer;
    v_open_until timestamptz;
    v_permanent boolean := false;
begin
    if auth.uid() is null then raise exception 'authentication required'; end if;
    if p_failure_class is null or p_failure_class not in ('transient', 'quota', 'authentication', 'permanent') then
        raise exception 'invalid provider failure class';
    end if;
    insert into public.mirian_ai_provider_circuit (owner_user_id, circuit_key)
    values (auth.uid(), 'cloudflare-workers-ai') on conflict do nothing;
    select failure_count into v_next_count from public.mirian_ai_provider_circuit
     where owner_user_id = auth.uid() and circuit_key = 'cloudflare-workers-ai' for update;
    if p_failure_class = 'transient' then
        update public.mirian_ai_provider_circuit
           set failure_count = case when window_started_at is null or window_started_at < v_now - interval '2 minutes' then 1 else failure_count + 1 end,
               window_started_at = case when window_started_at is null or window_started_at < v_now - interval '2 minutes' then v_now else window_started_at end,
               open_until = case when (case when window_started_at is null or window_started_at < v_now - interval '2 minutes' then 1 else failure_count + 1 end) >= 3 then v_now + interval '60 seconds' else open_until end,
               last_failure_class = p_failure_class, updated_at = v_now
         where owner_user_id = auth.uid() and circuit_key = 'cloudflare-workers-ai'
        returning failure_count, open_until into v_next_count, v_open_until;
    elsif p_failure_class = 'quota' then
        v_open_until := ((v_now at time zone 'utc')::date + 1)::timestamp at time zone 'utc';
        update public.mirian_ai_provider_circuit set open_until = v_open_until,
            last_failure_class = p_failure_class, updated_at = v_now
         where owner_user_id = auth.uid() and circuit_key = 'cloudflare-workers-ai';
    else
        v_permanent := p_failure_class = 'authentication';
        v_open_until := v_now + interval '15 minutes';
        update public.mirian_ai_provider_circuit set open_until = v_open_until,
            permanent_block = v_permanent, last_failure_class = p_failure_class, updated_at = v_now
         where owner_user_id = auth.uid() and circuit_key = 'cloudflare-workers-ai';
    end if;
    return jsonb_build_object('allowed', false, 'open_until', v_open_until,
        'permanent_block', v_permanent, 'failure_class', p_failure_class);
end;
$$;

create or replace function public.reset_mirian_ai_provider_circuit()
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
    if auth.uid() is null or not public.is_admin() then raise exception 'admin access required'; end if;
    update public.mirian_ai_provider_circuit set failure_count = 0, window_started_at = null,
        open_until = null, permanent_block = false, last_failure_class = null, updated_at = now()
     where owner_user_id = auth.uid() and circuit_key = 'cloudflare-workers-ai';
    return true;
end;
$$;

revoke all on function public.start_mirian_ai_command(uuid) from public, anon;
revoke all on function public.reserve_mirian_ai_execution(uuid, integer, text, boolean) from public, anon;
revoke all on function public.settle_mirian_ai_execution(uuid, integer) from public, anon;
revoke all on function public.finish_mirian_ai_command(uuid, text) from public, anon;
revoke all on function public.cancel_mirian_ai_command(uuid) from public, anon;
revoke all on function public.create_mirian_ai_pending_action(jsonb, text) from public, anon;
revoke all on function public.claim_mirian_ai_pending_action(uuid) from public, anon;
revoke all on function public.finish_mirian_ai_pending_action(uuid, text, jsonb, text) from public, anon;
revoke all on function public.dismiss_mirian_ai_pending_action(uuid) from public, anon;
revoke all on function public.mirian_ai_provider_circuit_gate() from public, anon;
revoke all on function public.record_mirian_ai_provider_failure(text) from public, anon;
revoke all on function public.reset_mirian_ai_provider_circuit() from public, anon;
grant execute on function public.start_mirian_ai_command(uuid) to authenticated;
grant execute on function public.reserve_mirian_ai_execution(uuid, integer, text, boolean) to authenticated;
grant execute on function public.settle_mirian_ai_execution(uuid, integer) to authenticated;
grant execute on function public.finish_mirian_ai_command(uuid, text) to authenticated;
grant execute on function public.cancel_mirian_ai_command(uuid) to authenticated;
grant execute on function public.create_mirian_ai_pending_action(jsonb, text) to authenticated;
grant execute on function public.claim_mirian_ai_pending_action(uuid) to authenticated;
grant execute on function public.finish_mirian_ai_pending_action(uuid, text, jsonb, text) to authenticated;
grant execute on function public.dismiss_mirian_ai_pending_action(uuid) to authenticated;
grant execute on function public.mirian_ai_provider_circuit_gate() to authenticated;
grant execute on function public.record_mirian_ai_provider_failure(text) to authenticated;
grant execute on function public.reset_mirian_ai_provider_circuit() to authenticated;

commit;
