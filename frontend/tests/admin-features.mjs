// Teste isolado: TODAS as requisições externas são interceptadas. Nunca grava em produção.
// Uso: node tests/admin-features.mjs [caminho/para/playwright/index.mjs]
import assert from "node:assert/strict";
import {mkdirSync, readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const {chromium} = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : "playwright");
const browser = await chromium.launch({channel: "msedge", headless: true});
const context = await browser.newContext({viewport: {width: 390, height: 844}, serviceWorkers: "block"});
const page = await context.newPage();
mkdirSync(new URL("../node_modules/.cache/admin-features/", import.meta.url), {recursive: true});
page.setDefaultTimeout(10_000);
await page.clock.setFixedTime(new Date("2030-01-07T06:00:00-03:00"));
const apiUrl = process.env.ADMIN_TEST_SUPABASE_URL ??
    readFileSync(new URL("../.env", import.meta.url), "utf8")
        .match(/^VITE_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)[1];
const storageKey = `sb-${new URL(apiUrl).hostname.split(".")[0]}-auth-token`;
const user = {id: "admin-test", email: "mirian201420@gmail.com", role: "authenticated", aud: "authenticated"};
const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: 2200000000, role: "authenticated"})).toString("base64url")}.test`;
await context.addInitScript(({storageKey, user, jwt}) => {
    localStorage.setItem(storageKey, JSON.stringify({access_token: jwt, refresh_token: "test-only", expires_at: 2200000000, expires_in: 3600, token_type: "bearer", user}));
}, {storageKey, user, jwt});
const profiles = ["Zélia", "Ana", "Maria Cancelada", "Maria Concluída", "Beatriz", "Carla Antiga", "Dora Ausente"].map((full_name, i) => ({id: `c${i}`, full_name, phone: `(48) 99999-000${i}`, email: null}));
const appointment = (clientIndex, status, date = "2030-01-07", time = "11:00") => ({id: `${clientIndex}-${status}-${date}-${time}`, client_id: `c${clientIndex}`, client_name: profiles[clientIndex].full_name, client_phone: profiles[clientIndex].phone, client_email: null, musical_taste: null, service_name: "Gel", appointment_date: date, start_time: time, duration_minutes: 60, price_cents: 6000, client_hidden: false, status, created_at: "2029-01-01T00:00:00Z"});
let appointments = [appointment(0, "confirmed"), appointment(0, "pending", "2030-01-08"), appointment(1, "pending", "2030-01-07", "13:00"), appointment(2, "cancelled"), appointment(3, "completed", "2029-01-01"), appointment(5, "pending", "2029-01-01"), appointment(6, "no-show")];
let entries = [];
let sharedRequests = [];
let sharedCreateArgs;
let cancelledRequestId;
let failBooking = false;
let failRemoval = false;
let rpcCalls = 0;
let lastRpc;
let entryCounter = 0;
const blocks = [{id: "block", block_date: "2030-01-07", start_time: "09:00", end_time: "10:00", reason: "Teste", created_at: "2029-01-01T00:00:00Z"}];
const calls = [];
const localUrl = process.env.ADMIN_TEST_URL ?? "http://127.0.0.1:5173";
assert(["127.0.0.1", "localhost", "[::1]"].includes(new URL(localUrl).hostname));
let realtimeWaiting;
await context.routeWebSocket(/.*/, (socket) => {
    if (!socket.url().startsWith(apiUrl.replace("https:", "wss:") + "/realtime/")) return socket.close();
    socket.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        const array = Array.isArray(message);
        const [join_ref, ref, topic, event, payload] = array ? message : [message.join_ref, message.ref, message.topic, message.event, message.payload];
        const send = (event, payload, messageRef = ref) => socket.send(JSON.stringify(array ? [join_ref, messageRef, topic, event, payload] : {join_ref, ref: messageRef, topic, event, payload}));
        if (event === "phx_join") {
            const filters = (payload.config?.postgres_changes ?? []).map((filter, i) => ({...filter, id: i + 1}));
            send("phx_reply", {status: "ok", response: {postgres_changes: filters}});
            if (topic === "realtime:admin-waiting-list") realtimeWaiting = (row) => send("postgres_changes", {ids: [1], data: {schema: "public", table: "waiting_list", type: "UPDATE", commit_timestamp: new Date().toISOString(), columns: [], record: row, old_record: {}, errors: null}}, null);
        } else if (event === "heartbeat" || event === "phx_leave") send("phx_reply", {status: "ok", response: {}});
    });
});
await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(localUrl).origin) return route.continue();
    if (url.origin !== apiUrl) return route.abort();
    const resource = url.pathname.split("/").at(-1);
    const method = request.method();
    calls.push(`${method} ${resource}`);
    const json = (body, status = 200) => route.fulfill({status, contentType: "application/json", body: JSON.stringify(body)});
    if (resource === "user") return json(user);
    if (resource === "client_profiles") return json(profiles);
    if (resource === "services") return json([{id: 1, name: "Gel", description: "Gel", duration_minutes: 60, price_cents: 6000, display_order: 1}, {id: 2, name: "Reparo", description: "Reparo", duration_minutes: 30, price_cents: 1000, display_order: 2}]);
    if (resource === "schedule_blocks") {
        if (method === "POST") {
            const inserted = request.postDataJSON().map((row, index) => ({...row, id: `added-block-${blocks.length + index}`, created_at: "2030-01-07T06:00:00Z"}));
            blocks.push(...inserted);
            return json(inserted);
        }
        return json(blocks);
    }
    if (resource === "appointments") {
        if (method === "PATCH") {
            const ids = url.searchParams.get("id") ?? "";
            appointments = appointments.map((row) => ids.includes(row.id) ? {...row, status: "completed"} : row);
        }
        return json(appointments);
    }
    if (resource === "admin_list_waitlist_requests") return json(sharedRequests);
    if (resource === "admin_create_waitlist_request") {
        sharedCreateArgs = request.postDataJSON();
        const requestRow = {id: "shared-request-1", client_id: sharedCreateArgs.p_client_id, service_name_snapshot: "Gel", selected_date: sharedCreateArgs.p_selected_date, week_start: "2030-01-07", week_end: "2030-01-13", source: "admin", status: "active"};
        sharedRequests = [requestRow];
        return json([requestRow]);
    }
    if (resource === "admin_cancel_waitlist_request") {
        cancelledRequestId = request.postDataJSON().p_request_id;
        sharedRequests = sharedRequests.filter((item) => item.id !== cancelledRequestId);
        return json(true);
    }
    if (resource === "waiting_list") {
        if (method === "POST") {
            const {client_id, preferred_date, preferred_time, preferred_dates, preferred_times} = request.postDataJSON();
            if (entries.some((entry) => entry.client_id === client_id)) return json({code: "23505", message: "duplicate"}, 409);
            entries.push({id: `w${++entryCounter}`, client_id, preferred_date, preferred_time, preferred_dates, preferred_times, created_at: `2030-01-07T06:00:0${entryCounter}Z`});
        }
        if (method === "DELETE") {
            if (failRemoval) return json({message: "simulated removal failure"}, 500);
            entries = entries.filter((entry) => `eq.${entry.id}` !== url.searchParams.get("id"));
        }
        return json(entries);
    }
    if (resource === "admin_create_client_appointment") {
        rpcCalls++;
        lastRpc = request.postDataJSON();
        if (failBooking) return json({message: "Falha simulada", code: "P0001"}, 400);
        const row = {...appointment(Number(lastRpc.p_client_profile_id.slice(1)), "confirmed", lastRpc.p_appointment_date, lastRpc.p_start_time), id: `created-${rpcCalls}`, service_name: lastRpc.p_service_name, duration_minutes: lastRpc.p_duration_minutes};
        appointments.push(row);
        return json([row]);
    }
    return json([]);
});
const openView = async (name) => {
    await page.locator(".admin-screen-heading h1").waitFor({state: "visible"});
    const trigger = page.getByRole("button", {name: "Menu", exact: true});
    if (await trigger.isVisible()) {
        await trigger.click();
        await page.locator("#admin-navigation-options").getByRole("button", {name, exact: true}).click();
        return;
    }
    const sidebar = page.locator(".admin-desktop-sidebar");
    if (await sidebar.count()) {
        await sidebar.getByRole("button", {name: new RegExp(name)}).click();
        return;
    }
    throw new Error(`No admin navigation for ${name}; viewport=${JSON.stringify(await page.evaluate(() => ({width: innerWidth, height: innerHeight})))}; body=${(await page.locator("body").innerText()).slice(0, 1200)}`);
};
const names = () => page.locator(".admin-clients__grid .admin-client-card h3").allTextContents();
const waitFor = async (check) => {for (let i = 0; i < 100; i++) {if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 50));} throw new Error("Condition timed out");};
const checkWidth = async (width) => {
    await page.setViewportSize({width, height: 844});
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `overflow at ${width}px`);
    for (const selector of [".admin-client-filters button", ".admin-waiting-list button", ".admin-waiting-list input", ".admin-waiting-booking", ".admin-waiting-booking button", ".admin-waiting-booking select"]) {
        const bounds = await page.locator(`${selector}:visible`).evaluateAll((items) => items.map((item) => {const rect = item.getBoundingClientRect(); return {left: rect.left, right: rect.right};}));
        assert(bounds.every((rect) => rect.left >= 0 && rect.right <= width + 1), `${selector} outside ${width}px`);
    }
    if (width === 375 && await page.locator(".admin-waiting-list__preferences").count()) await page.locator(".admin-waiting-list__preferences").screenshot({path: "node_modules/.cache/admin-features/preferences-375.png"});
    if (width === 375) await page.screenshot({path: `node_modules/.cache/admin-features/${await page.locator(".admin-waiting-booking").count() ? "booking" : await page.locator(".admin-waiting-list").count() ? "waiting" : "filters"}-375.png`, fullPage: true});
};
try {
    await page.goto(`${localUrl}/admin`);
    await page.locator(".admin-prototype-calendar").waitFor({state: "visible"});
    const januarySeventh = page.locator('.admin-prototype-calendar__days button[aria-label^="7 de janeiro de 2030"]');
    await januarySeventh.waitFor({state: "visible"});
    assert.match(await januarySeventh.getAttribute("aria-label"), /2 agendamentos/);
    const upcomingText = await page.locator(".admin-prototype-upcoming").innerText();
    assert.match(upcomingText, /Zélia/);
    assert.match(upcomingText, /Ana/);
    await openView("Clientes");
    await waitFor(async () => (await names()).length === 7);
    const count = () => page.locator(".admin-clients__count").innerText();
    assert.match(await count(), /7\s*clientes cadastradas/);
    const beforeFilterCalls = calls.length;
    await page.getByRole("button", {name: "Clientes com agendamento", exact: true}).click();
    assert.deepEqual(await names(), ["Ana", "Zélia"]);
    assert.match(await count(), /2\s*clientes com agendamento/);
    await page.getByLabel("Buscar cliente", {exact: true}).fill("Zé");
    assert.deepEqual(await names(), ["Zélia"]);
    assert.match(await count(), /2\s*clientes com agendamento/);
    await page.getByLabel("Buscar cliente", {exact: true}).fill("0001");
    assert.deepEqual(await names(), ["Ana"]);
    await page.getByRole("button", {name: "Clientes sem agendamento", exact: true}).click();
    assert.deepEqual(await names(), []);
    assert.match(await count(), /5\s*clientes sem agendamento/);
    await page.getByLabel("Buscar cliente", {exact: true}).fill("");
    assert.deepEqual(await names(), ["Beatriz", "Carla Antiga", "Dora Ausente", "Maria Cancelada", "Maria Concluída"]);
    const carlaWithoutAppointment = page.locator(".admin-client-card").filter({hasText: "Carla Antiga"});
    assert.match(await carlaWithoutAppointment.innerText(), /Agenda\s*Sem agendamento registrado/i);
    assert.match(await carlaWithoutAppointment.innerText(), /Cliente inativa/);
    assert.doesNotMatch(await carlaWithoutAppointment.innerText(), /Realizado|12:00/);
    const beatrizWithoutAppointment = page.locator(".admin-client-card").filter({hasText: "Beatriz"});
    assert.match(await beatrizWithoutAppointment.innerText(), /Agenda\s*Sem agendamento registrado/i);
    assert.doesNotMatch(await beatrizWithoutAppointment.innerText(), /Cliente inativa/);
    const cancelledWithoutAppointment = page.locator(".admin-client-card").filter({hasText: "Maria Cancelada"});
    assert.match(await cancelledWithoutAppointment.innerText(), /Agenda\s*Sem agendamento registrado/i);
    assert.doesNotMatch(await cancelledWithoutAppointment.innerText(), /Cliente inativa/);
    await page.getByLabel("Buscar cliente", {exact: true}).fill("Maria");
    assert.deepEqual(await names(), ["Maria Cancelada", "Maria Concluída"]);
    assert.match(await count(), /5\s*clientes sem agendamento/);
    await page.getByRole("button", {name: "Clientes sem agendamento", exact: true}).click();
    assert.match(await count(), /7\s*clientes cadastradas/);
    assert.equal(calls.length, beforeFilterCalls, "filters/counts must not query Supabase");
    for (const width of [375, 390, 430, 1280]) await checkWidth(width);
    console.log("PASS: active statuses, history, duplicates, A-Z, name/phone search, zero filter queries, four widths");
    await openView("Lista de espera");
    const searchClient = page.getByLabel("Pesquisar cliente", {exact: true});
    await searchClient.fill("Beatriz");
    await page.locator(".admin-client-picker__results").getByRole("option").first().click();
    await page.locator(".service-picker__trigger").click();
    await page.getByRole("listbox", {name: "Serviço", exact: true}).getByRole("option", {name: "Gel", exact: true}).click();
    const requestCalendar = page.locator(".admin-manual-month-calendar__grid");
    await requestCalendar.getByRole("button", {name: "8", exact: true}).click();
    assert.equal(await page.getByRole("button", {name: "Adicionar à lista compartilhada", exact: true}).isEnabled(), true);
    for (const width of [375, 390, 430, 1280]) await checkWidth(width);
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole("button", {name: "Adicionar à lista compartilhada", exact: true}).click();
    await waitFor(() => sharedRequests.length === 1);
    assert.deepEqual(sharedCreateArgs, {p_client_id: "c4", p_service_id: 1, p_selected_date: "2030-01-08"});
    const requestCard = page.locator(".shared-waitlist-request-card").first();
    await requestCard.waitFor();
    assert.match(await requestCard.innerText(), /Beatriz/);
    assert.match(await requestCard.innerText(), /Gel/);
    assert.match(await requestCard.innerText(), /08\/01\/2030/);
    assert.equal(rpcCalls, 0, "a waitlist request must not create an appointment");
    assert.equal(blocks.length, 1, "a waitlist request must not create a schedule block");
    page.once("dialog", (dialog) => dialog.accept());
    await requestCard.getByRole("button", {name: "Encerrar", exact: true}).click();
    await waitFor(() => sharedRequests.length === 0);
    assert.equal(cancelledRequestId, "shared-request-1");
    console.log("PASS: client filtering, appointment history, responsive admin screens, isolated shared-waitlist create/list/cancel with no appointment or schedule writes");
    console.log("All Supabase traffic intercepted with synthetic fixtures; no real database writes. RLS/migration require staging validation.");} finally {
    await browser.close();
}
