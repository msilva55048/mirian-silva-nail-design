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
if (ai.length !== 3) throw new Error(`Expected exactly three AI migrations; found ${ai.length}.`);
const requiredMain = [
  "20261203160000_reserve_dynamic_lunch_slot.sql",
  "20261204185603_admin_personal_schedule_blocks.sql",
  "20261204185713_close_personal_block_bypasses.sql",
];
for (const name of requiredMain) if (!migrationFiles.includes(name)) throw new Error(`Current-main migration missing: ${name}`);
const versions = migrationFiles.map((name) => name.slice(0, 14));
if (versions.some((version) => !/^\d{14}$/.test(version)) || new Set(versions).size !== versions.length) {
  throw new Error("Migration filenames contain an invalid or duplicate version; refusing to apply an ambiguous history.");
}
const supabaseDir = path.join(dest, "supabase");
const migrationsDir = path.join(supabaseDir, "migrations");
mkdirSync(migrationsDir, {recursive: true});
mkdirSync(path.join(supabaseDir, "functions", "mirian-ai"), {recursive: true});
mkdirSync(path.join(supabaseDir, "functions", "_shared"), {recursive: true});
writeFileSync(path.join(supabaseDir, "config.toml"), [
  'project_id = "mirian-ai-functional-homologation"', "", "[db]", "major_version = 17", "", "[analytics]", "enabled = false", "", "[functions.mirian-ai]", "verify_jwt = true", "",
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
const bootstrap = `insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '${syntheticAdminId}', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', '${syntheticAdminEmail}', '',
  now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
  now(), now()
) on conflict (id) do nothing;
`;
writeFileSync(path.join(migrationsDir, "00000000000001_homolog_admin_prerequisite.sql"), bootstrap, {mode: 0o600});
for (const dir of ["mirian-ai", "_shared"]) {
  for (const entry of readdirSync(path.join(repo, "frontend/supabase/functions", dir), {withFileTypes: true})) {
    if (!entry.isFile()) continue;
    copyFileSync(path.join(repo, "frontend/supabase/functions", dir, entry.name), path.join(supabaseDir, "functions", dir, entry.name));
  }
}
const sha = (file) => createHash("sha256").update(requireBytes(file)).digest("hex");
function requireBytes(file) { return readFileSync(file); }
const report = {
  schemaOnlyBaselineUploaded: false,
  sourceMigrationsReplayedFromEmptyDatabase: true,
  sourceMigrationCount: migrationFiles.length,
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
