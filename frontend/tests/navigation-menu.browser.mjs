// Browser interaction audit for the client/admin navigation menus.
// Uses synthetic local sessions and intercepts every non-local request.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";

process.env.VITE_SUPABASE_URL = "http://mirian-menu-test.localhost:54321";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "synthetic-menu-test-key";
process.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
process.env.VITE_MIRIAN_AI_ENVIRONMENT = "isolated";

const api = process.env.VITE_SUPABASE_URL;
const server = await createServer({server: {host: "127.0.0.1", port: 5191, strictPort: true}});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch({channel: "msedge", headless: true});
const results = [];
const artifacts = fileURLToPath(new URL("../node_modules/.cache/navigation-menu/", import.meta.url));
await mkdir(artifacts, {recursive: true});

try {
    for (const scope of ["client", "admin"]) {
        for (const viewport of [{width: 320, height: 568}, {width: 390, height: 844}, {width: 1440, height: 900}]) {
            const {width, height} = viewport;
            const context = await browser.newContext({viewport, serviceWorkers: "block"});
            const user = {
                id: scope === "admin" ? "synthetic-admin" : "synthetic-client",
                email: scope === "admin" ? "mirian201420@gmail.com" : "menu-client@example.invalid",
                role: "authenticated",
                aud: "authenticated",
                user_metadata: {},
            };
            const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url")}.synthetic`;
            const storageKey = `sb-${new URL(api).hostname.split(".")[0]}-auth-token`;
            await context.addInitScript(({storageKey, user, jwt}) => {
                localStorage.setItem(storageKey, JSON.stringify({access_token: jwt, refresh_token: "synthetic-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user}));
            }, {storageKey, user, jwt});
            await context.routeWebSocket(/.*/, (socket) => socket.close());
            const intercepted = [];
            await context.route("**/*", async (route) => {
                const request = route.request();
                const url = new URL(request.url());
                if (url.origin === origin) return route.continue();
                if (url.origin !== api) return route.abort();
                const resource = url.pathname.split("/").at(-1);
                intercepted.push({method: request.method(), resource});
                const json = (body) => route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify(body)});
                if (resource === "user") return json(user);
                if (resource === "token") return json({access_token: jwt, refresh_token: "synthetic-only", expires_in: 3600, user});
                if (resource === "get_my_client_profile") return json([{id: "synthetic-profile", full_name: "Cliente Sintética", phone: "48999999999", email: user.email, user_id: user.id}]);
                if (resource === "services") return json([{id: 1, name: "Serviço sintético", description: "Somente fixture", duration_minutes: 60, price_cents: 1000, display_order: 1}]);
                return json([]);
            });

            const page = await context.newPage();
            const pageErrors = [];
            page.on("pageerror", (error) => pageErrors.push(error.message));
            await page.goto(origin + (scope === "admin" ? "/admin" : "/"));
            const trigger = page.getByRole("button", {name: "Menu", exact: true});
            try {
                await trigger.waitFor({state: "visible", timeout: 10000});
            } catch (error) {
                throw new Error(`Menu not rendered for ${scope}/${width}: ${(await page.locator("body").innerText()).slice(0, 1200)}; errors=${JSON.stringify(pageErrors)}; intercepted=${JSON.stringify(intercepted)}`, {cause: error});
            }
            const navName = scope === "admin" ? "Navegação administrativa" : "Navegação da cliente";
            const nav = page.getByRole("navigation", {name: navName, exact: true});
            const labels = scope === "admin"
                ? ["Agendamentos", "Novo agendamento", "Lista de espera", "Clientes", "Financeiro", "Configuração de horários", "Configuração de serviços", "Bloquear horários"]
                : ["Perfil", "Agendamentos", "Indicação", "Lista de espera"];
            const forbiddenLabels = scope === "admin"
                ? ["Perfil", "Indicação"]
                : ["Financeiro", "Bloquear horários", "Clientes"];
            const bounds = async (locator) => locator.evaluate((element) => {
                const rect = element.getBoundingClientRect();
                return {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom};
            });

            // Keyboard opens the disclosure and moves through the DOM order to its first choice.
            await trigger.focus();
            await page.keyboard.press("Enter");
            await nav.waitFor({state: "visible"});
            assert.equal(await trigger.getAttribute("aria-expanded"), "true");
            for (const label of forbiddenLabels) assert.equal(await nav.getByRole("button", {name: label, exact: true}).count(), 0, `${scope} exposed ${label}`);
            assert.equal(await nav.getByRole("button").count(), labels.length);
            const menuRect = await bounds(nav);
            assert(menuRect.left >= 0 && menuRect.right <= width + 1 && menuRect.top >= 0 && menuRect.bottom <= height + 1, `${scope} menu outside ${width}x${height}px viewport`);
            await page.screenshot({path: `${artifacts}/${scope}-${width}x${height}.png`, fullPage: true});
            await page.keyboard.press("Tab");
            assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), labels[0], `${scope} Tab did not enter first menu option`);
            await page.keyboard.press("Escape");
            await nav.waitFor({state: "hidden"});
            assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Menu", `${scope} Escape did not restore trigger focus`);

            // Each item is selected in the rendered app; its original state dispatcher remains active.
            for (const label of labels) {
                await trigger.click();
                await nav.waitFor({state: "visible"});
                await nav.getByRole("button", {name: label, exact: true}).click();
                await nav.waitFor({state: "hidden"});
                assert.equal(await trigger.getAttribute("aria-expanded"), "false");
                assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Menu", `${scope}/${label} did not restore focus`);
                if (scope === "client") {
                    await page.getByText("Minha conta", {exact: true}).waitFor({state: "visible"});
                    await page.locator(".client-modal__close:visible").first().click();
                }
                await trigger.click();
                await nav.waitFor({state: "visible"});
                assert.equal(await nav.getByRole("button", {name: label, exact: true}).getAttribute("aria-current"), "page", `${scope}/${label} did not select its destination`);
                await page.keyboard.press("Escape");
                await nav.waitFor({state: "hidden"});
            }

            // Outside pointer closes the menu without changing profile separation.
            await trigger.click();
            await nav.waitFor({state: "visible"});
            await page.locator("body").click({position: {x: 5, y: 5}});
            await nav.waitFor({state: "hidden"});
            assert.equal(await trigger.getAttribute("aria-expanded"), "false");
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${scope} horizontal overflow at ${width}px`);
            assert.deepEqual(pageErrors, []);
            // No HTTP request reaches a backend; all API requests use an invalid synthetic origin and are intercepted.
            assert(intercepted.every(({resource}) => resource !== undefined));
            results.push({scope, ...viewport, labels: labels.length, escape: true, outsideClick: true, keyboard: true, allDestinations: true, apiMocked: true});
            await context.close();
        }
    }
    console.log(JSON.stringify({passed: results.length, results}, null, 2));
} finally {
    await browser.close();
    await server.close();
}
