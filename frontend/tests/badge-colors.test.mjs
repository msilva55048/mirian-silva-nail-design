import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("na área da cliente, agendado fica amarelo e o desconto acompanha a cor do status", () => {
    const rose = read("styles/app/38-cliente-rose.css");
    assert.match(rose, /status\.status-pending \{[^}]*#fff5d9/);
    assert.match(rose, /status\.status-confirmed \{[^}]*#e7f7eb/);
    assert.match(rose, /status\.status-cancelled \{[^}]*#fff0f0/);
    assert.match(read("features/public/views/ClientAccountPage.tsx"), /client-account__appointment-discount is-\$\{getClientAppointmentDisplayStatus\(appointment\)\.className\}/);
    assert.match(rose, /appointment-discount\.is-pending \{[^}]*#fff5d9/);
    assert.match(rose, /appointment-discount\.is-confirmed \{[^}]*#e7f7eb/);
});

test("no painel, indicação e -30% ficam amarelos até a confirmação e verdes depois", () => {
    const css = read("features/admin/styles/base/appointments.ts");
    assert.match(css, /:has\(\.admin-status--scheduled, \.admin-status--pending\) \.admin-referral-discount \{[^}]*#fff4d9/);
    assert.match(css, /:has\(\.admin-status--confirmed\) \.admin-referral-discount \{[^}]*#e7f7ed/);
});

test("cancelado fica vermelho, junto com o desconto e a indicação", () => {
    assert.match(read("styles/app/38-cliente-rose.css"), /appointment-discount\.is-cancelled \{[^}]*#fff0f0/);
    assert.match(read("features/admin/styles/base/appointments.ts"), /:has\(\.admin-status--cancelled\) \.admin-referral-discount \{[^}]*#f8e7ea/);
});
