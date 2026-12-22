import {createHash} from "node:crypto";
import {copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import path from "node:path";

const repo = process.cwd();
const dest = path.resolve(process.argv[2] ?? "");
const runnerTemp = path.resolve(process.env.RUNNER_TEMP ?? "");
if (!process.argv[2] || !runnerTemp || dest === repo || !dest.startsWith(`${runnerTemp}${path.sep}`)) {
  throw new Error("The temporary Supabase stack must be isolated under RUNNER_TEMP.");
}
const migrationSource = path.join(repo, "frontend/supabase/migrations");
const migrationFiles = readdirSync(migrationSource).filter((name) => name.endsWith(".sql")).sort();
const ai = migrationFiles.filter((name) => name.includes("mirian_ai"));
const requiredAi = [
  "20261129180000_mirian_ai_foundation.sql",
  "20261129193000_mirian_ai_cloudflare_bge_m3_budget.sql",
  "20261202150000_mirian_ai_execution_safety.sql",
  "20261210190000_mirian_ai_knowledge_privilege_hardening.sql",
  "20261211140130_mirian_ai_neuron_reservation_lifecycle.sql",
  "20261211140645_mirian_ai_knowledge_freshness.sql",
  "20261212120000_mirian_ai_private_table_privilege_hardening.sql",
  "20261212130000_mirian_ai_service_only_budget_rpc.sql",
  "20261222160000_mirian_ai_pending_action_lifecycle.sql",
  "20261222170000_mirian_ai_admin_only.sql",
].sort();
if (JSON.stringify(ai) !== JSON.stringify(requiredAi)) {
  throw new Error(`Mirian AI migration set does not match the ten reviewed migrations: ${ai.length} found.`);
}
const requiredMain = [
  "20261203160000_reserve_dynamic_lunch_slot.sql",
  "20261204185603_admin_personal_schedule_blocks.sql",
  "20261204185713_close_personal_block_bypasses.sql",
  "20261212140000_admin_delete_appointment_expected_status.sql",
];
for (const name of requiredMain) if (!migrationFiles.includes(name)) throw new Error(`Current-main migration missing: ${name}`);
const versions = migrationFiles.map((name) => name.slice(0, 14));
if (versions.some((version) => !/^\d{14}$/.test(version)) || new Set(versions).size !== versions.length) {
  throw new Error("Migration filenames contain an invalid or duplicate version; refusing to apply an ambiguous history.");
}
const supabaseDir = path.join(dest, "supabase");
const migrationsDir = path.join(supabaseDir, "migrations");
mkdirSync(migrationsDir, {recursive: true});
for (const dir of ["mirian-ai", "_shared", "admin-reset-client-password"]) {
  mkdirSync(path.join(supabaseDir, "functions", dir), {recursive: true});
}
const functionSourceRoot = path.join(repo, "frontend/supabase/functions");
const functionRuntimeFiles = ["deno.json", "deno.lock", "sourceFingerprint.ts"];
for (const name of functionRuntimeFiles) {
  const source = path.join(functionSourceRoot, name);
  if (!readFileSync(source).length) throw new Error(`Required Edge runtime config is empty: ${name}.`);
  copyFileSync(source, path.join(supabaseDir, "functions", name));
}
writeFileSync(path.join(supabaseDir, "config.toml"), [
  'project_id = "mirian-ai-functional-homologation"', "", "[db]", "major_version = 17", "", "[analytics]", "enabled = false", "", "[functions.mirian-ai]", "verify_jwt = true", "", "[functions.admin-reset-client-password]", "verify_jwt = true", "",
].join("\n"), {mode: 0o600});
const adminIdentityMigration = "20260901000000_admin_web_push.sql";
const syntheticAdminEmail = "mirian-ai-admin@homolog.invalid";
const syntheticAdminId = "11111111-1111-4111-8111-111111111111";
for (const name of migrationFiles) {
  const source = readFileSync(path.join(migrationSource, name), "utf8");
  const emailLiterals = [...new Set(source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [])];
  if (name === adminIdentityMigration) {
    if (emailLiterals.length !== 1) throw new Error("Admin identity migration did not contain exactly one identity; refusing to start with uncertain auth fixture.");
    writeFileSync(path.join(migrationsDir, name), source.replaceAll(emailLiterals[0], syntheticAdminEmail), {mode: 0o600});
  } else {
    writeFileSync(path.join(migrationsDir, name), source, {mode: 0o600});
  }
}
const bootstrap = `create extension if not exists pg_cron;
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.client_profiles (
  id uuid primary key,
  user_id uuid unique references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  email text not null default '',
  phone_digits text not null default '',
  whatsapp_opt_in boolean not null default false,
  profile_photo_path text,
  admin_hidden_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace function public.get_my_client_profile()
returns table (
  id uuid,
  full_name text,
  phone text,
  email text,
  phone_digits text,
  user_id uuid
)
language sql stable security definer
set search_path = public, auth, pg_temp
as $function$
  select cp.id, cp.full_name, cp.phone, cp.email, cp.phone_digits, cp.user_id
  from public.client_profiles cp
  where cp.user_id = auth.uid()
  limit 1;
$function$;
create table if not exists public.services (
  id bigint generated by default as identity primary key,
  name text not null,
  description text not null default '',
  duration_minutes integer not null default 60,
  price_cents integer not null default 0,
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  client_name text not null,
  client_phone text not null default '',
  client_email text not null default '',
  musical_taste text,
  client_hidden boolean not null default false,
  service_name text not null,
  appointment_date date not null,
  start_time time not null,
  end_time time,
  duration_minutes integer not null default 60,
  status text not null default 'pending',
  client_id uuid references public.client_profiles(id) on delete set null,
  service_id bigint references public.services(id) on delete set null,
  price_cents integer not null default 0,
  original_price_cents integer not null default 0,
  referral_discount_percent integer,
  referral_reward_id uuid,
  is_referred_first_appointment boolean not null default false,
  confirmation_sent_at timestamptz,
  is_paid boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace view public.occupied_appointments as
select id, appointment_date, start_time, duration_minutes, status
from public.appointments;
create table if not exists public.client_referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_client_id uuid references public.client_profiles(id) on delete cascade,
  referred_client_id uuid references public.client_profiles(id) on delete cascade,
  referral_code text not null default '',
  status text not null default 'pending',
  qualified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.referral_rewards (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.client_profiles(id) on delete cascade,
  referral_id uuid not null references public.client_referrals(id) on delete cascade,
  discount_percent integer not null default 30,
  status text not null default 'available',
  earned_at timestamptz not null default now(),
  reserved_at timestamptz,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.client_anamnesis (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique references public.client_profiles(id) on delete cascade,
  birth_date date,
  referral text,
  pregnant text,
  diabetes text,
  bariatric text,
  chemotherapy text,
  thyroid text,
  nail_biting text,
  allergies text,
  mycosis text,
  continuous_medication text,
  cleaning_products text,
  profession text,
  work_schedule text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  block_date date not null,
  start_time time,
  end_time time,
  reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.schedule_time_overrides (
  id bigint generated by default as identity primary key,
  override_date date not null,
  start_time time not null,
  end_time time,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.business_closures (
  id uuid primary key default gen_random_uuid(),
  start_date date not null,
  end_date date not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.whatsapp_notifications (
  id uuid primary key default gen_random_uuid(),
  appointment_id bigint,
  notification_type text,
  template_name text,
  client_id uuid references public.client_profiles(id) on delete set null,
  phone text,
  message text not null default '',
  status text not null default 'pending',
  scheduled_at timestamptz,
  scheduled_for timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '${syntheticAdminId}', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', '${syntheticAdminEmail}', '',
  now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
  now(), now()
) on conflict (id) do nothing;
create or replace function public.admin_create_client_appointment(
  p_client_profile_id uuid,
  p_client_name text,
  p_client_phone text,
  p_client_email text,
  p_service_name text,
  p_appointment_date date,
  p_start_time time without time zone,
  p_duration_minutes integer,
  p_price_cents integer
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public
as $admin_rpc$
declare
  v_service public.services%rowtype;
  v_appointment_id uuid;
begin
  select * into v_service from public.services where name = p_service_name limit 1;
  if not found then
    raise exception 'Configuração inválida do serviço.';
  end if;
    if p_client_profile_id is not null then
      null;
    end if;
    insert into public.client_profiles (id, full_name, phone, email, user_id, phone_digits)
    values (p_client_profile_id, p_client_name, p_client_phone, p_client_email, p_client_profile_id, p_client_phone);
    insert into public.appointments (client_name, client_phone, client_email, service_name, appointment_date, start_time, duration_minutes, status, client_id, price_cents)
    values (p_client_name, p_client_phone, p_client_email, p_service_name, p_appointment_date, p_start_time, p_duration_minutes, 'pending', p_client_profile_id, p_price_cents)
    returning id into v_appointment_id;
  return jsonb_build_object('id', v_appointment_id);
end;
$admin_rpc$;
insert into public.admin_users (user_id) values ('${syntheticAdminId}')
on conflict (user_id) do nothing;
create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select exists (select 1 from public.admin_users where user_id = auth.uid()) $$;
create or replace function public.is_mirian_admin()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select public.is_admin() $$;
`;

writeFileSync(path.join(migrationsDir, "00000000000001_homolog_admin_prerequisite.sql"), bootstrap, {mode: 0o600});
for (const dir of ["mirian-ai", "_shared", "admin-reset-client-password"]) {
  for (const entry of readdirSync(path.join(functionSourceRoot, dir), {withFileTypes: true})) {
    if (!entry.isFile()) continue;
    copyFileSync(path.join(functionSourceRoot, dir, entry.name), path.join(supabaseDir, "functions", dir, entry.name));
  }
}
const sha = (file) => createHash("sha256").update(requireBytes(file)).digest("hex");
function requireBytes(file) { return readFileSync(file); }
const report = {
  schemaOnlyBaselineUploaded: false,
  sourceMigrationsReplayedFromEmptyDatabase: true,
  sourceMigrationCount: migrationFiles.length,
  edgeRuntimeFilesCopied: functionRuntimeFiles,
  aiMigrationsAppliedOnce: ai.map((name) => ({name, sha256: sha(path.join(migrationSource, name))})),
  currentMainBusinessDeltasAppliedOnce: requiredMain.map((name) => ({name, sha256: sha(path.join(migrationSource, name))})),
  productionLunchMigrationVersion: "20261203185758",
  localSourceLunchMigrationVersion: "20261203160000",
  migrationVersionReconciliation: "fresh isolated database applies the single source migration file once; production ledger was read-only evidence only",
  duplicateVersionCount: 0,
  postgresMajor: 17,
  fictionalSeedOnly: true,
  productionDatabaseUsed: false,
};
writeFileSync(path.join(dest, "migration-reconciliation.json"), JSON.stringify(report, null, 2), {mode: 0o600});
console.log(JSON.stringify({sourceMigrationCount: migrationFiles.length, aiMigrations: ai.length, currentMainDeltas: requiredMain.length, postgresMajor: 17, productionDatabaseUsed: false, structuralBaselineUploaded: false}));
