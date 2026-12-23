-- Keep reservation evidence after Auth-user deletion while preventing deletion
-- of identities that still own an unresolved provider call.
begin;

alter table public.mirian_ai_neuron_reservations
    add column if not exists pending_owner_user_id uuid;

update public.mirian_ai_neuron_reservations
   set pending_owner_user_id = owner_user_id
 where settled_at is null and pending_owner_user_id is null;

alter table public.mirian_ai_neuron_reservations
    drop constraint if exists mirian_ai_neuron_reservations_owner_user_id_fkey;
alter table public.mirian_ai_neuron_reservations
    alter column owner_user_id drop not null;
alter table public.mirian_ai_neuron_reservations
    add constraint mirian_ai_neuron_reservations_owner_user_id_fkey
    foreign key (owner_user_id) references auth.users(id) on delete set null;
alter table public.mirian_ai_neuron_reservations
    add constraint mirian_ai_neuron_reservations_pending_owner_user_id_fkey
    foreign key (pending_owner_user_id) references auth.users(id) on delete restrict;
create index if not exists mirian_ai_neuron_reservations_pending_owner_idx
    on public.mirian_ai_neuron_reservations (pending_owner_user_id)
    where pending_owner_user_id is not null;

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
            (usage_date, owner_user_id, pending_owner_user_id, reserved_neurons, command_id, call_kind)
        values (v_day, v_user_id, v_user_id, p_reserve_neurons, p_command_id, p_call_kind)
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
begin
    if auth.uid() is null or p_actual_neurons is null or p_actual_neurons < 0 then
        raise exception 'invalid neuron usage';
    end if;
    select * into v_reservation from public.mirian_ai_neuron_reservations
     where id = p_reservation_id and owner_user_id = auth.uid() and settled_at is null for update;
    if not found then return false; end if;
    if p_actual_neurons > v_reservation.reserved_neurons then return false; end if;
    update public.mirian_ai_neuron_daily_usage
       set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons),
           actual_neurons = actual_neurons + p_actual_neurons, updated_at = now()
     where usage_date = v_reservation.usage_date;
    if v_reservation.command_id is not null then
        update public.mirian_ai_command_runs
           set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons),
               actual_neurons = actual_neurons + p_actual_neurons
         where command_id = v_reservation.command_id;
    end if;
    update public.mirian_ai_neuron_reservations
       set actual_neurons = p_actual_neurons, settled_at = now(), pending_owner_user_id = null
     where id = p_reservation_id;
    return true;
end;
$$;

-- Only definite pre-dispatch failures may release a reservation. Timeouts and
-- indeterminate provider outcomes must retain their reservation and identity barrier.
create or replace function public.release_mirian_ai_execution(p_reservation_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_reservation public.mirian_ai_neuron_reservations%rowtype;
begin
    if auth.uid() is null then raise exception 'authentication required'; end if;
    select * into v_reservation from public.mirian_ai_neuron_reservations
     where id = p_reservation_id and owner_user_id = auth.uid() and settled_at is null for update;
    if not found then return false; end if;
    update public.mirian_ai_neuron_daily_usage
       set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons), updated_at = now()
     where usage_date = v_reservation.usage_date;
    if v_reservation.command_id is not null then
        update public.mirian_ai_command_runs
           set reserved_neurons = greatest(0, reserved_neurons - v_reservation.reserved_neurons)
         where command_id = v_reservation.command_id;
    end if;
    update public.mirian_ai_neuron_reservations
       set actual_neurons = 0, settled_at = now(), pending_owner_user_id = null
     where id = p_reservation_id;
    return true;
end;
$$;

revoke all on function public.reserve_mirian_ai_execution(uuid, integer, text, boolean) from public, anon;
revoke all on function public.settle_mirian_ai_execution(uuid, integer) from public, anon;
revoke all on function public.release_mirian_ai_execution(uuid) from public, anon;
grant execute on function public.reserve_mirian_ai_execution(uuid, integer, text, boolean) to authenticated;
grant execute on function public.settle_mirian_ai_execution(uuid, integer) to authenticated;
grant execute on function public.release_mirian_ai_execution(uuid) to authenticated;

-- Retire the superseded RPCs so service_role cannot bypass the lifecycle barrier.
revoke all on function public.reserve_mirian_ai_neuron_budget(integer) from public, anon, authenticated, service_role;
revoke all on function public.record_mirian_ai_neuron_usage(uuid, integer) from public, anon, authenticated, service_role;

commit;
