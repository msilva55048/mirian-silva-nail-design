/** Decide o que fazer com cada resposta da cliente. O banco entra por fora, para poder ser testado. */
import {askCancel, type Booking, cancelled, changed, chooseSlot, confirmationInOpenChat, noLongerActive, noSlots, type Outgoing, type Slot, thanks, onlyButtons} from "./messages.ts";

export interface Store {
    /** Só devolve o agendamento se ele estiver em aberto, no futuro e for deste telefone. */
    findBooking(id: string, phone: string): Promise<Booking | null>;
    confirm(id: string): Promise<void>;
    cancel(id: string): Promise<void>;
    /** false quando o horário deixou de estar livre. */
    reschedule(id: string, slot: Slot): Promise<boolean>;
    freeSlots(id: string): Promise<Slot[]>;
    /** Só no modo de teste: agendamentos que o atalho "teste" reenvia. */
    testBookings(): Promise<Booking[]>;
    /** true só uma vez por hora para cada telefone, para não repetir a orientação a cada mensagem. */
    claimGuide(phone: string): Promise<boolean>;
    ownerPhone: string;
    testing: boolean;
}

export type Incoming = {id: string; from: string; reply: string | null; text?: string};

type RawMessage = {id: string; from: string; text?: {body?: string}; button?: {payload?: string}; interactive?: {button_reply?: {id?: string}; list_reply?: {id?: string}}};

/** Lê o aviso da Meta e devolve só as mensagens recebidas (ignora entregue/lido). */
export function incomingMessages(body: unknown): Incoming[] {
    const entries = (body as {entry?: Array<{changes?: Array<{value?: {messages?: RawMessage[]}}>}>})?.entry ?? [];
    return entries.flatMap((entry) => entry.changes ?? []).flatMap((change) => change.value?.messages ?? [])
        .filter((message) => typeof message.id === "string" && typeof message.from === "string")
        .map((message) => ({id: message.id, from: message.from,
            reply: message.button?.payload ?? message.interactive?.button_reply?.id ?? message.interactive?.list_reply?.id ?? null, text: message.text?.body}));
}

export async function answer(message: Incoming, store: Store): Promise<Outgoing[]> {
    // Atalho só da fase de teste: escrever "teste" manda de novo a pergunta de confirmação.
    if (store.testing && /^\s*teste\W*$/i.test(message.text ?? "")) {
        const bookings = await store.testBookings();
        return bookings.length ? bookings.map(confirmationInOpenChat) : [noLongerActive()];
    }
    const [action, id, ...rest] = (message.reply ?? "").split(":");
    if (!id || !["confirm", "keep", "cancel", "cancel_yes", "change", "slot"].includes(action)) {
        return await store.claimGuide(message.from) ? onlyButtons(store.ownerPhone) : [];
    }
    return [await answerButton(message, store, action, id, rest.join(":"))];
}

async function answerButton(message: Incoming, store: Store, action: string, id: string, choice: string): Promise<Outgoing> {
    const booking = await store.findBooking(id, message.from);
    if (!booking) return noLongerActive();

    if (action === "confirm" || action === "keep") {
        await store.confirm(id);
        return thanks(booking);
    }
    if (action === "cancel") return askCancel(booking);
    if (action === "cancel_yes") {
        await store.cancel(id);
        return cancelled(booking);
    }

    let taken = false;
    if (action === "slot") {
        const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(choice);
        if (match) {
            const slot = {date: match[1], time: match[2]};
            if (await store.reschedule(id, slot)) {
                return changed({...booking, ...slot});
            }
            taken = true;
        }
    }
    const slots = await store.freeSlots(id);
    return slots.length ? chooseSlot(booking, slots, taken) : noSlots(store.ownerPhone);
}
