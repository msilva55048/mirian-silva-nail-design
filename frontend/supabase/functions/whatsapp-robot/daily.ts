/** Envios que o robô faz sozinho. Banco e Meta entram por fora, para poder ser testado. */
import {birthdayMessage, type Booking, confirmationMessage, type Outgoing} from "./messages.ts";

export type Sent = {ok: boolean; wamid: string | null};
export interface DailyStore {
    confirmationQueue(): Promise<Array<Booking & {phone: string}>>;
    birthdays(): Promise<Array<{clientId: string; name: string; phone: string}>>;
    /** Quantos campos o modelo de aniversário tem; null enquanto a Meta não aprovar. */
    birthdayFields(): Promise<number | null>;
    /** Reserva o envio antes de mandar; null se já foi reservado (nunca repete). */
    claim(kind: "confirmation" | "birthday", ref: string, target: string): Promise<number | null>;
    finish(claim: number, sent: Sent): Promise<void>;
    send(phone: string, message: Outgoing): Promise<Sent>;
}

async function deliver(store: DailyStore, claim: number, phone: string, message: Outgoing) {
    let sent: Sent = {ok: false, wamid: null};
    try { sent = await store.send(phone, message); } catch { /* fica como falha: o envio não é repetido */ }
    await store.finish(claim, sent);
    return sent.ok;
}

export async function runDaily(store: DailyStore, year: string) {
    const result = {confirmacoes: 0, aniversarios: 0, falhas: 0};
    for (const booking of await store.confirmationQueue()) {
        const claim = await store.claim("confirmation", booking.id, `${booking.date} ${booking.time}`);
        if (claim === null) continue;
        if (await deliver(store, claim, booking.phone, confirmationMessage(booking))) result.confirmacoes += 1;
        else result.falhas += 1;
    }
    const people = await store.birthdays();
    const fields = people.length ? await store.birthdayFields() : null;
    if (fields === null || fields > 1) return result;
    for (const person of people) {
        const claim = await store.claim("birthday", person.clientId, year);
        if (claim === null) continue;
        if (await deliver(store, claim, person.phone, birthdayMessage(person.name, fields))) result.aniversarios += 1;
        else result.falhas += 1;
    }
    return result;
}
