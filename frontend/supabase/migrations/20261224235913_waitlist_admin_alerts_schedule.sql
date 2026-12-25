-- Aplicar somente depois de publicar a Edge Function admin-web-push com o evento waitlist_match.
-- Desliga o aviso automático às clientes e liga o aviso à Mirian, a cada 5 minutos.
select cron.unschedule(jobid) from cron.job where jobname = 'waitlist-opportunity-push';
select cron.schedule('waitlist-admin-alerts', '*/5 * * * *', 'select public.notify_admin_waitlist_matches()');
