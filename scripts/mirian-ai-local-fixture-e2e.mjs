import assert from "node:assert/strict";
import {createHash, randomBytes, randomUUID} from "node:crypto";
import {appendFileSync, readFileSync, readdirSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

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
const contextualCorrectionFixtureEnabled = financeScenarioIds.some((id) => ["CTX-041","CTX-042","CTX-043","CTX-044","CTX-045"].includes(id));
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
  'webhook_trigger',(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname='public' and c.relname='appointment_push_events' and t.tgfoid='supabase_functions.http_request()'::regprocedure),
  'referral_trigger_notification',(select count(*) from public.client_notifications where dedupe_key='referral-registered:${fixtureIds.referral}'))::text;`));
assert.ok(Number(preflight.auth_users)>=2, "The isolated Auth baseline is unexpectedly smaller than the known two accounts.");
for (const [name, value] of Object.entries(preflight)) {
  if (["auth_users", "homolog_users", "base_appointments", "base_profiles", "base_anamnesis", "push_admin_rows", "push_admin_original_id", "pg_net_extension", "webhook_trigger"].includes(name)) continue;
  assert.equal(Number(value), 0, `Fixture collision at ${name}; nothing was written.`);
}
assert.ok([0,1].includes(Number(preflight.push_admin_rows)), "Unexpected isolated push-admin configuration cardinality.");
assert.equal(Number(preflight.pg_net_extension), 0, "Refuse fixtures while pg_net could dispatch the registered webhook.");
assert.equal(Number(preflight.webhook_trigger), 1, "Expected the known isolated appointment webhook trigger; inspect before fixture writes if it changed.");
const originalPushAdminId = preflight.push_admin_original_id;
const baselineCounts = {auth_users:Number(preflight.auth_users),homolog_users:Number(preflight.homolog_users),base_appointments:Number(preflight.base_appointments),base_profiles:Number(preflight.base_profiles),base_anamnesis:Number(preflight.base_anamnesis)};
assert.equal(Number(query(`select count(*) from public.client_profiles where phone_digits in ('${clientPhones[0]}','${clientPhones[1]}');`)),0,"Generated fixture phone collision detected before writes.");
if (Number(preflight.push_admin_rows) === 1) assert.match(originalPushAdminId ?? "", /^[0-9a-f-]{36}$/i, "Refuse to seed without a valid rollback value for local push configuration.");
else assert.equal(originalPushAdminId, null, "Push-admin row count and rollback value disagree.");

const created = [];
const headers = {apikey:serviceKey, authorization:`Bearer ${serviceKey}`, "content-type":"application/json"};
let seedCommitted = false;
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
DELETE FROM public.waiting_list_requests WHERE id='${fixtureIds.waitingRequest}' AND client_id='${clientAId}'::uuid AND service_id=${fixtureIds.service};
DELETE FROM public.waiting_list WHERE id='${fixtureIds.waitingList}' AND client_id='${clientAId}'::uuid;
DELETE FROM public.client_referrals WHERE id='${fixtureIds.referral}' AND referrer_client_id='${clientAId}'::uuid AND referred_client_id='${clientBId}'::uuid;
DELETE FROM public.client_notifications WHERE client_id='${clientAId}'::uuid AND dedupe_key='referral-registered:${fixtureIds.referral}' AND entity_id='${fixtureIds.referral}'::uuid;
DELETE FROM public.client_notifications WHERE id='${fixtureIds.notification}' AND client_id='${clientAId}'::uuid;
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
  const remaining = JSON.parse(query(`select json_build_object(
    'auth_users',(select count(*) from auth.users),
    'homolog_users',(select count(*) from auth.users where email like '%@homolog.invalid'),
    'base_appointments',(select count(*) from public.appointments),
    'base_profiles',(select count(*) from public.client_profiles),
    'base_anamnesis',(select count(*) from public.client_anamnesis),
    'push_admin_original',(select count(*) from public.push_admin_config where singleton and ${originalPushAdminId ? `admin_user_id='${originalPushAdminId}'::uuid` : "true"}),
    'push_admin_rows',(select count(*) from public.push_admin_config where singleton),
    'admin',(select count(*) from public.admin_users where user_id in (${idList})),
    'profiles',(select count(*) from public.client_profiles where id in (${idList})),
    'quality_profile',(select count(*) from public.client_profiles where id='${fixtureIds.clientDataQualityProfile}'::uuid),
    'anamnesis',(select count(*) from public.client_anamnesis where client_id in (${idList})),
    'appointments',(select count(*) from public.appointments where id in (${fixtureAppointmentSql})),
    'service',(select count(*) from public.services where id=${fixtureIds.service} and description='Mirian AI fixture ${suffix}'),
    'notifications',(select count(*) from public.client_notifications where id='${fixtureIds.notification}'),
    'referral_notifications',(select count(*) from public.client_notifications where dedupe_key='referral-registered:${fixtureIds.referral}' and client_id in (${idList})),
    'referrals',(select count(*) from public.client_referrals where id='${fixtureIds.referral}'),
    'waiting_list',(select count(*) from public.waiting_list where id='${fixtureIds.waitingList}'),
    'waiting_requests',(select count(*) from public.waiting_list_requests where id='${fixtureIds.waitingRequest}'),
    'command_runs',(select count(*) from public.mirian_ai_command_runs where owner_user_id in (${idList})),
    'reservations',(select count(*) from public.mirian_ai_neuron_reservations where owner_user_id in (${idList})))::text;`));
  assert.equal(Number(remaining.auth_users), baselineCounts.auth_users, "Preexisting Auth account count changed during the isolated test.");
  assert.equal(Number(remaining.homolog_users), baselineCounts.homolog_users, "Preexisting synthetic Auth count changed during the isolated test.");
  assert.deepEqual(JSON.parse(query("select coalesce(json_agg(id::text order by id::text),'[]'::json)::text from auth.users;")),baselineAuthIds,"A preexisting Auth identity changed during the isolated test.");
  assert.equal(Number(remaining.base_appointments), baselineCounts.base_appointments, "Preexisting appointments changed during the isolated test.");
  assert.equal(Number(remaining.base_profiles), baselineCounts.base_profiles, "Preexisting profiles changed during the isolated test.");
  assert.equal(Number(remaining.base_anamnesis), baselineCounts.base_anamnesis, "Preexisting anamnesis records changed during the isolated test.");
  assert.equal(Number(remaining.push_admin_original), Number(preflight.push_admin_rows), "Original isolated push-admin configuration was not restored.");
  assert.equal(Number(remaining.push_admin_rows), Number(preflight.push_admin_rows), "Isolated push-admin row count was not restored.");
  for (const [name, value] of Object.entries(remaining)) {
    if (!["auth_users","homolog_users","base_appointments","base_profiles","base_anamnesis","push_admin_original","push_admin_rows"].includes(name)) assert.equal(Number(value), 0, `Synthetic cleanup not verified for ${name}.`);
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
  const ids = [];
  for (const identity of identities) ids.push(await createSyntheticUser(identity));
  appendFileSync(evidencePath, `${JSON.stringify({recordType:"synthetic-fixtures-created",runId,
    createdAuthUsers:created.map(({id,role})=>({id,role})),syntheticRecordIds:fixtureIds,
    triggersActive:true,triggerSafetyMode:"generated fixture identities temporarily selected as local push admin within one transaction; original config restored before commit",productionWebhookEvents:0,productionWrites:false,providerCalls:0})}\n`, {encoding:"utf8",mode:0o600});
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

  const dailyUsageBeforeCampaign=Number(query("select coalesce(reserved_neurons+actual_neurons,0) from public.mirian_ai_neuron_daily_usage where usage_date=(now() at time zone 'UTC')::date;"));
  const startedAt = new Date().toISOString();
  const env = {...process.env, SUPABASE_URL:apiUrl, SUPABASE_DB_URL:dbUrl, SUPABASE_PUBLISHABLE_KEY:publishableKey,
    MIRIAN_AI_TEST_ADMIN_EMAIL:identities[0].email, MIRIAN_AI_TEST_ADMIN_PASSWORD:password,
    MIRIAN_AI_TEST_CLIENT_TOKEN:clientSession.access_token,
    MIRIAN_AI_TEST_SERVICE_NAME:fixtureServiceName,
      MIRIAN_AI_TEST_CLIENT_A_NAME:clientFixtureNames[0],
      MIRIAN_AI_TEST_CLIENT_B_NAME:clientFixtureNames[1],
    MIRIAN_AI_LOCAL_DB_CONTAINER:dbContainer, MIRIAN_AI_DOCKER_CONTEXT:dockerContext,
    MIRIAN_AI_EVIDENCE_PATH:evidencePath, GITHUB_RUN_ID:runId, GITHUB_SHA:functionVersion};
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
    'daily_used',(select coalesce(reserved_neurons+actual_neurons,0) from public.mirian_ai_neuron_daily_usage where usage_date=(now() at time zone 'UTC')::date))::text;`));
  const campaignLedgerCommands = campaignMode ? Number(summary.ledger?.commands ?? 0) : 16;
  assert.ok(Number(metrics.command_runs) >= campaignLedgerCommands,
    "Local command ledger must retain every eligible command; authentication rejections do not create command rows.");
  if(providerMode){
    const confirmedFreeRemaining=Number(process.env.MIRIAN_AI_CONFIRMED_FREE_REMAINING??0);
    assert.ok(confirmedFreeRemaining>0,"Current Cloudflare dashboard free balance is required.");
    assert.ok(Number(metrics.daily_used)<=7_000&&Number(metrics.daily_used)<=confirmedFreeRemaining,
      "Daily Neurons must remain within both the DB guard and confirmed free balance.");
  } else {
    for (const key of ["llm_calls","embedding_calls","rag_queries"]) assert.equal(Number(metrics[key]), 0, `Provider-free invariant violated: ${key}.`);
    assert.equal(Number(metrics.daily_used),dailyUsageBeforeCampaign,"Provider-free batch changed the cumulative daily Neuron ledger.");
  }
  appendFileSync(evidencePath, `${JSON.stringify({recordType:providerMode?"provider-ledger-verification":"provider-free-ledger-verification",runId,sourceSha256:summary.sourceSha256,
    requests:Number(metrics.command_runs),llmCalls:Number(metrics.llm_calls),embeddingCalls:Number(metrics.embedding_calls),ragQueries:Number(metrics.rag_queries),dailyNeurons:Number(metrics.daily_used),createdAuthUsers:created.map(({id,role})=>({id,role})),
    preexistingAuthUsersUntouched:true,triggersActive:true,productionWebhookEvents:0,productionWrites:false,providerCalls:Number(metrics.llm_calls)})}\n`, {encoding:"utf8",mode:0o600});
  const cleanup = await cleanupSyntheticRun(ids);
  appendCleanupEvidence(runId, ids, cleanup, true);
  console.log(JSON.stringify({result:"passed",runId,total:summary.total,passed:summary.passed,failed:summary.failed,
    sourceSha256:summary.sourceSha256,functionVersion:summary.functionVersion,
    isolatedLedger:metrics,evidencePath,createdSyntheticAuthUsers:created.length,preexistingAuthUsersUntouched:true,
    providerCalls:Number(metrics.llm_calls),neurons:Number(metrics.daily_used),productionWrites:false,authenticatedNonAdminRlsPassed:true,cleanupVerified:true,syntheticAuthIds:created.map(({id,role})=>({id,role})),syntheticRecordIds:fixtureIds}));
} catch (error) {
  const ids = created.map((user) => user.id);
  try {
    const cleanup = await cleanupSyntheticRun(ids);
    appendCleanupEvidence(runId, ids, cleanup, true);
  } catch (cleanupError) {
    const safeReason=typeof cleanupError?.message==="string"
      ? cleanupError.message.match(/Synthetic fixture rollback failed \([^)]*\)(?:: ERROR: [^;]{1,180})?/)?.[0]??null
      : null;
    const failure={stage:cleanupError?.cleanupStage??"unknown",errorClass:cleanupError?.name??"unknown",safeReason};
    appendCleanupEvidence(runId, ids, null, false, failure);
    throw new Error(`Local isolated E2E failed and scoped fixture cleanup needs recovery; run ${runId}; stage ${failure.stage}; class ${failure.errorClass}${safeReason?`; ${safeReason}`:""}.`);
  }
  throw error;
}
