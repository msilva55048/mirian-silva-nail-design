-- Cópia diária e privada dos dados do negócio (o plano gratuito não faz backup automático).
-- Guarda 14 dias, mais a cópia do dia 1 de cada mês por 6 meses. Nenhum acesso pelo site.
create schema if not exists backup_diario;
revoke all on schema backup_diario from public, anon, authenticated;

create table backup_diario.copias (
    id bigint generated always as identity primary key,
    dia date not null,
    tabela text not null,
    linhas integer not null,
    dados jsonb not null,
    criada_em timestamptz not null default now(),
    unique (dia, tabela)
);
alter table backup_diario.copias enable row level security;
revoke all on all tables in schema backup_diario from public, anon, authenticated;

create function backup_diario.fazer_copia() returns integer
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
    v_dia date := (now() at time zone 'America/Sao_Paulo')::date;
    v_tabela text;
    v_total integer := 0;
begin
    foreach v_tabela in array array[
        'appointments','client_profiles','client_anamnesis','nail_records','nail_record_photos',
        'schedule_blocks','schedule_time_overrides','services','business_hours','business_closures',
        'booking_holidays','booking_holiday_block_exceptions','waiting_list_requests',
        'client_referrals','referral_rewards','loyalty_cards','appointment_message_dispatches','admin_users'
    ] loop
        execute format(
            'insert into backup_diario.copias (dia, tabela, linhas, dados)
             select $1, %L, count(*), coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t
             on conflict (dia, tabela) do nothing', v_tabela, v_tabela) using v_dia;
        v_total := v_total + 1;
    end loop;
    delete from backup_diario.copias
     where dia < v_dia - 14
       and (extract(day from dia) <> 1 or dia < v_dia - 190);
    return v_total;
end;
$$;
revoke all on function backup_diario.fazer_copia() from public, anon, authenticated;

select backup_diario.fazer_copia();
-- 04:20 em São Paulo.
select cron.schedule('backup-diario', '20 7 * * *', 'select backup_diario.fazer_copia();');
