import {useRef} from "react";
import {supabase} from "../../../lib/supabase";
import {formatBrazilianPhone} from "../../../shared/domain";
import {MIRIAN_SITE_URL, normalizeReferralCode, REFERRAL_QUERY_PARAMETER, REFERRAL_STORAGE_KEY} from "../referralCode";
import {type BookingState} from "../state/useBookingState";
import {type ClientFormsState} from "../state/useClientFormsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type ClientWaitlistState} from "../state/useClientWaitlistState";
import {
    type ActiveReferral,
    type PublicClientAppointment,
    type PublicClientProfile,
    type ReferralSummary,
    type SharedWaitlistRequest,
} from "../types";

/** Leitura dos dados da cliente no Supabase. */
export function useClientData(site: ClientSessionState & ClientFormsState & ClientWaitlistState & BookingState) {
    const {
        clientAuthRequestIdRef, clientAuthUserIdRef, clientUserId, pendingReferralCodeRef, referralSummary,
        setActiveReferrals, setAuthError, setClientAppointments, setClientName, setClientPhone,
        setClientProfile, setClientUserEmail, setClientUserId, setClientWaitlistError, setClientWaitlistLoading,
        setClientWaitlistRequests, setIsLoadingClientAccount, setIsLoadingReferralSummary,
        setPendingReferralCode, setReferralSummary,
    } = site;

    function normalizeRpcRow<T>(data: T | T[] | null): T | null {
        if (!data) return null;
        return Array.isArray(data) ? (data[0] ?? null) : data;
    }

    async function loadClientAppointments(profileId: string, isCurrent = () => true) {
        let {data, error} = await supabase.rpc("get_my_client_appointments_v3");
        if (error && ["PGRST202", "42883"].includes(error.code ?? "")) ({data, error} = await supabase.rpc("get_my_client_appointments_v2"));
        if (!isCurrent()) return;

        if (error) {
            console.error("Erro ao carregar agendamentos da cliente:", error);
            setClientAppointments([]);
            return;
        }

        const loaded = ((data ?? []) as PublicClientAppointment[])
            .filter((appointment) => appointment.client_id === profileId)
            .sort((a, b) => {
                const first = new Date(`${a.appointment_date}T${String(a.start_time).slice(0, 5)}:00`).getTime();
                const second = new Date(`${b.appointment_date}T${String(b.start_time).slice(0, 5)}:00`).getTime();
                return second - first;
            });

        setClientAppointments(loaded);
    }

    async function loadReferralSummary(userId = clientUserId, isCurrent = () => true) {
        if (!userId) return null;

        setIsLoadingReferralSummary(true);

        try {
            const {data, error} = await supabase.rpc("get_my_referral_summary");
            if (!isCurrent()) return null;

            if (error) {
                // A migração do programa pode ainda não ter sido aplicada no projeto.
                // Não interrompemos o login nem o painel por causa disso.
                console.warn("Resumo de indicação indisponível:", error);
                setReferralSummary(null);
                return null;
            }

            const summary = normalizeRpcRow<ReferralSummary>(
                data as ReferralSummary[] | ReferralSummary | null,
            );

            setReferralSummary(summary);
            const {data: referrals, error: referralsError} = await supabase.rpc("get_my_active_referrals");
            if (!isCurrent()) return null;
            if (!referralsError) setActiveReferrals((referrals ?? []) as ActiveReferral[]);
            return summary;
        } finally {
            if (isCurrent()) setIsLoadingReferralSummary(false);
        }
    }

    async function registerPendingReferral(userId = clientUserId, isCurrent = () => true) {
        let storedReferralCode = "";
        try {
            storedReferralCode = window.localStorage.getItem(REFERRAL_STORAGE_KEY) ?? "";
        } catch {
            // O fluxo continua usando o código mantido no estado quando o storage é bloqueado.
        }

        const referralCode = normalizeReferralCode(
            pendingReferralCodeRef.current || storedReferralCode,
        );

        if (!referralCode || !userId || !isCurrent()) return;

        try {
            const {data, error} = await supabase.rpc("register_my_referral", {
                p_referral_code: referralCode,
            });
            if (!isCurrent()) return;

            if (error) {
                console.warn("Não foi possível registrar a indicação:", error);
                return;
            }

            const result = String(
                Array.isArray(data) ? data[0] ?? "" : data ?? "",
            );

            // Depois que o vínculo foi aceito, recusado por autoindicação ou
            // identificado como cliente antiga, não reaplicamos o mesmo código.
            if (result && result !== "profile_not_found") {
                try {
                    window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
                } catch {
                    // O estado local ainda impede uma nova tentativa nesta sessão.
                }
                pendingReferralCodeRef.current = null;
                setPendingReferralCode(null);
            }
        } catch (error) {
            console.warn("Erro ao registrar código de indicação:", error);
        }
    }

    async function shareReferralOnWhatsApp() {
        let summary = referralSummary;

        if (!summary?.referral_code) {
            summary = await loadReferralSummary();
        }

        if (!summary?.referral_code) {
            window.alert(
                "Não foi possível gerar seu link de indicação agora. Tente novamente em alguns instantes.",
            );
            return;
        }

        const referralUrl = `${MIRIAN_SITE_URL}?${REFERRAL_QUERY_PARAMETER}=${encodeURIComponent(summary.referral_code)}`;
        const message = [
            "Oi! Quero te indicar a Mirian Silva Nail Designer 💅",
            "",
            "Crie sua conta e agende seu horário pelo link:",
            referralUrl,
        ].join("\n");

        window.open(
            `https://wa.me/?text=${encodeURIComponent(message)}`,
            "_blank",
            "noopener,noreferrer",
        );
    }

    async function resolveClientProfile(
        user: {id: string; email?: string | null; user_metadata?: Record<string, unknown>},
        isCurrent = () => true,
    ) {
        const {data: profileData, error: profileError} = await supabase.rpc("get_my_client_profile");
        if (!isCurrent()) return null;

        if (profileError) {
            console.error("Erro ao carregar perfil da cliente:", profileError);
        }

        let profile = normalizeRpcRow<PublicClientProfile>(profileData as PublicClientProfile[] | PublicClientProfile | null);

        if (!profile) {
            const metadata = user.user_metadata ?? {};
            const metadataName = typeof metadata.full_name === "string" ? metadata.full_name : "";
            const metadataPhone = typeof metadata.phone === "string" ? metadata.phone : "";

            if (metadataName && metadataPhone) {
                const {data: claimedData, error: claimError} = await supabase.rpc("claim_client_profile", {
                    p_full_name: metadataName,
                    p_phone: metadataPhone,
                    p_email: user.email ?? null,
                });
                if (!isCurrent()) return null;

                if (claimError) {
                    console.error("Erro ao vincular perfil da cliente:", claimError);
                    setAuthError("Sua conta foi autenticada, mas não foi possível vincular o perfil. Fale com a Mirian.");
                } else {
                    profile = normalizeRpcRow<PublicClientProfile>(claimedData as PublicClientProfile[] | PublicClientProfile | null);
                }
            }
        }

        setClientProfile(profile);

        if (profile) {
            setClientName(profile.full_name);
            setClientPhone(formatBrazilianPhone(profile.phone));
            await loadClientAppointments(profile.id, isCurrent);
        } else {
            setClientAppointments([]);
        }

        return profile;
    }

    async function loadAuthenticatedClient(
        user: {id: string; email?: string | null; user_metadata?: Record<string, unknown>},
        requestId = ++clientAuthRequestIdRef.current,
    ) {
        const isCurrent = () => requestId === clientAuthRequestIdRef.current;
        if (!isCurrent()) return;
        if (clientAuthUserIdRef.current && clientAuthUserIdRef.current !== user.id) {
            setClientProfile(null);
            setClientName("");
            setClientPhone("");
            setClientAppointments([]);
            setReferralSummary(null);
            setActiveReferrals([]);
        }
        clientAuthUserIdRef.current = user.id;
        setIsLoadingClientAccount(true);
        setClientUserId(user.id);
        setClientUserEmail(user.email ?? "");
        try {
            const profile = await resolveClientProfile(user, isCurrent);
            if (!isCurrent()) return;
            if (profile) {
                await registerPendingReferral(user.id, isCurrent);
                if (!isCurrent()) return;
                await loadReferralSummary(user.id, isCurrent);
            } else {
                setReferralSummary(null);
                setActiveReferrals([]);
            }
        } catch (error) {
            if (!isCurrent()) return;
            console.error("Erro ao carregar dados da conta da cliente:", error);
            setAuthError("Não foi possível carregar os dados da conta. Verifique sua conexão e tente novamente.");
            setClientProfile(null);
            setClientName("");
            setClientPhone("");
            setClientAppointments([]);
            setReferralSummary(null);
            setActiveReferrals([]);
        } finally {
            if (isCurrent()) setIsLoadingClientAccount(false);
        }
    }

    const loadAuthenticatedClientRef = useRef(loadAuthenticatedClient);

        async function loadClientWaitlistRequests() {
        setClientWaitlistLoading(true);
        try {
            const {data, error} = await supabase.rpc("get_my_waitlist_requests");
            if (error) throw error;
            setClientWaitlistRequests((data ?? []) as SharedWaitlistRequest[]);
            setClientWaitlistError("");
        } catch {
            setClientWaitlistError("Não foi possível carregar suas solicitações.");
        } finally {
            setClientWaitlistLoading(false);
        }
    }

    return {
        loadAuthenticatedClient, loadAuthenticatedClientRef, loadClientAppointments, loadClientWaitlistRequests,
        loadReferralSummary, normalizeRpcRow, shareReferralOnWhatsApp,
    };
}

export type ClientData = ReturnType<typeof useClientData>;
