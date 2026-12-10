import assert from "node:assert/strict";
import {chromium} from "playwright";
import {buildBrowserBundle, fulfillBrowserBundle} from "./browserBundle.mjs";

const bundle = await buildBrowserBundle({entry: "tests/fixtures/mirian-ai.html"});
const apiOrigin = new URL(bundle.apiUrl).origin;
const origin = "http://localhost";
const storageKey = "sb-mirian-ai-test-auth-token";
const user = {id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "teste@example.invalid", role: "authenticated", aud: "authenticated"};
const token = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub: user.id, exp: Math.floor(Date.now()/1000)+3600, role: "authenticated"})).toString("base64url")}.test`;
const browser = await chromium.launch({channel: "chrome", headless: true, args: ["--no-sandbox", "--disable-crash-reporter", "--disable-breakpad", "--no-proxy-server"]});

try {
    const context = await browser.newContext({viewport: {width: 1280, height: 800}, serviceWorkers: "block"});
    await context.addInitScript(({storageKey, token, user}) => {
        localStorage.setItem(storageKey, JSON.stringify({access_token: token, refresh_token: "test-only", expires_at: Math.floor(Date.now()/1000)+3600, expires_in: 3600, token_type: "bearer", user}));
    }, {storageKey, token, user});
    const calls = [];
    await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === origin) return fulfillBrowserBundle(route, origin, bundle);
        if (url.origin !== apiOrigin) return route.abort();
        if (request.method() === "OPTIONS") return route.fulfill({status: 204, headers: {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}});
        if (url.pathname.endsWith("/functions/v1/mirian-ai")) {
            const body = request.postDataJSON();
            calls.push(body);
            if (body.mode === "chat" && body.messages.at(-1).content === "Qual minha próxima cliente?") {
                return route.fulfill({status: 200, contentType: "application/json; charset=utf-8", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify({reply: "Cliente Fictícia Aurora — Serviço Fictício — 18/02/2027 às 11:00", proposals: [], links: []})});
            }
            if (body.mode === "chat" && body.messages.length === 1) {
                return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify({reply: "Qual serviço deseja agendar para Cliente Teste?", proposals: [], links: []})});
            }
            if (body.mode === "chat" && body.messages.length === 3) {
                return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify({reply: "Confira a proposta.", proposals: [{id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", tool_name: "create_appointment", summary: "Cliente Teste — Esmaltação em gel — 18/02/2027 às 11:00", expires_at: "2099-01-01T00:00:00Z"}], links: []})});
            }
            throw new Error(`Unexpected Mirian AI request: ${body.mode}/${body.messages?.length}`);
        }
        if (url.pathname.endsWith("/auth/v1/user")) return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify(user)});
        return route.fulfill({status: 200, contentType: "application/json", headers: {"Access-Control-Allow-Origin": origin}, body: JSON.stringify([])});
    });

    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${origin}${bundle.entryPath}`);
    await page.getByRole("button", {name: "Abrir Mirian AI"}).click();
    const input = page.getByRole("textbox", {name: "Comando para Mirian AI"});
    await input.fill("Agende Cliente Teste dia 18 de fevereiro de 2027 às 11h.");
    await page.getByRole("button", {name: "Enviar"}).click();
    await page.getByText("Qual serviço deseja agendar para Cliente Teste?").waitFor();
    await input.fill("Esmaltação em gel.");
    await page.getByRole("button", {name: "Enviar"}).click();
    await page.getByText("Confira a proposta.").waitFor();
    await page.getByText("Cliente Teste — Esmaltação em gel — 18/02/2027 às 11:00", {exact: true}).waitFor();

    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].messages.map(({role, content}) => ({role, content})), [
        {role: "user", content: "Agende Cliente Teste dia 18 de fevereiro de 2027 às 11h."},
        {role: "assistant", content: "Qual serviço deseja agendar para Cliente Teste?"},
        {role: "user", content: "Esmaltação em gel."},
    ]);
    assert.equal(calls.some((body) => body.mode === "confirm"), false, "proposal stays unexecuted until an explicit confirmation");
    await input.fill("Qual minha próxima cliente?");
    await page.getByRole("button", {name: "Enviar"}).click();
    await page.getByText("Cliente Fictícia Aurora — Serviço Fictício — 18/02/2027 às 11:00").waitFor();
    assert.equal(calls.at(-1).messages.at(-1).content, "Qual minha próxima cliente?");
    console.log(JSON.stringify({conversationTurns: calls.length, contextPreserved: true, clarificationAsked: true, proposalNotExecuted: true, utf8ReplyPreserved: true, liveLLM: false, productionWrites: false}));
    await context.close();
} finally {
    await browser.close();
}
