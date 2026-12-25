-- Dois avisos diários só para a Mirian: clientes há 30 dias sem agendar e horários livres.
-- Nada é enviado às clientes: a mensagem continua saindo do WhatsApp da própria Mirian.
alter table public.appointment_push_events drop constraint if exists appointment_push_events_event_type_check;
alter table public.appointment_push_events add constraint appointment_push_events_event_type_check
  check (event_type in ('created', 'rescheduled', 'cancelled', 'client_registered', 'waitlist_match', 'inactive_clients', 'free_slots'));

-- 1) Clientes sem agendar: aviso aos 30 dias do último atendimento e outro 7 dias depois do primeiro.
create table if not exists public.inactive_client_alerts (
  client_id uuid not null references public.client_profiles(id) on delete cascade,
  last_visit date not null,
  first_on date not null,
  second_on date,
  primary key (client_id, last_visit)
);
alter table public.inactive_client_alerts enable row level security;
revoke all on public.inactive_client_alerts from public, anon, authenticated;

create or replace function public.inactive_clients(p_today date)
returns table(client_id uuid, full_name text, last_visit date, days integer)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
  select c.id, c.full_name, v.last_visit, p_today - v.last_visit
    from public.client_profiles c
    join (select a.client_id, max(a.appointment_date) as last_visit
            from public.appointments a where a.status = 'completed' group by a.client_id) v on v.client_id = c.id
   where c.admin_hidden_at is null
     and p_today - v.last_visit >= 30
     and not exists (select 1 from public.appointments f
                      where f.client_id = c.id and f.appointment_date >= p_today and f.status in ('pending', 'confirmed'))
$$;
revoke all on function public.inactive_clients(date) from public, anon, authenticated;

create or replace function public.notify_admin_inactive_clients(p_today date default (now() at time zone 'America/Sao_Paulo')::date)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_admin uuid;
  v_total integer;
  v_detail text;
begin
  perform pg_advisory_xact_lock(hashtextextended('inactive-client-alerts', 0));
  select c.admin_user_id into v_admin from public.push_admin_config c where c.singleton;
  if v_admin is null then return 0; end if;

  with atuais as (
    select * from public.inactive_clients(p_today)
  ), segundo as (
    update public.inactive_client_alerts a set second_on = p_today
      from atuais t
     where a.client_id = t.client_id and a.last_visit = t.last_visit
       and a.second_on is null and p_today - a.first_on >= 7
    returning a.client_id
  ), primeiro as (
    insert into public.inactive_client_alerts(client_id, last_visit, first_on)
    select t.client_id, t.last_visit, p_today from atuais t
    on conflict do nothing
    returning client_id
  ), avisar as (
    select t.full_name, t.days, row_number() over (order by t.days, t.full_name) as ordem
      from atuais t
     where t.client_id in (select s.client_id from segundo s union all select p.client_id from primeiro p)
  )
  select count(*), string_agg(btrim(full_name) || ' (' || days || ' dias)', ', ' order by ordem) filter (where ordem <= 3)
    into v_total, v_detail from avisar;

  if v_total = 0 then return 0; end if;
  insert into public.appointment_push_events(appointment_id, event_type, actor_user_id, client_name, service_name, detail)
  values (gen_random_uuid(), 'inactive_clients', v_admin, '', '',
          v_detail || case when v_total > 3 then ' e mais ' || (v_total - 3) else '' end);
  return v_total;
end;
$$;
revoke all on function public.notify_admin_inactive_clients(date) from public, anon, authenticated;

-- 2) Horários livres de hoje até sábado. Só âncoras: horário de encaixe (30 min) não entra.
create or replace function public.free_anchor_slots(p_from date, p_to date)
returns table(slot_date date, slot_time time)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
  select d.dia::date, f.start_time
    from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as d(dia)
    cross join lateral (select s.name, s.duration_minutes from public.services s
                         where s.is_active and lower(btrim(s.name)) like 'esmalta%'
                         order by s.duration_minutes desc, s.id limit 1) s
    cross join lateral public.list_client_available_starts(d.dia::date, s.name, s.duration_minutes, null) f
   where (extract(hour from f.start_time) * 60 + extract(minute from f.start_time))::integer
           = any (public.client_booking_base_start_minutes(d.dia::date))
      or exists (select 1 from public.schedule_time_overrides o
                  where o.override_date = d.dia::date and o.start_time = f.start_time and o.is_available)
   order by 1, 2
$$;
revoke all on function public.free_anchor_slots(date, date) from public, anon, authenticated;

create or replace function public.admin_list_free_slots()
returns table(slot_date date, slot_time time)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.is_admin() then
    raise exception 'Acesso restrito ao Admin.' using errcode = '42501';
  end if;
  return query select f.slot_date, f.slot_time
                 from public.free_anchor_slots(v_today, v_today + 6 - extract(dow from v_today)::integer) f;
end;
$$;
revoke all on function public.admin_list_free_slots() from public, anon;
grant execute on function public.admin_list_free_slots() to authenticated;

create or replace function public.notify_admin_free_slots()
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_admin uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_total integer;
  v_hoje text;
  v_semana text;
begin
  select c.admin_user_id into v_admin from public.push_admin_config c where c.singleton;
  if v_admin is null then return 0; end if;

  with livres as (
    select * from public.free_anchor_slots(v_today, v_today + 6 - extract(dow from v_today)::integer)
  ), dias as (
    select l.slot_date, string_agg(to_char(l.slot_time, 'HH24:MI'), ', ' order by l.slot_time) as horas from livres l group by l.slot_date
  )
  select (select count(*) from livres),
         (select d.horas from dias d where d.slot_date = v_today),
         (select string_agg((array['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow from d.slot_date)::integer + 1] || ' ' || d.horas, '; ' order by d.slot_date)
            from dias d where d.slot_date > v_today)
    into v_total, v_hoje, v_semana;

  if v_total = 0 then return 0; end if;
  insert into public.appointment_push_events(appointment_id, event_type, actor_user_id, client_name, service_name, detail)
  values (gen_random_uuid(), 'free_slots', v_admin, '', '',
          'Hoje: ' || coalesce(v_hoje, 'nenhum') || coalesce('. Resto da semana: ' || v_semana, ''));
  return v_total;
end;
$$;
revoke all on function public.notify_admin_free_slots() from public, anon, authenticated;
