-- A partir de 2027, terça às 12:00 não é oferecida à cliente (nenhum serviço).
-- A agenda administrativa preserva seu bypass existente.
begin;

create or replace function public.is_closed_tuesday_noon(p_date date, p_start_time time)
returns boolean language sql immutable set search_path = pg_catalog as $$
    select coalesce(p_date >= date '2027-01-01' and extract(isodow from p_date) = 2
        and p_start_time = time '12:00', false)
$$;
revoke all on function public.is_closed_tuesday_noon(date, time) from public, anon, authenticated;

create or replace function public.client_booking_start_allowed(
    p_date date,
    p_start_time time without time zone,
    p_service_name text,
    p_service_duration integer,
    p_excluded_appointment_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
    if p_start_time = time '12:30' or public.is_closed_tuesday_noon(p_date, p_start_time) then
        return false;
    end if;

    return public.client_booking_start_allowed_before_lunch_reservation(
        p_date, p_start_time, p_service_name, p_service_duration,
        p_excluded_appointment_id
    );
end;
$function$;

create or replace function public.reject_public_lunch_start()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $function$
begin
    if auth.uid() is not null and public.is_admin() then
        return new;
    end if;

    if new.start_time = time '12:30' then
        raise exception 'O horario das 12:30 e reservado para o almoco.'
            using errcode = 'P0001';
    end if;

    if public.is_closed_tuesday_noon(new.appointment_date, new.start_time) then
        raise exception 'O horário das 12:00 não é agendado nas terças.'
            using errcode = 'P0001';
    end if;

    return new;
end;
$function$;
revoke all on function public.reject_public_lunch_start() from public, anon, authenticated;
drop trigger if exists appointments_reject_public_lunch_start on public.appointments;
create trigger appointments_reject_public_lunch_start
before insert or update of appointment_date, start_time on public.appointments
for each row execute function public.reject_public_lunch_start();

create or replace function public.waitlist_released_slot_is_eligible(
    p_appointment_date date,
    p_start_time time without time zone,
    p_duration_minutes integer,
    p_excluded_appointment_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
    if p_start_time = time '12:30' or public.is_closed_tuesday_noon(p_appointment_date, p_start_time) then
        return false;
    end if;

    return public.waitlist_released_slot_is_eligible_before_lunch_reservation(
        p_appointment_date, p_start_time, p_duration_minutes,
        p_excluded_appointment_id
    );
end;
$function$;

commit;
