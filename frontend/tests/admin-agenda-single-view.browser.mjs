import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {chromium} from "playwright";

const apiUrl = process.env.ADMIN_TEST_SUPABASE_URL;
const appUrl = process.env.ADMIN_TEST_URL ?? "http://127.0.0.1:5173";
assert(apiUrl, "ADMIN_TEST_SUPABASE_URL must point to a fictitious Supabase host");

const browser = await chromium.launch({headless: true});
const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: "block"});
const page = await context.newPage();
page.setDefaultTimeout(15000);
await page.clock.setFixedTime(new Date("2030-01-07T12:00:00Z"));

const user = {id: "fixture-admin", email: "mirian201420@gmail.com", role: "authenticated", aud: "authenticated"};
const jwt = "eyJhbGciOiJIUzI1NiJ9." + Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url") + ".fixture";
const storageKey = "sb-" + new URL(apiUrl).hostname.split(".")[0] + "-auth-token";
await context.addInitScript(({storageKey, user, jwt}) => {
    localStorage.setItem(storageKey, JSON.stringify({access_token: jwt, refresh_token: "fixture-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user}));
}, {storageKey, user, jwt});

const appointments = [{
    id: "fixture-appointment-1", client_id: "fixture-client-1", client_name: "Cliente fictícia",
    client_phone: "(48) 99999-0000", client_email: null, musical_taste: null, service_name: "Gel",
    appointment_date: "2030-01-07", start_time: "13:00:00", duration_minutes: 60,
    price_cents: 6000, client_hidden: false, status: "confirmed", created_at: "2030-01-01T00:00:00Z",
}];
const blocks = [
    {id: "fixture-conventional", block_date: "2030-01-07", start_time: "09:00:00", end_time: "10:00:00", reason: "Fixture: bloqueio convencional", created_at: "2030-01-01T00:00:00Z", is_personal_commitment: false},
    {id: "fixture-personal", block_date: "2030-01-07", start_time: "15:00:00", end_time: "16:00:00", reason: "Fixture: compromisso personalizado", created_at: "2030-01-01T00:00:00Z", is_personal_commitment: true},
];
const profiles = [{id: "fixture-client-1", full_name: "Cliente fictícia", phone: "(48) 99999-0000", email: null, user_id: null, profile_photo_path: null}];
const services = [{id: 1, name: "Gel", description: "Fictício", duration_minutes: 60, price_cents: 6000, display_order: 1}];
const overrides = [];
await context.routeWebSocket(/.*/, (socket) => socket.close());
await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(appUrl).origin) return route.continue();
    if (url.origin !== apiUrl) return route.abort();
    const resource = url.pathname.split("/").at(-1);
    const json = (body, status = 200) => route.fulfill({status, contentType: "application/json", body: JSON.stringify(body)});
    if (resource === "user") return json(user);
    if (resource === "appointments") return json(appointments);
    if (resource === "client_profiles") return json(profiles);
    if (resource === "services") return json(services);
    if (resource === "schedule_time_overrides") return json(overrides);
    if (resource === "admin_list_schedule_blocks") return json(blocks);
    return json([]);
});

mkdirSync("test-results/admin-agenda-single-view", {recursive: true});
try {
    await page.goto(appUrl + "/admin");
    const cards = page.locator(".admin-dashboard-cards");
    await cards.waitFor();
    await cards.getByRole("button", {name: /^Agendamentos /}).click();
    await page.locator(".admin-top-agenda").waitFor();

    assert.equal(await page.locator('nav[aria-label="Visualização da agenda"]').count(), 0,
        "the day/week/month switcher must not appear in Agendamentos");
    assert.match(await page.locator(".admin-top-agenda").innerText(), /Atendimentos do dia/i);
    assert.equal(await page.locator(".admin-block-card").count(), 2,
        "the single agenda must show conventional and personalized blocks");
    assert.match(await page.locator(".admin-card-list").innerText(), /Cliente fictícia/);
    assert.match(await page.locator(".admin-card-list").innerText(), /Fixture: bloqueio convencional/);
    assert.match(await page.locator(".admin-card-list").innerText(), /Fixture: compromisso personalizado/);

    for (const width of [390, 1280]) {
        await page.setViewportSize({width, height: 844});
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            "the agenda must fit at " + width + "px");
        await page.screenshot({
            path: "test-results/admin-agenda-single-view/agenda-" + width + ".png",
            fullPage: true,
        });
    }
    console.log("PASS single administrative agenda restored; no day/week/month switcher");
    console.log("PASS appointments and both block types remain visible from fictitious Supabase fixtures");
    console.log("PASS 390px and 1280px layouts; screenshots saved");
} finally {
    await context.close();
    await browser.close();
}
