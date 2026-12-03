-- 12:30 e reservado para o almoco e nao pode ser oferecido ao publico.
-- A agenda administrativa preserva seu bypass existente.
begin;

-- Mantem a validacao de disponibilidade existente e a envolve com a regra
-- imutavel do horario reservado, sem duplicar a logica de agenda.
alter function public.client_booking_start_allowed(
    date, time without time zone, text, integer, uuid
) rename to client_booking_start_allowed_before_lunch_reservation;

revoke all on function public.client_booking_start_allowed_before_lunch_reservation(
    date, time without time zone, text, integer, uuid
) from public, anon, authenticated;

create function public.client_booking_start_allowed(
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
    if p_start_time = time '12:30' then
        return false;
    end if;

    return public.client_booking_start_allowed_before_lunch_reservation(
        p_date, p_start_time, p_service_name, p_service_duration,
        p_excluded_appointment_id
    );
end;
$function$;
revoke all on function public.client_booking_start_allowed(
    date, time without time zone, text, integer, uuid
) from public, anon;
grant execute on function public.client_booking_start_allowed(
    date, time without time zone, text, integer, uuid
) to authenticated, service_role;

-- Camada de defesa para inserts/updates diretos. Administradores continuam
-- podendo criar manualmente um agendamento nesse horario, como antes.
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

    return new;
end;
$function$;
revoke all on function public.reject_public_lunch_start() from public, anon, authenticated;
drop trigger if exists appointments_reject_public_lunch_start on public.appointments;
create trigger appointments_reject_public_lunch_start
before insert or update of appointment_date, start_time on public.appointments
for each row execute function public.reject_public_lunch_start();

-- Evita criar futuras oportunidades automaticas as 12:30 e invalida ofertas
-- abertas anteriormente, sem alterar agendamentos nem pedidos de espera.
alter function public.waitlist_released_slot_is_eligible(
    date, time without time zone, integer, uuid
) rename to waitlist_released_slot_is_eligible_before_lunch_reservation;

revoke all on function public.waitlist_released_slot_is_eligible_before_lunch_reservation(
    date, time without time zone, integer, uuid
) from public, anon, authenticated;

create function public.waitlist_released_slot_is_eligible(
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
    if p_start_time = time '12:30' then
        return false;
    end if;

    return public.waitlist_released_slot_is_eligible_before_lunch_reservation(
        p_appointment_date, p_start_time, p_duration_minutes,
        p_excluded_appointment_id
    );
end;
$function$;
revoke all on function public.waitlist_released_slot_is_eligible(
    date, time without time zone, integer, uuid
) from public, anon, authenticated;
grant execute on function public.waitlist_released_slot_is_eligible(
    date, time without time zone, integer, uuid
) to service_role;

create or replace function public.close_public_lunch_opportunity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
begin
    if new.start_time = time '12:30' then
        new.status := 'cancelled';
        new.updated_at := now();
    end if;
    return new;
end;
$function$;
revoke all on function public.close_public_lunch_opportunity() from public, anon, authenticated;
drop trigger if exists waitlist_opportunities_close_public_lunch on public.waitlist_opportunities;
create trigger waitlist_opportunities_close_public_lunch
before insert or update of start_time, status on public.waitlist_opportunities
for each row execute function public.close_public_lunch_opportunity();

update public.waitlist_opportunities
set status = 'cancelled', updated_at = now()
where status = 'open'
  and start_time = time '12:30';

commit;
