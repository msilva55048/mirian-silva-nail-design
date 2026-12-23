import {useEffect} from "react";
import {type AdminPushState, disableAdminPush, enableAdminPush, getAdminPushState} from "../../../lib/adminPush";
import {supabase} from "../../../lib/supabase";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminReferral} from "../types";

/** Central de notificações do painel. */
export function useAdminNotifications(admin: AdminSessionState) {
    const {
        adminNotificationsCloseRef, adminNotificationsTriggerRef, adminPushState, isAuthenticated,
        isUpdatingAdminPush, setAdminPushMessage, setAdminPushState, setAdminReferrals, setAdminReferralsError,
        setIsUpdatingAdminPush, setShowAdminNotifications, showAdminNotifications,
    } = admin;

    async function toggleAdminPush() {
        if (isUpdatingAdminPush || adminPushState === "loading" || adminPushState === "unsupported" || adminPushState === "configuration-error" || adminPushState === "blocked") return;
        setIsUpdatingAdminPush(true);
        setAdminPushMessage("");

        try {
            if (adminPushState === "error") {
                setAdminPushState("loading");
                const state = await getAdminPushState();
                setAdminPushState(state);
                setAdminPushMessage(state === "enabled" ? "Notificações confirmadas neste aparelho." : "");
            } else if (adminPushState === "enabled") {
                setAdminPushState("loading");
                await disableAdminPush();
                const state = await getAdminPushState();
                if (state === "enabled") throw new Error("O backend ainda informa que este aparelho está inscrito no escopo ADM.");
                setAdminPushState(state);
                setAdminPushMessage("Notificações desativadas neste aparelho.");
            } else {
                setAdminPushState("loading");
                await enableAdminPush();
                const state = await getAdminPushState();
                if (state !== "enabled") throw new Error("O backend não confirmou a ativação neste aparelho.");
                setAdminPushState(state);
                setAdminPushMessage("Notificações ativadas neste aparelho.");
            }
        } catch (error) {
            console.error("Erro ao configurar notificações push:", error);
            const state = await getAdminPushState().catch((): AdminPushState => "error");
            setAdminPushState(state);
            setAdminPushMessage(state === "error"
                ? error instanceof Error ? error.message : "Não foi possível confirmar o estado no backend. Tente novamente."
                : error instanceof Error ? error.message : "Não foi possível configurar as notificações.");
        } finally {
            setIsUpdatingAdminPush(false);
        }
    }

    useEffect(() => {
        if (!showAdminNotifications) return;
        adminNotificationsCloseRef.current?.focus();
        function handleEscape(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
            setShowAdminNotifications(false);
            adminNotificationsTriggerRef.current?.focus();
        }
        window.addEventListener("keydown", handleEscape);
        return () => {
            window.removeEventListener("keydown", handleEscape);
        };
    }, [showAdminNotifications, adminNotificationsCloseRef, adminNotificationsTriggerRef, setShowAdminNotifications]);

    function closeAdminNotifications() {
        setShowAdminNotifications(false);
        adminNotificationsTriggerRef.current?.focus();
    }

    function openAdminNotifications() {
        setShowAdminNotifications(true);
        if (isAuthenticated) {
            void supabase.rpc("get_admin_referrals").then(({data, error}) => {
                if (error) {
                    setAdminReferralsError("Não foi possível carregar as indicações agora.");
                    return;
                }
                setAdminReferralsError("");
                setAdminReferrals((data ?? []) as AdminReferral[]);
            });
        }
        setAdminPushState("loading");
        setAdminPushMessage("");
        void getAdminPushState().then((state) => {
            setAdminPushState(state);
            setAdminPushMessage(state === "configuration-error"
                ? "Configuração Web Push indisponível."
                : state === "blocked" ? "Permissão de notificações bloqueada no navegador."
                    : state === "unsupported" ? "Este navegador não oferece suporte a Web Push."
                        : "");
        }).catch((error: unknown) => {
            setAdminPushState("error");
            setAdminPushMessage(error instanceof Error ? error.message : "Não foi possível confirmar o estado das notificações ADM.");
        });
    }

    return {
        closeAdminNotifications, openAdminNotifications, toggleAdminPush,
    };
}

export type AdminNotifications = ReturnType<typeof useAdminNotifications>;
