import {useEffect, useEffectEvent} from "react";
import {supabase} from "../../../lib/supabase";
import {type BookingState} from "../state/useBookingState";
import {type ClientNotificationsState} from "../state/useClientNotificationsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type ClientWaitlistOpportunity} from "../types";
import {type ClientData} from "./useClientData";

/** Vaga oferecida pela lista de espera. */
export function useClientOpportunity(site: ClientSessionState & ClientNotificationsState & BookingState & ClientData) {
    const {
        clientOpportunity, clientOpportunityClaiming, clientOpportunityError, clientOpportunityLoading,
        clientProfile, loadClientAppointments, loadClientWaitlistRequests, normalizeRpcRow, setBookingStep,
        setClientOpportunity, setClientOpportunityClaiming, setClientOpportunityError,
        setClientOpportunityLoading, setShowClientAccount,
    } = site;

    const closeClientAccountForOpportunity = useEffectEvent(() => {
        setShowClientAccount(false);
    });

    const clientProfileId = clientProfile?.id;

    useEffect(() => {
        const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
        const opportunityId = params.get("opportunity");
        if (!opportunityId || !clientProfileId) return;
        let active = true;
        queueMicrotask(() => {
            if (active) setClientOpportunityLoading(true);
        });
        void (async () => {
            try {
                const {data, error} = await supabase.rpc("get_my_waitlist_opportunity", {p_opportunity_id: opportunityId});
                if (!active) return;
                closeClientAccountForOpportunity();
                const opportunity = normalizeRpcRow<ClientWaitlistOpportunity>(data as ClientWaitlistOpportunity[] | ClientWaitlistOpportunity | null);
                if (!error && opportunity) {
                    setClientOpportunity(opportunity);
                    if (opportunity.available) await supabase.rpc("mark_waitlist_opportunity_opened", {p_opportunity_id: opportunityId});
                    if (!active) return;
                    if (opportunity.available) {
                        setClientOpportunityError("");
                    } else {
                        setClientOpportunityError("Esta vaga não está mais disponível.");
                        setShowClientAccount(false);
                        setBookingStep(1);
                    }
                } else {
                    setClientOpportunity(null);
                    setClientOpportunityError("Esta vaga não está mais disponível.");
                    setShowClientAccount(false);
                    setBookingStep(1);
                }
            } catch (error) {
                if (!active) return;
                console.error("Erro ao carregar oportunidade da lista de espera:", error);
                setClientOpportunity(null);
                setClientOpportunityError("Não foi possível carregar esta oportunidade. Tente novamente.");
                setShowClientAccount(false);
                setBookingStep(1);
            } finally {
                if (active) setClientOpportunityLoading(false);
            }
        })();
        return () => {
            active = false;
        };
    }, [clientProfileId, setBookingStep, setClientOpportunity, setClientOpportunityError, setClientOpportunityLoading, setShowClientAccount]);

    async function claimClientOpportunity() {
        if (!clientOpportunity || clientOpportunityClaiming) return;
        setClientOpportunityClaiming(true); setClientOpportunityError("");
        const {data, error} = await supabase.rpc("claim_waitlist_opportunity", {p_opportunity_id: clientOpportunity.id});
        const result = data?.result;
        if (error || !result) setClientOpportunityError(error?.message || "Não foi possível confirmar esta vaga.");
        else if (result === "claimed") {
            setClientOpportunity(null);
            clearOpportunityRoute();
            await Promise.all([
                loadClientAppointments(clientProfile?.id ?? ""),
                loadClientWaitlistRequests(),
            ]);
        }
        else if (result === "already_claimed_by_you") setClientOpportunityError("Você já agendou esta vaga.");
        else if (result === "already_claimed") setClientOpportunityError("Esta vaga já foi preenchida.");
        else setClientOpportunityError("Esta vaga não está mais disponível.");
        setClientOpportunityClaiming(false);
    }

    function clearOpportunityRoute() {
        if (typeof window === "undefined") return;
        const url = new URL(window.location.href);
        url.searchParams.delete("opportunity");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }

    async function dismissClientOpportunity() {
        const opportunityId = clientOpportunity?.id ?? opportunityDeepLinkId;
        if (opportunityId) await supabase.rpc("dismiss_waitlist_opportunity", {p_opportunity_id: opportunityId});
        setClientOpportunity(null);
        setClientOpportunityError("");
        setClientOpportunityLoading(false);
        clearOpportunityRoute();
    }

    const opportunityDeepLinkId = typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("opportunity")
        : null;

    const hasOpportunityDeepLink = Boolean(opportunityDeepLinkId);

    const shouldShowOpportunityModal = hasOpportunityDeepLink && Boolean(clientProfile) &&
        (clientOpportunityLoading || Boolean(clientOpportunity) || Boolean(clientOpportunityError));

    return {
        claimClientOpportunity, clientProfileId, dismissClientOpportunity, hasOpportunityDeepLink,
        opportunityDeepLinkId, shouldShowOpportunityModal,
    };
}

export type ClientOpportunity = ReturnType<typeof useClientOpportunity>;
