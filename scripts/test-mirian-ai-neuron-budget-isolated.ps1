param(
  [string]$DockerContext = 'desktop-linux',
  [string]$ProjectId = 'mirian-ai-local-homolog'
)
$ErrorActionPreference = 'Stop'
if ($ProjectId -cnotin @('mirian-ai-local-homolog', 'mirian-ai-functional-homologation')) { throw 'Refusing budget test outside an explicitly isolated homologation project.' }
$dbName = "supabase_db_$ProjectId"
$inspectJson = (& docker --context $DockerContext inspect $dbName 2>$null)
if ($LASTEXITCODE -ne 0) { throw 'Refusing budget test unless the database container is the isolated homologation project.' }
$label = (($inspectJson -join "`n") | ConvertFrom-Json)[0].Config.Labels.'com.docker.compose.project'
if ($label -cne $projectId) { throw 'Refusing budget test unless the database container is the isolated homologation project.' }
$userId = [guid]::NewGuid().ToString()
$cmdDaily = [guid]::NewGuid().ToString()
$cmdRequest = [guid]::NewGuid().ToString()
$cmdReset = [guid]::NewGuid().ToString()
$email = ([guid]::NewGuid().ToString('N')) + '@homolog.invalid'
$sql = @'
BEGIN;
INSERT INTO auth.users(id,aud,role,email) VALUES ('{USER_ID}','authenticated','authenticated','{EMAIL}');
INSERT INTO public.admin_users(user_id) VALUES ('{USER_ID}');
INSERT INTO public.mirian_ai_neuron_daily_usage(usage_date,reserved_neurons,actual_neurons,request_count)
VALUES ((now() AT TIME ZONE 'UTC')::date,6998,0,0)
ON CONFLICT (usage_date) DO UPDATE SET reserved_neurons=6998,actual_neurons=0,request_count=0,updated_at=now();
SET LOCAL ROLE service_role;
DO $$ DECLARE r jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','{USER_ID}',true);
 PERFORM set_config('request.jwt.claims','{"sub":"{USER_ID}","role":"service_role"}',true);
 r:=public.start_mirian_ai_command('{CMD_DAILY}');
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'daily test command did not start'; END IF;
 r:=public.reserve_mirian_ai_execution_internal('{CMD_DAILY}',2,'llm',false);
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE OR (r->>'daily_remaining')::integer<>0 THEN RAISE EXCEPTION '7k internal budget boundary did not allow exact remaining amount'; END IF;
 r:=public.reserve_mirian_ai_execution_internal('{CMD_DAILY}',1,'embedding',false);
 IF coalesce((r->>'allowed')::boolean,true) IS NOT FALSE OR r->>'reason'<>'daily_neuron_budget_exhausted' THEN RAISE EXCEPTION '7k internal budget did not block overflow'; END IF;
 PERFORM public.finish_mirian_ai_command('{CMD_DAILY}','completed');
END $$;
RESET ROLE;
DO $$ DECLARE n integer; BEGIN SELECT reserved_neurons INTO n FROM public.mirian_ai_neuron_daily_usage WHERE usage_date=(now() AT TIME ZONE 'UTC')::date; IF n<>7000 THEN RAISE EXCEPTION 'daily reservation total %, expected 7000',n; END IF; END $$;
UPDATE public.mirian_ai_neuron_daily_usage SET reserved_neurons=0,actual_neurons=0,request_count=0 WHERE usage_date=(now() AT TIME ZONE 'UTC')::date;
SET LOCAL ROLE service_role;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.start_mirian_ai_command('{CMD_REQUEST}');
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'per-command test command did not start'; END IF;
 r:=public.reserve_mirian_ai_execution_internal('{CMD_REQUEST}',250,'llm',false);
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE OR (r->>'command_remaining')::integer<>0 THEN RAISE EXCEPTION '250 command budget boundary failed'; END IF;
 r:=public.reserve_mirian_ai_execution_internal('{CMD_REQUEST}',1,'tool',false);
 IF coalesce((r->>'allowed')::boolean,true) IS NOT FALSE OR r->>'reason'<>'command_neuron_budget_exhausted' THEN RAISE EXCEPTION 'command over-budget reservation was not blocked'; END IF;
 PERFORM public.finish_mirian_ai_command('{CMD_REQUEST}','completed');
END $$;
RESET ROLE;
UPDATE public.mirian_ai_neuron_daily_usage SET reserved_neurons=0,actual_neurons=0,request_count=0 WHERE usage_date=(now() AT TIME ZONE 'UTC')::date;
INSERT INTO public.mirian_ai_neuron_daily_usage(usage_date,reserved_neurons,actual_neurons,request_count)
VALUES ((now() AT TIME ZONE 'UTC')::date-1,7000,0,1)
ON CONFLICT (usage_date) DO UPDATE SET reserved_neurons=7000,actual_neurons=0,request_count=1,updated_at=now();
SET LOCAL ROLE service_role;
DO $$ DECLARE r jsonb; BEGIN
 r:=public.start_mirian_ai_command('{CMD_RESET}');
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'UTC reset command did not start'; END IF;
 r:=public.reserve_mirian_ai_execution_internal('{CMD_RESET}',1,'embedding',false);
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE OR (r->>'daily_remaining')::integer<>6999 THEN RAISE EXCEPTION 'previous UTC day usage incorrectly blocked or contaminated current day'; END IF;
 PERFORM public.finish_mirian_ai_command('{CMD_RESET}','completed');
END $$;
RESET ROLE;
SELECT 'internal-7000-command-250-utc-reset-assertions=passed';
ROLLBACK;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM auth.users WHERE id='{USER_ID}') OR EXISTS(SELECT 1 FROM public.mirian_ai_command_runs WHERE command_id IN ('{CMD_DAILY}','{CMD_REQUEST}','{CMD_RESET}')) THEN RAISE EXCEPTION 'synthetic budget fixtures remain after rollback'; END IF;
END $$;
SELECT 'transaction-rolled-back-budget-fixtures-absent';
'@
$sql=$sql.Replace('{USER_ID}',$userId).Replace('{EMAIL}',$email).Replace('{CMD_DAILY}',$cmdDaily).Replace('{CMD_REQUEST}',$cmdRequest).Replace('{CMD_RESET}',$cmdReset)
$output=$sql | & docker --context $DockerContext exec -i $dbName psql -U postgres -d postgres -v ON_ERROR_STOP=1 -X -A -t
if($LASTEXITCODE -ne 0){throw 'Isolated neuron-budget regression failed; the open transaction was rolled back when the connection closed.'}
$output
