-- Robô de WhatsApp em produção. Nada é enviado enquanto o modo não for 'on'.
-- O aceite da cliente é consultado na hora de cada envio: quem aceitar depois entra sozinha.
alter table public.whatsapp_robot_settings drop constraint whatsapp_robot_settings_mode_check;
alter table public.whatsapp_robot_settings add constraint whatsapp_robot_settings_mode_check check (mode in ('off', 'test', 'on'));

create table public.whatsapp_robot_sends (
    id bigint generated always as identity primary key,
    kind text not null check (kind in ('confirmation', 'report', 'birthday')),
    ref text not null,
    target text not null,
    wamid text,
    ok boolean,
    created_at timestamptz not null default now(),
    unique (kind, ref, target)
);
alter table public.whatsapp_robot_sends enable row level security;
revoke all on public.whatsapp_robot_sends from public, anon, authenticated;
grant all on public.whatsapp_robot_sends to service_role;

-- Agendamentos futuros em aberto que o robô pode tocar. Teste: só o telefone de teste. No ar: só quem aceitou.
drop function public.whatsapp_robot_bookings();
create function public.whatsapp_robot_bookings()
returns table (id uuid, user_id uuid, client_name text, service_name text, duration_minutes integer, appointment_date date, start_time time, phone text, confirmed boolean)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select a.id, cp.user_id, a.client_name, a.service_name, a.duration_minutes, a.appointment_date, a.start_time,
           '55' || regexp_replace(regexp_replace(cp.phone, '\D', '', 'g'), '^55(?=\d{10,11}$)', ''),
           a.confirmation_sent_at is not null
      from public.whatsapp_robot_settings s
      join public.client_profiles cp on public.whatsapp_robot_phone_key(cp.phone) is not null and (
              (s.mode = 'test' and public.whatsapp_robot_phone_key(cp.phone) = public.whatsapp_robot_phone_key(s.test_phone))
           or (s.mode = 'on' and cp.whatsapp_opt_in and cp.whatsapp_opt_out_at is null))
      join public.appointments a on a.client_id = cp.id
     where cp.user_id is not null and a.status in ('pending', 'confirmed')
       and (a.appointment_date + a.start_time) > timezone('America/Sao_Paulo', now())
     order by a.appointment_date, a.start_time
$$;

-- No ar, o horário liberado por cancelamento ou troca segue para a lista de espera; no teste, não.
create or replace function public.whatsapp_robot_apply(p_appointment_id uuid, p_action text, p_date date default null, p_time time default null)
returns boolean
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
    v_user uuid;
begin
    select b.user_id into v_user from public.whatsapp_robot_bookings() b where b.id = p_appointment_id;
    if v_user is null then return false; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true),
            set_config('request.jwt.claim.sub', v_user::text, true),
            set_config('request.jwt.claim.role', 'authenticated', true);
    if (select mode from public.whatsapp_robot_settings) = 'test' then
        perform set_config('app.admin_swap_appointments', 'on', true);
    end if;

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

-- Confirmações de amanhã que ainda não saíram.
create function public.whatsapp_robot_confirmation_queue()
returns table (id uuid, client_name text, service_name text, appointment_date date, start_time time, phone text)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select b.id, b.client_name, b.service_name, b.appointment_date, b.start_time, b.phone
      from public.whatsapp_robot_bookings() b
     where (select mode from public.whatsapp_robot_settings) = 'on'
       and b.appointment_date = timezone('America/Sao_Paulo', now())::date + 1
       and not b.confirmed
       and not exists (select 1 from public.whatsapp_robot_sends x
                        where x.kind = 'confirmation' and x.ref = b.id::text
                          and x.target = b.appointment_date::text || ' ' || b.start_time::text)
     order by b.start_time
$$;

-- Resumo das confirmações enviadas para uma data.
create function public.whatsapp_robot_report(p_date date)
returns table (name text, outcome text)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select a.client_name,
           coalesce(o.outcome, case when a.confirmation_sent_at is not null then 'confirmed' else 'waiting' end)
      from public.whatsapp_robot_sends x
      join public.appointments a on a.id::text = x.ref
      left join public.whatsapp_robot_outcomes o on o.appointment_id = a.id and o.updated_at >= x.created_at
     where x.kind = 'confirmation' and x.ok and x.target like p_date::text || ' %'
     order by x.target
$$;

-- Aniversariantes de hoje que aceitaram e ainda não receberam neste ano (29/02 sai em 28/02 nos outros anos).
create function public.whatsapp_robot_birthdays()
returns table (client_id uuid, client_name text, phone text)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    with hoje as (select timezone('America/Sao_Paulo', now())::date as dia)
    select cp.id, cp.full_name,
           '55' || regexp_replace(regexp_replace(cp.phone, '\D', '', 'g'), '^55(?=\d{10,11}$)', '')
      from hoje
      join public.client_anamnesis n on to_char(n.birth_date, 'MM-DD') = to_char(hoje.dia, 'MM-DD')
           or (to_char(n.birth_date, 'MM-DD') = '02-29' and to_char(hoje.dia, 'MM-DD') = '02-28' and to_char(hoje.dia + 1, 'MM-DD') = '03-01')
      join public.client_profiles cp on cp.id = n.client_id
     where (select mode from public.whatsapp_robot_settings) = 'on'
       and cp.whatsapp_opt_in and cp.whatsapp_opt_out_at is null
       and cp.whatsapp_opt_in_version >= 3 -- só o aceite a partir da versão 3 fala em mensagem de aniversário
       and public.whatsapp_robot_phone_key(cp.phone) is not null
       and not exists (select 1 from public.whatsapp_robot_sends x
                        where x.kind = 'birthday' and x.ref = cp.id::text and x.target = to_char(hoje.dia, 'YYYY'))
$$;

-- Painel: agendamentos cuja confirmação é do robô; para eles a Mirian não precisa enviar à mão.
-- Se o envio falhar (ou a janela do robô passar), a mensagem manual volta a aparecer.
create function public.admin_whatsapp_robot_appointments()
returns setof uuid
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare
    v_now timestamp := timezone('America/Sao_Paulo', now());
begin
    if not coalesce(public.is_admin(), false) then raise exception 'Acesso restrito.'; end if;
    if (select mode from public.whatsapp_robot_settings) is distinct from 'on' then return; end if;
    return query
        select b.id
          from public.whatsapp_robot_bookings() b
          left join lateral (
              select x.ok, x.created_at, m.status as entrega
                from public.whatsapp_robot_sends x
                left join public.whatsapp_robot_messages m on m.wamid = x.wamid and m.direction = 'out'
               where x.kind = 'confirmation' and x.ref = b.id::text
                 and x.target = b.appointment_date::text || ' ' || b.start_time::text
          ) e on true
         where case
             when e.created_at is null then
                 b.appointment_date > v_now::date + 1
                 or (b.appointment_date = v_now::date + 1 and v_now::time < time '20:50')
             else coalesce(e.entrega, '') <> 'failed'
                  and (e.ok or (e.ok is null and e.created_at > now() - interval '10 minutes'))
         end;
end
$$;

revoke all on function public.whatsapp_robot_bookings(), public.whatsapp_robot_confirmation_queue(), public.whatsapp_robot_report(date), public.whatsapp_robot_birthdays(), public.admin_whatsapp_robot_appointments() from public, anon, authenticated;
grant execute on function public.whatsapp_robot_bookings(), public.whatsapp_robot_confirmation_queue(), public.whatsapp_robot_report(date), public.whatsapp_robot_birthdays() to service_role;
grant execute on function public.admin_whatsapp_robot_appointments() to authenticated;
