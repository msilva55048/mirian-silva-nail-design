import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {assertWebhookReady,ISOLATED_DB_CONTAINER,ISOLATED_PROJECT} from "../../scripts/mirian-ai-webhook-recovery.mjs";

test("webhook fixture preflight accepts only the exact enabled trigger without pg_net",()=>{
  assertWebhookReady({triggerCount:1,enabledCount:1,pgNetCount:0});
  assert.throws(()=>assertWebhookReady({triggerCount:0,enabledCount:0,pgNetCount:0}),/Fail closed/);
  assert.throws(()=>assertWebhookReady({triggerCount:1,enabledCount:0,pgNetCount:0}),/disabled/);
  assert.throws(()=>assertWebhookReady({triggerCount:1,enabledCount:1,pgNetCount:1}),/pg_net/);
});

test("abrupt-stop recovery is scoped to one isolated DB and wrapper refuses unrestored state",async()=>{
  assert.equal(ISOLATED_PROJECT,"mirian-ai-local-homolog");
  assert.equal(ISOLATED_DB_CONTAINER,"supabase_db_mirian-ai-local-homolog");
  const wrapper=await readFile(new URL("../../scripts/mirian-ai-local-fixture-e2e.mjs",import.meta.url),"utf8");
  const recovery=await readFile(new URL("../../scripts/mirian-ai-webhook-recovery.mjs",import.meta.url),"utf8");
  assert.match(wrapper,/assertWebhookReady\(\{triggerCount:preflight\.webhook_trigger,enabledCount:preflight\.webhook_trigger_enabled,pgNetCount:preflight\.pg_net_extension\}\)/);
  assert.match(wrapper,/if \(externalWebhookTriggerDisabled\)[\s\S]*ENABLE TRIGGER/);
  assert.match(recovery,/Refuse webhook recovery outside the named isolated project/);
  assert.match(recovery,/assertWebhookReady\(after\)/);
});
