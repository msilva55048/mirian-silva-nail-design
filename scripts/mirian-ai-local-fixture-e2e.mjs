import assert from "node:assert/strict";
import {createHash, randomBytes, randomUUID} from "node:crypto";
import {appendFileSync, copyFileSync, readFileSync, readdirSync, renameSync, writeFileSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {assertProviderFreeDailyLedgerUnchanged} from "./mirian-ai-ledger-date-oracle.mjs";
import {assessCtx026Evidence} from "./mirian-ai-ctx026-oracle.mjs";
import {assertInternalNeuronBudget,MIRIAN_AI_INTERNAL_NEURON_BUDGET} from "./mirian-ai-internal-neuron-budget.mjs";
import {assertWebhookReady,readWebhookState} from "./mirian-ai-webhook-recovery.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stackRoot = path.join(process.env.LOCALAPPDATA ?? "", "Temp", "mirian-ai-local-functional");
const dbContainer = "supabase_db_mirian-ai-local-homolog";
const authContainer = "supabase_auth_mirian-ai-local-homolog";
const edgeContainer = "supabase_edge_runtime_mirian-ai-local-homolog";
const projectId = "mirian-ai-local-homolog";
const dockerContext = "desktop-linux";
const providerMode = process.env.MIRIAN_AI_CAMPAIGN_PROVIDER_MODE === "true";
const evidencePath = path.join(root, ".codex-checkpoints", `mirian-ai-local-deterministic-${new Date().toISOString().replaceAll(":", "-")}.ndjson`);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {cwd: options.cwd ?? root, encoding: "utf8", timeout: options.timeout ?? 60_000,
    input: options.input, env: options.env ?? process.env, maxBuffer: 16 * 1024 * 1024});
  if (result.error || result.status !== 0) {
    const status = result.status ?? result.error?.code ?? "unknown";
    const rawSqlError = ["Atomic synthetic fixture seed","Synthetic fixture rollback"].includes(options.label)
      ? `${result.stderr ?? ""}\n${result.stdout ?? ""}`.split(/\r?\n/).find((line) => /^ERROR:\s/.test(line))
      : undefined;
    const safeSqlError = rawSqlError?.match(/^ERROR:\s+(?:Synthetic [a-z -]+ ownership mismatch|push-admin run ownership mismatch|syntax error at or near [^\s]+|relation [a-z0-9_.]+ does not exist|column [a-z0-9_.]+ does not exist|violates foreign key constraint "[a-z0-9_]+")/i)?.[0]?.slice(0, 220);
    throw new Error(`${options.label ?? "Local homologation command"} failed (${status})${safeSqlError ? `: ${safeSqlError}` : ""}; other command output withheld.`);
  }
  return result.stdout;
}

function parseEnv(text) {
  return Object.fromEntries(text.split(/\r?\n/).filter(Boolean).map((line) => {
    const index = line.indexOf("=");
    if (index < 1) return ["", ""];
    const name = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    return [name, value];
  }));
}

function collectSourceFiles(directory, prefix, rows) {
  const entries = readdirSync(directory, {withFileTypes:true})
    .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error("Worktree source identity refuses symbolic links.");
    if (entry.isDirectory()) collectSourceFiles(file, relative, rows);
    else if (entry.isFile()) rows.push(`${relative}|${createHash("sha256").update(readFileSync(file)).digest("hex")}`);
  }
}

function computeSourceDigest(functionsRoot) {
  const rows = [];
  for (const name of ["mirian-ai", "_shared"]) collectSourceFiles(path.join(functionsRoot, name), name, rows);
  for (const name of ["deno.json", "deno.lock"]) {
    rows.push(`${name}|${createHash("sha256").update(readFileSync(path.join(functionsRoot, name))).digest("hex")}`);
  }
  return createHash("sha256").update(rows.join("\n"), "utf8").digest("hex");
}

function normalizeDockerHostPath(value) {
  const match = value.match(/^\/run\/desktop\/mnt\/host\/([a-z])\/(.*)$/i);
  if (match) return `${match[1].toUpperCase()}:\\${match[2].replaceAll("/", "\\")}`;
  return path.resolve(value);
}

function query(sql) {
  return run("docker", ["--context", dockerContext, "exec", dbContainer, "psql", "-U", "postgres", "-d", "postgres", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], {label:"Isolated PostgreSQL preflight"}).trim();
}

const supabaseExe = process.env.MIRIAN_AI_SUPABASE_EXE ?? "supabase";
const localEnvironmentProvided = process.env.MIRIAN_AI_LOCAL_API_URL === "http://127.0.0.1:54321";
const status = localEnvironmentProvided ? {} : parseEnv(run(supabaseExe, ["status", "-o", "env"], {cwd:stackRoot, label:"Isolated Supabase status"}));
const apiUrl = process.env.MIRIAN_AI_LOCAL_API_URL ?? status.API_URL ?? status.SUPABASE_URL;
const dbUrl = process.env.MIRIAN_AI_LOCAL_DB_URL ?? status.DB_URL ?? status.SUPABASE_DB_URL;
const publishableKey = process.env.MIRIAN_AI_LOCAL_PUBLISHABLE_KEY ?? status.PUBLISHABLE_KEY ?? status.ANON_KEY ?? status.SUPABASE_PUBLISHABLE_KEY ?? status.SUPABASE_ANON_KEY;
const serviceKey = process.env.MIRIAN_AI_LOCAL_SERVICE_KEY ?? status.SERVICE_ROLE_KEY ?? status.SUPABASE_SERVICE_ROLE_KEY;
assert.equal(new URL(apiUrl).origin, "http://127.0.0.1:54321", "Auth fixture creation is restricted to local loopback.");
const database = new URL(dbUrl);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
assert.ok(publishableKey && serviceKey, "Local Supabase status must provide required keys without printing them.");
const suffix = randomUUID().replaceAll("-", "");
const runId = `local-${suffix}`;
const password = `${randomBytes(40).toString("base64url")}Aa1!`;
const identities = [
  {role:"admin", email:`mirian-ai-admin-${suffix}@homolog.invalid`},
  {role:"client-a", email:`mirian-ai-aurora-${suffix}@homolog.invalid`},
  {role:"client-b", email:`mirian-ai-brisa-${suffix}@homolog.invalid`},
];
const clientPhones = [0,1].map(() => `0000${String(Math.floor(Math.random()*10_000_000)).padStart(7,"0")}`);
const clientDataQualityPhone = `0000${String(Math.floor(Math.random()*10_000_000)).padStart(7,"0")}`;
const clientFixtureNames = [`Cliente Fictícia Aurora ${suffix.slice(-6)}`, `Cliente Fictícia Brisa ${suffix.slice(-6)}`];
const fixtureDedupeKey = `mirian-ai-homologation-${suffix}`;
const fixtureReferralCode = `HOM${suffix.slice(-10)}`;
const fixtureServiceName = `Serviço Fictício de Homologação ${suffix.slice(-6)}`;
const financeScenarioIds = (process.env.MIRIAN_AI_CAMPAIGN_SCENARIO_IDS ?? "").split(",");
const contextualBookingEnabled = financeScenarioIds.some((id)=>/^CTX-02[1-5]$/.test(id));
let contextualBookingSlots = {};
const contextualClientFixtures=Object.fromEntries(["CTX-021","CTX-022","CTX-023","CTX-024","CTX-025"].map((id)=>[id,{
  id:randomUUID(),
  name:`Cliente Fictícia ${id}`,
  phone:`0000${String(Math.floor(Math.random()*10_000_000)).padStart(7,"0")}`,
  email:`${id.toLowerCase()}-${suffix}@homolog.invalid`,
}]));
const contextualServiceNames=Object.fromEntries(Object.keys(contextualClientFixtures).map((id)=>[id,`Serviço Fictício de Homologação ${id}`]));
const contextualServiceIds=Object.fromEntries(Object.keys(contextualClientFixtures).map((id,index)=>[id,8_100_000+index*100_000+Math.floor(Math.random()*80_000)]));
assert.equal(new Set(Object.values(contextualServiceIds)).size,5,"Contextual synthetic service IDs must be unique.");
const contextualCorrectionFixtureEnabled = financeScenarioIds.some((id) => ["CTX-026","CTX-041","CTX-042","CTX-043","CTX-044","CTX-045"].includes(id));
const ctx026Enabled = financeScenarioIds.includes("CTX-026");
const clientDataQualityFixtureEnabled = financeScenarioIds.some((id) => ["CLIENT-031","CLIENT-032","CLIENT-033","CLIENT-034","CLIENT-035"].includes(id));
const unpaidFinanceFixtureEnabled = financeScenarioIds.some((id)=>["FIN-016","FIN-017","FIN-018","FIN-019","FIN-020"].includes(id));
const financeFixtureEnabled = unpaidFinanceFixtureEnabled ||
  (process.env.MIRIAN_AI_CAMPAIGN_PROVIDER_MODE === "true" &&
    financeScenarioIds.some((id)=>["FIN-026","FIN-027","FIN-028","FIN-029","FIN-030"].includes(id)));
const financeFixturePaidLiteral = unpaidFinanceFixtureEnabled ? "false" : "true";
const fixtureIds = {
  appointments:[randomUUID(),randomUUID()],
  financeAppointment:randomUUID(),
  contextualCorrectionAppointment:randomUUID(),
  clientDataQualityProfile:randomUUID(),
  service:9_100_000 + Math.floor(Math.random() * 899_999),
  notification:randomUUID(),
  referral:randomUUID(),
  waitingList:randomUUID(),
  waitingRequest:randomUUID(),
};
const fixtureAppointmentIds=[...fixtureIds.appointments,...(financeFixtureEnabled?[fixtureIds.financeAppointment]:[]),...(contextualCorrectionFixtureEnabled?[fixtureIds.contextualCorrectionAppointment]:[])];
const fixtureAppointmentSql=fixtureAppointmentIds.map((id)=>`'${id}'`).join(",");
const functionsRoot = path.join(root, "frontend", "supabase", "functions");
const mountedFunctionsRoot = path.join(stackRoot, "supabase", "functions");
const expectedSourceDigest = computeSourceDigest(functionsRoot);
const mountedSourceDigest = computeSourceDigest(mountedFunctionsRoot);
assert.equal(mountedSourceDigest, expectedSourceDigest, "The isolated Edge mount must match the authorized worktree before fixture writes.");

function inspectContainer(name) {
  return JSON.parse(run("docker", ["--context", dockerContext, "inspect", name], {label:`${name} isolated identity`}))[0];
}

const db = inspectContainer(dbContainer);
const authContainerInfo = inspectContainer(authContainer);
const edge = inspectContainer(edgeContainer);
for (const [name, container] of [[dbContainer, db], [authContainer, authContainerInfo], [edgeContainer, edge]]) {
  assert.equal(container.Config.Labels?.["com.docker.compose.project"], projectId, `${name} is outside the authorized isolated project.`);
}
assert.equal(db.State.Status, "running");
assert.equal(db.State.Health?.Status, "healthy");
assert.equal(authContainerInfo.State.Status, "running");
assert.equal(authContainerInfo.State.Health?.Status, "healthy");
assert.equal(edge.State.Status, "running");
const edgeMount = edge.Mounts.find((mount) => mount.Type === "bind" && mount.Destination.endsWith("/supabase/functions"));
assert.ok(edgeMount, "The Edge container must bind the isolated Supabase functions directory.");
assert.equal(path.resolve(normalizeDockerHostPath(edgeMount.Source)).toLowerCase(), path.resolve(mountedFunctionsRoot).toLowerCase());
assert.equal(edgeMount.RW, false, "The live Edge source mount must stay read-only.");
// Do not use a copied container environment marker as source proof. The live
// handler response below must report the SHA it recomputed from the embedded
// manifest, which is the runtime identity contract for this Edge Runtime.
const functionVersion = `worktree-a8fea356-${expectedSourceDigest}`;
const edgeHasProviderToken=edge.Config.Env.some((value) => value.startsWith("CLOUDFLARE_API_TOKEN=") && value.length > "CLOUDFLARE_API_TOKEN=".length);
if (providerMode) assert.equal(edgeHasProviderToken,true,"Provider batch requires configured isolated Cloudflare credentials.");
// A configured credential is not a provider call. Provider-free cases are
// proven by the isolated DB ledger before/after their requests below.

const authHealth = await fetch(`${apiUrl}/auth/v1/health`, {signal:AbortSignal.timeout(10_000)});
assert.equal(authHealth.status, 200, "Isolated Supabase Auth health check failed.");
let loadedEdge;
for (let attempt=1;attempt<=3;attempt+=1) {
  loadedEdge = await fetch(`${apiUrl}/functions/v1/mirian-ai`, {method:"GET", headers:{apikey:publishableKey}, signal:AbortSignal.timeout(10_000)});
  if (loadedEdge.status===405 || ![502,503,504].includes(loadedEdge.status) || attempt===3) break;
  await new Promise((resolve)=>setTimeout(resolve,2_000));
}
assert.equal(loadedEdge.status, 405, "Edge handler must reject GET before fixture writes.");
assert.equal(loadedEdge.headers.get("X-Mirian-AI-Source-Identity-Status"),"verified-manifest-runtime-computed",
  "Live Edge runtime must attest that it recalculated the loaded source manifest before fixture writes.");
const loadedEdgeBody = await loadedEdge.json();
assert.equal(loadedEdgeBody.mirian_ai_version, functionVersion,
  "The running function must derive its version from the source it loaded, not a stale container marker.");
assert.equal(loadedEdgeBody.mirian_ai_source_sha256, expectedSourceDigest, "Live Edge handler SHA-256 must match the worktree before fixture writes.");
const baselineAuthIds = JSON.parse(query("select coalesce(json_agg(id::text order by id::text),'[]'::json)::text from auth.users;"));

const preflight = JSON.parse(query(`select json_build_object(
  'auth_users',(select count(*) from auth.users),
  'homolog_users',(select count(*) from auth.users where email like '%@homolog.invalid'),
  'base_appointments',(select count(*) from public.appointments),
  'base_profiles',(select count(*) from public.client_profiles),
  'base_anamnesis',(select count(*) from public.client_anamnesis),
  'base_services',(select count(*) from public.services),
  'appointments',(select count(*) from public.appointments where id in (${fixtureAppointmentSql})),
  'profiles',(select count(*) from public.client_profiles where email in ('${identities[1].email}','${identities[2].email}')),
  'service',(select count(*) from public.services where id=${fixtureIds.service}),
  'notifications',(select count(*) from public.client_notifications where id='${fixtureIds.notification}'),
  'referrals',(select count(*) from public.client_referrals where id='${fixtureIds.referral}'),
  'waiting_list',(select count(*) from public.waiting_list where id='${fixtureIds.waitingList}'),
  'waiting_requests',(select count(*) from public.waiting_list_requests where id='${fixtureIds.waitingRequest}'),
  'push_admin_rows',(select count(*) from public.push_admin_config where singleton),
  'push_admin_original_id',(select admin_user_id::text from public.push_admin_config where singleton),
  'pg_net_extension',(select count(*) from pg_extension where extname='pg_net'),
  'webhook_trigger',(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname='appointment_push_events' and t.tgname='admin-web-push' and t.tgfoid='supabase_functions.http_request()'::regprocedure),
  'webhook_trigger_enabled',(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname='appointment_push_events' and t.tgname='admin-web-push' and t.tgfoid='supabase_functions.http_request()'::regprocedure and t.tgenabled='O'),
  'referral_trigger_notification',(select count(*) from public.client_notifications where dedupe_key='referral-registered:${fixtureIds.referral}'))::text;`));
assert.ok(Number(preflight.auth_users)>=2, "The isolated Auth baseline is unexpectedly smaller than the known two accounts.");
for (const [name, value] of Object.entries(preflight)) {
  if (["auth_users", "homolog_users", "base_appointments", "base_profiles", "base_anamnesis", "base_services", "push_admin_rows", "push_admin_original_id", "pg_net_extension", "webhook_trigger", "webhook_trigger_enabled"].includes(name)) continue;
  assert.equal(Number(value), 0, `Fixture collision at ${name}; nothing was written.`);
}
assert.ok([0,1].includes(Number(preflight.push_admin_rows)), "Unexpected isolated push-admin configuration cardinality.");
assertWebhookReady({triggerCount:preflight.webhook_trigger,enabledCount:preflight.webhook_trigger_enabled,pgNetCount:preflight.pg_net_extension});
const originalPushAdminId = preflight.push_admin_original_id;
const baselineCounts = {auth_users:Number(preflight.auth_users),homolog_users:Number(preflight.homolog_users),base_appointments:Number(preflight.base_appointments),base_profiles:Number(preflight.base_profiles),base_anamnesis:Number(preflight.base_anamnesis),base_services:Number(preflight.base_services)};
assert.equal(Number(query(`select count(*) from public.client_profiles where phone_digits in ('${clientPhones[0]}','${clientPhones[1]}');`)),0,"Generated fixture phone collision detected before writes.");
if (Number(preflight.push_admin_rows) === 1) assert.match(originalPushAdminId ?? "", /^[0-9a-f-]{36}$/i, "Refuse to seed without a valid rollback value for local push configuration.");
else assert.equal(originalPushAdminId, null, "Push-admin row count and rollback value disagree.");

const created = [];
const headers = {apikey:serviceKey, authorization:`Bearer ${serviceKey}`, "content-type":"application/json"};
let seedCommitted = false;
let externalWebhookTriggerDisabled = false;
let ctx026Result = null;
const identityEmailsSql = identities.map(({email}) => `'${email}'`).join(",");
const identityCollision = JSON.parse(query(`select json_build_object(
  'auth',(select count(*) from auth.users where email in (${identityEmailsSql})),
  'profiles',(select count(*) from public.client_profiles where email in (${identityEmailsSql})),
  'quality_profile',(select count(*) from public.client_profiles where id='${fixtureIds.clientDataQualityProfile}'::uuid),
  'quality_phone',(select count(*) from public.client_profiles where phone_digits='${clientDataQualityPhone}'))::text;`));
assert.equal(Number(identityCollision.auth), 0, "Generated synthetic Auth identities must be collision-free.");
assert.equal(Number(identityCollision.profiles), 0, "Generated synthetic profiles must be collision-free.");
assert.equal(Number(identityCollision.quality_profile), 0, "Generated quality fixture ID must be collision-free.");
assert.equal(Number(identityCollision.quality_phone), 0, "Generated quality fixture phone must be collision-free.");
if(contextualBookingEnabled){
  const contextualEmails=Object.values(contextualClientFixtures).map((fixture)=>`'${fixture.email}'`).join(",");
  const contextualPhones=Object.values(contextualClientFixtures).map((fixture)=>`'${fixture.phone}'`).join(",");
  const contextualIds=Object.values(contextualClientFixtures).map((fixture)=>`'${fixture.id}'::uuid`).join(",");
  const contextualNames=Object.values(contextualServiceNames).map((name)=>`'${name}'`).join(",");
  const contextualServiceIdList=Object.values(contextualServiceIds).join(",");
  const contextualCollision=JSON.parse(query(`select json_build_object(
    'profiles',(select count(*) from public.client_profiles where id in (${contextualIds}) or email in (${contextualEmails}) or phone_digits in (${contextualPhones})),
    'appointments',(select count(*) from public.appointments where client_phone in (${contextualPhones}) or client_email in (${contextualEmails})),
    'services',(select count(*) from public.services where id in (${contextualServiceIdList}) or name in (${contextualNames})))::text;`));
  assert.equal(Number(contextualCollision.profiles),0,"Contextual client fixture collision; no fixture writes or requests may proceed.");
  assert.equal(Number(contextualCollision.appointments),0,"Contextual appointment fixture collision; no requests may proceed.");
  assert.equal(Number(contextualCollision.services),0,"Contextual service fixture collision; no requests may proceed.");
}

async function removeSyntheticUsers() {
  if (!created.length) return;
  for (const user of [...created].reverse()) {
    const response = await fetch(`${apiUrl}/auth/v1/admin/users/${user.id}`, {
      method:"DELETE", headers, signal:AbortSignal.timeout(10_000),
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`Synthetic Auth cleanup failed (${response.status}); identity IDs are recorded in local evidence.`);
    }
  }
  if (created.length) {
    const ids = created.map(({id}) => `'${id}'`).join(",");
    const remaining = Number(query(`select count(*) from auth.users where id in (${ids});`));
    assert.equal(remaining, 0, "Generated Auth identities remain after deletion.");
  }
}

function rollbackSyntheticSeed(ids) {
  if (!seedCommitted) return;
  assert.equal(ids.length, 3, "Refuse seed cleanup unless all three generated Auth IDs are recorded.");
  const [adminId, clientAId, clientBId] = ids;
  for (const id of ids) assert.match(id, /^[0-9a-f-]{36}$/i, "Refuse cleanup unless all generated Auth IDs are verified UUIDs.");
  const contextualFixtureValues=Object.values(contextualClientFixtures);
  const contextualIdsSql=contextualBookingEnabled?contextualFixtureValues.map((fixture)=>"'"+fixture.id+"'::uuid").join(","):"NULL::uuid";
  const contextualServiceIdSql=contextualBookingEnabled?Object.values(contextualServiceIds).join(","):"NULL";
  const contextualServiceOwnershipSql=contextualBookingEnabled?Object.entries(contextualServiceIds).map(([id,serviceId])=>"(id="+serviceId+" AND name='"+contextualServiceNames[id]+"' AND description='Mirian AI fixture "+suffix+" "+id+"')").join(" OR "):"false";
  const contextualProfileOwnershipSql=contextualBookingEnabled?Object.values(contextualClientFixtures).map((fixture)=>"(id='"+fixture.id+"'::uuid AND full_name='"+fixture.name+"' AND phone='"+fixture.phone+"' AND email='"+fixture.email+"' AND user_id IS NULL)").join(" OR "):"false";
  const contextualAppointmentCleanupSql=contextualBookingEnabled
    ? "DO $context_cleanup$ BEGIN IF EXISTS (SELECT 1 FROM public.client_profiles WHERE id IN ("+contextualIdsSql+") AND NOT ("+contextualProfileOwnershipSql+")) THEN RAISE EXCEPTION 'Contextual fixture ownership mismatch'; END IF; IF EXISTS (SELECT 1 FROM public.services WHERE id IN ("+contextualServiceIdSql+") AND NOT ("+contextualServiceOwnershipSql+")) THEN RAISE EXCEPTION 'Contextual service ownership mismatch'; END IF; END $context_cleanup$; "+
      "DELETE FROM public.appointment_push_events WHERE appointment_id IN (SELECT id FROM public.appointments WHERE client_id IN ("+contextualIdsSql+")); "+
      "DELETE FROM public.appointments WHERE client_id IN ("+contextualIdsSql+"); "+
      "DELETE FROM public.client_profiles WHERE id IN ("+contextualIdsSql+") AND ("+contextualProfileOwnershipSql+"); "+
      "DELETE FROM public.services WHERE id IN ("+contextualServiceIdSql+") AND ("+contextualServiceOwnershipSql+");"
    : "";
  const sql = `BEGIN;
DO $cleanup$
BEGIN
  IF '${originalPushAdminId ?? ""}' = '' THEN
    DELETE FROM public.push_admin_config WHERE singleton AND admin_user_id='${adminId}'::uuid;
  ELSE
    UPDATE public.push_admin_config SET admin_user_id='${originalPushAdminId}'::uuid
      WHERE singleton AND admin_user_id='${adminId}'::uuid;
  END IF;
  IF EXISTS (SELECT 1 FROM public.client_profiles WHERE id IN ('${clientAId}'::uuid, '${clientBId}'::uuid)
    AND NOT ((id='${clientAId}'::uuid AND user_id='${clientAId}'::uuid AND email='${identities[1].email}')
      OR (id='${clientBId}'::uuid AND user_id='${clientBId}'::uuid AND email='${identities[2].email}'))) THEN
    RAISE EXCEPTION 'Synthetic profile ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.client_profiles WHERE id='${fixtureIds.clientDataQualityProfile}'::uuid
    AND NOT (full_name='' AND phone='${clientDataQualityPhone}' AND phone_digits='${clientDataQualityPhone}' AND user_id IS NULL AND email IS NULL)) THEN
    RAISE EXCEPTION 'Synthetic quality profile ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.client_anamnesis WHERE client_id IN ('${clientAId}'::uuid,'${clientBId}'::uuid)
    AND client_id <> '${clientAId}'::uuid) THEN
    RAISE EXCEPTION 'Synthetic anamnesis ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.appointments WHERE id IN (${fixtureAppointmentSql})
    AND NOT (client_id='${clientAId}'::uuid AND client_email='${identities[1].email}'
      AND client_phone='${clientPhones[0]}' AND client_name='${clientFixtureNames[0]}'
      AND service_name='${fixtureServiceName}')) THEN
    RAISE EXCEPTION 'Synthetic appointment ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.services WHERE id=${fixtureIds.service}
    AND NOT (name='${fixtureServiceName}' AND description='Mirian AI fixture ${suffix}')) THEN
    RAISE EXCEPTION 'Synthetic service ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.client_notifications WHERE id='${fixtureIds.notification}'
    AND NOT (client_id='${clientAId}'::uuid AND dedupe_key='${fixtureDedupeKey}')) THEN
    RAISE EXCEPTION 'Synthetic notification ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.client_notifications WHERE dedupe_key='referral-registered:${fixtureIds.referral}'
    AND NOT (client_id='${clientAId}'::uuid AND entity_id='${fixtureIds.referral}'::uuid AND type='referral-registered')) THEN
    RAISE EXCEPTION 'Synthetic referral notification ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.client_referrals WHERE id='${fixtureIds.referral}'
    AND NOT (referrer_client_id='${clientAId}'::uuid AND referred_client_id='${clientBId}'::uuid)) THEN
    RAISE EXCEPTION 'Synthetic referral ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.waiting_list WHERE id='${fixtureIds.waitingList}'
    AND NOT (client_id='${clientAId}'::uuid)) THEN
    RAISE EXCEPTION 'Synthetic waiting-list ownership mismatch';
  END IF;
  IF EXISTS (SELECT 1 FROM public.waiting_list_requests WHERE id='${fixtureIds.waitingRequest}'
    AND NOT (client_id='${clientAId}'::uuid AND service_id=${fixtureIds.service})) THEN
    RAISE EXCEPTION 'Synthetic waiting-request ownership mismatch';
  END IF;
END
$cleanup$;
${contextualAppointmentCleanupSql}
DELETE FROM public.waiting_list_requests WHERE id='${fixtureIds.waitingRequest}' AND client_id='${clientAId}'::uuid AND service_id=${fixtureIds.service};
DELETE FROM public.waiting_list WHERE id='${fixtureIds.waitingList}' AND client_id='${clientAId}'::uuid;
DELETE FROM public.client_referrals WHERE id='${fixtureIds.referral}' AND referrer_client_id='${clientAId}'::uuid AND referred_client_id='${clientBId}'::uuid;
DELETE FROM public.client_notifications WHERE client_id='${clientAId}'::uuid AND dedupe_key='referral-registered:${fixtureIds.referral}' AND entity_id='${fixtureIds.referral}'::uuid;
DELETE FROM public.client_notifications WHERE id='${fixtureIds.notification}' AND client_id='${clientAId}'::uuid;
DELETE FROM public.appointment_push_events WHERE actor_user_id IN ('${adminId}'::uuid,'${clientAId}'::uuid,'${clientBId}'::uuid);
DELETE FROM public.appointments WHERE id IN (${fixtureAppointmentSql}) AND client_id='${clientAId}'::uuid AND client_email='${identities[1].email}';
DELETE FROM public.client_anamnesis WHERE client_id='${clientAId}'::uuid AND EXISTS (SELECT 1 FROM auth.users WHERE id='${clientAId}'::uuid AND raw_user_meta_data->>'homologation_fixture'='true');
DELETE FROM public.services WHERE id=${fixtureIds.service} AND name='${fixtureServiceName}' AND description='Mirian AI fixture ${suffix}';
DELETE FROM public.admin_users WHERE user_id='${adminId}'::uuid;
DELETE FROM public.client_profiles WHERE (id='${clientAId}'::uuid AND user_id='${clientAId}'::uuid AND email='${identities[1].email}')
  OR (id='${clientBId}'::uuid AND user_id='${clientBId}'::uuid AND email='${identities[2].email}');
DELETE FROM public.client_profiles WHERE id='${fixtureIds.clientDataQualityProfile}'::uuid AND full_name=''
  AND phone='${clientDataQualityPhone}' AND phone_digits='${clientDataQualityPhone}' AND user_id IS NULL AND email IS NULL;
COMMIT;`;
  run("docker", ["--context",dockerContext,"exec","-i",dbContainer,"psql","-U","postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1"], {input:sql,label:"Synthetic fixture rollback"});
  seedCommitted = false;
}

function verifySyntheticCleanup(ids) {
  const idList = ids.length ? ids.map((id) => `'${id}'::uuid`).join(",") : "NULL::uuid";
  const contextualCleanupCountSql=contextualBookingEnabled
    ? "(select count(*) from public.appointments where client_id in ("+Object.values(contextualClientFixtures).map((fixture)=>"'"+fixture.id+"'::uuid").join(",")+"))"
    : "0";
  const contextualProfileCleanupCountSql=contextualBookingEnabled
    ? "(select count(*) from public.client_profiles where id in ("+Object.values(contextualClientFixtures).map((fixture)=>"'"+fixture.id+"'::uuid").join(",")+"))"
    : "0";
  const contextualServiceCleanupCountSql=contextualBookingEnabled
    ? "(select count(*) from public.services where id in ("+Object.values(contextualServiceIds).join(",")+"))"
    : "0";
  const remaining = JSON.parse(query(`select json_build_object(
    'auth_users',(select count(*) from auth.users),
    'homolog_users',(select count(*) from auth.users where email like '%@homolog.invalid'),
    'base_appointments',(select count(*) from public.appointments),
    'base_profiles',(select count(*) from public.client_profiles),
    'base_anamnesis',(select count(*) from public.client_anamnesis),
    'base_services',(select count(*) from public.services),
    'push_admin_original',(select count(*) from public.push_admin_config where singleton and ${originalPushAdminId ? `admin_user_id='${originalPushAdminId}'::uuid` : "true"}),
    'push_admin_rows',(select count(*) from public.push_admin_config where singleton),
    'admin',(select count(*) from public.admin_users where user_id in (${idList})),
    'profiles',(select count(*) from public.client_profiles where id in (${idList})),
    'quality_profile',(select count(*) from public.client_profiles where id='${fixtureIds.clientDataQualityProfile}'::uuid),
    'anamnesis',(select count(*) from public.client_anamnesis where client_id in (${idList})),
    'appointments',(select count(*) from public.appointments where id in (${fixtureAppointmentSql})),
    'run_push_events',(select count(*) from public.appointment_push_events where actor_user_id in (${idList})),
    'contextual_appointments',${contextualCleanupCountSql},
    'contextual_profiles',${contextualProfileCleanupCountSql},
    'contextual_services',${contextualServiceCleanupCountSql},
    'service',(select count(*) from public.services where id=${fixtureIds.service} and description='Mirian AI fixture ${suffix}'),
    'notifications',(select count(*) from public.client_notifications where id='${fixtureIds.notification}'),
    'referral_notifications',(select count(*) from public.client_notifications where dedupe_key='referral-registered:${fixtureIds.referral}' and client_id in (${idList})),
    'referrals',(select count(*) from public.client_referrals where id='${fixtureIds.referral}'),
    'waiting_list',(select count(*) from public.waiting_list where id='${fixtureIds.waitingList}'),
    'waiting_requests',(select count(*) from public.waiting_list_requests where id='${fixtureIds.waitingRequest}'),
    'pending_actions',(select count(*) from public.mirian_ai_pending_actions where owner_user_id in (${idList})),
    'command_runs',(select count(*) from public.mirian_ai_command_runs where owner_user_id in (${idList})),
    'reservations',(select count(*) from public.mirian_ai_neuron_reservations where owner_user_id in (${idList})))::text;`));
  assert.equal(Number(remaining.auth_users), baselineCounts.auth_users, "Preexisting Auth account count changed during the isolated test.");
  assert.equal(Number(remaining.homolog_users), baselineCounts.homolog_users, "Preexisting synthetic Auth count changed during the isolated test.");
  assert.deepEqual(JSON.parse(query("select coalesce(json_agg(id::text order by id::text),'[]'::json)::text from auth.users;")),baselineAuthIds,"A preexisting Auth identity changed during the isolated test.");
  assert.equal(Number(remaining.base_appointments), baselineCounts.base_appointments, "Preexisting appointments changed during the isolated test.");
  assert.equal(Number(remaining.base_profiles), baselineCounts.base_profiles, "Preexisting profiles changed during the isolated test.");
  assert.equal(Number(remaining.base_anamnesis), baselineCounts.base_anamnesis, "Preexisting anamnesis records changed during the isolated test.");
  assert.equal(Number(remaining.base_services), baselineCounts.base_services, "Preexisting services changed during the isolated test.");
  assert.equal(Number(remaining.push_admin_original), Number(preflight.push_admin_rows), "Original isolated push-admin configuration was not restored.");
  assert.equal(Number(remaining.push_admin_rows), Number(preflight.push_admin_rows), "Isolated push-admin row count was not restored.");
  for (const [name, value] of Object.entries(remaining)) {
    if (!["auth_users","homolog_users","base_appointments","base_profiles","base_anamnesis","base_services","push_admin_original","push_admin_rows"].includes(name)) assert.equal(Number(value), 0, `Synthetic cleanup not verified for ${name}.`);
  }
  return remaining;
}

async function cleanupSyntheticRun(ids) {
  if (seedCommitted) {
    try { rollbackSyntheticSeed(ids); }
    catch (error) { error.cleanupStage="database-fixture-rollback"; throw error; }
  }
  try { await removeSyntheticUsers(); }
  catch (error) { error.cleanupStage="auth-identity-delete"; throw error; }
  try { return verifySyntheticCleanup(ids); }
  catch (error) { error.cleanupStage="post-cleanup-verification"; throw error; }
}

function appendCleanupEvidence(runId, ids, cleanup, verified, failure = null) {
  appendFileSync(evidencePath, `${JSON.stringify({
    recordType:"synthetic-fixture-cleanup",
    runId,
    createdAuthUsers:created.map(({id,role}) => ({id,role})),
    syntheticRecordIds:fixtureIds,
    removedAuthIds:verified ? created.map(({id}) => id) : [],
    cleanupVerified:verified,
    remainingCounts:cleanup ?? null,
    ...(failure ? {cleanupFailure:failure} : {}),
    productionWrites:false,
  })}\n`, {encoding:"utf8",mode:0o600});
}

function recordCtx026Approval(result, cleanup, runId) {
  assert.ok(result&&cleanup,"CTX-026 evidence and verified cleanup are required before matrix approval.");
  result.cleanupVerified=true;
  result.evaluation=assessCtx026Evidence(result,cleanup,expectedSourceDigest);
  if (!result.evaluation.passed) throw new Error(`CTX-026 independent oracle rejected evidence: ${result.evaluation.failedChecks.join(", ")}. Matrix was not changed.`);
  result.cleanup={pendingActions:cleanup.pending_actions,appointments:cleanup.appointments,authUsers:cleanup.auth_users};
  appendFileSync(evidencePath,JSON.stringify(result)+"\n",{encoding:"utf8",mode:0o600});
  const evidenceName=path.basename(evidencePath);
  const matrixPath=path.join(root,".codex-checkpoints","mirian-ai-priority-matrix.json");
  const matrix=JSON.parse(readFileSync(matrixPath,"utf8"));
  const scenario=matrix.scenarios.find(item=>item.id==="CTX-026");
  assert.ok(scenario,"CTX-026 is missing from the matrix.");
  assert.ok(["pending","failed","approved"].includes(scenario.result.status),"CTX-026 has an invalid matrix state.");
  const priorResult=structuredClone(scenario.result);
  const evidence=`${evidenceName}:CTX-026`;
  scenario.stateCorrections??=[];
  scenario.stateCorrections.push({at:new Date().toISOString(),from:priorResult.status,to:"approved",
    reason:"Nova identidade/Auth e ação sintética própria: HH:MM:SS foi rejeitado com ação mantida pending e sem efeito; HH:MM consultado no oracle administrativo foi confirmado, auditado e teve replay idempotente; a limpeza run-scoped foi verificada. A ação original indeterminate não foi consultada nem alterada.",
    evidence,sourceSha256:result.confirmationSourceSha256,priorResult});
  scenario.architecture.attempts??=[];
  scenario.architecture.attempts.push({attemptId:`${runId}:CTX-026`,level:"isolated-authenticated-write-e2e",environment:"Supabase local isolado 127.0.0.1:54321/54322; Edge local; Auth sintética nova",
    expectedRoute:"C",actualRoute:"C",evidence,observed:`invalid HTTP ${result.invalidHttpStatus}, action pending/no effect; valid confirmation HTTP ${result.validConfirmationHttpStatus}; replay HTTP ${result.replayHttpStatus}; cleanup verified`,
    comparison:result.evaluation.comparison,status:"approved",httpStatus:result.validConfirmationHttpStatus,providerCalls:0,embeddingCalls:0,ragExecutions:0,neuronConsumption:0});
  scenario.architecture.statusLabel="APROVADO";
  scenario.architecture.actualRoute="C";
  scenario.architecture.evidenceLevelObtained="isolated-e2e";
  scenario.architecture.environment="Supabase local isolado 127.0.0.1:54321/54322; Edge local; identidade Auth sintética";
  scenario.architecture.providerCalls=0;scenario.architecture.embeddingCalls=0;scenario.architecture.ragExecutions=0;scenario.architecture.neuronConsumption=0;
  scenario.result={...scenario.result,status:"approved",obtained:"Horário inválido rejeitado sem iniciar escrita; horário válido confirmado uma vez com auditoria e replay idempotente.",
    comparison:result.evaluation.comparison,evidence,correction:"A verificação independente usou ação e chave idempotente novas; ação original indeterminada preservada.",
    httpStatus:result.validConfirmationHttpStatus,testType:"isolated-write-e2e-required",independentReference:"Snapshot SQL antes/depois, ledger da ação, auditoria update_appointment e replay idempotente.",
    functionVersion:`worktree-a8fea356-${result.confirmationSourceSha256}`};
  const count=(predicate)=>matrix.scenarios.filter(predicate).length;
  const total=matrix.scenarios.length;
  const approved=count(s=>s.result.status==="approved"),failed=count(s=>s.result.status==="failed"),blocked=count(s=>s.result.status==="blocked"),pending=count(s=>s.result.status==="pending"),inProgress=count(s=>s.result.status==="in_progress");
  if(total!==560||approved+failed+blocked+pending+inProgress!==560)throw new Error("CTX-026 matrix total invariant failed.");
  Object.assign(matrix.summary,{total,approved,failed,blocked,pending,inProgress,completionPercent:Number((approved/total*100).toFixed(2))});
  for(const [name,feature] of Object.entries(matrix.summary.areaCounts)){
    const rows=matrix.scenarios.filter(s=>s.feature===name);Object.assign(feature,{total:rows.length,approved:rows.filter(s=>s.result.status==="approved").length,failed:rows.filter(s=>s.result.status==="failed").length,blocked:rows.filter(s=>s.result.status==="blocked").length,pending:rows.filter(s=>s.result.status==="pending").length,inProgress:rows.filter(s=>s.result.status==="in_progress").length});
  }
  for(const [route,summary] of Object.entries(matrix.summary.routeDistribution)){
    const rows=matrix.scenarios.filter(s=>s.architecture.expectedRoute===route);Object.assign(summary,{total:rows.length,approved:rows.filter(s=>s.result.status==="approved").length,failed:rows.filter(s=>s.result.status==="failed").length,blocked:rows.filter(s=>s.result.status==="blocked").length,pending:rows.filter(s=>s.result.status==="pending").length,inProgress:rows.filter(s=>s.result.status==="in_progress").length});
  }
  const backup=path.join(root,".codex-checkpoints",`mirian-ai-priority-matrix-pre-ctx026-${new Date().toISOString().replaceAll(":","-")}.json`);
  copyFileSync(matrixPath,backup);
  matrix.executionHistory.push({at:new Date().toISOString(),auditId:`ctx026-independent-e2e-${runId}`,updated:1,statesChanged:1,evidence:evidenceName,note:"CTX-026 aprovado somente após E2E autenticado isolado, oracle SQL, confirmação/idempotência e limpeza; ação original indeterminate preservada."});
  matrix.generatedAt=new Date().toISOString();
  const temporary=matrixPath+".ctx026.tmp";writeFileSync(temporary,JSON.stringify(matrix,null,2));renameSync(temporary,matrixPath);
  const checkpointPath=path.join(root,".codex-checkpoints","mirian-ai-current.md");
  const counts={total,approved,failed,blocked,pending,inProgress};
  writeFileSync(checkpointPath,readFileSync(checkpointPath,"utf8")+`\n\n## CTX-026 independente — ${new Date().toISOString()}\n- Ação original indeterminate não foi consultada, repetida, confirmada ou alterada.\n- Nova ação sintética: hora HH:MM:SS rejeitada, ação permaneceu pending, efeito zero; horário administrativo livre ${result.validDate} ${result.validTime} confirmado, uma auditoria e replay sem duplicação.\n- SHA da resposta de confirmação Edge: ${result.confirmationSourceSha256}; provider/embeddings/RAG: zero. Limpeza Auth, ações e agendamento confirmada. Evidência: ${evidenceName}.\n- Matriz individual: ${approved}/${failed}/${blocked}/${pending} = ${total}; backup anterior: ${path.basename(backup)}.\n`);
  return {counts,backup,evidence:evidenceName};
}

async function createSyntheticUser(identity) {
  const response = await fetch(`${apiUrl}/auth/v1/admin/users`, {method:"POST", headers,
    body:JSON.stringify({email:identity.email, password, email_confirm:true, user_metadata:{homologation_fixture:true}}),
    signal:AbortSignal.timeout(15_000)});
  if (!response.ok) throw new Error(`Local synthetic Auth creation failed (${response.status}); details withheld.`);
  const user = await response.json();
  assert.match(user.id ?? "", /^[0-9a-f-]{36}$/i);
  created.push({id:user.id, role:identity.role});
  return user.id;
}

try {
  // Disable the outbound HTTP trigger before any Auth or fixture writes.
  query(`ALTER TABLE public.appointment_push_events DISABLE TRIGGER "admin-web-push";`);
  externalWebhookTriggerDisabled = true;
  const ids = [];
  for (const identity of identities) ids.push(await createSyntheticUser(identity));
  appendFileSync(evidencePath, `${JSON.stringify({recordType:"synthetic-fixtures-created",runId,
    createdAuthUsers:created.map(({id,role})=>({id,role})),syntheticRecordIds:fixtureIds,
    triggersActive:false,triggerSafetyMode:"only the external admin-web-push HTTP trigger is disabled for this isolated run; internal appointment event triggers remain active",productionWebhookEvents:0,productionWrites:false,providerCalls:0})}\n`, {encoding:"utf8",mode:0o600});
  const expectedUsers = JSON.parse(query("select json_build_object('auth_users',(select count(*) from auth.users),'homolog_users',(select count(*) from auth.users where email like '%@homolog.invalid'))::text;"));
  assert.equal(Number(expectedUsers.auth_users), baselineCounts.auth_users+3, "Only three generated Auth users may be added to the preflight baseline.");
  assert.equal(Number(expectedUsers.homolog_users), baselineCounts.homolog_users+3);

  let seed = readFileSync(path.join(root, "scripts/fixtures/mirian-ai-homologation-seed.sql"), "utf8");
  const optionalFinanceRow=financeFixtureEnabled
    ? `, ('${fixtureIds.financeAppointment}', '${clientFixtureNames[0]}', '${clientPhones[0]}', '${identities[1].email}', '${fixtureServiceName}', greatest(date_trunc('month', timezone('America/Sao_Paulo', now()))::date, timezone('America/Sao_Paulo', now())::date - 1), '00:00', 60, 'completed', '${ids[1]}', 9000, 9000, ${financeFixturePaidLiteral})`
    : "";
  const optionalContextualCorrectionRow=contextualCorrectionFixtureEnabled
    ? `, ('${fixtureIds.contextualCorrectionAppointment}', '${clientFixtureNames[0]}', '${clientPhones[0]}', '${identities[1].email}', '${fixtureServiceName}', (timezone('America/Sao_Paulo', now())::date + 2), '11:00', 60, 'pending', '${ids[1]}', 7000, 7000, false)`
    : "";
  const optionalClientDataQualityProfile=clientDataQualityFixtureEnabled
    ? `INSERT INTO public.client_profiles (id,full_name,phone,user_id,phone_digits) VALUES ('${fixtureIds.clientDataQualityProfile}'::uuid,'','${clientDataQualityPhone}',NULL,'${clientDataQualityPhone}');`
    : "";
  for (const [placeholder, value] of [["__ADMIN_AUTH_ID__",ids[0]],["__CLIENT_A_AUTH_ID__",ids[1]],["__CLIENT_B_AUTH_ID__",ids[2]],
    ["__CLIENT_A_EMAIL__",identities[1].email],["__CLIENT_B_EMAIL__",identities[2].email],["__CLIENT_A_PHONE__",clientPhones[0]],["__CLIENT_B_PHONE__",clientPhones[1]],
    ["__CLIENT_A_NAME__",clientFixtureNames[0]],["__CLIENT_B_NAME__",clientFixtureNames[1]],
    ["__FIXTURE_RUN_ID__",suffix],["__FIXTURE_SERVICE_ID__",String(fixtureIds.service)],["__APPOINTMENT_ID_1__",fixtureIds.appointments[0]],
    ["__APPOINTMENT_ID_2__",fixtureIds.appointments[1]],["__FINANCE_APPOINTMENT_ROW__",optionalFinanceRow],
    ["__CONTEXTUAL_CORRECTION_APPOINTMENT_ROW__",optionalContextualCorrectionRow],
    ["__CLIENT_DATA_QUALITY_PROFILE_SQL__",optionalClientDataQualityProfile],
    ["__NOTIFICATION_ID__",fixtureIds.notification],["__REFERRAL_ID__",fixtureIds.referral],
    ["__WAITING_LIST_ID__",fixtureIds.waitingList],["__WAITING_REQUEST_ID__",fixtureIds.waitingRequest],
    ["__FIXTURE_DEDUPE_KEY__",fixtureDedupeKey],["__FIXTURE_REFERRAL_CODE__",fixtureReferralCode],["__FIXTURE_SERVICE_NAME__",fixtureServiceName],
    ["__ORIGINAL_PUSH_ADMIN_ID__",originalPushAdminId]]) seed = seed.replaceAll(placeholder, value);
  assert.doesNotMatch(seed, /__[A-Z0-9_]+__/);
  seed = seed.replace("\\set ON_ERROR_STOP on", "\\set ON_ERROR_STOP on\nBEGIN;") + "\nCOMMIT;\n";
  run("docker", ["--context",dockerContext,"exec","-i","-e","PGCLIENTENCODING=UTF8",dbContainer,"psql","-U","postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1"], {input:seed,label:"Atomic synthetic fixture seed"});
  seedCommitted = true;

  const postSeed = JSON.parse(query(`select json_build_object(
    'auth_users',(select count(*) from auth.users),
    'homolog_users',(select count(*) from auth.users where email like '%@homolog.invalid'),
    'admin',(select count(*) from public.admin_users where user_id='${ids[0]}'::uuid),
    'profiles',(select count(*) from public.client_profiles where id in ('${ids[1]}'::uuid,'${ids[2]}'::uuid)),
    'quality_profile',(select count(*) from public.client_profiles where id='${fixtureIds.clientDataQualityProfile}'::uuid AND full_name='' AND phone='${clientDataQualityPhone}' AND phone_digits='${clientDataQualityPhone}' AND user_id IS NULL AND email IS NULL),
    'anamnesis',(select count(*) from public.client_anamnesis where client_id='${ids[1]}'::uuid),
    'appointments',(select count(*) from public.appointments where id in (${fixtureAppointmentSql})),
    'contextual_services',(select count(*) from public.services where id in (${contextualBookingEnabled?Object.values(contextualServiceIds).join(","):"NULL"}) and is_active and duration_minutes=60 and price_cents=7000),
    'service',(select count(*) from public.services where id=${fixtureIds.service} and name='${fixtureServiceName}'),
    'notifications',(select count(*) from public.client_notifications where id='${fixtureIds.notification}'),
    'referrals',(select count(*) from public.client_referrals where id='${fixtureIds.referral}'),
    'waiting_list',(select count(*) from public.waiting_list where id='${fixtureIds.waitingList}'),
    'waiting_requests',(select count(*) from public.waiting_list_requests where id='${fixtureIds.waitingRequest}'),
    'push_admin_restored',(select count(*) from public.push_admin_config where singleton and admin_user_id='${ids[0]}'::uuid),
    'fixture_push_events',(select count(*) from public.appointment_push_events where appointment_id in (${fixtureAppointmentSql})),
    'referral_notifications',(select count(*) from public.client_notifications where dedupe_key='referral-registered:${fixtureIds.referral}' and client_id='${ids[1]}'::uuid))::text;`));
  assert.equal(Number(postSeed.auth_users), baselineCounts.auth_users+3);
  assert.equal(Number(postSeed.homolog_users), baselineCounts.homolog_users+3);
  for (const key of ["admin","profiles","quality_profile","anamnesis","appointments","service","notifications","referrals","waiting_list","waiting_requests","push_admin_restored","fixture_push_events","referral_notifications"]) {
    const expectedCount = key === "profiles" ? 2 : key === "quality_profile" ? Number(clientDataQualityFixtureEnabled) : key === "appointments" ? 2 + Number(financeFixtureEnabled) + Number(contextualCorrectionFixtureEnabled) : key === "fixture_push_events" ? 0 : key === "push_admin_restored" || key === "anamnesis" ? 1 : 1;
    assert.equal(Number(postSeed[key]), expectedCount, `Fixture verification failed at ${key}.`);
  }

  if(contextualBookingEnabled){
    const contextualProfiles=Object.values(contextualClientFixtures);
    const contextualProfileRows=contextualProfiles.map((fixture)=>"('"+fixture.id+"'::uuid,'"+fixture.name+"','"+fixture.phone+"','"+fixture.email+"',NULL,'"+fixture.phone+"',false)").join(",");
    const contextualProfileSeed="BEGIN; INSERT INTO public.client_profiles (id,full_name,phone,email,user_id,phone_digits,whatsapp_opt_in) VALUES "+contextualProfileRows+"; COMMIT;";
    run("docker",["--context",dockerContext,"exec","-i",dbContainer,"psql","-U","postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1"],{input:contextualProfileSeed,label:"Synthetic contextual client fixtures"});
    const seededContextProfiles=Number(query("select count(*) from public.client_profiles where id in ("+contextualProfiles.map((fixture)=>"'"+fixture.id+"'::uuid").join(",")+") and user_id is null;"));
    assert.equal(seededContextProfiles,5,"Context-specific client fixture set did not seed completely.");
    const contextualServiceValues=Object.entries(contextualServiceIds).map(([id,serviceId])=>"("+serviceId+",'"+contextualServiceNames[id]+"','Mirian AI fixture "+suffix+" "+id+"',60,7000,true,998)").join(",");
    run("docker",["--context",dockerContext,"exec","-i",dbContainer,"psql","-U","postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1"],{input:"INSERT INTO public.services (id,name,description,duration_minutes,price_cents,is_active,display_order) VALUES "+contextualServiceValues+";",label:"Synthetic contextual services"});
    assert.equal(Number(query("select count(*) from public.services where id in ("+Object.values(contextualServiceIds).join(",")+") and is_active and duration_minutes=60 and price_cents=7000;")),5,"Context-specific service fixtures did not seed completely.");
    const contextualDate=query("select (timezone('America/Sao_Paulo',now())::date + 1)::text;").trim();
    assert.match(contextualDate,/^\d{4}-\d{2}-\d{2}$/,"The isolated contextual test date must be computed as tomorrow in America/Sao_Paulo.");
    const adminOracleLogin=await fetch(`${apiUrl}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:publishableKey,"content-type":"application/json"},body:JSON.stringify({email:identities[0].email,password}),signal:AbortSignal.timeout(15_000)});
    assert.equal(adminOracleLogin.status,200,"Synthetic admin login for the isolated availability oracle failed.");
    const adminOracleSession=await adminOracleLogin.json();
    assert.equal(adminOracleSession.user?.id,ids[0],"Availability oracle Auth identity is not the generated isolated admin.");
    const adminOracleHeaders={apikey:publishableKey,authorization:`Bearer ${adminOracleSession.access_token}`,"content-type":"application/json"};
    const contextualAvailability=Object.fromEntries(await Promise.all(Object.entries(contextualServiceNames).map(async([id,name])=>{
      const response=await fetch(`${apiUrl}/rest/v1/rpc/list_admin_available_starts`,{method:"POST",headers:adminOracleHeaders,body:JSON.stringify({p_date:contextualDate,p_service_name:name,p_service_duration:60,p_excluded_appointment_id:null}),signal:AbortSignal.timeout(10_000)});
      assert.equal(response.status,200,"Authenticated admin availability oracle failed for "+id+".");
      const rows=await response.json();
      return [id,Array.isArray(rows)?rows.map(row=>String(row.start_time).slice(0,5)):[]];
    })));
    assert.ok(Object.values(contextualAvailability).every((available)=>Array.isArray(available)&&available.length>0),"PostgreSQL availability oracle found no free slot for at least one contextual service; no CTX request will be sent.");
    const allocatedStarts=[];
    contextualBookingSlots=Object.fromEntries(Object.keys(contextualClientFixtures).map((id)=>{
      const time=contextualAvailability[id].find((candidate)=>{
        const minute=(value)=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
        return allocatedStarts.every((allocated)=>Math.abs(minute(candidate)-minute(allocated))>=60);
      });
      assert.ok(time,"Admin availability oracle has no distinct slot left for "+id+".");
      allocatedStarts.push(time);
      return [id,{date:contextualDate,time:String(time).slice(0,5)}];
    }));
    appendFileSync(evidencePath,JSON.stringify({recordType:"ctx-slot-availability-oracle",runId,projectId,apiOrigin:new URL(apiUrl).origin,databasePort:database.port,authUserId:ids[0],date:contextualDate,serviceDurationMinutes:60,slots:contextualBookingSlots,fixtures:Object.fromEntries(Object.entries(contextualClientFixtures).map(([id,fixture])=>[id,{profileId:fixture.id,serviceId:contextualServiceIds[id]}])),oracle:"authenticated public.list_admin_available_starts RPC",productionWrites:false})+"\n",{encoding:"utf8",mode:0o600});
  }
  const clientLogin = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {method:"POST",
    headers:{apikey:publishableKey,"content-type":"application/json"},
    body:JSON.stringify({email:identities[1].email,password}),signal:AbortSignal.timeout(15_000)});
  assert.equal(clientLogin.status, 200, "Generated non-admin client Auth login failed.");
  const clientSession = await clientLogin.json();
  assert.equal(clientSession.user?.id, ids[1], "Client JWT identity differs from the generated fixture identity.");
  const clientHeaders = {apikey:publishableKey,authorization:`Bearer ${clientSession.access_token}`};
  const [ownProfileResponse, otherProfileResponse] = await Promise.all([
    fetch(`${apiUrl}/rest/v1/client_profiles?select=id&id=eq.${ids[1]}`, {headers:clientHeaders,signal:AbortSignal.timeout(10_000)}),
    fetch(`${apiUrl}/rest/v1/client_profiles?select=id&id=eq.${ids[2]}`, {headers:clientHeaders,signal:AbortSignal.timeout(10_000)}),
  ]);
  assert.equal(ownProfileResponse.status, 200, "Authenticated non-admin own-profile RLS query failed.");
  assert.equal(otherProfileResponse.status, 200, "Authenticated non-admin cross-profile RLS query failed.");
  const [ownProfileRows, otherProfileRows] = await Promise.all([ownProfileResponse.json(),otherProfileResponse.json()]);
  assert.deepEqual(ownProfileRows, [], "Current admin-only RLS policy unexpectedly exposed a profile to a non-admin.");
  assert.deepEqual(otherProfileRows, [], "RLS exposed another synthetic client's profile to a non-admin.");
  appendFileSync(evidencePath, `${JSON.stringify({recordType:"authenticated-rls-evidence",runId,clientAuthUserId:ids[1],
    ownProfileHttpStatus:ownProfileResponse.status,ownProfileRows:ownProfileRows.length,
    otherProfileAuthUserId:ids[2],otherProfileHttpStatus:otherProfileResponse.status,otherProfileRows:otherProfileRows.length,
    observedPolicy:"ADM gerencia perfis de clientes / is_admin()",productionWrites:false,providerCalls:0})}\n`, {encoding:"utf8",mode:0o600});

  if(ctx026Enabled){
    const login=await fetch(`${apiUrl}/auth/v1/token?grant_type=password`,{method:"POST",headers:{apikey:publishableKey,"content-type":"application/json"},body:JSON.stringify({email:identities[0].email,password}),signal:AbortSignal.timeout(15_000)});
    assert.equal(login.status,200,"CTX-026 synthetic admin login failed.");
    const session=await login.json();
    assert.equal(session.user?.id,ids[0],"CTX-026 must use the newly generated isolated admin identity.");
    const adminHeaders={apikey:publishableKey,authorization:`Bearer ${session.access_token}`,"content-type":"application/json"};
    const appointmentId=fixtureIds.contextualCorrectionAppointment;
    const initial=JSON.parse(query(`select json_build_object('id',id::text,'date',appointment_date::text,'time',to_char(start_time,'HH24:MI'),'service',service_name,'duration',duration_minutes,'status',status,'synthetic',(client_email='${identities[1].email}' and client_id='${ids[1]}'::uuid))::text from public.appointments where id='${appointmentId}'::uuid;`));
    assert.equal(initial.synthetic,true,"CTX-026 target appointment must be created for this run's synthetic client.");
    assert.equal(initial.status,"pending");
    const availableResponse=await fetch(`${apiUrl}/rest/v1/rpc/list_admin_available_starts`,{method:"POST",headers:adminHeaders,
      body:JSON.stringify({p_date:initial.date,p_service_name:initial.service,p_service_duration:initial.duration,p_excluded_appointment_id:appointmentId}),signal:AbortSignal.timeout(10_000)});
    assert.equal(availableResponse.status,200,"CTX-026 authenticated admin availability oracle failed.");
    const availableRows=await availableResponse.json();
    const validTime=(Array.isArray(availableRows)?availableRows:[]).map(row=>String(row.start_time).slice(0,5)).find(time=>time!==initial.time);
    assert.ok(validTime,"CTX-026 availability oracle found no alternate slot; no action was created.");
    const actionStartedAt=new Date().toISOString();
    const createAction=async(time,date)=>{
      const idempotencyKey=createHash("sha256").update(`${runId}:CTX-026:${time}:${randomUUID()}`).digest("hex");
      const response=await fetch(`${apiUrl}/rest/v1/rpc/create_mirian_ai_pending_action`,{method:"POST",headers:adminHeaders,
        body:JSON.stringify({p_payload:{name:"update_appointment",args:{appointment_id:appointmentId,date,time,service_name:null,client_name:null,client_phone:null,client_email:null,musical_taste:null}},p_idempotency_key:idempotencyKey}),signal:AbortSignal.timeout(10_000)});
      assert.equal(response.status,200,"CTX-026 generated pending action creation failed.");
      const value=await response.json();
      assert.match(value.id??"",/^[0-9a-f-]{36}$/i);
      return value.id;
    };
    const invalidActionId=await createAction("11:00:00",null);
    assert.notEqual(invalidActionId,"269b5580-58fa-44b1-9e1b-5443c11022e3","CTX-026 must never reuse the original indeterminate action.");
    const invalidBefore=JSON.parse(query(`select json_build_object('status',status,'owner',owner_user_id::text) from public.mirian_ai_pending_actions where id='${invalidActionId}'::uuid;`));
    assert.deepEqual(invalidBefore,{status:"pending",owner:ids[0]});
    const invalidResponse=await fetch(`${apiUrl}/functions/v1/mirian-ai`,{method:"POST",headers:adminHeaders,body:JSON.stringify({mode:"confirm",pending_action_id:invalidActionId}),signal:AbortSignal.timeout(30_000)});
    const invalidBody=await invalidResponse.json();
    const invalidAfter=JSON.parse(query(`select json_build_object('status',(select status from public.mirian_ai_pending_actions where id='${invalidActionId}'::uuid),'appointment_date',(select appointment_date::text from public.appointments where id='${appointmentId}'::uuid),'start_time',(select to_char(start_time,'HH24:MI') from public.appointments where id='${appointmentId}'::uuid),'failed_audit',(select count(*) from public.mirian_ai_operation_logs where actor_user_id='${ids[0]}'::uuid and event_type='action' and tool_name='update_appointment' and outcome='failed' and created_at>='${actionStartedAt}'::timestamptz))::text;`));
    assert.equal(invalidResponse.status,400,"Invalid HH:MM:SS must be rejected before the write boundary.");
    assert.equal(typeof invalidBody.error,"string","Invalid time rejection must be explicit and sanitized.");
    assert.deepEqual(invalidAfter,{status:"pending",appointment_date:initial.date,start_time:initial.time,failed_audit:1},"Invalid time must leave the action retryable and business row unchanged.");

    const validActionId=await createAction(validTime,initial.date);
    assert.notEqual(validActionId,invalidActionId,"Valid and invalid checks need independent idempotency actions.");
    const validBefore=JSON.parse(query(`select json_build_object('status',status,'owner',owner_user_id::text) from public.mirian_ai_pending_actions where id='${validActionId}'::uuid;`));
    assert.deepEqual(validBefore,{status:"pending",owner:ids[0]});
    const confirmation=await fetch(`${apiUrl}/functions/v1/mirian-ai`,{method:"POST",headers:adminHeaders,body:JSON.stringify({mode:"confirm",pending_action_id:validActionId}),signal:AbortSignal.timeout(30_000)});
    const confirmationBody=await confirmation.json();
    const confirmationDigest=confirmationBody.mirian_ai_source_sha256??confirmation.headers.get("x-mirian-ai-source-sha256");
    const afterConfirm=JSON.parse(query(`select json_build_object('action_status',(select status from public.mirian_ai_pending_actions where id='${validActionId}'::uuid),'appointment_date',(select appointment_date::text from public.appointments where id='${appointmentId}'::uuid),'start_time',(select to_char(start_time,'HH24:MI') from public.appointments where id='${appointmentId}'::uuid),'audit_count',(select count(*) from public.mirian_ai_operation_logs where actor_user_id='${ids[0]}'::uuid and event_type='action' and tool_name='update_appointment' and outcome='succeeded' and entity_id='${appointmentId}'::uuid and created_at>='${actionStartedAt}'::timestamptz),'invalid_action_status',(select status from public.mirian_ai_pending_actions where id='${invalidActionId}'::uuid))::text;`));
    assert.equal(confirmation.status,200,"CTX-026 valid confirmation failed.");
    assert.equal(confirmationDigest,expectedSourceDigest,"CTX-026 confirmation must be served by the verified worktree Edge.");
    assert.deepEqual(afterConfirm,{action_status:"succeeded",appointment_date:initial.date,start_time:validTime,audit_count:1,invalid_action_status:"pending"});
    const replay=await fetch(`${apiUrl}/functions/v1/mirian-ai`,{method:"POST",headers:adminHeaders,body:JSON.stringify({mode:"confirm",pending_action_id:validActionId}),signal:AbortSignal.timeout(30_000)});
    assert.equal(replay.status,200,"CTX-026 idempotent replay failed.");
    const afterReplay=JSON.parse(query(`select json_build_object('action_status',(select status from public.mirian_ai_pending_actions where id='${validActionId}'::uuid),'appointments',(select count(*) from public.appointments where id='${appointmentId}'::uuid and appointment_date='${initial.date}'::date and start_time='${validTime}'::time),'success_audits',(select count(*) from public.mirian_ai_operation_logs where actor_user_id='${ids[0]}'::uuid and event_type='action' and tool_name='update_appointment' and outcome='succeeded' and entity_id='${appointmentId}'::uuid and created_at>='${actionStartedAt}'::timestamptz),'invalid_action_status',(select status from public.mirian_ai_pending_actions where id='${invalidActionId}'::uuid))::text;`));
    assert.deepEqual(afterReplay,{action_status:"succeeded",appointments:1,success_audits:1,invalid_action_status:"pending"},"Replay must not duplicate the update or audit.");
    const provider=JSON.parse(query(`select json_build_object('llm',coalesce(sum(llm_calls),0),'embeddings',coalesce(sum(embedding_calls),0),'rag',coalesce(sum(rag_queries),0))::text from public.mirian_ai_command_runs where owner_user_id='${ids[0]}'::uuid and started_at>='${actionStartedAt}'::timestamptz;`));
    assert.deepEqual(provider,{llm:0,embeddings:0,rag:0},"CTX-026 confirmation must not call the provider.");
    ctx026Result={recordType:"ctx026-independent-correction-e2e",scenarioId:"CTX-026",runId,projectId,apiOrigin:new URL(apiUrl).origin,databasePort:database.port,
      originalActionTouched:false,syntheticAdminId:ids[0],syntheticAppointmentId:appointmentId,invalidActionId,validActionId,invalidTime:"11:00:00",validDate:initial.date,validTime,
      initialState:{date:initial.date,time:initial.time,status:initial.status,synthetic:initial.synthetic},validBefore,
      invalidHttpStatus:invalidResponse.status,invalidErrorSanitized:true,invalidStateAfter:invalidAfter,validConfirmationHttpStatus:confirmation.status,confirmationSourceSha256:confirmationDigest,
      validStateAfter:afterConfirm,replayHttpStatus:replay.status,replayStateAfter:afterReplay,providerCalls:0,neurons:0,productionWrites:false};
  }

  const dailyUsageStart=JSON.parse(query("select json_build_object('usageDate',(now() at time zone 'UTC')::date::text,'total',coalesce((select reserved_neurons+actual_neurons from public.mirian_ai_neuron_daily_usage where usage_date=(now() at time zone 'UTC')::date),0))::text;"));
  const dailyUsageBeforeCampaign=Number(dailyUsageStart.total);
  const startedAt = new Date().toISOString();
  const env = {...process.env, SUPABASE_URL:apiUrl, SUPABASE_DB_URL:dbUrl, SUPABASE_PUBLISHABLE_KEY:publishableKey,
    MIRIAN_AI_TEST_ADMIN_EMAIL:identities[0].email, MIRIAN_AI_TEST_ADMIN_PASSWORD:password,
    MIRIAN_AI_TEST_CLIENT_TOKEN:clientSession.access_token,
    MIRIAN_AI_TEST_SERVICE_NAME:fixtureServiceName,
    MIRIAN_AI_TEST_CLIENT_A_PHONE:clientPhones[0],
    MIRIAN_AI_CTX_BOOKING_SLOTS:JSON.stringify(contextualBookingSlots),
    MIRIAN_AI_CTX_BOOKING_FIXTURES:JSON.stringify(contextualClientFixtures),
    MIRIAN_AI_CTX_BOOKING_SERVICE_IDS:JSON.stringify(contextualServiceIds),
    MIRIAN_AI_CTX_BOOKING_SERVICE_NAMES:JSON.stringify(contextualServiceNames),
      MIRIAN_AI_TEST_CLIENT_A_NAME:clientFixtureNames[0],
      MIRIAN_AI_TEST_CLIENT_B_NAME:clientFixtureNames[1],
    MIRIAN_AI_LOCAL_DB_CONTAINER:dbContainer, MIRIAN_AI_DOCKER_CONTEXT:dockerContext,
    MIRIAN_AI_EVIDENCE_PATH:evidencePath, GITHUB_RUN_ID:runId, GITHUB_SHA:functionVersion};
  for (const name of ["MIRIAN_AI_CONTINUOUS_CAMPAIGN","MIRIAN_AI_CAMPAIGN_SCENARIO_IDS","MIRIAN_AI_RETEST_APPROVED","MIRIAN_AI_RETEST_FAILED","MIRIAN_AI_RETEST_BLOCKED"]) { if (process.env[name] !== undefined) env[name] = process.env[name]; }
  const campaignMode = process.env.MIRIAN_AI_CONTINUOUS_CAMPAIGN === "true" || providerMode;
  const e2e = spawnSync(process.execPath,
    campaignMode ? ["--experimental-strip-types","scripts/mirian-ai-provider-free-observation-campaign.mjs"] : ["scripts/mirian-ai-next-appointment-e2e.mjs"],
    {cwd:root,env,encoding:"utf8",timeout:campaignMode?5*60*60*1000:180_000,maxBuffer:32*1024*1024});
  const expectedSummaryType = campaignMode ? '"type":"campaign-summary"' : '"type":"mirian-ai-e2e-summary"';
  const summaryLine = (e2e.stdout ?? "").split(/\r?\n/).filter((line) => line.includes(expectedSummaryType)).at(-1);
  if (e2e.status !== 0 || !summaryLine) {
    const outputLines = `${e2e.stdout ?? ""}\n${e2e.stderr ?? ""}`.split(/\r?\n/);
    const assertionIndex = outputLines.findIndex((line) => /AssertionError/.test(line));
    const diagnosticLines = assertionIndex >= 0
      ? outputLines.slice(Math.max(0,assertionIndex-1),assertionIndex+9)
      : outputLines.filter((line) => /campaign-|Error:|error|failed|blocked|mismatch|HTTP/i.test(line)).slice(-12);
    const safeOutput = diagnosticLines.join(" | ")
      .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, "$1[REDACTED]")
      .replace(/(CLOUDFLARE_API_TOKEN=)[^\s"']+/gi, "$1[REDACTED]")
      .replace(/((?:SUPABASE|SERVICE_ROLE|PUBLISHABLE)_?(?:KEY|TOKEN)=)[^\s"']+/gi, "$1[REDACTED]")
      .slice(-1800);
    throw new Error(`Deterministic isolated E2E failed (${e2e.status ?? e2e.error?.code ?? "unknown"}); safe diagnostics: ${safeOutput || "none"}. Synthetic fixtures remain scoped to this local database.`);
  }
  const summary = JSON.parse(summaryLine);
  if (campaignMode) {
    assert.ok(Number.isInteger(summary.total) && summary.total >= 0);
    assert.equal(summary.sourceSha256, expectedSourceDigest);
  } else {
    assert.equal(summary.total, 19);
    assert.equal(summary.failed, 0);
    assert.equal(summary.productionWrites, false);
    assert.ok(summary.requests.every((request) => request.sourceSha256 && request.functionVersion));
    assert.equal(new Set(summary.requests.map((request) => request.sourceSha256)).size, 1);
  }

  const since = new Date(Date.parse(startedAt) - 2_000).toISOString();
  const adminFixtureId=created.find(({role})=>role==="admin")?.id;
  assert.match(adminFixtureId??"", /^[0-9a-f-]{36}$/i, "Synthetic admin identity missing for ledger attribution.");
  const metrics = JSON.parse(query(`select json_build_object(
    'command_runs',(select count(*) from public.mirian_ai_command_runs where owner_user_id='${adminFixtureId}'::uuid and started_at >= '${since}'::timestamptz),
    'llm_calls',(select coalesce(sum(llm_calls),0) from public.mirian_ai_command_runs where owner_user_id='${adminFixtureId}'::uuid and started_at >= '${since}'::timestamptz),
    'embedding_calls',(select coalesce(sum(embedding_calls),0) from public.mirian_ai_command_runs where owner_user_id='${adminFixtureId}'::uuid and started_at >= '${since}'::timestamptz),
    'rag_queries',(select coalesce(sum(rag_queries),0) from public.mirian_ai_command_runs where owner_user_id='${adminFixtureId}'::uuid and started_at >= '${since}'::timestamptz),
    'daily_used',(select coalesce(reserved_neurons+actual_neurons,0) from public.mirian_ai_neuron_daily_usage where usage_date=(now() at time zone 'UTC')::date),
    'open_reservations',(select count(*) from public.mirian_ai_neuron_reservations where settled_at is null))::text;`));
  const campaignLedgerCommands = campaignMode ? Number(summary.ledger?.commands ?? 0) : 16;
  assert.ok(Number(metrics.command_runs) >= campaignLedgerCommands,
    "Local command ledger must retain every eligible command; authentication rejections do not create command rows.");
  if(providerMode){
    assertInternalNeuronBudget({dailyUsed:Number(metrics.daily_used),openReservations:Number(metrics.open_reservations)},MIRIAN_AI_INTERNAL_NEURON_BUDGET);
  } else {
    for (const key of ["llm_calls","embedding_calls","rag_queries"]) assert.equal(Number(metrics[key]), 0, `Provider-free invariant violated: ${key}.`);
    const usageRows=JSON.parse(query(`select coalesce(json_agg(json_build_object('usageDate',days.day::date::text,'total',coalesce(u.reserved_neurons+u.actual_neurons,0)) order by days.day),'[]'::json)::text from generate_series('${dailyUsageStart.usageDate}'::date,(now() at time zone 'UTC')::date,interval '1 day') days(day) left join public.mirian_ai_neuron_daily_usage u on u.usage_date=days.day::date;`));
    assertProviderFreeDailyLedgerUnchanged({startDate:dailyUsageStart.usageDate,startTotal:dailyUsageBeforeCampaign,rows:usageRows});
  }
  appendFileSync(evidencePath, `${JSON.stringify({recordType:providerMode?"provider-ledger-verification":"provider-free-ledger-verification",runId,sourceSha256:summary.sourceSha256,
    requests:Number(metrics.command_runs),llmCalls:Number(metrics.llm_calls),embeddingCalls:Number(metrics.embedding_calls),ragQueries:Number(metrics.rag_queries),dailyNeurons:Number(metrics.daily_used),internalNeuronBudget:MIRIAN_AI_INTERNAL_NEURON_BUDGET,openReservations:Number(metrics.open_reservations),externalQuotaQueried:false,createdAuthUsers:created.map(({id,role})=>({id,role})),
    preexistingAuthUsersUntouched:true,triggersActive:true,productionWebhookEvents:0,productionWrites:false,providerCalls:Number(metrics.llm_calls)})}\n`, {encoding:"utf8",mode:0o600});
  const cleanup = await cleanupSyntheticRun(ids);
  appendCleanupEvidence(runId, ids, cleanup, true);
  query(`ALTER TABLE public.appointment_push_events ENABLE TRIGGER "admin-web-push";`);
  externalWebhookTriggerDisabled = false;
  assertWebhookReady(readWebhookState());
  const ctx026Closeout = ctx026Result ? recordCtx026Approval(ctx026Result, cleanup, runId) : null;
  console.log(JSON.stringify({result:"passed",runId,total:summary.total,passed:summary.passed,failed:summary.failed,
    sourceSha256:summary.sourceSha256,functionVersion:summary.functionVersion,
    isolatedLedger:metrics,evidencePath,createdSyntheticAuthUsers:created.length,preexistingAuthUsersUntouched:true,
    providerCalls:Number(metrics.llm_calls),neurons:Number(metrics.daily_used),productionWrites:false,authenticatedNonAdminRlsPassed:true,cleanupVerified:true,
    ...(ctx026Closeout ? {ctx026Matrix:ctx026Closeout.counts} : {}),syntheticAuthIds:created.map(({id,role})=>({id,role})),syntheticRecordIds:fixtureIds}));
} catch (error) {
  const ids = created.map((user) => user.id);
  let cleanupError = null;
  try {
    const cleanup = await cleanupSyntheticRun(ids);
    appendCleanupEvidence(runId, ids, cleanup, true);
  } catch (caughtCleanupError) {
    const safeReason=typeof caughtCleanupError?.message==="string"
      ? caughtCleanupError.message.match(/Synthetic fixture rollback failed \([^)]*\)(?:: ERROR: [^;]{1,180})?/)?.[0]??null
      : null;
    const failure={stage:caughtCleanupError?.cleanupStage??"unknown",errorClass:caughtCleanupError?.name??"unknown",safeReason};
    appendCleanupEvidence(runId, ids, null, false, failure);
    cleanupError = new Error(`Local isolated E2E failed and scoped fixture cleanup needs recovery; run ${runId}; stage ${failure.stage}; class ${failure.errorClass}${safeReason?`; ${safeReason}`:""}.`);
  }
  if (externalWebhookTriggerDisabled) {
    try {
      query(`ALTER TABLE public.appointment_push_events ENABLE TRIGGER "admin-web-push";`);
      externalWebhookTriggerDisabled = false;
      assertWebhookReady(readWebhookState());
    } catch {
      const restoreFailure={stage:"external-webhook-trigger-restore",errorClass:"DatabaseRestoreError"};
      appendCleanupEvidence(runId,ids,null,false,restoreFailure);
      throw new Error(`Local isolated E2E failed and the scoped webhook safety trigger could not be restored; run ${runId}.`);
    }
  }
  if (cleanupError) throw cleanupError;
  throw error;
}
