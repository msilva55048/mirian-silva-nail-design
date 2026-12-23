import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");

test("fechar a troca de horário volta para Meus agendamentos", () => {
    assert.match(app, /function closeBooking\(\) \{\s*if \(editingClientAppointment\) \{\s*setClientAccountSection\("appointments"\);\s*setShowClientAccount\(true\);/);
    assert.match(app, /onClick=\{closeBooking\}\s*aria-label="Fechar agenda"/);
});

test("área da cliente mostra o início quando nenhuma seção está aberta", () => {
    const rule = app.match(/const isClientHomeVisible = ([\s\S]*?);/)[1];
    const visible = new Function("clientHomeActive", "clientAccountSection", "showClientAccount", "bookingStep", `return ${rule};`);
    assert.equal(visible(false, "appointments", false, 1), true, "nada aberto");
    assert.equal(visible(false, "appointments", true, 1), false, "Meus agendamentos aberto");
    assert.equal(visible(false, "appointments", false, 2), false, "trocando horário");
    assert.equal(visible(false, "profile", false, 1), false, "perfil");
    assert.equal(visible(true, "appointments", false, 1), true, "início");
});

test("nomes dos serviços e setas da lista de espera não usam a cor clara do fundo", () => {
    assert.match(css, /client-modal--waitlist \.service-picker__menu button \{ color: #4f363e; \}/);
    assert.match(css, /client-modal--waitlist :is\(\.service-picker__trigger, \.client-week-picker__nav\) \{ color: #845e67 !important; \}/);
});
