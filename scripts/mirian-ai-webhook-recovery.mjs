import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";

export const ISOLATED_PROJECT = "mirian-ai-local-homolog";
export const ISOLATED_DB_CONTAINER = "supabase_db_mirian-ai-local-homolog";
export const DOCKER_CONTEXT = "desktop-linux";

function run(command, args, label) {
  const result = spawnSync(command, args, {encoding:"utf8",timeout:15_000,maxBuffer:1024*1024});
  if (result.error || result.status !== 0) throw new Error(`${label} failed safely; details withheld.`);
  return result.stdout.trim();
}

export function assertWebhookReady({triggerCount,enabledCount,pgNetCount}) {
  assert.equal(Number(triggerCount),1,"Fail closed: expected exactly the known local admin-web-push trigger; inspect the isolated stack before a fixture run.");
  assert.equal(Number(enabledCount),1,"Fail closed: the isolated admin-web-push trigger is disabled. Restore only after verifying the isolated database with scripts/mirian-ai-webhook-recovery.mjs --restore.");
  assert.equal(Number(pgNetCount),0,"Fail closed: pg_net could dispatch the isolated trigger; fixture execution is not safe.");
}

export function inspectContainer() {
  const parsed=JSON.parse(run("docker",["--context",DOCKER_CONTEXT,"inspect",ISOLATED_DB_CONTAINER],"Isolated database identity check"));
  assert.equal(parsed[0]?.Config?.Labels?.["com.docker.compose.project"],ISOLATED_PROJECT,"Refuse webhook recovery outside the named isolated project.");
  assert.equal(parsed[0]?.State?.Status,"running","Refuse webhook recovery unless the isolated database is running.");
  return parsed[0];
}

export function readWebhookState() {
  inspectContainer();
  const sql=`select json_build_object(
    'database',current_database(),
    'trigger_count',(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname='appointment_push_events' and t.tgname='admin-web-push' and t.tgfoid='supabase_functions.http_request()'::regprocedure),
    'enabled_count',(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname='appointment_push_events' and t.tgname='admin-web-push' and t.tgfoid='supabase_functions.http_request()'::regprocedure and t.tgenabled='O'),
    'pg_net_count',(select count(*) from pg_extension where extname='pg_net'))::text;`;
  const row=JSON.parse(run("docker",["--context",DOCKER_CONTEXT,"exec",ISOLATED_DB_CONTAINER,"psql","-U","postgres","-d","postgres","-XAt","-v","ON_ERROR_STOP=1","-c",sql],"Isolated trigger state read"));
  return {database:row.database,triggerCount:Number(row.trigger_count),enabledCount:Number(row.enabled_count),pgNetCount:Number(row.pg_net_count)};
}

export function restoreWebhookTrigger() {
  const before=readWebhookState();
  assert.equal(before.database,"postgres","Refuse webhook recovery against an unexpected database.");
  assert.equal(Number(before.triggerCount),1,"Refuse webhook recovery unless the exact known trigger exists once.");
  assert.equal(Number(before.pgNetCount),0,"Refuse webhook recovery while pg_net is installed in the isolated database.");
  if (Number(before.enabledCount)===0) {
    run("docker",["--context",DOCKER_CONTEXT,"exec",ISOLATED_DB_CONTAINER,"psql","-U","postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1","-c","ALTER TABLE public.appointment_push_events ENABLE TRIGGER \"admin-web-push\";"],"Isolated webhook trigger restore");
  }
  const after=readWebhookState();
  assertWebhookReady(after);
  return {beforeEnabled:Number(before.enabledCount)===1,afterEnabled:Number(after.enabledCount)===1,project:ISOLATED_PROJECT,database:after.database,pgNetInstalled:Number(after.pgNetCount)>0};
}

if (import.meta.main) {
  if (process.argv[2]!=="--restore") throw new Error("Usage: node scripts/mirian-ai-webhook-recovery.mjs --restore");
  console.log(JSON.stringify({result:"restored-and-verified",...restoreWebhookTrigger()}));
}
