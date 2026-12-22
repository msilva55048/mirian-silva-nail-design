param(
  [string]$DockerContext = 'desktop-linux',
  [string]$ProjectId = 'mirian-ai-local-homolog',
  [switch]$AssumeApplied
)
$ErrorActionPreference = 'Stop'
if ($ProjectId -cnotin @('mirian-ai-local-homolog', 'mirian-ai-functional-homologation')) { throw 'Refusing to run outside an explicitly isolated homologation project.' }
$dbName = "supabase_db_$ProjectId"
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$migrationPath = Join-Path $repo 'frontend\supabase\migrations\20261210190000_mirian_ai_knowledge_privilege_hardening.sql'
$privateTablesMigrationPath = Join-Path $repo 'frontend\supabase\migrations\20261212120000_mirian_ai_private_table_privilege_hardening.sql'
$serviceBudgetMigrationPath = Join-Path $repo 'frontend\supabase\migrations\20261212130000_mirian_ai_service_only_budget_rpc.sql'
$lifecycleMigrationPath = Join-Path $repo 'frontend\supabase\migrations\20261222160000_mirian_ai_pending_action_lifecycle.sql'
$adminOnlyMigrationPath = Join-Path $repo 'frontend\supabase\migrations\20261222170000_mirian_ai_admin_only.sql'
$inspectJson = (& docker --context $DockerContext inspect $dbName 2>$null)
if ($LASTEXITCODE -ne 0) { throw 'Refusing to run unless the database container is the isolated homologation project.' }
$label = (($inspectJson -join "`n") | ConvertFrom-Json)[0].Config.Labels.'com.docker.compose.project'
if ($label -cne $projectId) { throw 'Refusing to run unless the database container is the isolated homologation project.' }
if (-not $AssumeApplied -and (-not (Test-Path -LiteralPath $migrationPath -PathType Leaf) -or -not (Test-Path -LiteralPath $privateTablesMigrationPath -PathType Leaf) -or -not (Test-Path -LiteralPath $serviceBudgetMigrationPath -PathType Leaf) -or -not (Test-Path -LiteralPath $lifecycleMigrationPath -PathType Leaf) -or -not (Test-Path -LiteralPath $adminOnlyMigrationPath -PathType Leaf))) { throw 'Versioned privilege-hardening migration is missing.' }
$migration = if ($AssumeApplied) { '' } else { (Get-Content -LiteralPath $migrationPath -Raw) + "`n" + (Get-Content -LiteralPath $privateTablesMigrationPath -Raw) + "`n" + (Get-Content -LiteralPath $serviceBudgetMigrationPath -Raw) + "`n" + (((Get-Content -LiteralPath $lifecycleMigrationPath -Raw) + "`n" + (Get-Content -LiteralPath $adminOnlyMigrationPath -Raw)) -replace '(?im)^\s*(begin|commit)\s*;', '') }
if ($migration -match '(?im)^\s*(begin|commit)\s*;') { throw 'Migration must remain composable inside this rollback-only regression transaction.' }
$clientId = [guid]::NewGuid().ToString()
$adminId = [guid]::NewGuid().ToString()
$runId = [guid]::NewGuid().ToString('N')
$sql = @'
BEGIN;
{MIGRATION}
DO $$ BEGIN
 IF has_table_privilege('anon','public.mirian_ai_knowledge_chunks','SELECT') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','INSERT') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','UPDATE') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','DELETE') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','TRUNCATE') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','REFERENCES') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','TRIGGER') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','MAINTAIN') THEN RAISE EXCEPTION 'anon table privilege remains'; END IF;
 IF NOT (has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','SELECT') AND has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','INSERT') AND has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','UPDATE') AND has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','DELETE')) THEN RAISE EXCEPTION 'authenticated row-level CRUD missing'; END IF;
 IF has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','TRUNCATE') OR has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','REFERENCES') OR has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','TRIGGER') OR has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','MAINTAIN') THEN RAISE EXCEPTION 'authenticated bypass privilege remains'; END IF;
END $$;
DO $$ DECLARE t text; p text; BEGIN
 FOREACH t IN ARRAY ARRAY['public.mirian_ai_pending_actions','public.mirian_ai_operation_logs'] LOOP
  FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
   IF has_table_privilege('anon',t,p) THEN RAISE EXCEPTION 'anon %.% remains',t,p; END IF;
   IF p NOT IN ('SELECT','INSERT') AND has_table_privilege('authenticated',t,p) THEN RAISE EXCEPTION 'authenticated bypass privilege %.% remains',t,p; END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated',t,'SELECT') THEN RAISE EXCEPTION 'authenticated read missing on %',t; END IF;
 END LOOP;
 IF NOT has_table_privilege('authenticated','public.mirian_ai_operation_logs','INSERT') THEN RAISE EXCEPTION 'authenticated INSERT missing on operation logs'; END IF;
 IF has_table_privilege('authenticated','public.mirian_ai_pending_actions','INSERT') THEN RAISE EXCEPTION 'authenticated direct INSERT remains on pending actions'; END IF;
END $$;
DO $$ DECLARE p text; BEGIN
 FOREACH p IN ARRAY ARRAY['USAGE','SELECT','UPDATE'] LOOP
  IF has_sequence_privilege('anon','public.mirian_ai_operation_logs_id_seq',p) THEN RAISE EXCEPTION 'anon sequence privilege % remains',p; END IF;
  IF p<>'USAGE' AND has_sequence_privilege('authenticated','public.mirian_ai_operation_logs_id_seq',p) THEN RAISE EXCEPTION 'authenticated sequence control % remains',p; END IF;
 END LOOP;
 IF NOT has_sequence_privilege('authenticated','public.mirian_ai_operation_logs_id_seq','USAGE') THEN RAISE EXCEPTION 'authenticated sequence USAGE missing'; END IF;
END $$;
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.reserve_mirian_ai_execution(uuid,integer,text,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.settle_mirian_ai_execution(uuid,integer)','EXECUTE') OR has_function_privilege('authenticated','public.release_mirian_ai_execution(uuid)','EXECUTE') THEN RAISE EXCEPTION 'authenticated direct budget RPC remains'; END IF;
 IF NOT (has_function_privilege('service_role','public.reserve_mirian_ai_execution_internal(uuid,integer,text,boolean)','EXECUTE') AND has_function_privilege('service_role','public.settle_mirian_ai_execution_internal(uuid,integer)','EXECUTE') AND has_function_privilege('service_role','public.release_mirian_ai_execution_internal(uuid)','EXECUTE')) THEN RAISE EXCEPTION 'service-role budget RPC grant missing'; END IF;
 IF has_function_privilege('authenticated','public.reserve_mirian_ai_execution_internal(uuid,integer,text,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.settle_mirian_ai_execution_internal(uuid,integer)','EXECUTE') OR has_function_privilege('authenticated','public.release_mirian_ai_execution_internal(uuid)','EXECUTE') THEN RAISE EXCEPTION 'authenticated internal budget RPC remains'; END IF;
END $$;
INSERT INTO auth.users(id,aud,role,email) VALUES ('{CLIENT_ID}','authenticated','authenticated','rls-client-{RUN_ID}@homolog.invalid'), ('{ADMIN_ID}','authenticated','authenticated','rls-admin-{RUN_ID}@homolog.invalid');
INSERT INTO public.mirian_ai_command_runs(command_id,owner_user_id,is_admin)
VALUES ('{RUN_ID_UUID}'::uuid,'{CLIENT_ID}',false);
INSERT INTO public.admin_users(user_id) VALUES ('{ADMIN_ID}');
INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding)
VALUES ('audit-rls-{RUN_ID}-public',0,'public','synthetic public','synthetic public','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector),
 ('audit-rls-{RUN_ID}-client',0,'client','synthetic client','synthetic client','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector),
 ('audit-rls-{RUN_ID}-admin',0,'admin','synthetic admin','synthetic admin','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector);
INSERT INTO public.mirian_ai_pending_actions(id,owner_user_id,payload) VALUES
 ('{RUN_ID_UUID}'::uuid,'{CLIENT_ID}','{}'::jsonb),
 (md5('{RUN_ID}-admin')::uuid,'{ADMIN_ID}','{}'::jsonb);
INSERT INTO public.mirian_ai_operation_logs(request_id,actor_user_id,event_type,outcome) VALUES
 ('{RUN_ID_UUID}'::uuid,'{CLIENT_ID}','chat','proposed'),
 (md5('{RUN_ID}-admin')::uuid,'{ADMIN_ID}','chat','proposed');
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM 1 FROM public.mirian_ai_knowledge_chunks LIMIT 1; RAISE EXCEPTION 'anon SELECT unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding) VALUES ('audit-rls-{RUN_ID}-anon-write',0,'public','denied','synthetic','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector); RAISE EXCEPTION 'anon INSERT unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE 'TRUNCATE public.mirian_ai_knowledge_chunks'; RAISE EXCEPTION 'anon TRUNCATE unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub','{CLIENT_ID}',true);
 PERFORM set_config('request.jwt.claims','{"sub":"{CLIENT_ID}","role":"authenticated"}',true);
 BEGIN PERFORM public.reserve_mirian_ai_execution('{RUN_ID_UUID}'::uuid,1,'llm',false); RAISE EXCEPTION 'authenticated direct reserve unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.settle_mirian_ai_execution('{RUN_ID_UUID}'::uuid,1); RAISE EXCEPTION 'authenticated direct settle unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.release_mirian_ai_execution('{RUN_ID_UUID}'::uuid); RAISE EXCEPTION 'authenticated direct release unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ DECLARE r jsonb; reservation uuid; BEGIN
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 r:=public.reserve_mirian_ai_execution_internal('{RUN_ID_UUID}'::uuid,1,'llm',false);
 IF coalesce((r->>'allowed')::boolean,false) IS NOT TRUE THEN RAISE EXCEPTION 'service internal reserve failed'; END IF;
 reservation:=(r->>'reservation_id')::uuid;
 IF public.settle_mirian_ai_execution_internal(reservation,1) IS NOT TRUE THEN RAISE EXCEPTION 'service internal settlement failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM set_config('request.jwt.claim.sub','{CLIENT_ID}',true); PERFORM set_config('request.jwt.claims','{"sub":"{CLIENT_ID}","role":"authenticated"}',true); END $$;
DO $$ DECLARE n integer; changed integer; BEGIN
 SELECT count(*) INTO n FROM public.mirian_ai_knowledge_chunks WHERE source_key LIKE 'audit-rls-{RUN_ID}-%'; IF n<>0 THEN RAISE EXCEPTION 'ordinary authenticated audience rows %, expected 0',n; END IF;
 BEGIN INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding) VALUES ('audit-rls-{RUN_ID}-denied',0,'public','denied','synthetic','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector); RAISE EXCEPTION 'ordinary authenticated INSERT unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.mirian_ai_knowledge_chunks SET title='unauthorized update' WHERE source_key='audit-rls-{RUN_ID}-public'; GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>0 THEN RAISE EXCEPTION 'ordinary authenticated UPDATE changed % rows',changed; END IF;
 DELETE FROM public.mirian_ai_knowledge_chunks WHERE source_key='audit-rls-{RUN_ID}-public'; GET DIAGNOSTICS changed=ROW_COUNT; IF changed<>0 THEN RAISE EXCEPTION 'ordinary authenticated DELETE changed % rows',changed; END IF;
 BEGIN EXECUTE 'TRUNCATE public.mirian_ai_knowledge_chunks'; RAISE EXCEPTION 'ordinary authenticated TRUNCATE unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT count(*) INTO n FROM public.mirian_ai_pending_actions WHERE id IN ('{RUN_ID_UUID}'::uuid,md5('{RUN_ID}-admin')::uuid); IF n<>1 THEN RAISE EXCEPTION 'pending-action owner isolation returned % rows',n; END IF;
 SELECT count(*) INTO n FROM public.mirian_ai_operation_logs WHERE request_id IN ('{RUN_ID_UUID}'::uuid,md5('{RUN_ID}-admin')::uuid); IF n<>1 THEN RAISE EXCEPTION 'operation-log actor isolation returned % rows',n; END IF;
 BEGIN INSERT INTO public.mirian_ai_pending_actions(owner_user_id,payload) VALUES ('{CLIENT_ID}','{"synthetic":true}'::jsonb); RAISE EXCEPTION 'ordinary direct pending action insert unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.mirian_ai_operation_logs(request_id,actor_user_id,event_type,outcome) VALUES (gen_random_uuid(),'{CLIENT_ID}','chat','proposed'); RAISE EXCEPTION 'ordinary operation log insert unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.start_mirian_ai_command(gen_random_uuid()); RAISE EXCEPTION 'ordinary command start unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.create_mirian_ai_pending_action('{"name":"create_appointment","args":{}}'::jsonb,repeat('a',64)); RAISE EXCEPTION 'ordinary proposal unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.claim_mirian_ai_pending_action('{RUN_ID_UUID}'::uuid); RAISE EXCEPTION 'ordinary claim unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.mirian_ai_pending_actions(owner_user_id,payload) VALUES ('{ADMIN_ID}','{}'::jsonb); RAISE EXCEPTION 'cross-owner pending action insert unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.mirian_ai_operation_logs(request_id,actor_user_id,event_type,outcome) VALUES (gen_random_uuid(),'{ADMIN_ID}','chat','proposed'); RAISE EXCEPTION 'cross-actor operation log insert unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.mirian_ai_pending_actions; RAISE EXCEPTION 'direct pending action DELETE unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.mirian_ai_operation_logs; RAISE EXCEPTION 'authenticated operation-log DELETE unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM set_config('request.jwt.claim.sub','{ADMIN_ID}',true); PERFORM set_config('request.jwt.claims','{"sub":"{ADMIN_ID}","role":"authenticated"}',true); END $$;
DO $$ DECLARE n integer; BEGIN
 SELECT count(*) INTO n FROM public.mirian_ai_knowledge_chunks WHERE source_key LIKE 'audit-rls-{RUN_ID}-%'; IF n<>3 THEN RAISE EXCEPTION 'admin audience rows %, expected 3',n; END IF;
 INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding) VALUES ('audit-rls-{RUN_ID}-admin-write',0,'admin','admin write','synthetic','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector);
 UPDATE public.mirian_ai_knowledge_chunks SET title='admin updated' WHERE source_key='audit-rls-{RUN_ID}-admin-write';
 DELETE FROM public.mirian_ai_knowledge_chunks WHERE source_key='audit-rls-{RUN_ID}-admin-write';
 INSERT INTO public.mirian_ai_operation_logs(request_id,actor_user_id,event_type,outcome) VALUES (gen_random_uuid(),'{ADMIN_ID}','chat','proposed');
 IF coalesce((public.create_mirian_ai_pending_action('{"name":"create_schedule_block","args":{}}'::jsonb,repeat('b',64))->>'id'),'')='' THEN RAISE EXCEPTION 'admin proposal failed'; END IF;
 BEGIN EXECUTE 'TRUNCATE public.mirian_ai_knowledge_chunks'; RAISE EXCEPTION 'admin TRUNCATE unexpectedly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'anon-denied; knowledge-admin-only; pending-actions-owner-scoped; operation-logs-actor-scoped; private-ledger-grants-minimized; budget-rpc-service-only';
ROLLBACK;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('{CLIENT_ID}','{ADMIN_ID}')) OR EXISTS (SELECT 1 FROM public.mirian_ai_knowledge_chunks WHERE source_key LIKE 'audit-rls-{RUN_ID}-%') OR EXISTS (SELECT 1 FROM public.mirian_ai_pending_actions WHERE owner_user_id IN ('{CLIENT_ID}','{ADMIN_ID}')) OR EXISTS (SELECT 1 FROM public.mirian_ai_operation_logs WHERE actor_user_id IN ('{CLIENT_ID}','{ADMIN_ID}')) THEN RAISE EXCEPTION 'Rollback failed to clean synthetic fixtures.'; END IF; END $$;
SELECT 'transaction-rolled-back-fixtures-absent';
'@
$runIdUuid = [guid]::NewGuid().ToString()
$sql = $sql.Replace('{MIGRATION}', $migration).Replace('{CLIENT_ID}', $clientId).Replace('{ADMIN_ID}', $adminId).Replace('{RUN_ID}', $runId).Replace('{RUN_ID_UUID}', $runIdUuid)
$output = $sql | & docker --context $DockerContext exec -i $dbName psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -X -A -t
if ($LASTEXITCODE -ne 0) { throw 'Isolated RLS/grant regression failed; transaction connection closed and rolled back.' }
$output
