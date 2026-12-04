import assert from "node:assert/strict";
import {chromium} from "playwright";
import {buildBrowserBundle, fulfillBrowserBundle} from "./browserBundle.mjs";

const bundle = await buildBrowserBundle({entry: "tests/fixtures/mirian-ai-entry.html"});
const apiOrigin = new URL(bundle.apiUrl).origin;
const origin = "http://localhost";
const storageKey = "sb-mirian-ai-test-auth-token";
const admin = {id: "22222222-2222-4222-8222-222222222222", email: "admin-test@example.invalid", role: "authenticated", aud: "authenticated"};
const client = {id: "33333333-3333-4333-8333-333333333333", email: "client-test@example.invalid", role: "authenticated", aud: "authenticated"};
const tokenFor = (user) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url")}.test`;
const browser = await chromium.launch({headless: true, args: ["--no-sandbox", "--disable-crash-reporter", "--disable-breakpad", "--no-proxy-server"]});

async function openWithUser(user, isAdmin) {
  const context = await browser.newContext();
  const token = tokenFor(user);
  await context.addInitScript(({storageKey, token, user}) => {
    localStorage.setItem(storageKey, JSON.stringify({access_token: token, refresh_token: "test-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user}));
  }, {storageKey, token, user});
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return fulfillBrowserBundle(route, origin, bundle);
    if (url.origin !== apiOrigin) return route.abort();
    if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers: {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}});
    if (url.pathname.endsWith("/auth/v1/user")) return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify(user)});
    if (url.pathname.endsWith("/rest/v1/rpc/is_admin")) return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify(isAdmin)});
    return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify([])});
  });
  const page = await context.newPage();
  await page.goto(`${origin}${bundle.entryPath}`);
  return {context, page};
}

try {
  const {context, page} = await openWithUser(admin, true);
  const launcher = page.getByRole("button", {name: "Abrir Mirian AI"});
  await launcher.waitFor();
  await launcher.click();
  await page.getByRole("button", {name: "Falar comando"}).waitFor();
  assert.equal(await page.getByRole("button", {name: "Fechar Mirian AI"}).count(), 1);
  await page.evaluate((key) => {
    const oldValue = localStorage.getItem(key);
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", {key, oldValue, newValue: null, storageArea: localStorage}));
  }, storageKey);
  await page.getByTestId("mirian-ai-admin-entry").waitFor({state: "detached"});
  await context.close();

  const {context: clientContext, page: clientPage} = await openWithUser(client, false);
  await clientPage.waitForTimeout(250);
  assert.equal(await clientPage.getByRole("button", {name: /Mirian AI/}).count(), 0, "authenticated non-admin users never see the assistant");
  await clientContext.close();

  const anonymous = await browser.newPage();
  await anonymous.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return fulfillBrowserBundle(route, origin, bundle);
    if (url.origin !== apiOrigin) return route.abort();
    if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers: {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}});
    return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify({user: null})});
  });
  await anonymous.goto(`${origin}${bundle.entryPath}`);
  await anonymous.waitForTimeout(150);
  assert.equal(await anonymous.getByRole("button", {name: /Mirian AI/}).count(), 0, "assistant remains unavailable without authentication");
  await anonymous.close();
  console.log(JSON.stringify({authenticatedAdmin: true, nonAdminHidden: true, logoutHidesAssistant: true, anonymousHidden: true, liveLLM: false, productionWrites: false}));
} finally {
  await browser.close();
}
