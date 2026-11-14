-- Private audit trail: preserve prior dates/status/communication markers when
-- an appointment is rescheduled or explicitly reopened. No customer rows deleted.
-- Keep each reminder delivery associated with its actual scheduled occurrence.
alter table public.client_push_reminders add column appointment_at timestamptz;
-- Only backfill when the current slot matches the original dispatch window.
-- Unmatched legacy rows remain intact as history of an earlier occurrence.
update public.client_push_reminders r
set appointment_at = ((a.appointment_date + a.start_time) at time zone 'America/Sao_Paulo')
from public.appointments a
where a.id = r.appointment_id
  and ((a.appointment_date + a.start_time) at time zone 'America/Sao_Paulo')
      between r.created_at + interval '115 minutes' and r.created_at + interval '125 minutes';
alter table public.client_push_reminders
    add constraint client_push_reminders_occurrence_key unique (appointment_id, reminder_type, appointment_at);
alter table public.client_push_reminders
    drop constraint client_push_reminders_appointment_id_reminder_type_key;

create table public.appointment_reschedule_audit (
    id uuid primary key default gen_random_uuid(),
    appointment_id uuid not null,
    actor_user_id uuid,
    action text not null check (action in ('rescheduled', 'reopened')),
    previous_state jsonb not null,
    new_state jsonb not null,
    reason text,
    created_at timestamptz not null default now()
);
create index appointment_reschedule_audit_appointment_created_idx
    on public.appointment_reschedule_audit (appointment_id, created_at);
alter table public.appointment_reschedule_audit enable row level security;
revoke all on public.appointment_reschedule_audit from public, anon, authenticated;
grant select on public.appointment_reschedule_audit to service_role;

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
        -- Old reminders/confirmation apply to the old slot, not the new visit.
        new.confirmation_sent_at := null;
        new.reminder_24h_sent_at := null;
        new.reminder_2h_sent_at := null;
        new.satisfaction_sent_at := null;
        new.cancellation_requested_at := null;
        new.cancellation_confirmed_at := null;
        new.cancellation_reason := null;
    end if;

    if v_reopened then
        -- Keep the old completion evidence; stop its pending follow-up from being
        -- sent for a visit which was explicitly reopened.
        update public.client_maintenance_reminders
            set status = 'skipped', processed_at = now()
            where appointment_id = new.id and status = 'pending';
    end if;
    return new;
end;
$function$;
revoke all on function public.guard_appointment_reschedule_status() from public, anon, authenticated;
create trigger appointments_00_reschedule_status_integrity
    before insert or update of appointment_date, start_time, status on public.appointments
    for each row execute function public.guard_appointment_reschedule_status();

create or replace function public.audit_appointment_reschedule()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
declare
    v_reopened boolean := old.status in ('completed', 'cancelled', 'no-show') and new.status in ('pending', 'confirmed');
begin
    if v_reopened or (old.appointment_date, old.start_time) is distinct from (new.appointment_date, new.start_time) then
        insert into public.appointment_reschedule_audit
            (appointment_id, actor_user_id, action, previous_state, new_state, reason)
        values (new.id, auth.uid(), case when v_reopened then 'reopened' else 'rescheduled' end,
            to_jsonb(old), to_jsonb(new),
            coalesce(nullif(current_setting('app.appointment_repair_reason', true), ''),
                case when v_reopened then 'explicit_admin_reopen' else 'schedule_changed' end));
    end if;
    return new;
end;
$function$;
revoke all on function public.audit_appointment_reschedule() from public, anon, authenticated;
create trigger appointments_audit_reschedule
    after update of appointment_date, start_time, status on public.appointments
    for each row execute function public.audit_appointment_reschedule();

-- A reopened visit may complete later. Re-arm only skipped reminders; preserve
-- evidence of any follow-up already sent for the original completion.
create or replace function public.capture_client_maintenance_completion()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
begin
    if new.status = 'completed' and old.status is distinct from 'completed' then
        insert into public.client_maintenance_reminders(appointment_id, client_id, completed_at)
            values (new.id, new.client_id, now())
        on conflict (appointment_id) do update
            set status = 'pending', completed_at = excluded.completed_at, processed_at = null
            where client_maintenance_reminders.status = 'skipped';
    end if;
    return new;
end;
$function$;
