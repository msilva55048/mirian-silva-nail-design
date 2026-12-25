-- Teste do robô com agendamentos reais, somente da cliente cadastrada com o telefone de teste.
drop function public.whatsapp_robot_free_slots(text, integer);
drop table public.whatsapp_robot_test_bookings;

create table public.whatsapp_robot_outcomes (
    appointment_id uuid primary key references public.appointments(id) on delete cascade,
    outcome text not null check (outcome in ('confirmed', 'changed', 'cancelled')),
    updated_at timestamptz not null default now()
);
alter table public.whatsapp_robot_outcomes enable row level security;
revoke all on public.whatsapp_robot_outcomes from public, anon, authenticated;
grant all on public.whatsapp_robot_outcomes to service_role;

-- O WhatsApp pode informar o celular sem o nono dígito: compara DDD e os oito finais.
create function public.whatsapp_robot_phone_key(p_phone text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
    select substr(d, 1, 2) || right(d, 8)
      from (select regexp_replace(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') as d) n
     where length(d) in (10, 11)
$$;

-- Agendamentos futuros em aberto que o robô pode tocar. A trava do telefone fica aqui, no banco.
create function public.whatsapp_robot_bookings()
returns table (id uuid, user_id uuid, client_name text, service_name text, duration_minutes integer, appointment_date date, start_time time)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select a.id, cp.user_id, a.client_name, a.service_name, a.duration_minutes, a.appointment_date, a.start_time
      from public.whatsapp_robot_settings s
      join public.client_profiles cp on public.whatsapp_robot_phone_key(cp.phone) = public.whatsapp_robot_phone_key(s.test_phone)
      join public.appointments a on a.client_id = cp.id
     where s.mode = 'test' and cp.user_id is not null and a.status in ('pending', 'confirmed')
       and (a.appointment_date + a.start_time) > timezone('America/Sao_Paulo', now())
     order by a.appointment_date, a.start_time
$$;

-- Horários livres pelas regras do site. No teste, só a partir da data já marcada, longe da agenda próxima.
create function public.whatsapp_robot_free_slots(p_appointment_id uuid)
returns table (slot_date date, slot_time time)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select d.dia, s.start_time
      from public.whatsapp_robot_bookings() b
      cross join lateral (select b.appointment_date + n as dia from generate_series(0, 30) as n) d
      cross join lateral (
          select f.start_time from public.list_client_available_starts(d.dia, b.service_name, b.duration_minutes, b.id) f
           where (d.dia, f.start_time) is distinct from (b.appointment_date, b.start_time)
           order by f.start_time limit 3
      ) s
     where b.id = p_appointment_id
     order by d.dia, s.start_time
     limit 10
$$;

-- Aplica a resposta em nome da própria cliente, pelas mesmas funções do site.
create function public.whatsapp_robot_apply(p_appointment_id uuid, p_action text, p_date date default null, p_time time default null)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
    v_user uuid;
begin
    select b.user_id into v_user from public.whatsapp_robot_bookings() b where b.id = p_appointment_id;
    if v_user is null then return false; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true),
            set_config('request.jwt.claim.sub', v_user::text, true),
            set_config('request.jwt.claim.role', 'authenticated', true),
            -- É só um teste: o horário liberado não pode chamar clientes da lista de espera.
            set_config('app.admin_swap_appointments', 'on', true);

    if p_action = 'confirmed' then
        update public.appointments set confirmation_sent_at = now() where id = p_appointment_id;
    elsif p_action = 'cancelled' then
        perform public.cancel_my_appointment(p_appointment_id);
    elsif p_action = 'changed' then
        begin
            perform public.reschedule_my_appointment(p_appointment_id, p_date, p_time);
        exception when raise_exception or invalid_parameter_value then
            return false; -- o horário deixou de estar livre
        end;
    else
        raise exception 'Ação inválida.';
    end if;

    insert into public.whatsapp_robot_outcomes (appointment_id, outcome) values (p_appointment_id, p_action)
    on conflict (appointment_id) do update set outcome = excluded.outcome, updated_at = now();
    return true;
end
$$;

revoke all on function public.whatsapp_robot_phone_key(text), public.whatsapp_robot_bookings(), public.whatsapp_robot_free_slots(uuid), public.whatsapp_robot_apply(uuid, text, date, time) from public, anon, authenticated;
grant execute on function public.whatsapp_robot_phone_key(text), public.whatsapp_robot_bookings(), public.whatsapp_robot_free_slots(uuid), public.whatsapp_robot_apply(uuid, text, date, time) to service_role;
