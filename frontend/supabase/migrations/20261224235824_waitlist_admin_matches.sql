-- Lista de espera: volta a registrar vagas liberadas e passa a avisar somente a Mirian.
-- Ordem de publicação: 1) esta migration; 2) Edge Function admin-web-push; 3) 20261224235913.

-- 1) current_setting(..., true) devolve NULL fora de uma troca, então "not v_swap" também era NULL
--    e nenhuma vaga liberada era registrada. O restante da função é o mesmo da migration de 23/09.
create or replace function public.capture_waitlist_released_slot()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_released boolean := false;
  v_duration integer;
  v_service_id bigint;
  v_service_name text;
  v_swap boolean := coalesce(current_setting('app.admin_swap_appointments', true) = 'on', false);
begin
  if tg_op = 'UPDATE' then
    v_released := coalesce(old.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show') and (coalesce(new.status, '') in ('cancelled','canceled','cancelado','no_show','no-show') or old.appointment_date is distinct from new.appointment_date or old.start_time is distinct from new.start_time);
    if v_released and not v_swap then
      v_duration := coalesce(old.duration_minutes, 0); v_service_name := old.service_name;
      select s.id into v_service_id from public.services s where s.name = v_service_name order by s.is_active desc, s.id limit 1;
      if v_service_id is not null and public.waitlist_released_slot_is_eligible(old.appointment_date, old.start_time, v_duration, old.id) then
        insert into public.waitlist_opportunities(source_appointment_id, release_event_version, service_id, service_name_snapshot, appointment_date, start_time, duration_minutes, status, expires_at)
        values(old.id, new.waitlist_release_version, v_service_id, v_service_name, old.appointment_date, old.start_time, v_duration, 'open', (old.appointment_date::timestamp + old.start_time) at time zone 'America/Sao_Paulo') on conflict(source_appointment_id, release_event_version) do nothing;
      end if;
    end if;
    if coalesce(new.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show') then
      update public.waitlist_opportunities o set status = 'cancelled', updated_at = now() where o.status = 'open' and o.appointment_date = new.appointment_date and o.start_time < new.start_time + make_interval(mins => greatest(coalesce(new.duration_minutes, 0), 1)) and o.start_time + make_interval(mins => greatest(o.duration_minutes, 1)) > new.start_time;
    end if;
  elsif tg_op = 'INSERT' and coalesce(new.status, '') not in ('cancelled','canceled','cancelado','no_show','no-show') then
    update public.waitlist_opportunities o set status = 'cancelled', updated_at = now() where o.status = 'open' and o.appointment_date = new.appointment_date and o.start_time < new.start_time + make_interval(mins => greatest(coalesce(new.duration_minutes, 0), 1)) and o.start_time + make_interval(mins => greatest(o.duration_minutes, 1)) > new.start_time;
  end if;
  return new;
end;
$$;
revoke all on function public.capture_waitlist_released_slot() from public, anon, authenticated;

-- 2) Aviso para a Mirian: novo tipo de evento no push que ela já recebe.
alter table public.appointment_push_events add column if not exists detail text;
alter table public.appointment_push_events drop constraint if exists appointment_push_events_event_type_check;
alter table public.appointment_push_events add constraint appointment_push_events_event_type_check
  check (event_type in ('created', 'rescheduled', 'cancelled', 'client_registered', 'waitlist_match'));

-- Horários já avisados, para não repetir o mesmo aviso a cada rodada.
create table if not exists public.waitlist_admin_alerts (
  request_id uuid not null references public.waiting_list_requests(id) on delete cascade,
  slot_date date not null,
  slot_time time not null,
  created_at timestamptz not null default now(),
  primary key (request_id, slot_date, slot_time)
);
alter table public.waitlist_admin_alerts enable row level security;
revoke all on public.waitlist_admin_alerts from public, anon, authenticated;

-- 3) Cruza pedidos vigentes com a agenda real, inclusive vagas que já estavam livres.
--    Usa a mesma regra de horários livres da cliente. Esmaltação só entra em horário âncora.
create or replace function public.waitlist_slot_matches()
returns table(request_id uuid, client_id uuid, service_name text, slot_date date, slot_time time)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
  select r.id, r.client_id, s.name, d.dia, f.start_time
    from public.waiting_list_requests r
    join public.services s on s.id = r.service_id and s.is_active
    cross join lateral (select r.week_start + n as dia from generate_series(0, r.week_end - r.week_start) n) d
    cross join lateral public.list_client_available_starts(d.dia, s.name, s.duration_minutes, null) f
   where r.status = 'active'
     and r.week_end >= (now() at time zone 'America/Sao_Paulo')::date
     and (
       lower(btrim(s.name)) not like 'esmalta%'
       or (extract(hour from f.start_time) * 60 + extract(minute from f.start_time))::integer
            = any (public.client_booking_base_start_minutes(d.dia))
       or exists (select 1 from public.schedule_time_overrides o
                   where o.override_date = d.dia and o.start_time = f.start_time and o.is_available)
     )
$$;
revoke all on function public.waitlist_slot_matches() from public, anon, authenticated;

create or replace function public.admin_list_waitlist_matches()
returns table(request_id uuid, slot_date date, slot_time time)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
begin
  if not public.is_admin() then
    raise exception 'Acesso restrito ao Admin.' using errcode = '42501';
  end if;
  return query select m.request_id, m.slot_date, m.slot_time
                 from public.waitlist_slot_matches() m
                order by m.slot_date, m.slot_time;
end;
$$;
revoke all on function public.admin_list_waitlist_matches() from public, anon;
grant execute on function public.admin_list_waitlist_matches() to authenticated;

-- 4) Rotina: encerra pedidos vencidos e avisa a Mirian só do que é novo, um aviso por pedido.
create or replace function public.notify_admin_waitlist_matches()
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_admin uuid;
  v_sent integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('waitlist-admin-alerts', 0));

  update public.waiting_list_requests r
     set status = 'expired', updated_at = now()
   where r.status = 'active' and r.week_end < (now() at time zone 'America/Sao_Paulo')::date;

  select c.admin_user_id into v_admin from public.push_admin_config c where c.singleton;
  if v_admin is null then return 0; end if;

  -- Horário que foi ocupado sai do controle: se voltar a ficar livre, ela é avisada de novo.
  delete from public.waitlist_admin_alerts a
   where not exists (select 1 from public.waitlist_slot_matches() m
                      where m.request_id = a.request_id and m.slot_date = a.slot_date and m.slot_time = a.slot_time);

  with novos as (
    insert into public.waitlist_admin_alerts(request_id, slot_date, slot_time)
    select m.request_id, m.slot_date, m.slot_time from public.waitlist_slot_matches() m
    on conflict do nothing
    returning request_id, slot_date, slot_time
  ), numerados as (
    select n.*, row_number() over (partition by n.request_id order by n.slot_date, n.slot_time) as ordem,
           count(*) over (partition by n.request_id) as total
      from novos n
  ), resumo as (
    select n.request_id, max(n.total) as total,
           string_agg(to_char(n.slot_date, 'DD/MM') || ' às ' || to_char(n.slot_time, 'HH24:MI'), ', '
                      order by n.slot_date, n.slot_time) filter (where n.ordem <= 4) as horarios
      from numerados n group by n.request_id
  )
  insert into public.appointment_push_events(appointment_id, event_type, actor_user_id, client_name, service_name, detail)
  select r.id, 'waitlist_match', v_admin, c.full_name, s.name,
         q.horarios || case when q.total > 4 then ' e mais ' || (q.total - 4) else '' end
    from resumo q
    join public.waiting_list_requests r on r.id = q.request_id
    join public.client_profiles c on c.id = r.client_id
    join public.services s on s.id = r.service_id
  on conflict do nothing;
  get diagnostics v_sent = row_count;
  return v_sent;
end;
$$;
revoke all on function public.notify_admin_waitlist_matches() from public, anon, authenticated;
