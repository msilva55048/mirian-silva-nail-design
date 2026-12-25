-- Alterar horário: as próximas três datas livres, com até três horários em cada uma,
-- alternando manhã, tarde (12h) e fim do dia (17h) para não oferecer só o começo do dia.
create or replace function public.whatsapp_robot_free_slots(p_appointment_id uuid)
returns table (slot_date date, slot_time time)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    with livres as (
        select d.dia, f.start_time as hora,
               case when f.start_time < time '12:00' then 1 when f.start_time < time '17:00' then 2 else 3 end as turno,
               dense_rank() over (order by d.dia) as ordem_data
          from public.whatsapp_robot_bookings() b
          cross join lateral (select b.appointment_date + n as dia from generate_series(0, 45) as n) d
          cross join lateral public.list_client_available_starts(d.dia, b.service_name, b.duration_minutes, b.id) f
         where b.id = p_appointment_id
           and (d.dia, f.start_time) is distinct from (b.appointment_date, b.start_time)
    ), por_turno as (
        select l.*, row_number() over (partition by l.dia, l.turno order by l.hora) as vez
          from livres l where l.ordem_data <= 3
    ), escolha as (
        select p.*, row_number() over (partition by p.dia order by p.vez, p.turno) as posicao from por_turno p
    )
    select e.dia, e.hora from escolha e where e.posicao <= 3 order by e.dia, e.hora
$$;
