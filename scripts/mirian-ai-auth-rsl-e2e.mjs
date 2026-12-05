import assert from "node:assert/strict";

const apiUrl = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.MIRIAN_AI_TEST_ADMIN_PASSWORD;
const adminEmail = process.env.MIRIAN_AI_TEST_ADMIN_EMAIL;
const adminId = process.env.MIRIAN_AI_TEST_ADMIN_ID;
const clientEmail = process.env.MIRIAN_AI_TEST_NON_ADMIN_EMAIL;
if (![apiUrl, anonKey, serviceKey, password, adminEmail, adminId, clientEmail].every(Boolean)) {
  throw new Error("Required fictional Auth/RLS test inputs are missing.");
}

async function login(email) {
  const response = await fetch(`${apiUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {apikey: anonKey, "content-type": "application/json"},
    body: JSON.stringify({email, password}),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Fictitious Auth login failed (${response.status}); response withheld.`);
  const session = await response.json();
  if (!session.access_token || !session.user?.id) throw new Error("Local Auth returned no test session.");
  return session;
}

async function rpcAdmin(token) {
  const response = await fetch(`${apiUrl}/rest/v1/rpc/is_admin`, {
    method: "POST",
    headers: {apikey: anonKey, authorization: `Bearer ${token}`, "content-type": "application/json"},
    body: "{}",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Admin role RPC failed (${response.status}).`);
  return response.json();
}

const admin = await login(adminEmail);
assert.equal(admin.user.id, adminId, "Auth must return the fixture administrator identity.");
const client = await login(clientEmail);
assert.equal(await rpcAdmin(admin.access_token), true, "the authenticated fixture user must be an admin");
assert.equal(await rpcAdmin(client.access_token), false, "the fictional client must not be an admin");

const notificationResponse = await fetch(`${apiUrl}/rest/v1/client_notifications?select=id&limit=1`, {
  headers: {apikey: serviceKey, authorization: `Bearer ${serviceKey}`},
  signal: AbortSignal.timeout(15000),
});
if (!notificationResponse.ok) throw new Error("Service role could not inspect the isolated notification fixture.");
const notifications = await notificationResponse.json();
assert.equal(notifications.length, 1, "the isolated fixture must contain one synthetic client notification");
const notificationId = notifications[0].id;

async function readNotification(token) {
  const url = new URL(`${apiUrl}/rest/v1/client_notifications`);
  url.searchParams.set("select", "id");
  url.searchParams.set("id", `eq.${notificationId}`);
  const response = await fetch(url, {
    headers: {apikey: anonKey, authorization: `Bearer ${token}`},
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Client notification RLS query failed (${response.status}).`);
  return response.json();
}

const owner = await login(process.env.MIRIAN_AI_TEST_CLIENT_EMAIL);
assert.equal((await readNotification(owner.access_token)).length, 1, "notification owner must read the isolated notification");
assert.equal((await readNotification(client.access_token)).length, 0, "another authenticated client must not read this notification");
console.log(JSON.stringify({adminAuth: true, adminRpc: true, nonAdminDenied: true, notificationOwnerRlsRead: true, nonOwnerRlsDenied: true, fictionalDataOnly: true, productionWrites: false}));
