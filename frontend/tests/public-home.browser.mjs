// Visual and interaction regression for the unauthenticated client entry.
// All Supabase traffic is intercepted with synthetic service fixtures; mutations fail closed.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";

process.env.VITE_SUPABASE_URL = "http://mirian-public-home-test.localhost:54321";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "synthetic-public-home-key";
process.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
process.env.VITE_MIRIAN_AI_ENVIRONMENT = "isolated";

const api = process.env.VITE_SUPABASE_URL;
const services = [
    {id: 101, name: "Serviço sintético A", description: "Descrição sintética A", duration_minutes: 60, price_cents: 10000, display_order: 1},
    {id: 102, name: "Serviço sintético B", description: "Descrição sintética B", duration_minutes: 90, price_cents: 15000, display_order: 2},
    {id: 103, name: "Serviço sintético C", description: "Descrição sintética C", duration_minutes: 45, price_cents: 8000, display_order: 3},
];
const server = await createServer({server: {host: "127.0.0.1", port: 5192, strictPort: true}});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch({channel: "msedge", headless: true});
const artifacts = fileURLToPath(new URL("../node_modules/.cache/public-home/", import.meta.url));
await mkdir(artifacts, {recursive: true});
const results = [];

try {
    for (const viewport of [{width: 320, height: 568}, {width: 390, height: 844}, {width: 768, height: 900}, {width: 1440, height: 900}]) {
        const context = await browser.newContext({viewport, serviceWorkers: "block"});
        const writes = [];
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        await context.route("**/*", async (route) => {
            const request = route.request();
            const url = new URL(request.url());
            if (url.origin === origin) return route.continue();
            if (url.origin !== api) return route.abort();
            if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers: {"access-control-allow-origin": "*", "access-control-allow-methods": "GET, HEAD, OPTIONS", "access-control-allow-headers": "*"}});
            if (request.method() !== "GET" && request.method() !== "HEAD") {
                writes.push({method: request.method(), path: url.pathname});
                return route.fulfill({status: 403, contentType: "application/json", headers: {"access-control-allow-origin": "*"}, body: JSON.stringify({message: "synthetic test: write blocked"})});
            }
            const headers = {"access-control-allow-origin": "*"};
            if (url.pathname.endsWith("/rest/v1/services")) return route.fulfill({status: 200, contentType: "application/json", headers, body: JSON.stringify(services)});
            if (url.pathname.endsWith("/user")) return route.fulfill({status: 401, contentType: "application/json", headers, body: JSON.stringify({message: "synthetic unauthenticated session"})});
            return route.fulfill({status: 200, contentType: "application/json", headers, body: JSON.stringify([])});
        });

        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.goto(origin);
        await page.getByRole("heading", {name: "Início", exact: true}).waitFor({state: "visible"});
        await page.getByText("Descrição sintética A", {exact: true}).waitFor({state: "visible"});
        assert.equal(await page.locator(".public-service-row").count(), 3);
        assert.equal(await page.getByText("Descrição sintética A", {exact: true}).count(), 1);
        assert.equal(await page.getByRole("heading", {name: "Seu próximo horário", exact: true}).count(), 1);
        assert.equal(await page.getByRole("button", {name: "Ver meus horários", exact: true}).count(), 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `horizontal overflow at ${viewport.width}`);
        await page.screenshot({path: `${artifacts}/public-home-${viewport.width}x${viewport.height}.png`, fullPage: true});

        const auth = page.locator(".client-modal--auth");
        await page.getByRole("button", {name: "Criar conta / Entrar", exact: true}).click();
        await auth.waitFor({state: "visible"});
        assert.equal(await auth.getByLabel("Nome completo", {exact: true}).count(), 1);
        assert.equal(await auth.getByLabel("Telefone / WhatsApp", {exact: true}).count(), 1);
        assert.equal(await auth.getByLabel("E-mail", {exact: true}).count(), 1);
        assert.equal(await auth.locator('input[autocomplete="new-password"]').count(), 1);
        await page.screenshot({path: `${artifacts}/signup-${viewport.width}x${viewport.height}.png`, fullPage: false});
        await auth.getByRole("button", {name: "Entrar", exact: true}).click();
        assert.equal(await auth.getByLabel("Nome completo", {exact: true}).count(), 0);
        assert.equal(await auth.getByLabel("Telefone / WhatsApp", {exact: true}).count(), 0);
        assert.equal(await auth.getByLabel("E-mail", {exact: true}).count(), 1);
        assert.equal(await auth.locator('input[autocomplete="current-password"]').count(), 1);
        assert.equal(await auth.getByRole("button", {name: "Esqueci minha senha", exact: true}).count(), 1);
        await page.screenshot({path: `${artifacts}/login-${viewport.width}x${viewport.height}.png`, fullPage: false});
        await auth.locator(".client-modal__close").click();

        await page.getByRole("button", {name: "Ver meus horários", exact: true}).click();
        await auth.waitFor({state: "visible"});
        assert.equal(await auth.getByLabel("E-mail", {exact: true}).count(), 1);
        await auth.locator(".client-modal__close").click();
        await page.getByRole("button", {name: "Entrar para agendar Serviço sintético A", exact: true}).click();
        await auth.waitFor({state: "visible"});
        assert.equal(await auth.getByLabel("E-mail", {exact: true}).count(), 1);
        assert.equal(await auth.locator('input[autocomplete="current-password"]').count(), 1);
        assert.deepEqual(writes, [], "public page attempted a backend write");
        assert.deepEqual(errors, []);
        results.push({...viewport, fixtureServices: services.length, loginFieldsPreserved: true, publicServiceAction: "existing login dialog", writes: writes.length});
        await context.close();
    }
    console.log(JSON.stringify({passed: results.length, results}, null, 2));
} finally {
    await browser.close();
    await server.close();
}
