import {supabase} from "./supabase";
import {hasWebPushConfiguration, isWebPushSupported, vapidPublicKey, webPushConfigurationError} from "./pushConfig";

export type ClientPushState = "loading" | "error" | "active" | "inactive" | "unsupported" | "ios-home-screen" | "configuration-error" | "blocked";

export function isIOSDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandaloneDisplay() {
    return window.matchMedia?.("(display-mode: standalone)").matches === true || (navigator as Navigator & {standalone?: boolean}).standalone === true;
}

function supported() {
    return isWebPushSupported();
}

function decodeKey(value: string) {
    const padding = "=".repeat((4 - (value.length % 4)) % 4);
    const bytes = window.atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bytes, (character) => character.charCodeAt(0));
}

async function registration() {
    await navigator.serviceWorker.register("/push-sw.js", {scope: "/"});
    const active = await navigator.serviceWorker.ready;
    if (!active.active) throw new Error("O Service Worker de notificações ainda não está ativo.");
    return active;
}

async function send(action: "subscribe" | "unsubscribe", subscription: PushSubscription) {
    const {error} = await supabase.functions.invoke("client-web-push", {
        body: {action, subscription: subscription.toJSON()},
    });
    if (error) throw error;
}

export async function isClientPushRegistered() {
    if (!supported()) return false;
    const subscription = await (await registration()).pushManager.getSubscription();
    if (!subscription) return false;
    const {data, error} = await supabase.functions.invoke("client-web-push", {body: {action: "status", subscription: subscription.toJSON()}});
    if (error) throw error;
    return data?.registered === true;
}

export async function getClientPushState(): Promise<ClientPushState> {
    if (isIOSDevice() && !isStandaloneDisplay()) return "ios-home-screen";
    if (!supported()) return "unsupported";
    if (!hasWebPushConfiguration()) return "configuration-error";
    if (Notification.permission === "denied") return "blocked";
    if (Notification.permission !== "granted") return "inactive";
    const subscription = await (await registration()).pushManager.getSubscription();
    if (!subscription) return "inactive";
    return await isClientPushRegistered() ? "active" : "inactive";
}

export async function enableClientPush() {
    if (isIOSDevice() && !isStandaloneDisplay()) {
        throw new Error("Para receber notificações no iPhone, adicione este site à Tela de Início e abra pelo ícone criado.");
    }
    if (!supported()) throw new Error("Este navegador não oferece suporte a notificações Web Push.");
    if (!hasWebPushConfiguration()) throw new Error(webPushConfigurationError);
    if (await Notification.requestPermission() !== "granted") throw new Error("A permissão de notificações não foi concedida.");
    const reg = await registration();
    const current = await reg.pushManager.getSubscription();
    const subscription = current ?? await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: decodeKey(vapidPublicKey!)});
    try {
        await send("subscribe", subscription);
        if (!await isClientPushRegistered()) throw new Error("O backend não confirmou a ativação das notificações neste aparelho.");
    } catch (error) { if (!current) await subscription.unsubscribe(); throw error; }
}

export async function disableClientPush() {
    if (!supported()) return;
    const subscription = await (await registration()).pushManager.getSubscription();
    if (!subscription) return;
    await send("unsubscribe", subscription);
    if (await isClientPushRegistered()) throw new Error("O backend ainda reconhece as notificações como ativas.");
}
