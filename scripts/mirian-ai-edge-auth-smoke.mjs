import assert from "node:assert/strict";
import {classifyMirianAiEdgeReadiness} from "./mirian-ai-edge-readiness.mjs";

const apiUrl = process.env.SUPABASE_URL ?? "http://127.0.0.1:54321";
assert.equal(new URL(apiUrl).origin, "http://127.0.0.1:54321", "Edge smoke must remain on the local isolated Supabase API.");
const endpoint = `${apiUrl}/functions/v1/mirian-ai`;
const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const email = process.env.MIRIAN_AI_TEST_ADMIN_EMAIL;
const password = process.env.MIRIAN_AI_TEST_ADMIN_PASSWORD;
assert.ok(publishableKey && /@homolog\.invalid$/.test(email ?? "") && password, "Synthetic local admin credentials are required.");
const headers = {apikey: publishableKey, "content-type": "application/json; charset=utf-8"};
const login = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers,
  body: JSON.stringify({email, password}),
  signal: AbortSignal.timeout(15000),
});
assert.equal(login.status, 200, "Synthetic local admin login failed before authenticated Edge readiness probe.");
const session = await login.json();
assert.equal(typeof session.access_token, "string");

let ready = false;
let attempts = 0;
let lastStatus = null;
let lastClassification = "not-attempted";
for (attempts = 1; attempts <= 20; attempts += 1) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {...headers, authorization: `Bearer ${session.access_token}`},
    body: JSON.stringify({mode: "chat", messages: [{role: "user", content: "Qual minha próxima cliente?"}]}),
    signal: AbortSignal.timeout(10000),
  });
  lastStatus = response.status;
  const body = await response.json().catch(() => null);
  lastClassification = classifyMirianAiEdgeReadiness({
    status: response.status,
    body,
    sourceDigestHeader: response.headers.get("x-mirian-ai-source-sha256"),
    versionHeader: response.headers.get("x-mirian-ai-function-version"),
  });
  if (lastClassification === "ready") {
    ready = true;
    break;
  }
  if (lastClassification !== "retry-cold-gateway") break;
  if (attempts < 20) await new Promise((resolve) => setTimeout(resolve, 500));
}
assert.ok(ready, `Authenticated provider-free Edge readiness failed (attempts=${attempts}, status=${lastStatus}, class=${lastClassification}).`);
const anonymous = await fetch(endpoint, {
  method: "POST",
  headers,
  body: JSON.stringify({mode: "chat"}),
  signal: AbortSignal.timeout(15000),
});
assert.equal(anonymous.status, 401, "Warm Edge Function must reject requests without an authenticated Supabase session.");
console.log(JSON.stringify({edgeFunctionStarted: true, anonymousRequestDenied: true, authenticatedReadReady: true, warmupAttempts: attempts, providerInference: false, productionWrites: false}));
