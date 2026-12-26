import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(new URL(`../src/features/admin/${file}`, import.meta.url), "utf8");

test("o telefone da cliente abre o WhatsApp dela nos detalhes, no histórico e na cliente selecionada", () => {
    for (const file of ["views/useAgendaCards.tsx", "views/ClientHistoryFlow.tsx", "SelectedClientCard.tsx"]) {
        assert.match(read(file), /<WhatsAppPhone phone=/, file);
    }
    const link = read("WhatsAppPhone.tsx");
    assert.match(link, /normalizeBrazilianWhatsAppNumber\(phone\)/);
    assert.match(link, /https:\/\/wa\.me\/\$\{number\}/);
    assert.match(link, /rel="noopener noreferrer"/);
});
