import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {test} from "node:test";
import {answer, incomingMessages} from "../supabase/functions/whatsapp-robot/flow.ts";
import {confirmationInOpenChat, confirmationMessage, confirmationTemplateDefinition, reportMessage} from "../supabase/functions/whatsapp-robot/messages.ts";
import {samePhone, validSignature} from "../supabase/functions/whatsapp-robot/security.ts";
import {buildWhatsAppMessage} from "../supabase/functions/_shared/whatsapp.ts";

const id = "11111111-1111-4111-8111-111111111111";
const booking = {id, clientName: "Ana Exemplo", serviceName: "Esmaltação em Gel com Blindagem", date: "2027-01-04", time: "09:00:00"};
const slots = [{date: "2027-01-05", time: "08:30:00"}, {date: "2027-01-05", time: "10:30:00"}];
function store(options = {}) {
    const log = [];
    return {log, ownerPhone: "5548900000000",
        findBooking: async (value, phone) => value === id && phone === "5548911112222" && !options.gone ? booking : null,
        confirm: async () => log.push("confirm"), cancel: async () => log.push("cancel"),
        reschedule: async (_, slot) => { log.push(`reschedule ${slot.date} ${slot.time}`); return !options.taken; },
        freeSlots: async () => options.full ? [] : slots, claimGuide: async () => !options.guided, testing: !options.live, testBookings: async () => options.gone ? [] : [booking]};
}
const reply = (value, from = "5548911112222") => ({id: "wamid", from, reply: value});

test("a mensagem na Meta é igual à que o painel já envia", () => {
    const values = confirmationMessage(booking).template.components[0].parameters.map((item) => item.text);
    const text = confirmationTemplateDefinition.components[0].text.replace(/\{\{(\d)\}\}/g, (_, index) => values[index - 1]);
    assert.equal(text, buildWhatsAppMessage({client_name: booking.clientName, service_name: booking.serviceName, appointment_date: booking.date, start_time: booking.time}, "attendance-confirmation"));
    const chat = confirmationInOpenChat(booking).interactive;
    assert.equal(chat.body.text, text);
    assert.ok(chat.action.buttons.every((button) => button.reply.title.length <= 20));
});
test("confirmar registra e agradece", async () => {
    const s = store();
    assert.match((await answer(reply(`confirm:${id}`), s))[0].text.body, /confirmado: segunda, 04\/01, às 09:00/);
    assert.deepEqual(s.log, ["confirm"]);
});
test("cancelar pergunta antes e só cancela com o segundo toque", async () => {
    const s = store();
    const [question] = await answer(reply(`cancel:${id}`), s);
    assert.deepEqual(s.log, []);
    const [yes, keep] = question.interactive.action.buttons.map((button) => button.reply.id);
    await answer(reply(keep), s);
    assert.deepEqual(s.log.splice(0), ["confirm"]);
    await answer(reply(yes), s);
    assert.deepEqual(s.log, ["cancel"]);
});
test("alterar mostra os horários livres e troca pelo escolhido", async () => {
    const s = store();
    const rows = (await answer(reply(`change:${id}`), s))[0].interactive.action.sections[0].rows;
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => row.title.length <= 24 && row.id.length <= 200));
    assert.match((await answer(reply(rows[1].id), s))[0].text.body, /terça, 05\/01, às 10:30/);
    assert.deepEqual(s.log, ["reschedule 2027-01-05 10:30"]);
});
test("horário ocupado no meio do caminho não troca e mostra a lista de novo", async () => {
    const s = store({taken: true});
    assert.match((await answer(reply(`slot:${id}:2027-01-05T10:30`), s))[0].interactive.body.text, /acabou de ser ocupado/);
});
test("sem horário livre, o atual continua marcado", async () => {
    assert.match((await answer(reply(`change:${id}`), store({full: true})))[0].text.body, /atual continua marcado/);
});
test("outro telefone, agendamento encerrado, texto solto e código inventado não alteram nada", async () => {
    for (const [message, options] of [[reply(`cancel_yes:${id}`, "5548933334444")], [reply(`cancel_yes:${id}`), {gone: true}], [reply(null)], [reply("apagar:tudo")], [reply(`slot:${id}:lixo`)]]) {
        const s = store(options);
        assert.ok((await answer(message, s)).length);
        assert.deepEqual(s.log, []);
    }
});
test("texto fora dos botões leva para a Mirian e para o site, um link por mensagem", async () => {
    const links = (await answer({...reply(null), text: "Oi, quanto custa?"}, store())).map((item) => item.interactive.action.parameters);
    assert.deepEqual(links, [{display_text: "Falar com a Mirian", url: "https://wa.me/5548900000000"}, {display_text: "Abrir o site", url: "https://agendamentosmiriansilva.com.br"}]);
    assert.ok(links.every((link) => link.display_text.length <= 20));
    assert.deepEqual(await answer({...reply(null), text: "Alô?"}, store({guided: true})), []);
    assert.equal((await answer(reply(`confirm:${id}`), store({guided: true}))).length, 1);
});
test("escrever teste manda a pergunta de novo, sem alterar nada", async () => {
    const s = store();
    const [message] = await answer({...reply(null), text: " Teste! "}, s);
    assert.match(message.interactive.body.text, /Posso confirmar sua presença/);
    assert.deepEqual(s.log, []);
});
test("lê os três formatos de resposta e ignora entregue e lido", () => {
    const wrap = (value) => ({entry: [{changes: [{value}]}]});
    const base = {id: "m", from: "5548911112222"};
    assert.deepEqual(incomingMessages(wrap({messages: [{...base, button: {payload: "a:1"}}, {...base, interactive: {button_reply: {id: "b:1"}}}, {...base, interactive: {list_reply: {id: "c:1"}}}, {...base, text: {body: "oi"}}]})).map((item) => item.reply), ["a:1", "b:1", "c:1", null]);
    assert.deepEqual(incomingMessages(wrap({statuses: [{id: "m", status: "read"}]})), []);
    assert.deepEqual(incomingMessages({}), []);
});
test("limites da Meta e campos sem quebra de linha", () => {
    const report = reportMessage("2027-01-04", [{name: "Ana\nMaria", outcome: "confirmed"}, {name: "Bia", outcome: "waiting"}]);
    assert.deepEqual(report.template.components[0].parameters.map((item) => item.text), ["04/01/2027", "Ana Maria", "ninguém", "ninguém", "Bia"]);
});
test("só aceita aviso assinado pela Meta", async () => {
    const body = '{"a":"é"}', sign = (secret) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    assert.equal(await validSignature(body, sign("s"), "s"), true);
    assert.equal(await validSignature(body, sign("outro"), "s"), false);
    assert.equal(await validSignature(`${body} `, sign("s"), "s"), false);
    assert.equal(await validSignature(body, null, "s"), false);
    assert.equal(await validSignature(body, sign(""), ""), false);
});
test("reconhece o celular com e sem o nono dígito", () => {
    assert.equal(samePhone("554811112222", "+55 48 91111-2222"), true);
    assert.equal(samePhone("5548911112223", "5548911112222"), false);
    assert.equal(samePhone("", ""), false);
});
