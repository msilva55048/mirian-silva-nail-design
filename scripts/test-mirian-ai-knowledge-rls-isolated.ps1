param([string]$DockerContext = 'desktop-linux')
$ErrorActionPreference = 'Stop'
$projectId = 'mirian-ai-local-homolog'
$dbName = 'supabase_db_mirian-ai-local-homolog'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$migrationPath = Join-Path $repo 'frontend\supabase\migrations\20261210190000_mirian_ai_knowledge_privilege_hardening.sql'

$label = (& docker --context $DockerContext inspect $dbName --format '{{index .Config.Labels "com.docker.compose.project"}}' 2>$null)
if ($LASTEXITCODE -ne 0 -or ($label -join '').Trim() -cne $projectId) { throw 'Refusing to run unless the database container is the isolated homologation project.' }
if (-not (Test-Path -LiteralPath $migrationPath -PathType Leaf)) { throw 'Versioned privilege-hardening migration is missing.' }
$migration = Get-Content -LiteralPath $migrationPath -Raw
if ($migration -match '(?im)^\s*(begin|commit)\s*;') { throw 'Migration must remain composable inside this rollback-only regression transaction.' }

$clientId = [guid]::NewGuid().ToString()
$adminId = [guid]::NewGuid().ToString()
$runId = [guid]::NewGuid().ToString('N')
$test = @'
DO $$ BEGIN
 IF has_table_privilege('anon','public.mirian_ai_knowledge_chunks','SELECT') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','INSERT') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','UPDATE') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','DELETE') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','TRUNCATE') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','REFERENCES') OR has_table_privilege('anon','public.mirian_ai_knowledge_chunks','TRIGGER') THEN RAISE EXCEPTION 'anon table privilege remains'; END IF;
 IF NOT (has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','SELECT') AND has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','INSERT') AND has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','UPDATE') AND has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','DELETE')) THEN RAISE EXCEPTION 'authenticated row-level CRUD missing'; END IF;
 IF has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','TRUNCATE') OR has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','REFERENCES') OR has_table_privilege('authenticated','public.mirian_ai_knowledge_chunks','TRIGGER') THEN RAISE EXCEPTION 'authenticated bypass privilege remains'; END IF;
END $$;
INSERT INTO auth.users(id,aud,role,email) VALUES ('{CLIENT_ID}','authenticated','authenticated','rls-client-{RUN_ID}@homolog.invalid'), ('{ADMIN_ID}','authenticated','authenticated','rls-admin-{RUN_ID}@homolog.invalid');
INSERT INTO public.admin_users(user_id) VALUES ('{ADMIN_ID}');
INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding)
VALUES ('audit-rls-{RUN_ID}-public',0,'public','synthetic public','synthetic public','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector),
 ('audit-rls-{RUN_ID}-client',0,'client','synthetic client','synthetic client','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector),
 ('audit-rls-{RUN_ID}-admin',0,'admin','synthetic admin','synthetic admin','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM set_config('request.jwt.claim.sub','{CLIENT_ID}',true); PERFORM set_config('request.jwt.claims','{"sub":"{CLIENT_ID}","role":"authenticated"}',true); END $$;
DO $$ DECLARE n integer; BEGIN
 SELECT count(*) INTO n FROM public.mirian_ai_knowledge_chunks WHERE source_key LIKE 'audit-rls-{RUN_ID}-%';
 IF n<>2 THEN RAISE EXCEPTION 'ordinary authenticated audience rows %, expected 2',n; END IF;
 BEGIN
  INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding) VALUES ('audit-rls-{RUN_ID}-denied',0,'public','denied','synthetic','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector);
  RAISE EXCEPTION 'ordinary authenticated INSERT unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM set_config('request.jwt.claim.sub','{ADMIN_ID}',true); PERFORM set_config('request.jwt.claims','{"sub":"{ADMIN_ID}","role":"authenticated"}',true); END $$;
DO $$ DECLARE n integer; BEGIN
 SELECT count(*) INTO n FROM public.mirian_ai_knowledge_chunks WHERE source_key LIKE 'audit-rls-{RUN_ID}-%';
 IF n<>3 THEN RAISE EXCEPTION 'admin audience rows %, expected 3',n; END IF;
 INSERT INTO public.mirian_ai_knowledge_chunks(source_key,chunk_index,audience,title,content,content_hash,embedding_model,embedding) VALUES ('audit-rls-{RUN_ID}-admin-write',0,'admin','admin write','synthetic','hash','test',array_fill(0::real,ARRAY[1024])::extensions.vector);
 UPDATE public.mirian_ai_knowledge_chunks SET title='admin updated' WHERE source_key='audit-rls-{RUN_ID}-admin-write';
 DELETE FROM public.mirian_ai_knowledge_chunks WHERE source_key='audit-rls-{RUN_ID}-admin-write';
END $$;
RESET ROLE;
SELECT 'audience-and-admin-write-assertions=passed';
'@
$test = $test.Replace('{CLIENT_ID}', $clientId).Replace('{ADMIN_ID}', $adminId).Replace('{RUN_ID}', $runId)
$afterRollback = @'
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('{CLIENT_ID}','{ADMIN_ID}')) OR EXISTS (SELECT 1 FROM public.mirian_ai_knowledge_chunks WHERE source_key LIKE 'audit-rls-{RUN_ID}-%') THEN RAISE EXCEPTION 'Rollback failed to clean synthetic fixtures.'; END IF;
END $$;
SELECT 'transaction-rolled-back-fixtures-absent';
'@
$afterRollback = $afterRollback.Replace('{CLIENT_ID}', $clientId).Replace('{ADMIN_ID}', $adminId).Replace('{RUN_ID}', $runId)
$sql = "BEGIN;`n$migration`n$test`nROLLBACK;`n$afterRollback`n"
$output = $sql | & docker --context $DockerContext exec -i $dbName psql -U postgres -d postgres -v ON_ERROR_STOP=1 -X -A -t
if ($LASTEXITCODE -ne 0) { throw 'Isolated RLS/grant regression failed; transaction connection closed and rolled back.' }
$output
