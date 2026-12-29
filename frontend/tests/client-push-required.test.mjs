import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {test} from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const gatePath = "src/features/public/views/ClientPushGate.tsx";

test("o site da cliente fica travado até o sino ser ativado", () => {
    assert.ok(existsSync(new URL(`../${gatePath}`, import.meta.url)));
    assert.match(read("src/features/public/PublicSite.tsx"), /\n {20}<ClientPushGate /);
    const gate = read(gatePath);
    assert.match(gate, /enableClientPush\(\)/);
    assert.doesNotMatch(gate, /Agora não|Fechar|localStorage|snooze/);
});

test("falha nossa de verificação ou de configuração não tranca a cliente", () => {
    const gate = read(gatePath);
    assert.match(gate, /const LOCKED: ClientPushState\[\] = \["inactive", "blocked", "ios-home-screen", "unsupported"\];/);
});

test("quem já deu a permissão é religada sem tocar em nada", () => {
    assert.match(read(gatePath), /Notification\.permission === "granted"/);
});

test("depois de ativado não há como desativar, nem cliente nem ADM", () => {
    for (const path of [
        "src/lib/clientPush.ts", "src/lib/adminPush.ts",
        "src/features/public/hooks/useClientNotifications.ts", "src/features/admin/hooks/useAdminNotifications.ts",
        "src/features/public/views/ClientNotificationsPage.tsx", "src/features/public/views/ClientAccountPage.tsx",
        "src/features/admin/views/AdminNotificationsView.tsx",
    ]) assert.doesNotMatch(read(path), /disableClientPush|disableAdminPush|Desativar notificações|"Desativar"/, path);
});
