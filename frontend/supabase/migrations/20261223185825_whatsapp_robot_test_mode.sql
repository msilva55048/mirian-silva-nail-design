-- Robô de confirmação pelo WhatsApp, modo de teste. Tabelas próprias, sem acesso pelo site
-- e sem ligação com os agendamentos reais.
create table public.whatsapp_robot_settings (
    singleton boolean primary key default true check (singleton),
    mode text not null default 'off' check (mode in ('off', 'test')),
    app_id text not null default '',
    phone_number_id text not null default '',
    waba_id text not null default '',
    test_phone text not null default '',
    owner_phone text not null default '',
    verify_token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    trigger_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
create table public.whatsapp_robot_test_bookings (
    id uuid primary key default gen_random_uuid(),
    client_name text not null,
    service_name text not null,
    duration_minutes integer not null,
    appointment_date date not null,
    start_time time not null,
    status text not null default 'open' check (status in ('open', 'cancelled')),
    outcome text check (outcome in ('confirmed', 'changed', 'cancelled')),
    created_at timestamptz not null default now()
);
create table public.whatsapp_robot_messages (
    id bigint generated always as identity primary key,
    direction text not null check (direction in ('in', 'out')),
    wamid text unique,
    phone text not null,
    kind text not null,
    status text not null,
    error text,
    created_at timestamptz not null default now()
);
alter table public.whatsapp_robot_settings enable row level security;
alter table public.whatsapp_robot_test_bookings enable row level security;
alter table public.whatsapp_robot_messages enable row level security;
revoke all on public.whatsapp_robot_settings, public.whatsapp_robot_test_bookings, public.whatsapp_robot_messages from public, anon, authenticated;
grant all on public.whatsapp_robot_settings, public.whatsapp_robot_test_bookings, public.whatsapp_robot_messages to service_role;
insert into public.whatsapp_robot_settings default values;

-- Próximos horários livres pelas mesmas regras do site: até 3 por dia e 10 no total. Só lê a agenda.
create function public.whatsapp_robot_free_slots(p_service_name text, p_duration integer)
returns table (slot_date date, slot_time time)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select d.dia, s.horario
      from (select (timezone('America/Sao_Paulo', now()))::date + n as dia from generate_series(1, 45) as n) d
      cross join lateral (
          select horario from public.list_client_available_starts(d.dia, p_service_name, p_duration, null) as horario
          order by horario limit 3
      ) s
     order by d.dia, s.horario
     limit 10
$$;
revoke all on function public.whatsapp_robot_free_slots(text, integer) from public, anon, authenticated;
grant execute on function public.whatsapp_robot_free_slots(text, integer) to service_role;
