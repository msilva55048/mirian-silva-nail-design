-- Aviso do site que coleta a autorização da cliente para mensagens no WhatsApp.
-- Cada cliente só consegue ler e gravar o próprio cadastro (auth.uid()).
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
          and not cp.whatsapp_opt_in
          and cp.whatsapp_opt_out_at is null
    );
$$;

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
        whatsapp_opt_in_version = 2,
        whatsapp_opt_out_at = null
    where user_id = auth.uid();
    return found;
end;
$$;

revoke all on function public.should_ask_whatsapp_opt_in() from public, anon;
revoke all on function public.accept_whatsapp_reminders() from public, anon;
grant execute on function public.should_ask_whatsapp_opt_in() to authenticated;
grant execute on function public.accept_whatsapp_reminders() to authenticated;
