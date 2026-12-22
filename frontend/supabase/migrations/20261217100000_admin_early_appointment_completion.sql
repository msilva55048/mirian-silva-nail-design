alter table public.appointments
    add column if not exists anticipated_from_date date,
    add column if not exists anticipated_from_time time without time zone,
    add column if not exists completion_recorded_without_time boolean not null default false;

alter table public.appointments
    drop constraint if exists appointments_anticipation_metadata_pair_check;
alter table public.appointments
    add constraint appointments_anticipation_metadata_pair_check
    check ((anticipated_from_date is null) = (anticipated_from_time is null));

create or replace function public.admin_anticipate_appointment(
    p_appointment_id uuid,
    p_expected_client_id uuid,
    p_expected_status text,
    p_expected_date date,
    p_expected_time time without time zone,
    p_completed_date date
)
returns setof public.appointments
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
declare
    v_current public.appointments%rowtype;
    v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
    if auth.uid() is null or not public.is_mirian_admin() then
        raise exception 'Acesso administrativo obrigatório.' using errcode = '42501';
    end if;
    if p_appointment_id is null or p_expected_client_id is null
       or p_expected_status is null or p_expected_date is null
       or p_expected_time is null or p_completed_date is null then
        raise exception 'Selecione a cliente, a data do atendimento e o agendamento futuro.' using errcode = '22023';
    end if;
    if p_completed_date >= v_today then
        raise exception 'O registro sem horário só pode ser feito em uma data que já passou.' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended('appointment-date:' || p_expected_date::text, 0));
    select * into v_current
      from public.appointments
     where id = p_appointment_id
     for update;
    if not found then
        raise exception 'Agendamento futuro não encontrado.' using errcode = 'P0002';
    end if;
    if v_current.client_id is distinct from p_expected_client_id
       or v_current.status is distinct from p_expected_status
       or v_current.appointment_date is distinct from p_expected_date
       or v_current.start_time is distinct from p_expected_time then
        raise exception 'O agendamento mudou. Atualize a lista e tente novamente.' using errcode = '40001';
    end if;
    if v_current.status not in ('pending', 'confirmed')
       or (v_current.appointment_date::timestamp + v_current.start_time)
            <= (now() at time zone 'America/Sao_Paulo') then
        raise exception 'Somente um agendamento ativo futuro pode ser antecipado.' using errcode = '22023';
    end if;

    perform set_config('app.appointment_repair_reason', 'appointment_anticipated', true);
    return query
    update public.appointments a
       set anticipated_from_date = v_current.appointment_date,
           anticipated_from_time = v_current.start_time,
           completion_recorded_without_time = true,
           appointment_date = p_completed_date,
           start_time = time '12:00',
           status = 'completed',
           confirmation_sent_at = null,
           reminder_24h_sent_at = null,
           reminder_2h_sent_at = null,
           satisfaction_sent_at = null,
           cancellation_requested_at = null,
           cancellation_confirmed_at = null,
           cancellation_reason = null
     where a.id = v_current.id
    returning a.*;
end;
$function$;

revoke all on function public.admin_anticipate_appointment(uuid, uuid, text, date, time without time zone, date)
    from public, anon, authenticated;
grant execute on function public.admin_anticipate_appointment(uuid, uuid, text, date, time without time zone, date)
    to authenticated;

create or replace function public.get_my_client_appointments_v3()
returns table (
  id uuid, client_id uuid, service_name text, appointment_date date,
  start_time time, duration_minutes integer, price_cents integer,
  status text, created_at timestamptz, confirmation_sent_at timestamptz,
  completion_recorded_without_time boolean
)
language sql stable security definer
set search_path = public, auth, pg_temp
as $$
  select a.id, a.client_id, a.service_name, a.appointment_date,
    a.start_time, a.duration_minutes, a.price_cents, a.status,
    a.created_at, a.confirmation_sent_at, a.completion_recorded_without_time
  from public.appointments a
  join public.client_profiles cp on cp.id = a.client_id
  where cp.user_id = auth.uid()
  order by a.appointment_date desc, a.start_time desc, a.id desc;
$$;
revoke all on function public.get_my_client_appointments_v3() from public, anon;
grant execute on function public.get_my_client_appointments_v3() to authenticated;