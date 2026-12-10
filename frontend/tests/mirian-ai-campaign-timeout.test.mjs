import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const runner = await readFile(new URL("../../scripts/mirian-ai-provider-free-observation-campaign.mjs", import.meta.url), "utf8");
const guard = await readFile(new URL("../supabase/functions/_shared/executionGuard.ts", import.meta.url), "utf8");

test("campaign waits beyond the Edge deadline before advancing after provider requests", () => {
  assert.match(guard, /timeoutMs:\s*45_000/);
  assert.match(runner, /AbortSignal\.timeout\(50_000\)/);
  assert.doesNotMatch(runner, /AbortSignal\.timeout\(12_000\)/);
});

test("contextual appointment approvals require independent SQL and the expected Edge tool audit", () => {
  assert.match(runner, /scenario\.expected\?\.tool === "list_appointments"/);
  assert.match(runner, /'tool_audit',[\s\S]*event_type='tool'/);
  assert.match(runner, /event\.tool_name==="list_appointments"&&event\.outcome==="succeeded"/);
});
