begin;

-- Public availability reads only the security-definer projection. Do not let
-- anonymous or ordinary authenticated clients query the base table. The
-- existing admin-only RLS policy remains the sole route for authenticated
-- admin consumers such as Mirian AI to read conventional block reasons.
drop policy if exists "Publico pode consultar bloqueios" on public.schedule_blocks;
revoke select on table public.schedule_blocks from public, anon, authenticated;
revoke select (id, block_date, start_time, end_time, reason, created_at, is_personal_commitment)
    on table public.schedule_blocks from public, anon, authenticated;
grant select (id, block_date, start_time, end_time, reason, created_at)
    on table public.schedule_blocks to authenticated;

-- Keep authenticated updates column-scoped. Interval edits still pass through
-- the transaction-safe RPC in the main panel; other existing admin clients
-- remain compatible and are protected by the interval trigger below.
revoke update on table public.appointments from public, anon, authenticated;
-- These are the authenticated admin updates used by the main app and Mirian
-- AI. Interval fields remain protected by the narrowly-scoped trigger below.
grant update (
    status, client_name, client_phone, client_email, musical_taste,
    client_hidden, is_paid, service_name, price_cents,
    appointment_date, start_time, duration_minutes
)
    on table public.appointments to authenticated;

-- Serialize interval writes against personal block table writes.
-- This protects direct authenticated admin paths (including Mirian AI) without
-- imposing public hours, Sunday, anchor, or holiday rules on admin bookings.
create or replace function public.lock_schedule_blocks_for_appointment_interval_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
    -- Statement-level lock is acquired before appointment rows are locked.
    -- It conflicts with schedule_blocks INSERT/UPDATE/DELETE, while remaining
    -- compatible with the SHARE lock taken by admin_reschedule_appointment.
    lock table public.schedule_blocks in share mode;
    return null;
end;
$function$;
revoke all on function public.lock_schedule_blocks_for_appointment_interval_write() from public, anon, authenticated;

drop trigger if exists appointments_lock_personal_block_writes on public.appointments;
create trigger appointments_lock_personal_block_writes
before insert or update of appointment_date, start_time, duration_minutes
on public.appointments
for each statement execute function public.lock_schedule_blocks_for_appointment_interval_write();

create or replace function public.guard_appointment_personal_block_conflict()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
    v_conflict record;
begin
    if tg_op = 'UPDATE'
       and new.appointment_date is not distinct from old.appointment_date
       and new.start_time is not distinct from old.start_time
       and new.duration_minutes is not distinct from old.duration_minutes then
        if new.status is not distinct from old.status
           or coalesce(new.status, '') in ('cancelled', 'canceled', 'cancelado', 'no_show', 'no-show')
           or coalesce(old.status, '') not in ('cancelled', 'canceled', 'cancelado', 'no_show', 'no-show') then
            return new;
        end if;
    end if;

    if coalesce(new.status, '') not in ('cancelled', 'canceled', 'cancelado', 'no_show', 'no-show') then
        -- Status-only restoration reaches this row trigger without the
        -- statement-level interval trigger. Block writes never lock appointment
        -- rows, so acquiring SHARE here cannot form a lock cycle.
        lock table public.schedule_blocks in share mode;
        select sb.start_time, sb.end_time
          into v_conflict
          from public.schedule_blocks sb
         where sb.is_personal_commitment
           and sb.block_date = new.appointment_date
           and sb.start_time < new.start_time + make_interval(mins => greatest(30, coalesce(new.duration_minutes, 0)))
           and sb.end_time > new.start_time
         order by sb.start_time
         limit 1;

        if found then
            raise exception 'O intervalo conflita com um compromisso administrativo bloqueado das % às %.',
                to_char(v_conflict.start_time, 'HH24:MI'),
                to_char(v_conflict.end_time, 'HH24:MI')
                using errcode = '23P01';
        end if;
    end if;

    return new;
end;
$function$;
revoke all on function public.guard_appointment_personal_block_conflict() from public, anon, authenticated;

drop trigger if exists appointments_guard_personal_block_conflict on public.appointments;
create trigger appointments_guard_personal_block_conflict
before insert or update of appointment_date, start_time, duration_minutes, status
on public.appointments
for each row execute function public.guard_appointment_personal_block_conflict();

create or replace function public.admin_reschedule_appointment(
    p_appointment_id uuid,
    p_expected_status text,
    p_expected_date date,
    p_expected_time time without time zone,
    p_client_name text,
    p_client_phone text,
    p_client_email text,
    p_musical_taste text,
    p_service_name text,
    p_new_date date,
    p_new_time time without time zone,
    p_new_duration_minutes integer,
    p_new_status text default null
)
returns setof public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
    v_initial_date date;
    v_current public.appointments%rowtype;
    v_effective_status text;
    v_interval_changed boolean;
    v_conflict record;
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatório.' using errcode = '42501';
    end if;

    if p_appointment_id is null or p_expected_status is null or p_expected_date is null
       or p_expected_time is null or p_new_date is null or p_new_time is null
       or p_new_duration_minutes is null or p_new_duration_minutes <= 0
       or nullif(btrim(coalesce(p_client_name, '')), '') is null
       or nullif(btrim(coalesce(p_client_phone, '')), '') is null
       or nullif(btrim(coalesce(p_service_name, '')), '') is null then
        raise exception 'Informe os dados válidos do atendimento.' using errcode = '22023';
    end if;

    select a.appointment_date
      into v_initial_date
      from public.appointments a
     where a.id = p_appointment_id;

    if not found then
        raise exception 'Agendamento não encontrado.' using errcode = 'P0002';
    end if;

    -- Use the same date-key family as appointment creation and personal block
    -- writes. Lock both dates in a stable order before checking blocks/writing.
    if v_initial_date <= p_new_date then
        perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || v_initial_date::text, 0));
        if p_new_date <> v_initial_date then
            perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || p_new_date::text, 0));
        end if;
    else
        perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || p_new_date::text, 0));
        perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || v_initial_date::text, 0));
    end if;

    -- Existing booking RPCs use this lock to serialize block writes with
    -- appointment writes. It also covers legacy block writers that do not
    -- acquire the date advisory key.
    lock table public.schedule_blocks in share mode;

    select *
      into v_current
      from public.appointments a
     where a.id = p_appointment_id
     for update;

    if not found then
        raise exception 'Agendamento não encontrado.' using errcode = 'P0002';
    end if;

    if v_current.appointment_date is distinct from v_initial_date
       or v_current.status is distinct from p_expected_status
       or v_current.appointment_date is distinct from p_expected_date
       or v_current.start_time is distinct from p_expected_time then
        raise exception 'Este agendamento foi atualizado por outra rotina. Reabra o atendimento e confira os dados antes de salvar.'
            using errcode = '40001';
    end if;

    v_effective_status := coalesce(p_new_status, v_current.status);
    if v_effective_status is distinct from v_current.status
       and v_effective_status <> 'confirmed' then
        raise exception 'A alteração de status solicitada não é permitida por esta operação.' using errcode = '22023';
    end if;

    v_interval_changed := v_current.appointment_date is distinct from p_new_date
        or v_current.start_time is distinct from p_new_time
        or v_current.duration_minutes is distinct from p_new_duration_minutes;

    -- Name/contact/service-only edits must continue to work for legacy rows
    -- even if their current interval overlaps a subsequently created block.
    if v_interval_changed then
    select
        a.start_time,
        a.start_time + make_interval(mins => greatest(30, coalesce(a.duration_minutes, 0))) as end_time,
        a.client_name
      into v_conflict
      from public.appointments a
     where a.id <> p_appointment_id
       and a.appointment_date = p_new_date
       and coalesce(a.status, '') not in ('cancelled', 'canceled', 'cancelado', 'no_show', 'no-show')
       and a.start_time < p_new_time + make_interval(mins => greatest(30, p_new_duration_minutes))
       and a.start_time + make_interval(mins => greatest(30, coalesce(a.duration_minutes, 0))) > p_new_time
     order by a.start_time
     limit 1;

    if found then
        raise exception 'O novo período conflita com o atendimento de % das % às %.',
            v_conflict.client_name,
            to_char(v_conflict.start_time, 'HH24:MI'),
            to_char(v_conflict.end_time, 'HH24:MI')
            using errcode = '23P01';
    end if;

    select sb.start_time, sb.end_time
      into v_conflict
      from public.schedule_blocks sb
     where sb.is_personal_commitment
       and sb.block_date = p_new_date
       and sb.start_time < p_new_time + make_interval(mins => greatest(30, p_new_duration_minutes))
       and sb.end_time > p_new_time
     order by sb.start_time
     limit 1;

    if found then
        raise exception 'O período conflita com um compromisso administrativo bloqueado das % às %.',
            to_char(v_conflict.start_time, 'HH24:MI'),
            to_char(v_conflict.end_time, 'HH24:MI')
            using errcode = '23P01';
    end if;
    end if;

    -- Deliberately do not apply public schedule, Sunday, anchor, or holiday
    -- rules here. This RPC retains the existing administrative exceptions.
    return query
    update public.appointments a
       set client_name = btrim(p_client_name),
           client_phone = p_client_phone,
           client_email = nullif(btrim(coalesce(p_client_email, '')), ''),
           musical_taste = nullif(btrim(coalesce(p_musical_taste, '')), ''),
           service_name = btrim(p_service_name),
           appointment_date = p_new_date,
           start_time = p_new_time,
           duration_minutes = p_new_duration_minutes,
           status = v_effective_status
     where a.id = p_appointment_id
    returning a.*;
end;
$function$;

revoke all on function public.admin_reschedule_appointment(
    uuid, text, date, time without time zone, text, text, text, text, text,
    date, time without time zone, integer, text
) from public, anon, authenticated;
grant execute on function public.admin_reschedule_appointment(
    uuid, text, date, time without time zone, text, text, text, text, text,
    date, time without time zone, integer, text
) to authenticated;

-- The admin agenda gets the full row, including the private reason, only from
-- this authenticated administrator-only endpoint.
create or replace function public.admin_list_schedule_blocks(p_block_date date default null)
returns setof public.schedule_blocks
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatório.' using errcode = '42501';
    end if;

    return query
    select sb.*
      from public.schedule_blocks sb
     where p_block_date is null or sb.block_date = p_block_date
     order by sb.block_date, sb.start_time, sb.end_time;
end;
$function$;

revoke all on function public.admin_list_schedule_blocks(date) from public, anon, authenticated;
grant execute on function public.admin_list_schedule_blocks(date) to authenticated;

commit;
