-- O sininho da cliente vinha sempre vazio: a regra procurava o perfil em client_profiles,
-- tabela que a cliente não pode ler. A busca do próprio perfil passa para uma função segura,
-- que devolve somente o identificador de quem está logada.
create function public.my_client_profile_id() returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
    select cp.id from public.client_profiles cp where cp.user_id = (select auth.uid()) limit 1
$$;
revoke all on function public.my_client_profile_id() from public, anon;
grant execute on function public.my_client_profile_id() to authenticated;

-- Avisos acumulados enquanto o sininho não funcionava entram como já lidos.
update public.client_notifications set read_at = now() where read_at is null;

alter policy client_notifications_select_own on public.client_notifications
    using (client_id = (select public.my_client_profile_id()));
