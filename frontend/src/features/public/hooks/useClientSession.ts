import {useEffect} from "react";
import {supabase} from "../../../lib/supabase";
import {clearMirianLastAccessMode, getMirianLastAccessMode} from "../../../shared/accessMode";
import {MIRIAN_ADMIN_EMAIL} from "../../../shared/domain";
import {type BookingState} from "../state/useBookingState";
import {type ClientFormsState} from "../state/useClientFormsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type ClientData} from "./useClientData";
import {type ClientOpportunity} from "./useClientOpportunity";

/** Mantém a sessão e os agendamentos da cliente atualizados. */
export function useClientSession(site: ClientSessionState & ClientFormsState & BookingState & ClientData & ClientOpportunity) {
    const {
        clientAccountSection, clientAuthRequestIdRef, clientAuthUserIdRef, clientProfileId,
        loadAuthenticatedClient, loadAuthenticatedClientRef, loadClientAppointments, pendingReferralCodeRef,
        setActiveReferrals, setClientAppointments, setClientAuthMode, setClientName, setClientPhone,
        setClientProfile, setClientUserEmail, setClientUserId, setIsCheckingClientSession,
        setIsLoadingClientAccount, setRecoveryConfirmPassword, setRecoveryNewPassword, setRecoveryResetError,
        setRecoveryResetSuccess, setRecoverySessionUserId, setReferralSummary, setShowClientAccount,
        setShowClientAuth, setShowClientProfileEditor, setShowPasswordRecoveryRequest,
        setShowPasswordRecoveryReset, setShowRecoveryPassword,
    } = site;

    useEffect(() => {
        if (!clientProfileId || (clientAccountSection !== "appointments" && clientAccountSection !== "notifications")) return;
        let active = true;
        let revision = 0;
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            const current = ++revision;
            void loadClientAppointments(clientProfileId, () => active && current === revision);
        };
        refresh();
        const timer = window.setInterval(refresh, 15000);
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            active = false;
            window.clearInterval(timer);
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [clientProfileId, clientAccountSection]);

    useEffect(() => {
        loadAuthenticatedClientRef.current = loadAuthenticatedClient;
    });

    useEffect(() => {
        let mounted = true;

        async function initializeClientSession() {
            const requestId = ++clientAuthRequestIdRef.current;
            const {data: {session}} = await supabase.auth.getSession();

            if (!mounted || requestId !== clientAuthRequestIdRef.current) return;

            const sessionEmail =
                session?.user?.email?.trim().toLowerCase() ?? "";

            if (
                session?.user &&
                sessionEmail === MIRIAN_ADMIN_EMAIL &&
                getMirianLastAccessMode() === "admin"
            ) {
                window.location.replace("/admin");
                return;
            }

            if (session?.user) {
                await loadAuthenticatedClientRef.current(session.user, requestId);
            } else {
                clientAuthUserIdRef.current = null;
                setClientUserId(null);
                setClientUserEmail("");
                setClientProfile(null);
                setClientAppointments([]);
                setReferralSummary(null);
                setClientName("");
                setClientPhone("");
                setActiveReferrals([]);
                if (pendingReferralCodeRef.current) {
                    setClientAuthMode("signup");
                    setShowClientAuth(true);
                }
            }

            if (mounted) setIsCheckingClientSession(false);
        }

        void initializeClientSession();

        const {data: authListener} = supabase.auth.onAuthStateChange((event, session) => {
            // Renovação silenciosa do token não é um novo login: preserve toda
            // a navegação, seleção e modais enquanto os dados permanecem na tela.
            if (event === "TOKEN_REFRESHED") return;
            const requestId = ++clientAuthRequestIdRef.current;

            if (event === "PASSWORD_RECOVERY") {
                setRecoverySessionUserId(session?.user?.id ?? null);
                setShowClientAuth(false);
                setShowClientAccount(false);
                setShowPasswordRecoveryRequest(false);
                setRecoveryNewPassword("");
                setRecoveryConfirmPassword("");
                setShowRecoveryPassword(false);
                setRecoveryResetError("");
                setRecoveryResetSuccess("");
                setShowPasswordRecoveryReset(true);
            }

            window.setTimeout(() => {
                if (!mounted || requestId !== clientAuthRequestIdRef.current) return;

                if (session?.user) {
                    const sessionEmail =
                        session.user.email?.trim().toLowerCase() ?? "";

                    if (
                        event === "INITIAL_SESSION" &&
                        sessionEmail === MIRIAN_ADMIN_EMAIL &&
                        getMirianLastAccessMode() === "admin"
                    ) {
                        window.location.replace("/admin");
                        return;
                    }

                    void loadAuthenticatedClientRef.current(session.user, requestId);
                } else {
                    clientAuthUserIdRef.current = null;
                    setClientUserId(null);
                    setClientUserEmail("");
                    setClientProfile(null);
                    setClientAppointments([]);
                    setReferralSummary(null);
                    setClientName("");
                    setClientPhone("");
                    setActiveReferrals([]);
                    setShowClientAccount(false);
                    setIsLoadingClientAccount(false);
                }

                setIsCheckingClientSession(false);
            }, 0);
        });

        return () => {
            mounted = false;
            authListener.subscription.unsubscribe();
        };
    }, [clientAuthRequestIdRef, clientAuthUserIdRef, loadAuthenticatedClientRef, pendingReferralCodeRef, setActiveReferrals, setClientAppointments, setClientAuthMode, setClientName, setClientPhone, setClientProfile, setClientUserEmail, setClientUserId, setIsCheckingClientSession, setIsLoadingClientAccount, setRecoveryConfirmPassword, setRecoveryNewPassword, setRecoveryResetError, setRecoveryResetSuccess, setRecoverySessionUserId, setReferralSummary, setShowClientAccount, setShowClientAuth, setShowPasswordRecoveryRequest, setShowPasswordRecoveryReset, setShowRecoveryPassword]);

    async function logoutClient() {
        clearMirianLastAccessMode();
        await supabase.auth.signOut({scope: "local"});
        setShowClientAccount(false);
        setShowClientProfileEditor(false);
        setClientProfile(null);
        setClientAppointments([]);
        setReferralSummary(null);
        setActiveReferrals([]);
        setClientUserId(null);
        clientAuthUserIdRef.current = null;
        setClientUserEmail("");
        setClientName("");
        setClientPhone("");
    }

    return {
        logoutClient,
    };
}

export type ClientSession = ReturnType<typeof useClientSession>;
