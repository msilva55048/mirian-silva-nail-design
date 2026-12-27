import assert from "node:assert/strict";
import {test} from "node:test";
import {appSource} from "./support/appSource.mjs";

test("o painel não gera mais mensagem de confirmação para envio manual", () => {
    assert.doesNotMatch(appSource, /Mensagens pendentes|Solicitar confirmação|buildWhatsAppMessage|openWhatsAppNotification|admin-pending-messages/);
});
