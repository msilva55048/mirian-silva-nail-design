// Browser interaction audit for role-specific prototype navigation.
// Uses synthetic sessions and intercepts every non-local request; no backend writes occur.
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
const sampleDateObject = new Date();
sampleDateObject.setDate(sampleDateObject.getDate() + 1);
const sampleDate = `${sampleDateObject.getFullYear()}-${String(sampleDateObject.getMonth() + 1).padStart(2, "0")}-${String(sampleDateObject.getDate()).padStart(2, "0")}`;
const sampleMonth = sampleDate.slice(0, 7);
const server = await createServer({server: {host: "127.0.0.1", port: 5192, strictPort: true}});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch({channel: "msedge", headless: true});
const results = [];
const artifacts = fileURLToPath(new URL("../node_modules/.cache/navigation-menu/", import.meta.url));
await mkdir(artifacts, {recursive: true});

try {
    for (const scope of ["client", "admin"]) {
        for (const viewport of [{width: 320, height: 568}, {width: 390, height: 844}, {width: 768, height: 900}, {width: 1440, height: 900}]) {
            const {width, height} = viewport;
            const desktop = width >= 960;
            const context = await browser.newContext({viewport, serviceWorkers: "block"});
            const user = {id: scope === "admin" ? "synthetic-admin" : "synthetic-client", email: scope === "admin" ? "mirian201420@gmail.com" : "menu-client@example.invalid", role: "authenticated", aud: "authenticated", user_metadata: {}};
            const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url")}.synthetic`;
            const storageKey = `sb-${new URL(api).hostname.split(".")[0]}-auth-token`;
            await context.addInitScript(({storageKey, user, jwt}) => localStorage.setItem(storageKey, JSON.stringify({access_token: jwt, refresh_token: "synthetic-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user})), {storageKey, user, jwt});
            await context.routeWebSocket(/.*/, (socket) => socket.close());
            const intercepted = [];
            await context.route("**/*", async (route) => {
                const request = route.request(); const url = new URL(request.url());
                if (url.origin === origin) return route.continue();
                if (url.origin !== api) return route.abort();
                const resource = url.pathname.split("/").at(-1); intercepted.push({method: request.method(), resource});
                const json = (body) => route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify(body)});
                if (resource === "user") return json(user);
                if (resource === "token") return json({access_token: jwt, refresh_token: "synthetic-only", expires_in: 3600, user});
                if (resource === "get_my_client_profile") return json([{id: "synthetic-profile", full_name: "Cliente Sintética", phone: "48999999999", email: user.email, user_id: user.id}]);
                if (resource === "services") return json([{id: 1, name: "Serviço sintético", description: "Somente fixture", duration_minutes: 60, price_cents: 1000, display_order: 1}]);
                if (resource === "appointments" && scope === "admin") return json([{id: "appointment-fixture", client_id: "profile-fixture", client_name: "Cliente Sintética ADM", client_phone: "48999999999", client_email: null, musical_taste: null, service_name: "Serviço sintético", appointment_date: sampleDate, start_time: "12:00:00", duration_minutes: 60, price_cents: 1000, client_hidden: false, status: "confirmed", confirmation_sent_at: null, created_at: "2026-01-01T00:00:00Z"}]);
                return json([]);
            });

            const page = await context.newPage(); const pageErrors = [];
            page.on("pageerror", (error) => pageErrors.push(error.message));
            await page.goto(origin + (scope === "admin" ? "/admin" : "/"));
            await page.locator(scope === "admin" ? (width <= 430 ? ".admin-prototype-calendar" : ".admin-screen-heading h1") : ".client-redesign-heading h1").waitFor({state: "visible", timeout: 15000});
            if (scope === "admin") {
                const calendar = page.locator(".admin-prototype-calendar").first();
                await calendar.waitFor({state: "visible", timeout: 10000});
                if (sampleMonth !== `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`) await calendar.getByRole("button", {name: "Próximo mês", exact: true}).click();
                const sampleDay = page.locator(`.admin-prototype-calendar__days button[aria-label^="${Number(sampleDate.slice(8, 10))} de "]`);
                await sampleDay.waitFor({state: "visible"});
                assert.match(await sampleDay.getAttribute("aria-label"), /1 agendamentos/);
                await sampleDay.click();
                const upcomingFixture = page.locator(".admin-prototype-upcoming").getByRole("button", {name: /Cliente Sintética ADM/});
                await upcomingFixture.waitFor({state: "visible"});
                await upcomingFixture.click();
                assert.equal(await page.locator(".admin-screen-heading h1").innerText(), "Agendamentos");
                if (desktop) await page.locator(".admin-desktop-sidebar").getByRole("button", {name: /Visão geral/}).click();
                else { const menuTrigger = page.getByRole("button", {name: "Menu", exact: true}); await menuTrigger.click(); await page.locator("#admin-navigation-options").getByRole("button", {name: "Visão geral", exact: true}).click(); }
                const calendarBounds = await calendar.evaluate((element) => { const r = element.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; });
                assert(calendarBounds.left >= -1 && calendarBounds.right <= width + 1, `admin calendar outside ${width}px viewport: ${JSON.stringify(calendarBounds)}`);
            }
            const navName = scope === "admin" ? "Navegação administrativa" : "Navegação da cliente";
            const nav = page.getByRole("navigation", {name: navName, exact: true});
            const desktopLabels = scope === "admin"
                ? ["Visão geral", "Agendamentos", "Novo agendamento", "Clientes", "Financeiro", "Serviços", "Horários", "Bloqueios", "Lista de espera"]
                : ["Início", "Agendar", "Meus horários", "Meu perfil", "Indicação", "Lista de espera"];
            const mobileLabels = scope === "admin"
                ? desktopLabels
                : ["Início", "Agendar", "Meu perfil", "Meus horários", "Indicação", "Lista de espera"];
            const adminTitles = {
                "Visão geral": "Visão geral",
                "Agendamentos": "Agendamentos",
                "Novo agendamento": "Novo agendamento",
                "Lista de espera": "Lista de espera",
                "Clientes": "Clientes",
                "Financeiro": "Financeiro",
                "Horários": "Horários",
                "Serviços": "Serviços",
                "Bloqueios": "Bloqueios",
            };
            const labels = desktop ? desktopLabels : mobileLabels;
            const optionClass = scope === "admin" ? ".admin-bottom-menu__option" : ".client-bottom-menu__option";
            const forbidden = scope === "admin" ? ["Meu perfil", "Indicação"] : ["Financeiro", "Bloquear horários", "Clientes"];
            const bounds = async (locator) => locator.evaluate((element) => { const r = element.getBoundingClientRect(); return {left:r.left,right:r.right,top:r.top,bottom:r.bottom}; });

            if (desktop) await nav.waitFor({state: "visible", timeout: 10000});
            if (desktop) for (const label of forbidden) assert.equal(await nav.getByRole("button", {name: label, exact: true}).count(), 0, `${scope}/${width} exposed ${label}`);
            else for (const label of forbidden) assert.equal(await page.getByRole("button", {name: label, exact: true}).count(), 0, `${scope}/${width} exposed ${label}`);
            if (desktop) assert.deepEqual((await nav.getByRole("button").allTextContents()).map((label) => label.replace(/^[⌂＋▣◉▦◷▤⊘✉✦]\s*/, "")), desktopLabels);
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.screenshot({path: `${artifacts}/${scope}-${width}x${height}-closed.png`, fullPage: true});

            if (!desktop) {
                const trigger = page.getByRole("button", {name: "Menu", exact: true});
                await trigger.focus(); await page.keyboard.press("Enter");
                await nav.waitFor({state: "visible", timeout: 10000});
                assert.equal(await trigger.getAttribute("aria-expanded"), "true");
                const menuOptions = nav.locator(optionClass);
                assert.equal(await menuOptions.count(), labels.length);
                assert.equal(await nav.locator(".redesign-menu-heading").count(), 1, `${scope}/${width} should render one branded drawer heading`);
                assert.equal(await nav.getByText(scope === "admin" ? "ADM" : "CLIENTE", {exact: true}).count(), 1, `${scope}/${width} drawer should identify its own profile`);
                const r = await bounds(nav); const pos = await nav.evaluate((el) => ({position:getComputedStyle(el).position, left:getComputedStyle(el).left, width:getComputedStyle(el).width, top:getComputedStyle(el).top, css:el.ownerDocument.querySelectorAll("style").length})); assert(r.left >= 0 && r.right <= width+1 && r.top >= 0 && r.bottom <= height+1, `${scope}/${width} menu out of bounds: ${JSON.stringify(r)} ${JSON.stringify(pos)} (${height}px viewport)`);
                assert.equal(pos.position, "fixed", `${scope}/${width} drawer must be fixed to the viewport`);
                assert.equal(Math.round(r.left), 0, `${scope}/${width} drawer must enter from the left`);
                assert(r.right - r.left <= width * 0.9 + 1, `${scope}/${width} drawer must leave a visible page edge: ${JSON.stringify(r)}`);
                assert.equal(Math.round(await trigger.evaluate((el) => el.getBoundingClientRect().top)), 10, `${scope}/${width} menu trigger should sit in the top bar`);
                await page.screenshot({path: `${artifacts}/${scope}-${width}x${height}-open.png`, fullPage: true});
                await page.keyboard.press("Tab"); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Fechar menu");
                await page.keyboard.press("Tab"); assert.equal((await page.evaluate(() => document.activeElement?.textContent?.trim())).replace(/^⌂\s*|^＋\s*/, ""), labels[0]);
                await page.keyboard.press("Escape"); await nav.waitFor({state: "hidden"});
                assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Menu");
                for (const label of labels) {
                    await trigger.click(); await nav.waitFor({state: "visible"}); await nav.getByRole("button", {name: label, exact: true}).click(); await nav.waitFor({state: "hidden"}); await page.evaluate(() => window.scrollTo(0, 0)); if ([390,1440].includes(width)) await page.screenshot({path: `${artifacts}/${scope}-${width}-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`, fullPage: true});
                    assert.equal(await trigger.getAttribute("aria-expanded"), "false");
                    if (scope === "admin" && label === "Notificações") {
                        try { await page.locator("#admin-notifications-title").waitFor({state: "visible", timeout: 5000}); } catch (error) { throw new Error(`notifications not rendered: ${(await page.locator("body").innerText()).slice(0,1800)}; intercepted=${JSON.stringify(intercepted)}`, {cause:error}); }
                        await page.getByRole("button", {name: "Fechar Central de Notificações"}).click();
                    } else {
                        assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Menu", `${scope}/${label} did not restore trigger focus`);
                        if (scope === "admin") assert.equal(await page.locator(".admin-screen-heading h1").innerText(), adminTitles[label], `header title did not follow ${label}`);
                    }
                    if (scope === "client" && ["Meu perfil", "Meus horários", "Indicação", "Lista de espera"].includes(label)) {
                        await page.getByText("Minha conta", {exact: true}).waitFor({state: "visible"});
                    }
                }
                await trigger.click(); await nav.waitFor({state: "visible"}); await page.locator("body").click({position: {x: 5, y: 100}}); await nav.waitFor({state: "hidden"});
                assert.equal(await trigger.getAttribute("aria-expanded"), "false");
            } else {
                assert.equal(await nav.getByRole("button").count(), labels.length);
                const r = await bounds(nav); assert(r.left >= 0 && r.right <= width+1 && r.top >= 0 && r.bottom <= height+1, `${scope} desktop rail out of bounds`);
                await nav.getByRole("button", {name: labels[0], exact: true}).focus(); await page.keyboard.press("Enter");
                for (const label of labels) {
                    await nav.getByRole("button", {name: label, exact: true}).click();
                    if (scope === "client" && ["Meu perfil", "Meus horários", "Indicação", "Lista de espera"].includes(label)) {
                        await page.getByText("Minha conta", {exact: true}).waitFor({state: "visible"});
                        if (label === "Meu perfil") assert.equal(await page.locator(".client-account__profile > div").first().evaluate((el) => getComputedStyle(el).borderColor), "rgb(234, 217, 223)", "client profile card should use the rose border rather than the legacy gold accent");
                    }
                    if (scope === "client") {
                        const activeClientDestination = page.locator('.client-desktop-sidebar [aria-current="page"], .client-bottom-menu__option[aria-current="page"]');
                        if (label === "Agendar") {
                            assert.equal(await activeClientDestination.count(), 1, "Agendar keeps the current Início destination selected");
                            assert.equal((await activeClientDestination.first().innerText()).trim().replace(/^⌂\s*/, ""), "Início");
                        }
                        else {
                            assert.equal(await activeClientDestination.count(), 1, `${label} must be the only selected client destination`);
                            assert.match((await activeClientDestination.first().innerText()).trim(), new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
                        }
                    }
                    if (scope === "admin" && label === "Notificações") {
                        await page.locator("#admin-notifications-title").waitFor({state: "visible"}); await page.getByRole("button", {name: "Fechar Central de Notificações"}).click();
                    } else if (scope === "admin") {
                        assert.equal(await page.locator(".admin-screen-heading h1").innerText(), adminTitles[label], `header title did not follow ${label}`);
                        if (label === "Novo agendamento") {
                            const stepBorders = await page.locator(".admin-manual-booking__section").evaluateAll((elements) => elements.map((el) => ({color: getComputedStyle(el).borderTopColor, rules: [...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules]; } catch { return []; } }).filter((rule) => rule.selectorText && rule.style && /border/.test(rule.style.cssText) && (() => { try { return el.matches(rule.selectorText); } catch { return false; } })()).map((rule) => `${rule.selectorText} { ${rule.style.cssText} }`).slice(-8)})));
                            assert(stepBorders.every(({color}) => color === "rgb(234, 217, 223)"), `manual booking steps should use prototype rose borders: ${JSON.stringify(stepBorders)}`);
                        }
                    }
                    await page.evaluate(() => window.scrollTo(0, 0));
                    if ([390, 1440].includes(width)) await page.screenshot({path: `${artifacts}/${scope}-${width}-${label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`, fullPage: true});
                }
            }
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${scope} horizontal overflow at ${width}px: ` + JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("body *")].map(e => ({tag:e.tagName,cls:typeof e.className === "string" ? e.className : "",left:Math.round(e.getBoundingClientRect().left),right:Math.round(e.getBoundingClientRect().right),width:Math.round(e.getBoundingClientRect().width)})).filter(x => x.right > innerWidth + 1 || x.left < -1).slice(0,12))));
            assert.deepEqual(pageErrors, []);
            assert(intercepted.every(({resource}) => resource !== undefined));
            results.push({scope, ...viewport, desktopRail: desktop, labels: labels.length, menuBehavior: desktop ? "persistent-sidebar" : "left-drawer", apiMocked: true});
            await context.close();
        }
    }
    console.log(JSON.stringify({passed: results.length, results}, null, 2));
} finally { await browser.close(); await server.close(); }
