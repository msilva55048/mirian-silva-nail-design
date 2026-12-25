-- O aceite só vale para quem já tem a data de nascimento salva.
create or replace function public.accept_whatsapp_reminders()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.client_profiles cp
    set whatsapp_opt_in = true,
        whatsapp_opt_in_at = now(),
        whatsapp_opt_in_source = 'site_prompt',
        whatsapp_opt_in_version = 3,
        whatsapp_opt_out_at = null
    where cp.user_id = auth.uid()
      and exists (select 1 from public.client_anamnesis a where a.client_id = cp.id and a.birth_date is not null);
    return found;
end;
$$;
