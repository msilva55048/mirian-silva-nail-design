-- Lista de espera por semana + horários: o dia não importa, o horário sim.
-- Pedido sem horário informado (antigo ou criado pela Mirian IA) não gera aviso até alguém informar.
alter table public.waiting_list_requests add column if not exists preferred_times time[];
alter table public.waiting_list_requests drop constraint if exists waiting_list_requests_preferred_times_check;
alter table public.waiting_list_requests add constraint waiting_list_requests_preferred_times_check
  check (preferred_times is null or (cardinality(preferred_times) between 1 and 24 and array_position(preferred_times, null) is null));

-- O parâmetro novo é opcional: abas abertas com a versão anterior e a Mirian IA continuam funcionando.
drop function if exists public.create_my_waitlist_request(bigint, date);
create function public.create_my_waitlist_request(p_service_id bigint, p_selected_date date, p_preferred_times time[] default null)
returns public.waiting_list_requests
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user_id uuid := auth.uid();
  v_client_id uuid;
  v_service public.services%rowtype;
  v_week_start date;
  v_request public.waiting_list_requests;
begin
  if v_user_id is null then raise exception 'Sessão inválida.' using errcode = '42501'; end if;
  select cp.id into v_client_id from public.client_profiles cp where cp.user_id = v_user_id limit 1;
  if v_client_id is null then raise exception 'Perfil de cliente não encontrado.' using errcode = '42501'; end if;
  if p_selected_date is null or public.waitlist_date_is_closed(p_selected_date) then raise exception 'Esta data está fechada para a lista de espera.' using errcode = '22023'; end if;
  select s.* into v_service from public.services s where s.id = p_service_id and s.is_active = true;
  if not found then raise exception 'Serviço inválido ou indisponível.' using errcode = '22023'; end if;
  if p_selected_date < (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A data selecionada já passou.' using errcode = '22023'; end if;
  v_week_start := public.waitlist_week_start(p_selected_date);
  insert into public.waiting_list_requests (client_id, service_id, service_name_snapshot, selected_date, week_start, week_end, source, status, expires_at, preferred_times)
  values (v_client_id, v_service.id, v_service.name, p_selected_date, v_week_start, v_week_start + 6, 'client', 'active', (v_week_start + 7)::timestamp at time zone 'America/Sao_Paulo', p_preferred_times)
  returning * into v_request;
  return v_request;
exception
  when unique_violation then raise exception 'Já existe uma solicitação ativa para este serviço e semana.' using errcode = '23505';
  when check_violation then raise exception 'Escolha pelo menos um horário.' using errcode = '22023';
end;
$$;
revoke all on function public.create_my_waitlist_request(bigint, date, time[]) from public, anon;
grant execute on function public.create_my_waitlist_request(bigint, date, time[]) to authenticated, service_role;

drop function if exists public.admin_create_waitlist_request(uuid, bigint, date);
create function public.admin_create_waitlist_request(p_client_id uuid, p_service_id bigint, p_selected_date date, p_preferred_times time[] default null)
returns public.waiting_list_requests
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_service public.services%rowtype;
  v_week_start date;
  v_request public.waiting_list_requests;
begin
  if not public.is_admin() then raise exception 'Acesso restrito ao Admin.' using errcode = '42501'; end if;
  if p_selected_date is null or public.waitlist_date_is_closed(p_selected_date) then raise exception 'Esta data está fechada para a lista de espera.' using errcode = '22023'; end if;
  if not exists (select 1 from public.client_profiles where id = p_client_id) then raise exception 'Cliente não encontrada.' using errcode = '22023'; end if;
  select s.* into v_service from public.services s where s.id = p_service_id and s.is_active = true;
  if not found then raise exception 'Serviço inválido ou indisponível.' using errcode = '22023'; end if;
  if p_selected_date < (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A data selecionada já passou.' using errcode = '22023'; end if;
  v_week_start := public.waitlist_week_start(p_selected_date);
  insert into public.waiting_list_requests (client_id, service_id, service_name_snapshot, selected_date, week_start, week_end, source, status, expires_at, preferred_times)
  values (p_client_id, v_service.id, v_service.name, p_selected_date, v_week_start, v_week_start + 6, 'admin', 'active', (v_week_start + 7)::timestamp at time zone 'America/Sao_Paulo', p_preferred_times)
  returning * into v_request;
  return v_request;
exception
  when unique_violation then raise exception 'Já existe uma solicitação ativa para este serviço e semana.' using errcode = '23505';
  when check_violation then raise exception 'Escolha pelo menos um horário.' using errcode = '22023';
end;
$$;
revoke all on function public.admin_create_waitlist_request(uuid, bigint, date, time[]) from public, anon;
grant execute on function public.admin_create_waitlist_request(uuid, bigint, date, time[]) to authenticated, service_role;

-- A Mirian informa ou corrige os horários de um pedido que já está na lista.
create or replace function public.admin_set_waitlist_times(p_request_id uuid, p_preferred_times time[])
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if not public.is_admin() then raise exception 'Acesso restrito ao Admin.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_preferred_times), 0) = 0 then raise exception 'Escolha pelo menos um horário.' using errcode = '22023'; end if;
  update public.waiting_list_requests set preferred_times = p_preferred_times, updated_at = now()
   where id = p_request_id and status = 'active';
  if not found then raise exception 'Solicitação ativa não encontrada.' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.admin_set_waitlist_times(uuid, time[]) from public, anon;
grant execute on function public.admin_set_waitlist_times(uuid, time[]) to authenticated;

-- Só casa a vaga cujo horário a cliente escolheu, em qualquer dia da semana pedida.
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
     and f.start_time = any (r.preferred_times)
     and (
       lower(btrim(s.name)) not like 'esmalta%'
       or (extract(hour from f.start_time) * 60 + extract(minute from f.start_time))::integer
            = any (public.client_booking_base_start_minutes(d.dia))
       or exists (select 1 from public.schedule_time_overrides o
                   where o.override_date = d.dia and o.start_time = f.start_time and o.is_available)
     )
$$;
revoke all on function public.waitlist_slot_matches() from public, anon, authenticated;
