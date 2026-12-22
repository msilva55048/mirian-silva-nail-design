import assert from "node:assert/strict";
import {chromium} from "playwright";
import {buildBrowserBundle, fulfillBrowserBundle} from "./browserBundle.mjs";

const bundle = await buildBrowserBundle({entry: "tests/fixtures/mirian-ai-entry.html"});
const apiOrigin = new URL(bundle.apiUrl).origin;
const user = {id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "teste@example.invalid", role: "authenticated", aud: "authenticated"};
const token = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: Math.floor(Date.now()/1000)+3600, role: "authenticated"})).toString("base64url")}.test`;
const browser = await chromium.launch({channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-crash-reporter", "--disable-breakpad", "--no-proxy-server"]});
const origin = "http://localhost";

let admin = true;
try {
  const context = await browser.newContext();
  await context.addInitScript(({storageKey, token, user}) => {
    localStorage.setItem(storageKey, JSON.stringify({access_token: token, refresh_token: "test-only", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, token_type: "bearer", user}));
  }, {storageKey: "sb-mirian-ai-test-auth-token", token, user});
  const page = await context.newPage();
  const appRequests = [];
  page.on("request", (request) => {
    if (request.url().startsWith(origin)) appRequests.push(new URL(request.url()).pathname);
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return fulfillBrowserBundle(route, origin, bundle);
    if (url.origin !== apiOrigin) return route.abort();
    if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers: {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}});
    if (url.pathname.endsWith("/rpc/is_admin")) return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify(admin)});
    if (url.pathname.endsWith("/auth/v1/user")) return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify(user)});
    return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify([])});
  });
  await page.goto(`${origin}${bundle.entryPath}`);
  const launcher = page.getByRole("button", {name: "Abrir Mirian AI"});
  await launcher.waitFor();
  assert.equal(appRequests.some((url) => /MirianAIAssistant-[^/]+\.js/.test(url)), false, "assistant chunk is not requested before user opens it");
  await launcher.click();
  await page.getByRole("textbox", {name: "Comando para Mirian AI"}).waitFor();
  assert.equal(appRequests.some((url) => /MirianAIAssistant-[^/]+\.js/.test(url)), true, "assistant chunk is requested after explicit open");
  assert.equal(await page.getByRole("button", {name: "Fechar Mirian AI"}).count(), 1);
  admin = false;
  const clientPage = await context.newPage();
  await clientPage.goto(`${origin}${bundle.entryPath}`);
  await clientPage.waitForResponse((response) => response.url().endsWith("/rpc/is_admin") && response.request().method() !== "OPTIONS").catch(() => null);
  await clientPage.waitForTimeout(300);
  assert.equal(await clientPage.getByRole("button", {name: /Mirian AI/}).count(), 0, "uma cliente autenticada não vê a assistente");
  await context.close();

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
  assert.equal(await anonymous.getByRole("button", {name: /Mirian AI/}).count(), 0, "assistant remains unavailable without an authenticated user");
  await anonymous.close();
  console.log(JSON.stringify({authenticatedLazyLoad: true, anonymousHidden: true, clientHidden: true, realAuth: false, liveLLM: false, productionWrites: false}));
} finally {
  await browser.close();
}
