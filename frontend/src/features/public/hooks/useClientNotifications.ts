import {useEffect} from "react";
import {
    type ClientPushState,
    disableClientPush,
    enableClientPush,
    getClientPushState,
    isClientPushRegistered,
    isIOSDevice,
    isStandaloneDisplay,
} from "../../../lib/clientPush";
import {supabase} from "../../../lib/supabase";
import {type ClientNotificationsState} from "../state/useClientNotificationsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type ClientNotification} from "../types";

/** Central de notificações e ativação do push. */
export function useClientNotifications(site: ClientSessionState & ClientNotificationsState) {
    const {
        clientNotifications, clientProfile, clientPushState, setClientAccountSection, setClientHomeActive,
        setClientNotifications, setClientPushError, setClientPushState, setShowClientAccount,
        setShowClientNotifications, setShowIosPushGuide,
    } = site;

    const unreadClientNotificationCount = clientNotifications.filter((item) => !item.read_at).length;

    useEffect(() => {
        if (!clientProfile) { setClientPushState("inactive"); return; }
        setClientPushState("loading");
        void (async () => {
            try {
                const state = await getClientPushState();
                setClientPushState(state === "active" && !(await isClientPushRegistered()) ? "inactive" : state);
                setClientPushError(state === "configuration-error"
                    ? "As notificações estão disponíveis, mas a configuração Web Push não está publicada."
                    : state === "ios-home-screen" ? "Para receber notificações no iPhone, adicione este site à Tela de Início e abra pelo ícone criado."
                    : state === "blocked" ? "A permissão de notificações está bloqueada nas configurações do navegador."
                        : state === "unsupported" ? "Este navegador não oferece suporte a notificações Web Push."
                            : "");
            } catch (error) {
                setClientPushState("error");
                setClientPushError(error instanceof Error ? error.message : "Não foi possível verificar as notificações. Tente novamente.");
            }
        })();
    }, [clientProfile, setClientPushError, setClientPushState]);

    useEffect(() => {
        if (!clientProfile) {
            setClientNotifications([]);
            return;
        }
        let active = true;
        const load = async () => {
            const {data, error} = await supabase
                .from("client_notifications")
                .select("id, type, title, message, data, entity_type, entity_id, created_at, read_at")
                .order("created_at", {ascending: false})
                .limit(20);
            if (active && !error) setClientNotifications((data ?? []) as ClientNotification[]);
        };
        void load();
        const channel = supabase.channel(`client-notifications-${clientProfile.id}`)
            .on("postgres_changes", {event: "*", schema: "public", table: "client_notifications", filter: `client_id=eq.${clientProfile.id}`}, () => void load())
            .subscribe();
        return () => { active = false; void supabase.removeChannel(channel); };
    }, [clientProfile, setClientNotifications]);

    async function markClientNotificationRead(notification: ClientNotification) {
        if (notification.read_at) return;
        await supabase.rpc("mark_client_notification_read", {p_notification_id: notification.id});
        setClientNotifications((current) => current.map((item) => item.id === notification.id ? {...item, read_at: new Date().toISOString()} : item));
    }

    async function markAllClientNotificationsRead() {
        await supabase.rpc("mark_all_client_notifications_read");
        setClientNotifications((current) => current.map((item) => item.read_at ? item : {...item, read_at: new Date().toISOString()}));
    }

    function openClientNotification(notification: ClientNotification) {
        void markClientNotificationRead(notification);
        if (notification.type.startsWith("appointment-")) setClientAccountSection("appointments");
        else if (notification.type.startsWith("referral-")) setClientAccountSection("referral");
        else if (notification.type === "waitlist-opportunity") setClientAccountSection("waitlist");
        setClientHomeActive(false);
        setShowClientNotifications(false);
        setShowClientAccount(true);
    }

    async function toggleClientPush() {
        if (clientPushState === "loading") return;
        setClientPushError("");
        if (clientPushState !== "active" && isIOSDevice() && !isStandaloneDisplay()) { setShowIosPushGuide(true); return; }
        setClientPushState("loading");
        try {
            if (clientPushState === "active") { await disableClientPush(); setClientPushState("inactive"); }
            else { await enableClientPush(); setClientPushState(await isClientPushRegistered() ? "active" : "inactive"); }
        } catch (error) {
            setClientPushState(await getClientPushState().catch((): ClientPushState => "error"));
            setClientPushError(error instanceof Error ? error.message : "Não foi possível ativar os lembretes.");
        }
    }

    return {
        markAllClientNotificationsRead, openClientNotification, toggleClientPush, unreadClientNotificationCount,
    };
}

export type ClientNotifications = ReturnType<typeof useClientNotifications>;
