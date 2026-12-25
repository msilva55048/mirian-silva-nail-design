-- Administradora é quem está em admin_users. O e-mail da conta não dá mais acesso.
create or replace function public.is_mirian_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select public.is_admin();
$$;
