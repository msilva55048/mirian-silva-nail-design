-- O robô passa a verificar até perto das 22h de Brasília (antes: até 20h50).
select cron.alter_job(jobid, schedule := '*/10 0,11-23 * * *') from cron.job where jobname = 'whatsapp-robot-daily';
