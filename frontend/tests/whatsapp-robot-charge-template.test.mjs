import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {chargeTemplateDefinition} from "../supabase/functions/whatsapp-robot/messages.ts";

test("modelo de cobrança do Pix: texto aprovado pelo Mo, utilidade, com botão para o site", () => {
    const [body, buttons] = chargeTemplateDefinition.components;
    assert.equal(chargeTemplateDefinition.category, "UTILITY");
    assert.match(body.text, /Segue o Pix do seu atendimento de hoje comigo\./);
    assert.match(body.text, /avisar no meu WhatsApp pessoal/);
    assert.equal(body.example.body_text[0].length, 3);
    assert.equal(buttons.buttons[0].text, "Pagar com Pix");
    assert.equal(buttons.buttons[0].url, "https://agendamentosmiriansilva.com.br/?pix={{1}}");
});

test("o envio do modelo para a Meta é uma ação separada, que não manda mensagem", () => {
    const index = readFileSync(new URL("../supabase/functions/whatsapp-robot/index.ts", import.meta.url), "utf8");
    assert.match(index, /action === "charge-template"[\s\S]{0,200}message_templates`, chargeTemplateDefinition\)/);
});
