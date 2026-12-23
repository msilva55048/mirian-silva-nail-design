import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {appSource} from "./support/appSource.mjs";

const migration = fs.readFileSync("supabase/migrations/20260912140000_waitlist_opportunity_push.sql", "utf8");
const dismissMigration = fs.readFileSync("supabase/migrations/20260915120000_waitlist_opportunity_dismiss.sql", "utf8");
const fn = fs.readFileSync("supabase/functions/waitlist-opportunity-push/index.ts", "utf8");
const app = appSource;
const serviceWorker = fs.readFileSync("public/push-sw.js", "utf8");

test("dispatcher de oportunidades é separado e idempotente", () => {
  assert.match(migration, /get_waitlist_opportunity_dispatch_targets/);
  assert.match(migration, /status = 'active'/);
  assert.match(migration, /o\.appointment_date between r\.week_start and r\.week_end/);
  assert.match(fn, /waitlist_push_dispatches/);
  assert.match(fn, /insertError \|\| existingError \|\| !existing/);
  assert.match(fn, /skipped\+\+;\s+continue;/);
  assert.doesNotMatch(fn, /status:\"pending\",updated_at:new Date\(\)\.toISOString\(\),last_error:null/);
  assert.match(fn, /statusCode/);
  assert.match(fn, /status === 404 \|\| status === 410/);
});

test("cron da lista de espera é independente e roda a cada minuto", () => {
  assert.match(migration, /'\* \* \* \* \*'/);
  assert.match(migration, /url := \(select decrypted_secret from vault\.decrypted_secrets where name='project_url'\) \|\| '\/functions\/v1\/waitlist-opportunity-push'/);
  // A autenticação do cron deve ser validada com a configuração operacional, não inferida desta migração.
});

test("deep-link consulta oportunidade pelo backend e registra abertura", () => {
  assert.match(app, /get_my_waitlist_opportunity/);
  assert.match(app, /mark_waitlist_opportunity_opened/);
  assert.match(app, /opportunity/);
  assert.match(app, /shouldShowOpportunityModal/);
  assert.match(app, /Vaga disponível na sua semana 💅/);
  assert.match(app, /clientOpportunity\.service_name/);
  assert.match(app, /clientOpportunity\.appointment_date/);
  assert.match(app, /clientOpportunity\.start_time/);
  assert.match(app, /Confirmar agendamento/);
  assert.match(app, /dismissClientOpportunity/);
  assert.match(app, /dismiss_waitlist_opportunity/);
  assert.match(app, /if \(clientOpportunity\) \{\s*await claimClientOpportunity\(\)/);
  assert.doesNotMatch(app, /debugOpportunity|OpportunityDebugRootBanner|Diagnóstico Opportunity/);
  const opportunityEffect = app.slice(app.indexOf('const opportunityId ='), app.indexOf('async function claimClientOpportunity'));
  assert.doesNotMatch(opportunityEffect, /setClientAccountSection\("appointments"\);/);
  assert.doesNotMatch(opportunityEffect, /setShowClientAccount\(true\);/);
});

test("deep-link de opportunity tem prioridade sobre section=appointments", () => {
  const opportunityEffect = app.slice(app.indexOf('const opportunityId ='), app.indexOf('async function claimClientOpportunity'));
  assert.match(opportunityEffect, /let active = true/);
  assert.match(opportunityEffect, /if \(!active\) return;[\s\S]*setShowClientAccount\(false\);/);
  assert.match(opportunityEffect, /return \(\) => \{\s*active = false;/);
  assert.match(opportunityEffect, /queueMicrotask\(\(\) => \{\s*if \(active\) setClientOpportunityLoading\(true\);/);
  assert.match(app, /!hasOpportunityDeepLink/);
  assert.match(app, /const hasOpportunityDeepLink = Boolean\(opportunityDeepLinkId\)/);
  assert.doesNotMatch(app, /client-waitlist-opportunity/);
  assert.doesNotMatch(app, /startNewClientBooking\(\s*opportunity/);
  assert.match(dismissMigration, /status='dismissed'/);
  assert.match(dismissMigration, /dismiss_waitlist_opportunity/);
  assert.match(dismissMigration, /d\.status='dismissed'/);
});

test("notificationclick mantém navegação e fallback dentro de event.waitUntil", () => {
  assert.match(serviceWorker, /event\.waitUntil\(\(async \(\) => \{/);
  assert.match(serviceWorker, /new URL\(event\.notification\.data\?\.url \|\| "\/admin", self\.location\.origin\)\.href/);
  assert.match(serviceWorker, /await existing\.navigate\(targetUrl\)/);
  assert.match(serviceWorker, /await .*\.focus\(\)/);
  assert.match(serviceWorker, /self\.clients\.openWindow\(targetUrl\)/);
});
