/** Textos e formatos das mensagens do robô. Sem acesso à rede ou ao banco. */
export type Booking = {id: string; clientName: string; serviceName: string; date: string; time: string};
export type Slot = {date: string; time: string};
export type Outgoing = Record<string, unknown>;

export const CONFIRMATION_TEMPLATE = "confirmacao_agendamento";
export const BIRTHDAY_TEMPLATE = "feliz_aniversario";
export const TEMPLATE_LANGUAGE = "pt_BR";
const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
export const shortDate = (date: string) => { const [year, month, day] = date.split("-"); return `${day}/${month}/${year}`; };
export const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const when = (slot: Slot) => `${weekday(slot.date)}, ${shortDate(slot.date).slice(0, 5)}, às ${slot.time.slice(0, 5)}`;

const text = (body: string): Outgoing => ({type: "text", text: {body}});
const buttons = (body: string, options: Array<[string, string]>): Outgoing => ({
    type: "interactive",
    interactive: {type: "button", body: {text: body}, action: {buttons: options.map(([id, title]) => ({type: "reply", reply: {id, title}}))}},
});

const linkButton = (body: string, label: string, url: string): Outgoing => ({
    type: "interactive",
    interactive: {type: "cta_url", body: {text: body}, action: {name: "cta_url", parameters: {display_text: label, url}}},
});

/** Mesmo texto que o painel já usa; na Meta ele fica cadastrado como modelo com campos variáveis. */
export const confirmationTemplateDefinition = {
    name: CONFIRMATION_TEMPLATE, language: TEMPLATE_LANGUAGE, category: "UTILITY",
    components: [
        {type: "BODY",
            text: "Olá, {{1}}! ✨\n\nGostaria de confirmar seu\n*agendamento* comigo amanhã.\n\n💅 Serviço: {{2}}\n🗓️ Data: {{3}}\n🕐 Horário: {{4}}\n\nPosso confirmar sua presença?",
            example: {body_text: [["Ana", "Esmaltação em Gel com Blindagem", "04/01/2027", "09:00"]]}},
        {type: "BUTTONS", buttons: [
            {type: "QUICK_REPLY", text: "Confirmar"}, {type: "QUICK_REPLY", text: "Alterar horário"}, {type: "QUICK_REPLY", text: "Cancelar"},
        ]},
    ],
};
/** Cobrança do Pix: por enquanto só o cadastro na Meta; o envio entra depois da aprovação. */
export const chargeTemplateDefinition = {
    name: "cobranca_pix", language: TEMPLATE_LANGUAGE, category: "UTILITY",
    components: [
        {type: "BODY",
            text: "Olá, {{1}}! ✨\n\nSegue o Pix do seu atendimento de hoje comigo.\n\n💅 Serviço: {{2}}\n💰 Valor: {{3}}\n\nPara pagar, toque no botão abaixo e copie o código Pix.\nDepois de pagar, é só me avisar no meu WhatsApp pessoal. Obrigada! 💕",
            example: {body_text: [["Ana", "Alongamento", "R$ 150,00"]]}},
        {type: "BUTTONS", buttons: [
            {type: "URL", text: "Pagar com Pix", url: "https://agendamentosmiriansilva.com.br/?pix={{1}}", example: ["https://agendamentosmiriansilva.com.br/?pix=exemplo"]},
        ]},
    ],
};
const parameters = (values: string[]) => values.map((value) => ({type: "text", text: value.replace(/\s+/g, " ").trim() || "-"}));
const money = (cents: number) => new Intl.NumberFormat("pt-BR", {style: "currency", currency: "BRL"}).format(cents / 100);
/** Mesmo texto fora do modelo: a Meta só aceita se a pessoa escreveu ao robô nas últimas 24 horas. */
export function chargeInOpenChat(booking: Booking, priceCents: number): Outgoing {
    const values = [firstName(booking.clientName), booking.serviceName, money(priceCents)];
    const body = chargeTemplateDefinition.components[0].text!.replace(/\{\{(\d)\}\}/g, (_, index) => values[Number(index) - 1]);
    return linkButton(body, "Pagar com Pix", `https://agendamentosmiriansilva.com.br/?pix=${booking.id}`);
}
export function chargeMessage(booking: Booking, priceCents: number): Outgoing {
    return {type: "template", template: {name: chargeTemplateDefinition.name, language: {code: TEMPLATE_LANGUAGE}, components: [
        {type: "body", parameters: parameters([firstName(booking.clientName), booking.serviceName, money(priceCents)])},
        {type: "button", sub_type: "url", index: "0", parameters: [{type: "text", text: booking.id}]},
    ]}};
}
export function confirmationMessage(booking: Booking): Outgoing {
    const reply = (index: number, action: string) => ({type: "button", sub_type: "quick_reply", index: String(index), parameters: [{type: "payload", payload: `${action}:${booking.id}`}]});
    return {type: "template", template: {name: CONFIRMATION_TEMPLATE, language: {code: TEMPLATE_LANGUAGE}, components: [
        {type: "body", parameters: parameters([firstName(booking.clientName), booking.serviceName, shortDate(booking.date), booking.time.slice(0, 5)])},
        reply(0, "confirm"), reply(1, "change"), reply(2, "cancel"),
    ]}};
}

/** O texto é o aprovado na Meta; aqui só entra o primeiro nome, se o modelo tiver esse campo. */
export function birthdayMessage(name: string, fields: number): Outgoing {
    return {type: "template", template: {name: BIRTHDAY_TEMPLATE, language: {code: TEMPLATE_LANGUAGE},
        components: fields ? [{type: "body", parameters: parameters([firstName(name)])}] : []}};
}

export const helloMessage: Outgoing = {type: "template", template: {name: "hello_world", language: {code: "en_US"}}};

/** Mesma mensagem fora do modelo: a Meta só aceita se a pessoa escreveu ao robô nas últimas 24 horas. */
export function confirmationInOpenChat(booking: Booking): Outgoing {
    const values = [firstName(booking.clientName), booking.serviceName, shortDate(booking.date), booking.time.slice(0, 5)];
    const body = confirmationTemplateDefinition.components[0].text!.replace(/\{\{(\d)\}\}/g, (_, index) => values[Number(index) - 1]);
    return buttons(body, [[`confirm:${booking.id}`, "Confirmar"], [`change:${booking.id}`, "Alterar horário"], [`cancel:${booking.id}`, "Cancelar"]]);
}

export const thanks = (booking: Booking) => text(`Obrigada, ${firstName(booking.clientName)}! 💅\nSeu horário está confirmado: ${when(booking)}.\nEstarei te esperando!`);
export const askCancel = (booking: Booking) => buttons(`Você quer mesmo cancelar o seu horário de ${when(booking)}?`, [[`cancel_yes:${booking.id}`, "Sim, cancelar"], [`keep:${booking.id}`, "Não, manter"], [`change:${booking.id}`, "Alterar horário"]]);
export const cancelled = (booking: Booking) => text(`Tudo bem, ${firstName(booking.clientName)}. Seu horário de ${when(booking)} foi cancelado.\nQuando quiser marcar de novo, é só entrar em agendamentosmiriansilva.com.br 💖`);
export const changed = (booking: Booking) => text(`Prontinho, ${firstName(booking.clientName)}! 💅\nSeu novo horário é ${when(booking)}.`);
export const noLongerActive = () => text("Este horário já foi alterado ou cancelado. Para ver seus agendamentos, entre em agendamentosmiriansilva.com.br");
export const noSlots = (ownerPhone: string) => text(`No momento não encontrei horários livres para trocar. Seu horário atual continua marcado.\nFale com a Mirian: https://wa.me/${ownerPhone}`);
/** Mensagem escrita fora dos botões. A Meta aceita um só botão de link por mensagem, por isso são duas. */
export const onlyButtons = (ownerPhone: string): Outgoing[] => [
    linkButton("Oi! 😊 Esse número é só para confirmar, alterar ou cancelar horários.\n\nSe quiser conversar com a Mirian, chame no WhatsApp dela.", "Falar com a Mirian", `https://wa.me/${ownerPhone}`),
    linkButton("Se preferir, você também pode agendar e ver seus horários pelo site.", "Abrir o site", "https://agendamentosmiriansilva.com.br"),
];

export function chooseSlot(booking: Booking, slots: Slot[], taken = false): Outgoing {
    return {type: "interactive", interactive: {type: "list",
        body: {text: `${taken ? "Esse horário acabou de ser ocupado. " : ""}Escolha o novo horário. Enquanto você não escolher, o atual continua marcado.`},
        action: {button: "Ver horários", sections: [{title: "Horários livres", rows: slots.slice(0, 10).map((slot) => ({
            id: `slot:${booking.id}:${slot.date}T${slot.time.slice(0, 5)}`, title: `${shortDate(slot.date).slice(0, 5)} às ${slot.time.slice(0, 5)}`, description: weekday(slot.date),
        }))}]}}};
}
