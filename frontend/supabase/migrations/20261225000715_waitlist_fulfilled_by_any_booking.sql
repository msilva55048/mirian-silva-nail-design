-- Marcou o mesmo serviço na semana pedida, por qualquer caminho: o pedido sai da lista de espera.
-- Só reage a horário novo, reativado ou movido; confirmar ou concluir um horário antigo não mexe na lista.
create or replace function public.fulfill_waitlist_request_on_booking()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_inactive constant text[] := array['cancelled','canceled','cancelado','no_show','no-show'];
begin
  if new.client_id is null or coalesce(new.status, '') = any (v_inactive) then return new; end if;
  if tg_op = 'UPDATE'
     and coalesce(old.status, '') <> all (v_inactive)
     and (old.client_id, old.service_name, old.appointment_date, old.start_time)
         is not distinct from (new.client_id, new.service_name, new.appointment_date, new.start_time) then
    return new;
  end if;
  update public.waiting_list_requests r
     set status = 'fulfilled', updated_at = now()
    from public.services s
   where r.status = 'active'
     and r.client_id = new.client_id
     and s.id = r.service_id
     and btrim(s.name) = btrim(new.service_name)
     and new.appointment_date between r.week_start and r.week_end;
  return new;
end;
$$;
revoke all on function public.fulfill_waitlist_request_on_booking() from public, anon, authenticated;

drop trigger if exists appointments_fulfill_waitlist_request on public.appointments;
create trigger appointments_fulfill_waitlist_request
after insert or update of status, client_id, service_name, appointment_date, start_time on public.appointments
for each row execute function public.fulfill_waitlist_request_on_booking();
