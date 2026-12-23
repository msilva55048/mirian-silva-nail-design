-- The reschedule trigger predates part of the current appointments schema.
-- Treat reminder/communication markers as optional composite attributes so a
-- reschedule clears every marker that exists without failing on retired or
-- absent columns in a freshly migrated database.
create or replace function public.guard_appointment_reschedule_status()
returns trigger language plpgsql security definer
set search_path = public, pg_temp as $function$
declare
    v_moved boolean := false;
    v_reopened boolean := false;
    v_future boolean;
begin
    v_future := ((new.appointment_date + new.start_time) at time zone 'America/Sao_Paulo') > now();
    if new.status = 'completed' and v_future then
        raise exception 'Atendimento futuro não pode permanecer concluído. Confirme a reabertura para remarcar.' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then return new; end if;

    v_moved := (old.appointment_date, old.start_time) is distinct from (new.appointment_date, new.start_time);
    v_reopened := old.status in ('completed', 'cancelled', 'no-show') and new.status in ('pending', 'confirmed');
    if v_reopened and not (
        public.is_admin() or coalesce(auth.role(), '') = 'service_role'
        or session_user in ('postgres', 'supabase_admin')
    ) then
        raise exception 'A reabertura de um atendimento exige autorização administrativa.' using errcode = '42501';
    end if;
    if v_reopened and not v_future then
        raise exception 'Escolha um horário futuro para reabrir o atendimento.' using errcode = '23514';
    end if;

    if (v_moved or v_reopened) and new.status in ('pending', 'confirmed') then
        new := jsonb_populate_record(new, jsonb_build_object(
            'confirmation_sent_at', null,
            'reminder_24h_sent_at', null,
            'reminder_2h_sent_at', null,
            'satisfaction_sent_at', null,
            'cancellation_requested_at', null,
            'cancellation_confirmed_at', null,
            'cancellation_reason', null
        ));
    end if;

    if v_reopened then
        update public.client_maintenance_reminders
            set status = 'skipped', processed_at = now()
            where appointment_id = new.id and status = 'pending';
    end if;
    return new;
end;
$function$;
revoke all on function public.guard_appointment_reschedule_status() from public, anon, authenticated;
