-- Budget reservations are metered state. Exposing the reservation RPCs to any
-- authenticated client lets callers consume the shared daily cap without
-- invoking the provider, or release an in-flight reservation. Route them only
-- through the authenticated Edge Function's service-role client.
create or replace function public.reserve_mirian_ai_execution_internal(
    p_command_id uuid,
    p_reserve_neurons integer,
    p_call_kind text,
    p_is_retry boolean default false
)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_owner_user_id uuid;
begin
    if auth.role() <> 'service_role' then
        raise exception 'service role required';
    end if;
    select owner_user_id into v_owner_user_id
      from public.mirian_ai_command_runs where command_id = p_command_id;
    if v_owner_user_id is null then raise exception 'command owner missing'; end if;
    perform set_config('request.jwt.claim.sub', v_owner_user_id::text, true);
    return public.reserve_mirian_ai_execution(
        p_command_id, p_reserve_neurons, p_call_kind, p_is_retry
    );
end;
$$;

create or replace function public.settle_mirian_ai_execution_internal(
    p_reservation_id uuid,
    p_actual_neurons integer
)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_owner_user_id uuid;
begin
    if auth.role() <> 'service_role' then
        raise exception 'service role required';
    end if;
    select owner_user_id into v_owner_user_id
      from public.mirian_ai_neuron_reservations
     where id = p_reservation_id and settled_at is null;
    if v_owner_user_id is null then return false; end if;
    perform set_config('request.jwt.claim.sub', v_owner_user_id::text, true);
    return public.settle_mirian_ai_execution(p_reservation_id, p_actual_neurons);
end;
$$;

create or replace function public.release_mirian_ai_execution_internal(
    p_reservation_id uuid
)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_owner_user_id uuid;
begin
    if auth.role() <> 'service_role' then
        raise exception 'service role required';
    end if;
    select owner_user_id into v_owner_user_id
      from public.mirian_ai_neuron_reservations
     where id = p_reservation_id and settled_at is null;
    if v_owner_user_id is null then return false; end if;
    perform set_config('request.jwt.claim.sub', v_owner_user_id::text, true);
    return public.release_mirian_ai_execution(p_reservation_id);
end;
$$;

revoke all on function public.reserve_mirian_ai_execution(uuid, integer, text, boolean)
    from public, anon, authenticated, service_role;
revoke all on function public.settle_mirian_ai_execution(uuid, integer)
    from public, anon, authenticated, service_role;
revoke all on function public.release_mirian_ai_execution(uuid)
    from public, anon, authenticated, service_role;

revoke all on function public.reserve_mirian_ai_execution_internal(uuid, integer, text, boolean)
    from public, anon, authenticated;
revoke all on function public.settle_mirian_ai_execution_internal(uuid, integer)
    from public, anon, authenticated;
revoke all on function public.release_mirian_ai_execution_internal(uuid)
    from public, anon, authenticated;
grant execute on function public.reserve_mirian_ai_execution_internal(uuid, integer, text, boolean)
    to service_role;
grant execute on function public.settle_mirian_ai_execution_internal(uuid, integer)
    to service_role;
grant execute on function public.release_mirian_ai_execution_internal(uuid)
    to service_role;
