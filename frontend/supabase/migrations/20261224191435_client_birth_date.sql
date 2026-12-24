-- A cliente preenche a própria data de nascimento uma única vez; depois só a Mirian altera.
-- A ficha de anamnese continua fechada para clientes: o acesso é só por estas duas funções.
create or replace function public.get_my_birth_date()
returns date
language sql
stable
security definer
set search_path = ''
as $$
    select a.birth_date
    from public.client_profiles cp
    join public.client_anamnesis a on a.client_id = cp.id
    where cp.user_id = auth.uid()
    limit 1;
$$;

create or replace function public.set_my_birth_date(p_birth_date date)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_client_id uuid;
begin
    if p_birth_date is null or p_birth_date < date '1900-01-01' or p_birth_date >= current_date then
        return false;
    end if;

    select id into v_client_id from public.client_profiles where user_id = auth.uid() limit 1;
    if v_client_id is null then
        return false;
    end if;

    insert into public.client_anamnesis as a (client_id, birth_date)
    values (v_client_id, p_birth_date)
    on conflict (client_id) do update
        set birth_date = excluded.birth_date, updated_at = now()
        where a.birth_date is null;
    return found;
end;
$$;

-- O texto do aviso passou a citar a mensagem de aniversário: nova versão do aceite.
create or replace function public.accept_whatsapp_reminders()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.client_profiles
    set whatsapp_opt_in = true,
        whatsapp_opt_in_at = now(),
        whatsapp_opt_in_source = 'site_prompt',
        whatsapp_opt_in_version = 3,
        whatsapp_opt_out_at = null
    where user_id = auth.uid();
    return found;
end;
$$;

revoke all on function public.get_my_birth_date() from public, anon;
revoke all on function public.set_my_birth_date(date) from public, anon;
grant execute on function public.get_my_birth_date() to authenticated;
grant execute on function public.set_my_birth_date(date) to authenticated;
