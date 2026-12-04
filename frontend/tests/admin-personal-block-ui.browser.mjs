import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {chromium} from "playwright";

const apiUrl = "https://fixture-personal-block.supabase.co";
const appUrl = "http://127.0.0.1:5173";
const browser = await chromium.launch({headless: true});
const context = await browser.newContext({
    viewport: {width: 390, height: 844},
    timezoneId: "Pacific/Kiritimati",
    serviceWorkers: "block",
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
await page.clock.setFixedTime(new Date("2030-01-07T02:00:00Z"));

const user = {id: "fixture-admin", email: "fixture-admin@example.test", role: "authenticated", aud: "authenticated"};
const jwt = "eyJhbGciOiJIUzI1NiJ9." + Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url") + ".fixture";
const storageKey = "sb-fixture-personal-block-auth-token";
await context.addInitScript(({storageKey, user, jwt}) => {
    localStorage.setItem(storageKey, JSON.stringify({
        access_token: jwt, refresh_token: "fixture-only", expires_at: 2200000000,
        expires_in: 3600, token_type: "bearer", user,
    }));
}, {storageKey, user, jwt});

let createPayload = null;
let createCount = 0;
await context.routeWebSocket(/.*/, (socket) => socket.close());
await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === appUrl) return route.continue();
    if (url.origin !== apiUrl) return route.abort();
    const resource = url.pathname.split("/").at(-1);
    const json = (body, status = 200) => route.fulfill({status, contentType: "application/json", body: JSON.stringify(body)});
    if (resource === "user") return json(user);
    if (resource === "appointments" || resource === "client_profiles" || resource === "services" || resource === "schedule_time_overrides" || resource === "admin_list_schedule_blocks") return json([]);
    if (resource === "admin_create_personal_schedule_block") {
        createPayload = JSON.parse(request.postData() || "{}");
        createCount += 1;
        return json([{id: "fixture-block", block_date: createPayload.p_block_date,
            start_time: createPayload.p_start_time, end_time: createPayload.p_end_time,
            reason: createPayload.p_reason, is_personal_commitment: true}]);
    }
    return json([]);
});

mkdirSync("test-results/admin-personal-block-ui", {recursive: true});
try {
    await page.goto(appUrl + "/admin");
    const dashboard = page.locator(".admin-dashboard-cards");
    await dashboard.waitFor();
    await dashboard.getByRole("button", {name: /^Bloquear horários /}).click();
    const form = page.locator("#admin-personal-block-form");
    await form.waitFor();
    assert.equal(await form.locator("h3").innerText(), "Bloqueio personalizado");
    assert.equal(await form.locator('input[type="date"], input[type="time"], select').count(), 0);
    assert.equal(await form.locator(".admin-block-personal-form__date").innerText().then(x => x.includes("06/01/2030")), true,
        "the initial date must follow São Paulo, even when the device is in UTC+14");

    const calendar = page.locator(".admin-block-manager .admin-manual-month-calendar__grid");
    await calendar.getByRole("button", {name: "9", exact: true}).click();
    assert.match(await form.locator(".admin-block-personal-form__date").innerText(), /09\/01\/2030/);
    assert.match(await calendar.locator("button.is-selected").innerText(), /^9$/);

    const pickers = form.locator(".personal-block-time-picker");
    const start = pickers.nth(0), end = pickers.nth(1);
    await start.locator(".personal-block-time-picker__trigger").click();
    await start.getByRole("button", {name: "14 horas"}).click();
    await start.getByRole("button", {name: "07 minutos"}).click();
    await end.locator(".personal-block-time-picker__trigger").click();
    await end.getByRole("button", {name: "15 horas"}).click();
    await end.getByRole("button", {name: "23 minutos"}).click();
    assert.match(await start.locator(".personal-block-time-picker__trigger").innerText(), /^14:07$/);
    assert.match(await end.locator(".personal-block-time-picker__trigger").innerText(), /^15:23$/);

    await form.getByRole("button", {name: "Confirmar bloqueio"}).click();
    assert.equal(createCount, 0, "an empty justification must block the request");
    assert.equal(await form.locator("textarea").evaluate((el) => el.validity.valueMissing), true);
    await form.locator("textarea").fill("Compromisso fictício para homologação");

    for (const width of [390, 1280]) {
        await page.setViewportSize({width, height: 844});
        const measurements = await form.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const textarea = el.querySelector("textarea").getBoundingClientRect();
            const submit = el.querySelector('button[type="submit"]').getBoundingClientRect();
            const title = el.querySelector("h3");
            return {cardBorder: getComputedStyle(el).borderColor,
                timeBorder: getComputedStyle(el.querySelector(".personal-block-time-picker__trigger")).borderColor,
                textareaBorder: getComputedStyle(el.querySelector("textarea")).borderColor,
                submitBorder: getComputedStyle(el.querySelector('button[type="submit"]')).borderColor,
                titleAlign: getComputedStyle(title).textAlign, widthRatio: textarea.width / rect.width,
                submitOffset: Math.abs(submit.left + submit.width / 2 - (rect.left + rect.width / 2)),
                scrollWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth};
        });
        assert.equal(measurements.cardBorder, "rgb(198, 161, 91)");
        assert.equal(measurements.timeBorder, "rgb(188, 141, 131)");
        assert.equal(measurements.textareaBorder, "rgb(188, 141, 131)");
        assert.equal(measurements.submitBorder, "rgb(188, 141, 131)");
        assert.equal(measurements.titleAlign, "center");
        assert(measurements.widthRatio > .8, "justification must span the card");
        assert(measurements.submitOffset < 3, "submit button must be centered");
        assert(measurements.scrollWidth <= measurements.viewportWidth, "layout must fit viewport");
        await form.screenshot({path: `test-results/admin-personal-block-ui/form-${width}.png`});
    }

    await form.getByRole("button", {name: "Confirmar bloqueio"}).click();
    await page.waitForFunction(() => document.querySelector("#admin-personal-block-form textarea")?.value === "");
    assert.equal(createCount, 1);
    assert.deepEqual(createPayload, {
        p_block_date: "2030-01-09", p_start_time: "14:07",
        p_end_time: "15:23", p_reason: "Compromisso fictício para homologação",
    });
    console.log("PASS scoped visual layout at 390px and 1280px; screenshots saved");
    console.log("PASS São Paulo date and selected calendar day; no native time/date control");
    console.log("PASS minute precision, required justification, fictitious creation RPC");
} finally {
    await context.close();
    await browser.close();
}
