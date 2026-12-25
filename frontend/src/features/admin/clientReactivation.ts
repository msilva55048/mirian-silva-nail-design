import {type AdminClient} from "./types";
import {normalizePhoneForWhatsApp} from "./utils";

/** Dias desde o último atendimento; null quando já há horário futuro ou nunca foi atendida. */
export function getDaysSinceLastVisit(client: AdminClient, today: Date): number | null {
    if (client.nextAppointment || !client.lastAppointment) return null;
    const [year, month, day] = client.lastAppointment.appointment_date.split("-").map(Number);
    const days = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(year, month - 1, day)) / 86_400_000);
    return Number.isFinite(days) ? days : null;
}

export function getClientReactivationWhatsAppUrl(client: AdminClient, today: Date) {
    if (client.nextAppointment) return null;

    const firstName = client.name.trim().split(/\s+/)[0];
    let message: string | null = null;

    if (client.lastAppointment) {
        const [year, month, day] = client.lastAppointment.appointment_date.split("-").map(Number);
        const lastDate = new Date(year, month - 1, day);
        const elapsedDays = getDaysSinceLastVisit(client, today);
        // Aos 30 dias a Mirian recebe o aviso, então a mensagem já precisa estar aqui.
        if (elapsedDays !== null && elapsedDays >= 30) {
            const formattedDate = lastDate.toLocaleDateString("pt-BR", {day: "numeric", month: "long"});
            const elapsed = `${elapsedDays} dias`;
            message = `Oi, ${firstName}! Tudo bem? Estou sentindo sua falta e com saudade de te atender 😊\n\nSeu último agendamento de manutenção foi no dia ${formattedDate}. Já faz ${elapsed} desde então! Vamos realizar um novo agendamento para mantermos suas unhas lindas e impecáveis?\n\nVai ser um prazer te atender novamente! Você pode escolher o melhor dia e horário pelo nosso site: https://agendamentosmiriansilva.com.br/`;
        }
    } else {
        const cancelledFirstAppointment = client.appointments.find((appointment) => appointment.status === "cancelled");
        if (cancelledFirstAppointment) {
            message = `Oi, ${firstName}! Tudo bem? 😊\n\nVi que seu primeiro agendamento de manutenção acabou sendo cancelado e não chegamos a nos conhecer. Quando for um bom momento para você, vou adorar te receber e cuidar das suas unhas.\n\nVocê pode escolher o melhor dia e horário pelo nosso site: https://agendamentosmiriansilva.com.br/`;
        } else if (client.appointments.length === 0) {
            message = `Oi, ${firstName}! Tudo bem? 😊\n\nVi que você se cadastrou no site, mas ainda não fez seu primeiro agendamento de manutenção. Quando quiser, será um prazer te receber e cuidar das suas unhas.\n\nVocê pode escolher o melhor dia e horário pelo nosso site: https://agendamentosmiriansilva.com.br/`;
        }
    }

    if (!message) return null;
    const phone = normalizePhoneForWhatsApp(client.phone);
    return phone.length >= 12 ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}` : null;
}
