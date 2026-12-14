// Authenticated Cliente > Início mobile visual check. All identities and API
// responses are synthetic; write requests are rejected and no real backend is used.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";

process.env.VITE_SUPABASE_URL = "http://mirian-client-home-test.localhost:54321";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "synthetic-client-home-key";
process.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
process.env.VITE_MIRIAN_AI_ENVIRONMENT = "isolated";

const api = process.env.VITE_SUPABASE_URL;
const server = await createServer({server: {host: "127.0.0.1", port: 5194, strictPort: true}});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch({channel: "msedge", headless: true});
const artifacts = fileURLToPath(new URL("../node_modules/.cache/client-home-mobile/", import.meta.url));
await mkdir(artifacts, {recursive: true});
const results = [];
const user = {id: "synthetic-client-user", email: "cliente-sintetica@example.invalid", role: "authenticated", aud: "authenticated", user_metadata: {}};
const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url")}.synthetic`;
const profile = {id: "synthetic-client-profile", full_name: "Cliente Sintética", phone: "48999990000", email: user.email, phone_digits: "48999990000", user_id: user.id};
const services = [
    {id: 101, name: "Esmaltação em Gel com Blindagem", description: "Serviço de teste visual", duration_minutes: 90, price_cents: 7000, display_order: 1},
    {id: 102, name: "Esmaltação em Gel no Pé", description: "Serviço de teste visual", duration_minutes: 90, price_cents: 7000, display_order: 2},
    {id: 103, name: "Reparo de Unha (Unitário)", description: "Serviço de teste visual", duration_minutes: 20, price_cents: 1000, display_order: 3},
];

try {
    for (const width of [320, 360, 390, 430]) {
        for (const hasAppointment of [false, true]) {
            const context = await browser.newContext({viewport: {width, height: 900}, serviceWorkers: "block"});
            const storageKey = `sb-${new URL(api).hostname.split(".")[0]}-auth-token`;
            await context.addInitScript(({storageKey, user, jwt}) => localStorage.setItem(storageKey, JSON.stringify({access_token: jwt, refresh_token: "synthetic-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user})), {storageKey, user, jwt});
            await context.routeWebSocket(/.*/, (socket) => socket.close());
            await context.route("**/*", async (route) => {
                const request = route.request();
                const url = new URL(request.url());
                if (url.origin === origin) return route.continue();
                if (url.origin !== api) return route.abort();
                const resource = url.pathname.split("/").at(-1);
                let body;
                if (url.pathname.includes("/auth/v1/")) {
                    if (resource === "user") body = user;
                    else if (resource === "token") body = {access_token: jwt, refresh_token: "synthetic-only", expires_in: 3600, user};
                    else body = {};
                } else if (url.pathname.includes("/rest/v1/rpc/")) {
                    if (request.method() !== "POST") return route.fulfill({status: 405, body: "read-only fixture"});
                    const rpc = resource;
                    if (rpc === "get_my_client_profile") body = profile;
                    else if (rpc === "get_my_client_appointments_v2") body = hasAppointment ? [{id: "synthetic-appointment", client_id: profile.id, service_name: "Manutenção Sintética", appointment_date: "2030-01-18", start_time: "09:00:00", duration_minutes: 60, price_cents: 5000, status: "confirmed", created_at: "2030-01-01T00:00:00Z", confirmation_sent_at: "2030-01-02T12:00:00Z"}] : [];
                    else if (["get_my_referral_summary", "get_my_active_referrals"].includes(rpc)) body = rpc.endsWith("referrals") ? [] : null;
                    else return route.fulfill({status: 403, contentType: "application/json", body: JSON.stringify({message: `blocked unknown RPC ${rpc}`})});
                } else if (url.pathname === "/rest/v1/services" && request.method() === "GET") body = services;
                else if (["occupied_appointments", "client_schedule_blocks", "schedule_time_overrides"].some((table) => url.pathname === `/rest/v1/${table}`) && request.method() === "GET") body = [];
                else return route.fulfill({status: 403, contentType: "application/json", body: JSON.stringify({message: "blocked non-read fixture request"})});
                return route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify(body)});
            });
            const page = await context.newPage();
            await page.clock.setFixedTime(new Date("2030-01-01T09:00:00-03:00"));
            const pageErrors = [];
            page.on("pageerror", (error) => pageErrors.push(error.message));
            await page.goto(origin + "/");
            await page.locator(".client-logged-page--home").waitFor({state: "visible", timeout: 20000});
            await page.getByRole("heading", {name: "Início", exact: true}).waitFor({state: "visible"});
            await page.locator(".service-card").first().waitFor({state: "visible"});
            assert.equal(await page.locator(".service-card").count(), services.length);
            assert.equal(await page.locator(".client-next-appointment").innerText().then((text) => /Você ainda não tem um agendamento próximo\./.test(text)), !hasAppointment);
            const menu = page.getByRole("button", {name: "Menu", exact: true});
            if (hasAppointment) {
                const appointmentCard = page.locator(".client-next-appointment");
                assert.match(await appointmentCard.innerText(), /Manutenção Sintética/);
                assert.match(await appointmentCard.innerText(), /09:00 · Status: Confirmado/);
                const appointmentDateFontSize = await appointmentCard.locator(".client-next-appointment__date").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
                assert(appointmentDateFontSize >= 24, `${width}px appointment date should follow the large serif treatment: ${appointmentDateFontSize}px`);
                await appointmentCard.getByRole("button", {name: "Ver meus horários"}).click();
                await page.getByRole("heading", {name: "Meus horários", exact: true}).waitFor({state: "visible"});
                await menu.click();
                await page.locator("#client-navigation-options").getByRole("button", {name: /Início/}).click();
                await page.locator(".client-logged-page--home").waitFor({state: "visible"});
            } else {
                assert.equal(await page.getByRole("button", {name: "Ver meus horários"}).count(), 0);
            }

            const measure = () => page.evaluate(() => {
                const box = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, width: r.width}; };
                const trigger = document.querySelector(".client-bottom-menu__trigger");
                const icon = getComputedStyle(trigger, "::before");
                return {viewport: innerWidth, layoutWidth: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth, header: box(".client-logged-header"), heading: box(".client-redesign-heading"), appointment: box(".client-next-appointment"), services: box(".client-logged-page > .services"), service: box(".service-card"), iconTransform: icon.transform, iconBackground: icon.backgroundImage, triggerLeft: trigger.getBoundingClientRect().left, triggerTop: trigger.getBoundingClientRect().top};
            });
            const closed = await measure();
            assert.equal(Math.round(closed.header.left), 0, `${width}px brand header left edge: ${JSON.stringify(closed)}`);
            assert.equal(Math.round(closed.header.right), closed.layoutWidth, `${width}px brand header should fill width: ${JSON.stringify(closed)}`);
            for (const card of [closed.heading, closed.appointment, closed.services]) {
                assert.equal(Math.round(card.left), 16, `${width}px content should have 16px margin: ${JSON.stringify(closed)}`);
                assert.equal(Math.round(card.right), closed.layoutWidth - 16, `${width}px content should fill available width: ${JSON.stringify(closed)}`);
            }
            assert(closed.documentWidth <= closed.layoutWidth, `${width}px has horizontal overflow: ${JSON.stringify(closed)}`);
            assert(closed.heading.top < closed.appointment.top && closed.appointment.top < closed.services.top, `${width}px content order differs`);
            assert.equal(closed.iconTransform, "none", `${width}px menu icon lines should be horizontal`);
            assert.match(closed.iconBackground, /linear-gradient/);
            await page.screenshot({path: `${artifacts}/client-home-${width}-${hasAppointment ? "with" : "without"}-appointment-closed.png`, fullPage: true});

            const previousPosition = {left: closed.triggerLeft, top: closed.triggerTop};
            await menu.click();
            const drawer = page.locator("#client-navigation-options");
            await drawer.waitFor({state: "visible"});
            assert.equal(await menu.getAttribute("aria-expanded"), "true");
            assert((await drawer.boundingBox()).width <= width * .84 + 1);
            assert.deepEqual(await menu.boundingBox().then((r) => ({left: r.x, top: r.y})), previousPosition, `${width}px menu button moved when opened`);
            await page.screenshot({path: `${artifacts}/client-home-${width}-${hasAppointment ? "with" : "without"}-appointment-open.png`, fullPage: true});
            await page.keyboard.press("Escape");
            await drawer.waitFor({state: "hidden"});
            assert.equal(await menu.getAttribute("aria-expanded"), "false");
            assert.deepEqual(pageErrors, [], `${width}px browser errors: ${pageErrors.join(" | ")}`);
            results.push({width, hasAppointment, headerFullWidth: true, contentFullWidth: true, noHorizontalOverflow: true, correctOrder: true, menuOpenClose: true, iconHorizontal: true, syntheticApi: true});
            await context.close();
        }
    }
    console.log(JSON.stringify({passed: results.length, results, screenshots: artifacts, backend: "synthetic API interception; no live data or writes"}, null, 2));
} finally {
    await browser.close();
    await server.close();
}
