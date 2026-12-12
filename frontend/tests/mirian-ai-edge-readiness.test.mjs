import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {classifyMirianAiEdgeReadiness} from "../../scripts/mirian-ai-edge-readiness.mjs";

const digest = "a".repeat(64);
const valid = {
  status: 200,
  body: {reply: "Leitura sintética", proposals: [], links: [], mirian_ai_version: `worktree-a8fea356-${digest}`, mirian_ai_source_sha256: digest},
  sourceDigestHeader: digest,
  versionHeader: `worktree-a8fea356-${digest}`,
};

test("authenticated Edge readiness accepts only a response bound to one loaded source identity", () => {
  assert.equal(classifyMirianAiEdgeReadiness(valid), "ready");
  assert.equal(classifyMirianAiEdgeReadiness({...valid, status: 502, body: null, sourceDigestHeader: null}), "retry-cold-gateway");
  assert.equal(classifyMirianAiEdgeReadiness({...valid, status: 502}), "http-error");
  assert.equal(classifyMirianAiEdgeReadiness({...valid, sourceDigestHeader: "b".repeat(64)}), "source-identity-mismatch");
  assert.equal(classifyMirianAiEdgeReadiness({...valid, versionHeader: "wrong-version"}), "version-identity-mismatch");
  assert.equal(classifyMirianAiEdgeReadiness({...valid, body: {...valid.body, proposals: null}}), "invalid-response");
});

test("Edge smoke warms only the deterministic next-appointment read and does not compare local version to Git SHA", async () => {
  const smoke = await readFile(new URL("../../scripts/mirian-ai-edge-auth-smoke.mjs", import.meta.url), "utf8");
  const e2e = await readFile(new URL("../../scripts/mirian-ai-next-appointment-e2e.mjs", import.meta.url), "utf8");
  const edge = await readFile(new URL("../supabase/functions/mirian-ai/index.ts", import.meta.url), "utf8");
  assert.match(smoke, /classifyMirianAiEdgeReadiness/);
  assert.match(smoke, /"Qual minha próxima cliente\?"/);
  assert.match(smoke, /providerInference: false/);
  assert.ok(smoke.indexOf("const login = await fetch") < smoke.indexOf("for (attempts = 1"));
  assert.ok(smoke.indexOf("assert.ok(ready") < smoke.indexOf("const anonymous = await fetch"),
    "Anonymous authorization assertion must run after authenticated Edge readiness, so gateway cold starts are not mistaken for auth failures.");
  assert.ok(edge.indexOf("if (isAdmin && rawLastUser && asksNextAppointment") < edge.indexOf("const provider = createMirianAiProvider"),
    "Warmup intent must resolve through the deterministic read branch before provider initialization.");
  assert.match(e2e, /body\.mirian_ai_version, `worktree-a8fea356-\$\{expectedSourceDigest\}`/);
  assert.doesNotMatch(e2e, /body\.mirian_ai_version, process\.env\.GITHUB_SHA/);
});
