// Mobile-only presentation check for the ADM overview. All auth and API
// responses are synthetic and intercepted; no backend writes or real records.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import {chromium} from "playwright";

process.env.VITE_SUPABASE_URL = "http://mirian-overview-test.localhost:54321";
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "synthetic-admin-overview-key";
process.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
process.env.VITE_MIRIAN_AI_ENVIRONMENT = "isolated";

const api = process.env.VITE_SUPABASE_URL;
const server = await createServer({server: {host: "127.0.0.1", port: 5193, strictPort: true}});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
const browser = await chromium.launch({channel: "msedge", headless: true});
const artifacts = fileURLToPath(new URL("../node_modules/.cache/admin-overview-mobile/", import.meta.url));
await mkdir(artifacts, {recursive: true});
const results = [];

try {
    for (const width of [320, 360, 390, 430]) {
        const height = 844;
        const context = await browser.newContext({viewport: {width, height}, serviceWorkers: "block"});
        const user = {id: "synthetic-admin", email: "mirian201420@gmail.com", role: "authenticated", aud: "authenticated", user_metadata: {}};
        const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url")}.synthetic`;
        const storageKey = `sb-${new URL(api).hostname.split(".")[0]}-auth-token`;
        await context.addInitScript(({storageKey, user, jwt}) => localStorage.setItem(storageKey, JSON.stringify({access_token: jwt, refresh_token: "synthetic-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user})), {storageKey, user, jwt});
        await context.routeWebSocket(/.*/, (socket) => socket.close());
        await context.route("**/*", async (route) => {
            const url = new URL(route.request().url());
            if (url.origin === origin) return route.continue();
            if (url.origin !== api) return route.abort();
            const resource = url.pathname.split("/").at(-1);
            const body = resource === "user"
                ? user
                : resource === "token"
                    ? {access_token: jwt, refresh_token: "synthetic-only", expires_in: 3600, user}
                    : resource === "appointments"
                        ? [
                            {id: "synthetic-appointment-a", client_id: "synthetic-client-a", client_name: "Cliente Sintética A", client_phone: "48999990001", client_email: null, musical_taste: null, service_name: "Serviço sintético", appointment_date: "2030-01-07", start_time: "11:00", duration_minutes: 60, price_cents: 6000, client_hidden: false, status: "confirmed", created_at: "2029-01-01T00:00:00Z"},
                            {id: "synthetic-appointment-b", client_id: "synthetic-client-b", client_name: "Cliente Sintética B", client_phone: "48999990002", client_email: null, musical_taste: null, service_name: "Serviço sintético", appointment_date: "2030-01-07", start_time: "13:00", duration_minutes: 60, price_cents: 6000, client_hidden: false, status: "pending", created_at: "2029-01-01T00:00:00Z"},
                        ]
                    : [];
            return route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify(body)});
        });

        const page = await context.newPage();
        await page.clock.setFixedTime(new Date("2030-01-06T06:00:00-03:00"));
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));
        await page.goto(origin + "/admin");
        try {
            await page.locator(".admin-prototype-calendar").waitFor({state: "visible", timeout: 15000});
        } catch (error) {
            throw new Error(`Admin overview did not render at ${width}px: ${pageErrors.join(" | ")} ${((await page.locator("body").innerText()).slice(0, 700))}`, {cause: error});
        }
        await page.locator(".admin-prototype-upcoming").waitFor({state: "visible"});
        await page.locator(".admin-message-center").waitFor({state: "visible"});
        assert.equal(await page.locator(".admin-screen-heading--overview").isVisible(), false, `${width}px overview title block should be removed`);
        assert.equal(await page.getByRole("button", {name: "Ver agendamentos", exact: true}).isVisible(), false, `${width}px calendar shortcut should be removed`);

        const measure = () => page.evaluate(() => {
            const rect = (selector) => {
                const element = document.querySelector(selector);
                const bounds = element.getBoundingClientRect();
                return {left: bounds.left, right: bounds.right, top: bounds.top, width: bounds.width};
            };
            const menu = document.querySelector(".admin-bottom-menu__trigger");
            const icon = getComputedStyle(menu, "::before");
            return {
                viewport: innerWidth,
                layoutWidth: document.documentElement.clientWidth,
                documentWidth: document.documentElement.scrollWidth,
                header: rect(".admin-header"),
                calendar: rect(".admin-prototype-calendar"),
                upcoming: rect(".admin-prototype-upcoming"),
                messages: rect(".admin-message-center"),
                iconTransform: icon.transform,
                iconBackground: icon.backgroundImage,
                menuLeft: menu.getBoundingClientRect().left,
                menuTop: menu.getBoundingClientRect().top,
            };
        });

        const closed = await measure();
        assert.equal(closed.header.left, 0, `${width}px header must reach the left edge`);
        assert.equal(Math.round(closed.header.right), closed.layoutWidth, `${width}px brand header must use the full available layout width: ${JSON.stringify(closed)}`);
        for (const card of [closed.calendar, closed.upcoming, closed.messages]) {
            assert.equal(Math.round(card.left), 12, `${width}px overview card must have a consistent 12px left margin: ${JSON.stringify(card)}`);
            assert.equal(Math.round(card.right), closed.layoutWidth - 12, `${width}px overview card must use the available width: ${JSON.stringify(card)}`);
        }
        assert(closed.calendar.top < closed.upcoming.top && closed.upcoming.top < closed.messages.top, `${width}px section order should be calendar, upcoming, messages`);
        assert.equal(closed.iconTransform, "none", `${width}px menu lines should stay horizontal`);
        assert.match(closed.iconBackground, /linear-gradient/);
        assert.equal(closed.menuLeft, 12, `${width}px menu button should keep its existing left position`);
        assert.equal(closed.menuTop, 10, `${width}px menu button should keep its existing top position`);
        assert(closed.documentWidth <= closed.layoutWidth, `${width}px overview has horizontal overflow (${closed.documentWidth}px vs. ${closed.layoutWidth}px available)`);
        await page.screenshot({path: `${artifacts}/admin-overview-${width}-closed.png`, fullPage: true});

        const trigger = page.getByRole("button", {name: "Menu", exact: true});
        await trigger.click();
        const drawer = page.locator("#admin-navigation-options");
        await drawer.waitFor({state: "visible"});
        assert.equal(await trigger.getAttribute("aria-expanded"), "true");
        assert((await drawer.boundingBox()).width <= width * 0.84 + 1, `${width}px drawer should fit the mobile viewport`);
        const opened = await measure();
        assert(opened.documentWidth <= closed.layoutWidth, `${width}px open menu has horizontal overflow (${opened.documentWidth}px vs. ${closed.layoutWidth}px available)`);
        await page.screenshot({path: `${artifacts}/admin-overview-${width}-open.png`, fullPage: true});
        await page.keyboard.press("Escape");
        await drawer.waitFor({state: "hidden"});
        assert.equal(await trigger.getAttribute("aria-expanded"), "false");

        const selectedDay = page.locator('.admin-prototype-calendar__days button[aria-label^="7 de janeiro de 2030"]');
        const emptyDay = page.locator('.admin-prototype-calendar__days button[aria-label^="8 de janeiro de 2030"]');
        await selectedDay.click();
        assert.equal(await selectedDay.getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator(".admin-prototype-upcoming__item").count(), 2);
        assert.match(await page.locator(".admin-prototype-upcoming").innerText(), /Cliente Sintética A/);
        assert.match(await page.locator(".admin-prototype-upcoming").innerText(), /Cliente Sintética B/);
        assert.equal(new URL(page.url()).pathname, "/admin", `${width}px selecting a calendar day must keep the overview open`);
        await emptyDay.click();
        assert.equal(await emptyDay.getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator(".admin-prototype-upcoming__item").count(), 0);
        assert.match(await page.locator(".admin-prototype-upcoming").innerText(), /Nenhum próximo horário neste dia/);
        assert.equal(new URL(page.url()).pathname, "/admin", `${width}px selecting an empty date must keep the overview open`);
        await page.getByRole("button", {name: "Próximo mês"}).click();
        assert.match(await page.locator(".admin-prototype-calendar h2").innerText(), /fevereiro de 2030/i);
        assert.equal(await page.locator('.admin-prototype-calendar__days button[aria-label^="8 de fevereiro de 2030"]').getAttribute("aria-pressed"), "true");
        await page.getByRole("button", {name: "Mês anterior"}).click();
        assert.equal(await page.locator('.admin-prototype-calendar__days button[aria-label^="8 de janeiro de 2030"]').getAttribute("aria-pressed"), "true");
        assert.deepEqual(pageErrors, []);
        results.push({width, height, closed: true, open: true, sectionOrder: ["calendar", "upcoming", "messages"], fullWidth: true, horizontalOverflow: false, removedOverviewTitle: true, removedCalendarShortcut: true, selectedDateWithAppointments: true, selectedEmptyDate: true, remainsOnOverview: true, monthNavigationKeepsSelection: true, apiMocked: true});
        await context.close();
    }
    console.log(JSON.stringify({passed: results.length, results, screenshots: artifacts}, null, 2));
} finally {
    await browser.close();
    await server.close();
}
