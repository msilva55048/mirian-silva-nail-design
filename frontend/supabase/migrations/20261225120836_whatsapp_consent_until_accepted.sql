-- O aviso aparece para quem ainda não aceitou o texto atual (versão 3, que inclui a mensagem de aniversário),
-- inclusive quem aceitou o texto antigo. Quem pediu para parar continua fora.
create or replace function public.should_ask_whatsapp_opt_in()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.client_profiles cp
        where cp.user_id = auth.uid()
          and (not cp.whatsapp_opt_in or coalesce(cp.whatsapp_opt_in_version, 0) < 3)
          and cp.whatsapp_opt_out_at is null
    );
$$;
