-- Libera o cadastro de cliente como ação da Mirian IA (somente administradora).
begin;

create or replace function public.create_mirian_ai_pending_action(p_payload jsonb, p_idempotency_key text)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_name text := p_payload ->> 'name';
    v_id uuid;
    v_expires_at timestamptz;
begin
    if v_user_id is null or p_idempotency_key is null or v_name is null or jsonb_typeof(p_payload) <> 'object'
       or jsonb_typeof(p_payload -> 'args') is distinct from 'object'
       or p_idempotency_key !~ '^[a-f0-9]{64}$' then
        raise exception 'invalid pending action';
    end if;
    if not coalesce(public.is_admin(), false) then raise exception 'admin access required' using errcode = '42501'; end if;
    if v_name not in (
        'create_client', 'create_appointment', 'update_appointment', 'cancel_appointment', 'delete_appointment',
        'set_appointment_paid', 'restore_appointment_as_completed', 'swap_appointments',
        'create_waitlist_request', 'cancel_waitlist_request', 'create_schedule_block',
        'remove_schedule_block', 'set_schedule_time_override', 'create_service', 'update_service',
        'delete_service', 'update_client_profile', 'hide_client_from_admin_list',
        'mark_confirmation_sent', 'update_client_anamnesis', 'reset_client_password',
        'set_client_profile_photo', 'remove_client_profile_photo', 'create_nail_record',
        'update_my_profile', 'mark_my_notifications_read', 'set_my_profile_photo',
        'remove_my_profile_photo'
    ) then raise exception 'tool is not a mutation'; end if;

    -- Serializa pedidos iguais simultâneos da mesma pessoa.
    perform pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_idempotency_key, 0));

    update public.mirian_ai_pending_actions
       set status = 'expired', completed_at = now()
     where owner_user_id = v_user_id and idempotency_key = p_idempotency_key
       and status = 'pending' and expires_at <= now();

    -- O resultado de uma execução interrompida é desconhecido, nunca "concluído".
    update public.mirian_ai_pending_actions
       set status = 'indeterminate', completed_at = now(),
           completion_message = 'A execução foi interrompida; o resultado requer conferência.'
     where owner_user_id = v_user_id and idempotency_key = p_idempotency_key
       and status = 'processing'
       and coalesce(processing_started_at, created_at) < now() - interval '10 minutes';

    -- Proposta igual ainda aberta: renova em vez de duplicar.
    update public.mirian_ai_pending_actions
       set payload = p_payload, expires_at = now() + interval '10 minutes'
     where owner_user_id = v_user_id and idempotency_key = p_idempotency_key
       and status = 'pending'
    returning id, expires_at into v_id, v_expires_at;

    if v_id is null then
        select id, expires_at into v_id, v_expires_at
          from public.mirian_ai_pending_actions
         where owner_user_id = v_user_id and idempotency_key = p_idempotency_key
           and status = 'processing';
    end if;

    if v_id is null then
        insert into public.mirian_ai_pending_actions (owner_user_id, payload, idempotency_key, status)
        values (v_user_id, p_payload, p_idempotency_key, 'pending')
        returning id, expires_at into v_id, v_expires_at;
    end if;
    return jsonb_build_object('id', v_id, 'expires_at', v_expires_at);
end;
$$;

commit;
