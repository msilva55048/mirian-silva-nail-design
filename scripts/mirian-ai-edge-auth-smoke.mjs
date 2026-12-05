import assert from "node:assert/strict";

const endpoint = "http://127.0.0.1:54321/functions/v1/mirian-ai";
const response = await fetch(endpoint, {
  method: "POST",
  headers: {"content-type": "application/json"},
  body: JSON.stringify({mode: "chat"}),
  signal: AbortSignal.timeout(15000),
});
assert.equal(response.status, 401, "Edge Function must reject requests without an authenticated Supabase session.");
console.log(JSON.stringify({edgeFunctionStarted: true, anonymousRequestDenied: true, inferenceSent: false, productionWrites: false}));
