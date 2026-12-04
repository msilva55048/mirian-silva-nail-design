import {appendFileSync} from "node:fs";
const account = process.env.MIRIAN_AI_CLOUDFLARE_ACCOUNT_ID;
const aiToken = process.env.MIRIAN_AI_CLOUDFLARE_API_TOKEN;
const analyticsToken = process.env.MIRIAN_AI_CLOUDFLARE_ANALYTICS_TOKEN;
if (!account || !aiToken || !analyticsToken) { console.log("LIVE_MODEL_TEST_BLOCKED: scoped Cloudflare secrets are unavailable; no inference was sent."); if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "ready=false\n"); process.exit(0); }
const base = "https://api.cloudflare.com/client/v4";
async function readJson(url, token, method = "GET", body) {
  const response = await fetch(url, {method, headers: {authorization: `Bearer ${token}`, "content-type": "application/json"}, ...(body ? {body: JSON.stringify(body)} : {}), signal: AbortSignal.timeout(15000)});
  let data; try { data = await response.json(); } catch { throw new Error(`Cloudflare API returned invalid JSON (${response.status}).`); }
  if (!response.ok || data.success === false || data.errors?.length) throw new Error(`Cloudflare preflight failed (${response.status}); details withheld.`);
  return data;
}
const ids = ["@cf/zai-org/glm-4.7-flash", "@cf/baai/bge-m3"];
for (const id of ids) {
  const url = `${base}/accounts/${encodeURIComponent(account)}/ai/models/search?search=${encodeURIComponent(id)}`;
  const data = await readJson(url, aiToken);
  if (!JSON.stringify(data.result).includes(id)) throw new Error(`Required Workers AI model is not available to this account: ${id}.`);
}
const now = new Date();
const day = now.toISOString().slice(0, 10);
const start = `${day}T00:00:00Z`;
const end = now.toISOString();
const query = `query($account: String!, $start: Time!, $end: Time!) { viewer { accounts(filter: {accountTag: $account}) { aiInferenceAdaptiveGroups(limit: 1000, filter: {datetime_geq: $start, datetime_lt: $end}) { sum { totalNeurons } } } } }`;
const usageData = await readJson(`${base}/graphql`, analyticsToken, "POST", {query, variables: {account, start, end}});
const accounts = usageData.data?.viewer?.accounts;
if (!Array.isArray(accounts) || accounts.length !== 1 || !Array.isArray(accounts[0].aiInferenceAdaptiveGroups)) throw new Error("Could not verify account-wide Workers AI neuron usage; inference blocked.");
const used = accounts[0].aiInferenceAdaptiveGroups.reduce((sum, group) => sum + Number(group.sum?.totalNeurons ?? 0), 0);
if (!Number.isFinite(used) || used + 250 > 6750 || used + 250 > 10000) throw new Error(`Account usage ${Math.ceil(used)} plus 250 Neurons exceeds the approved free/internal safety gate; inference blocked.`);
console.log(JSON.stringify({accountModelsVerified: ids.length, neuronsAlreadyUsedUtcDay: Math.ceil(used), reservedMaximum: 250, freeAllocation: 10000, internalDailyLimit: 7000, inferenceAllowed: true, paidFallback: false}));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "ready=true\n");
