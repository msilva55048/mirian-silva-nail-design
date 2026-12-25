-- Aplicar depois da Edge Function admin-web-push. Horários em UTC: 11h = 8h e 12h = 9h em São Paulo.
select cron.schedule('admin-free-slots', '0 11 * * *', 'select public.notify_admin_free_slots()');
select cron.schedule('admin-inactive-clients', '0 12 * * *', 'select public.notify_admin_inactive_clients()');
