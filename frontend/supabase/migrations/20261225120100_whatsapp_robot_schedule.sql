-- Envio a cada 10 minutos das 8h às 20h50 e relatório ao meio-dia (horários de São Paulo).
-- Com o robô desligado ou em teste, nada é chamado.
select cron.schedule('whatsapp-robot-daily', '*/10 11-23 * * *', $job$
    select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/whatsapp-robot',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-robot-secret', s.trigger_secret),
        body := '{"action":"daily"}'::jsonb, timeout_milliseconds := 30000)
    from public.whatsapp_robot_settings s where s.mode = 'on';
$job$);
select cron.schedule('whatsapp-robot-report', '0 15 * * *', $job$
    select net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/whatsapp-robot',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-robot-secret', s.trigger_secret),
        body := '{"action":"report"}'::jsonb, timeout_milliseconds := 30000)
    from public.whatsapp_robot_settings s where s.mode = 'on';
$job$);
