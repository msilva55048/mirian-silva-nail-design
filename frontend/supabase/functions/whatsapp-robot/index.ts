import {createClient} from "npm:@supabase/supabase-js@2.110.8";
import {type DailyStore, runDaily} from "./daily.ts";
import {answer, incomingMessages, type Store} from "./flow.ts";
import {BIRTHDAY_TEMPLATE, type Booking, chargeInOpenChat, chargeMessage, chargeTemplateDefinition, confirmationMessage, confirmationTemplateDefinition, helloMessage, type Outgoing, type Slot} from "./messages.ts";
import {samePhone, sameText, validSignature} from "./security.ts";

/**
 * Robô de confirmação pelo WhatsApp (API oficial da Meta).
 * Modo "test": conversa apenas com o telefone de teste. Modo "on": envia as confirmações,
 * e o aniversário, só para quem aceitou no site (a trava fica no banco).
 */
type Settings = {mode: "off" | "test" | "on"; app_id: string; phone_number_id: string; waba_id: string; test_phone: string; owner_phone: string; verify_token: string; trigger_secret: string};
type BookingRow = {id: string; client_name: string; service_name: string; appointment_date: string; start_time: string; phone: string};

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {auth: {persistSession: false, autoRefreshToken: false}});
const GRAPH = Deno.env.get("WHATSAPP_GRAPH_URL") ?? "https://graph.facebook.com/v25.0";
const token = () => Deno.env.get("WHATSAPP_TOKEN") ?? "";
const appSecret = () => Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {"Content-Type": "application/json"}});

async function graph(path: string, body?: unknown, accessToken = token()) {
    const response = await fetch(`${GRAPH}/${path}`, {
        method: body ? "POST" : "GET",
        headers: {Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json"},
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => ({}));
    // Só o motivo volta para o registro; a resposta inteira pode trazer dados da conta.
    return {ok: response.ok, data, error: response.ok ? null : `${data?.error?.code ?? response.status}: ${data?.error?.error_user_msg ?? data?.error?.message ?? "falha"}`.slice(0, 400)};
}

async function send(settings: Settings, to: string, message: Outgoing) {
    const testing = settings.mode === "test";
    if (testing && !samePhone(to, settings.test_phone)) throw new Error("Modo de teste: telefone não autorizado.");
    // O WhatsApp pode entregar o número sem o nono dígito, e o número de teste recusa essa forma (131030).
    const recipient = testing ? settings.test_phone : to;
    const result = await graph(`${settings.phone_number_id}/messages`, {messaging_product: "whatsapp", recipient_type: "individual", to: recipient, ...message});
    const wamid: string | null = result.data?.messages?.[0]?.id ?? null;
    await admin.from("whatsapp_robot_messages").insert({direction: "out", wamid, phone: recipient, kind: String(message.type), status: result.ok ? "sent" : "failed", error: result.error});
    return {...result, wamid};
}

const toBooking = (row: BookingRow): Booking => ({id: row.id, clientName: row.client_name, serviceName: row.service_name, date: row.appointment_date, time: row.start_time});

async function rpc<T>(name: string, args: Record<string, unknown> = {}) {
    const {data, error} = await admin.rpc(name, args);
    if (error) throw new Error(error.message);
    return data as T;
}
const openBookings = async () => (await rpc<BookingRow[]>("whatsapp_robot_bookings")).map(toBooking);

function replyStore(settings: Settings): Store {
    const apply = (id: string, action: string, slot?: Slot) => rpc<boolean>("whatsapp_robot_apply", {p_appointment_id: id, p_action: action, p_date: slot?.date ?? null, p_time: slot?.time ?? null});
    const required = async (id: string, action: string) => { if (!await apply(id, action)) throw new Error("Agendamento indisponível."); };
    return {
        ownerPhone: settings.owner_phone,
        testing: settings.mode === "test",
        testBookings: openBookings,
        claimGuide: (phone) => rpc<boolean>("whatsapp_robot_claim_guide", {p_phone: phone}),
        async findBooking(id, phone) {
            const rows = await rpc<BookingRow[]>("whatsapp_robot_bookings");
            const row = rows.find((item) => item.id === id && samePhone(phone, item.phone));
            return row ? toBooking(row) : null;
        },
        confirm: (id) => required(id, "confirmed"),
        cancel: (id) => required(id, "cancelled"),
        reschedule: (id, slot) => apply(id, "changed", slot),
        async freeSlots(id) {
            const slots = await rpc<Array<{slot_date: string; slot_time: string}>>("whatsapp_robot_free_slots", {p_appointment_id: id});
            return slots.map((slot) => ({date: slot.slot_date, time: slot.slot_time}));
        },
    };
}

/** Só usa o modelo de aniversário depois de aprovado pela Meta. */
async function birthdayFields(settings: Settings) {
    const list = await graph(`${settings.waba_id}/message_templates?name=${BIRTHDAY_TEMPLATE}&fields=name,status,language,components`);
    const template = (list.data?.data as Array<{name: string; status: string; language: string; components: Array<{type: string; text?: string}>}> | undefined)
        ?.find((item) => item.name === BIRTHDAY_TEMPLATE && item.status === "APPROVED" && item.language === "pt_BR");
    if (!template) return null;
    const body = template.components.find((item) => item.type === "BODY")?.text ?? "";
    return new Set(body.match(/\{\{\w+\}\}/g) ?? []).size;
}

function dailyStore(settings: Settings): DailyStore {
    return {
        confirmationQueue: async () => (await rpc<BookingRow[]>("whatsapp_robot_confirmation_queue")).map((row) => ({...toBooking(row), phone: row.phone})),
        birthdays: async () => (await rpc<Array<{client_id: string; client_name: string; phone: string}>>("whatsapp_robot_birthdays"))
            .map((row) => ({clientId: row.client_id, name: row.client_name, phone: row.phone})),
        birthdayFields: () => birthdayFields(settings),
        async claim(kind, ref, target) {
            const {data, error} = await admin.from("whatsapp_robot_sends").insert({kind, ref, target}).select("id").single();
            if (error?.code === "23505") return null;
            if (error) throw new Error(error.message);
            return data.id as number;
        },
        async finish(claim, sent) {
            await admin.from("whatsapp_robot_sends").update({ok: sent.ok, wamid: sent.wamid}).eq("id", claim);
        },
        send: (phone, message) => send(settings, phone, message),
    };
}

/** Data de hoje em São Paulo, no formato AAAA-MM-DD. */
const localDate = () => new Intl.DateTimeFormat("en-CA", {timeZone: "America/Sao_Paulo"}).format(Date.now());

type DeliveryStatus = {id?: string; status?: string; errors?: Array<{code?: number; title?: string; error_data?: {details?: string}}>};

/** A Meta avisa depois se entregou ou não; guardar o motivo é o que permite saber por que não chegou. */
async function recordDelivery(body: unknown) {
    const entries = (body as {entry?: Array<{changes?: Array<{value?: {statuses?: DeliveryStatus[]}}>}>})?.entry ?? [];
    for (const status of entries.flatMap((entry) => entry.changes ?? []).flatMap((change) => change.value?.statuses ?? [])) {
        if (!status.id || !status.status) continue;
        const error = status.errors?.map((item) => `${item.code}: ${item.error_data?.details ?? item.title ?? "falha"}`).join("; ").slice(0, 400) ?? null;
        await admin.from("whatsapp_robot_messages").update({status: status.status, error}).eq("wamid", status.id).eq("direction", "out");
    }
}

async function receive(settings: Settings, body: unknown) {
    await recordDelivery(body);
    for (const message of incomingMessages(body)) {
        // A Meta pode repetir o mesmo aviso: o identificador único impede responder duas vezes.
        const {error: duplicate} = await admin.from("whatsapp_robot_messages").insert({direction: "in", wamid: message.id, phone: message.from, kind: message.reply?.split(":")[0] ?? "text", status: "received"});
        if (duplicate) continue;
        if (settings.mode === "off" || (settings.mode === "test" && !samePhone(message.from, settings.test_phone))) continue;
        try {
            for (const reply of await answer(message, replyStore(settings))) {
                const result = await send(settings, message.from, reply);
                if (!result.ok) throw new Error(result.error ?? "falha no envio");
            }
        } catch (error) {
            await admin.from("whatsapp_robot_messages").update({status: "failed", error: (error instanceof Error ? error.message : JSON.stringify(error)).slice(0, 400)}).eq("wamid", message.id);
        }
    }
}

async function command(settings: Settings, action: unknown) {
    if (settings.mode === "off") return json({error: "O robô está desligado."}, 409);
    if (!token()) return json({error: "Falta WHATSAPP_TOKEN."}, 503);
    if (action === "daily") {
        if (settings.mode !== "on") return json({error: "O robô não está no ar."}, 409);
        return json(await runDaily(dailyStore(settings), localDate().slice(0, 4)));
    }
    if (action === "setup") {
        if (!appSecret()) return json({error: "Falta WHATSAPP_APP_SECRET."}, 503);
        const callback = `${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-robot`;
        const webhook = await graph(`${settings.app_id}/subscriptions`, {object: "whatsapp_business_account", callback_url: callback, verify_token: settings.verify_token, fields: "messages"}, `${settings.app_id}|${appSecret()}`);
        const account = await graph(`${settings.waba_id}/subscribed_apps`, {});
        const confirmation = await graph(`${settings.waba_id}/message_templates`, confirmationTemplateDefinition);
        return json({webhook: webhook.error ?? "ok", conta: account.error ?? "ok", confirmacao: confirmation.error ?? confirmation.data.status});
    }
    if (action === "templates") {
        const list = await graph(`${settings.waba_id}/message_templates?fields=name,status,category,rejected_reason&limit=50`);
        return json(list.error ? {error: list.error} : list.data.data);
    }
    if (action === "charge-template") {
        const created = await graph(`${settings.waba_id}/message_templates`, chargeTemplateDefinition);
        return json(created.error ? {error: created.error} : {status: created.data.status, category: created.data.category});
    }
    if (action === "charge-test") {
        // Amostra da cobrança: só o telefone de teste, com o agendamento mais novo dele.
        const own = (await rpc<BookingRow[]>("whatsapp_robot_bookings")).filter((item) => samePhone(item.phone, settings.test_phone));
        const {data: latest} = await admin.from("appointments").select("id, price_cents").in("id", own.map((item) => item.id)).order("created_at", {ascending: false}).limit(1).maybeSingle();
        const row = own.find((item) => item.id === latest?.id);
        if (!row || latest?.price_cents == null) return json({error: "Nenhum agendamento com valor para o telefone de teste."}, 409);
        let result = await send(settings, settings.test_phone, chargeMessage(toBooking(row), latest.price_cents));
        // Modelo ainda em análise: vai o mesmo texto pela conversa aberta.
        if (!result.ok) result = await send(settings, settings.test_phone, chargeInOpenChat(toBooking(row), latest.price_cents));
        return json(result.ok ? {ok: true} : {error: result.error}, result.ok ? 200 : 502);
    }
    if (action === "health") {
        // Só leitura: o que a própria Meta diz sobre a conta e o número (bloqueios e motivo).
        const account = await graph(`${settings.waba_id}?fields=name,account_review_status,business_verification_status,health_status`);
        const phone = await graph(`${settings.phone_number_id}?fields=display_phone_number,quality_rating,health_status`);
        return json({conta: account.error ?? account.data, numero: phone.error ?? phone.data});
    }
    if (settings.mode !== "test") return json({error: "Ação só do modo de teste."}, 409);
    if (action === "hello" || action === "send-test") {
        const bookings = await openBookings();
        if (!bookings.length) return json({error: "Nenhum agendamento em aberto para o telefone de teste."}, 409);
        // "hello" é o modelo pronto da Meta: abre a conversa enquanto o nosso texto está em análise.
        const messages = action === "hello" ? [helloMessage] : bookings.map(confirmationMessage);
        for (const message of messages) {
            const result = await send(settings, settings.test_phone, message);
            if (!result.ok) return json({error: result.error}, 502);
        }
        return json({ok: true, enviadas: messages.length});
    }
    return json({error: "Ação desconhecida."}, 400);
}

Deno.serve(async (request) => {
    const {data, error} = await admin.from("whatsapp_robot_settings").select("*").eq("singleton", true).maybeSingle();
    if (error || !data) return json({error: "Robô não configurado."}, 503);
    const settings = data as Settings;

    if (request.method === "GET") {
        const query = new URL(request.url).searchParams;
        const accepted = query.get("hub.mode") === "subscribe" && await sameText(query.get("hub.verify_token") ?? "", settings.verify_token);
        return accepted ? new Response(query.get("hub.challenge") ?? "") : json({error: "Não autorizado."}, 403);
    }
    if (request.method !== "POST") return json({error: "Método não permitido."}, 405);

    const raw = await request.text();
    const secret = request.headers.get("x-robot-secret");
    const trusted = secret ? await sameText(secret, settings.trigger_secret) : await validSignature(raw, request.headers.get("x-hub-signature-256"), appSecret());
    if (!trusted) return json({error: "Não autorizado."}, 403);
    let body: {action?: unknown};
    try { body = JSON.parse(raw); } catch { return json({error: "JSON inválido."}, 400); }
    if (secret) return command(settings, body.action);
    await receive(settings, body);
    return json({ok: true});
});
