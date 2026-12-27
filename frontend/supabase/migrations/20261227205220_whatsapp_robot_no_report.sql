-- O relatório da agenda deixou de ser usado.
select cron.unschedule(jobid) from cron.job where jobname = 'whatsapp-robot-report';
drop function public.whatsapp_robot_report(date);
