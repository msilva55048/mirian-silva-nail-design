// Browser UI test with synthetic photos and mocked Supabase/Edge Function calls.
// This validates desktop/mobile interaction only, not a live LLM or production write.
import assert from "node:assert/strict";
import {deflateSync} from "node:zlib";
import {chromium} from "playwright";
import {buildBrowserBundle, fulfillBrowserBundle} from "./browserBundle.mjs";

const bundle = await buildBrowserBundle({entry: "tests/fixtures/mirian-ai.html"});
const apiOrigin = new URL(bundle.apiUrl).origin;
const storageKey = "sb-mirian-ai-test-auth-token";
const user = {id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "teste@example.invalid", role: "authenticated", aud: "authenticated"};
const token = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: Math.floor(Date.now()/1000)+3600, role: "authenticated"})).toString("base64url")}.test`;

function crc32(buffer) {
    let crc = 0xffffffff;
    for (const byte of buffer) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (~crc) >>> 0;
}
function pngChunk(type, data) {
    const typeBytes = Buffer.from(type);
    const body = Buffer.concat([typeBytes, data]);
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([head, body, crc]);
}
const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
    pngChunk("IDAT", deflateSync(Buffer.from([0, 220, 100, 130, 255]))),
    pngChunk("IEND", Buffer.alloc(0)),
]);

const browser = await chromium.launch({channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-crash-reporter", "--disable-breakpad", "--no-proxy-server", "--use-fake-device-for-media-stream"]});
const scenarios = [
    {viewport: {width: 1440, height: 900}, mobile: false, voice: false},
    {viewport: {width: 390, height: 844}, mobile: true, voice: true},
];
const results = [];
const origin = "http://localhost";
try {
    for (const scenario of scenarios) {
        const context = await browser.newContext({viewport: scenario.viewport, isMobile: scenario.mobile, hasTouch: scenario.mobile, serviceWorkers: "block"});
        await context.grantPermissions(["microphone"], {origin});
        await context.addInitScript(({storageKey, token, user, useVoice}) => {
            localStorage.setItem(storageKey, JSON.stringify({access_token: token, refresh_token: "test-only", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, token_type: "bearer", user}));
            if (useVoice) window.SpeechRecognition = class {
                start() {
                    this.onstart?.();
                    this.onaudiostart?.();
                    this.onspeechstart?.();
                    this.onresult?.({results: [[{transcript: "substitua a foto do meu perfil usando a imagem anexada", isFinal: true}]]});
                    this.onend?.();
                }
                stop() { this.onend?.(); }
            };
        }, {storageKey, token, user, useVoice: scenario.voice});
        const calls = [];
        await context.route("**/*", async (route) => {
            const request = route.request();
            const url = new URL(request.url());
            if (url.origin === origin) return fulfillBrowserBundle(route, origin, bundle);
            if (url.origin !== apiOrigin) return route.abort();
            if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers: {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}});
            if (url.pathname.endsWith("/functions/v1/mirian-ai")) {
                const body = request.postDataJSON();
                calls.push({mode: body.mode, body});
                if (body.mode === "chat") {
                    return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify({reply: "Revise a proposta.", proposals: [{id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", tool_name: "set_my_profile_photo", summary: "Substituir foto de teste", expires_at: "2099-01-01T00:00:00Z", attachment_ids: body.attachments.map((item) => item.id)}], links: []})});
                }
                if (body.mode === "confirm") {
                    return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify({reply: "Sua foto de perfil foi atualizada.", links: []})});
                }
            }
            if (url.pathname.endsWith("/auth/v1/user")) return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify(user)});
            return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify([])});
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10_000);
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));
        await page.goto(`${origin}${bundle.entryPath}`);
        await page.getByRole("button", {name: "Abrir Mirian AI"}).click();
        await page.locator('input[type="file"]').setInputFiles({name: "unha.png", mimeType: "image/png", buffer: png});
        try { await page.getByAltText("Anexo unha.png").waitFor(); }
        catch (error) { console.error(JSON.stringify({body: await page.locator("body").innerText(), pageErrors, files: await page.locator('input[type="file"]').evaluate((input) => [...input.files].map((file) => ({name: file.name, type: file.type, size: file.size})))})); throw error; }
        if (scenario.voice) {
            await page.getByRole("button", {name: "Falar comando"}).click();
            await page.getByRole("textbox", {name: "Comando para Mirian AI"}).waitFor({state: "visible"});
            await page.getByRole("textbox", {name: "Comando para Mirian AI"}).waitFor({state: "attached"});
            await page.waitForFunction(() => document.querySelector('textarea[aria-label="Comando para Mirian AI"]')?.value === "substitua a foto do meu perfil usando a imagem anexada");
            assert.equal(calls.length, 0, "a final transcript is reviewable and is not sent automatically");
            await page.getByRole("button", {name: "Enviar"}).click();
        } else {
            await page.getByRole("textbox", {name: "Comando para Mirian AI"}).fill("Substitua a foto do meu perfil pela imagem anexada.");
            await page.getByRole("button", {name: "Enviar"}).click();
        }
        try {
            await page.getByText("Substituir foto de teste", {exact: true}).waitFor();
        } catch (error) {
            console.error(JSON.stringify({calls: calls.map(({mode, body}) => ({mode, messageCount: body.messages?.length, attachmentCount: body.attachments?.length})), pageErrors, body: await page.locator("body").innerText()}));
            throw error;
        }
        assert.equal(calls[0]?.mode, "chat");
        assert.equal(calls[0].body.attachments.length, 1);
        assert.equal(calls[0].body.attachments[0].mime_type, "image/jpeg");
        assert(!("data_base64" in calls[0].body.attachments[0]), "image bytes remain local until explicit confirmation");
        await page.getByRole("button", {name: "Confirmar", exact: true}).click();
        await page.getByText("Sua foto de perfil foi atualizada.", {exact: true}).waitFor();
        const confirmation = calls.find((call) => call.mode === "confirm");
        assert.equal(confirmation.body.attachments.length, 1);
        assert.equal(confirmation.body.attachments[0].mime_type, "image/jpeg");
        assert.equal(Buffer.from(confirmation.body.attachments[0].data_base64, "base64")[0], 0xff, "confirmation carries an actual JPEG created by browser compression");
        assert.equal(await page.locator(".mirian-ai-attachment").count(), 0, "consumed image is released after successful completion");
        assert.deepEqual(pageErrors, []);
        results.push({viewport: scenario.viewport, voice: scenario.voice, fileSelection: true, confirmationOnlyUpload: true, browserErrors: pageErrors});
        await context.close();
    }
} finally {
    await browser.close();
}
assert.equal(results.length, 2);
console.log(JSON.stringify({browserScenarios: results.length, passed: true, liveLLM: false, productionWrites: false}));
