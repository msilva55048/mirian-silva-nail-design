import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const runner = await readFile(new URL("../../scripts/mirian-ai-local-fixture-e2e.mjs", import.meta.url), "utf8");
const recovery = await readFile(new URL("../../scripts/mirian-ai-webhook-recovery.mjs", import.meta.url), "utf8");

test("isolated write campaigns suppress only the outbound production webhook", () => {
  assert.match(runner, /assertWebhookReady\(\{triggerCount:preflight\.webhook_trigger,enabledCount:preflight\.webhook_trigger_enabled,pgNetCount:preflight\.pg_net_extension\}\)/);
  assert.match(runner, /t\.tgname='admin-web-push'[\s\S]*?t\.tgfoid='supabase_functions\.http_request\(\)'::regprocedure/);
  assert.match(runner, /DISABLE TRIGGER "admin-web-push"/);
  assert.match(runner, /ENABLE TRIGGER "admin-web-push"/);
  assert.match(runner, /externalWebhookTriggerDisabled\s*=\s*false/);
  assert.match(recovery,/Refuse webhook recovery outside the named isolated project/);
  assert.match(recovery,/assertWebhookReady\(after\)/);
});

test("fixture cleanup removes only events written by generated run identities", () => {
  assert.match(runner, /DELETE FROM public\.appointment_push_events WHERE actor_user_id IN \('\$\{adminId\}'::uuid,'\$\{clientAId\}'::uuid,'\$\{clientBId\}'::uuid\)/);
  assert.match(runner, /'run_push_events',[\s\S]*?where actor_user_id in \(\$\{idList\}\)/);
});
