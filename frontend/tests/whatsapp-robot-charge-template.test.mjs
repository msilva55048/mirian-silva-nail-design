import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {chargeInOpenChat, chargeMessage, chargeTemplateDefinition} from "../supabase/functions/whatsapp-robot/messages.ts";

test("modelo de cobrança do Pix: texto aprovado pelo Mo, utilidade, com botão para o site", () => {
    const [body, buttons] = chargeTemplateDefinition.components;
    assert.equal(chargeTemplateDefinition.category, "UTILITY");
    assert.match(body.text, /Segue o Pix do seu atendimento de hoje comigo\./);
    assert.match(body.text, /copie o código Pix\.\nObrigada! 💕$/);
    assert.doesNotMatch(body.text, /WhatsApp pessoal/);
    assert.equal(body.example.body_text[0].length, 3);
    assert.equal(buttons.buttons[0].text, "Pagar com Pix");
    assert.equal(buttons.buttons[0].url, "https://agendamentosmiriansilva.com.br/?pix={{1}}");
});

test("o envio do modelo para a Meta é uma ação separada, que não manda mensagem", () => {
    const index = readFileSync(new URL("../supabase/functions/whatsapp-robot/index.ts", import.meta.url), "utf8");
    assert.match(index, /action === "charge-template"[\s\S]{0,200}message_templates`, chargeTemplateDefinition\)/);
});

test("mensagem de cobrança leva primeiro nome, serviço, valor do agendamento e o link dele", () => {
    const sent = chargeMessage({id: "abc", clientName: "Ana Souza", serviceName: "Reparo", date: "2027-01-04", time: "09:00:00"}, 1000);
    const [body, button] = sent.template.components;
    assert.equal(sent.template.name, "cobranca_pix_atendimento");
    assert.deepEqual(body.parameters.map((item) => item.text.replace(/\s/g, " ")), ["Ana", "Reparo", "R$ 10,00"]);
    assert.deepEqual(button, {type: "button", sub_type: "url", index: "0", parameters: [{type: "text", text: "abc"}]});
});

test("o teste da cobrança só vai para o telefone de teste", () => {
    const index = readFileSync(new URL("../supabase/functions/whatsapp-robot/index.ts", import.meta.url), "utf8");
    const action = index.slice(index.indexOf('action === "charge-test"'), index.indexOf('action === "health"'));
    assert.match(action, /samePhone\(item\.phone, settings\.test_phone\)/);
    assert.match(action, /send\(settings, settings\.test_phone, chargeMessage\(/);
    assert.doesNotMatch(action.replaceAll("send(settings, settings.test_phone", ""), /send\(settings/);
});

test("na conversa aberta, a amostra usa o mesmo texto do modelo e o link do agendamento", () => {
    const sent = chargeInOpenChat({id: "abc", clientName: "Ana Souza", serviceName: "Reparo", date: "2027-01-04", time: "09:00:00"}, 1000);
    assert.match(sent.interactive.body.text, /Olá, Ana! ✨/);
    assert.match(sent.interactive.body.text, /💰 Valor: R\$\s10,00/);
    assert.deepEqual(sent.interactive.action.parameters, {display_text: "Pagar com Pix", url: "https://agendamentosmiriansilva.com.br/?pix=abc"});
});
