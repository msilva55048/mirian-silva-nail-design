-- Orientação automática ("fale com a Mirian" / "abra o site"): no máximo uma vez por hora
-- para cada telefone. O registro é atômico, então mensagens simultâneas não duplicam.
create table public.whatsapp_robot_guides (
    phone_key text primary key,
    sent_at timestamptz not null default now()
);
alter table public.whatsapp_robot_guides enable row level security;
revoke all on public.whatsapp_robot_guides from public, anon, authenticated;
grant all on public.whatsapp_robot_guides to service_role;

create function public.whatsapp_robot_claim_guide(p_phone text) returns boolean
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
    insert into public.whatsapp_robot_guides as g (phone_key)
    values (coalesce(public.whatsapp_robot_phone_key(p_phone), p_phone))
    on conflict (phone_key) do update set sent_at = now() where g.sent_at <= now() - interval '1 hour';
    return found;
end
$$;
revoke all on function public.whatsapp_robot_claim_guide(text) from public, anon, authenticated;
grant execute on function public.whatsapp_robot_claim_guide(text) to service_role;
