import {useEffect} from "react";
import {supabase} from "../../../lib/supabase";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type ClientWaitlistState} from "../state/useClientWaitlistState";
import {type SharedWaitlistRequest} from "../types";
import {type ClientData} from "./useClientData";

/** Entrar e sair da lista de espera. */
export function useClientWaitlist(site: ClientSessionState & ClientWaitlistState & ClientData) {
    const {
        clientAccountSection, clientProfile, clientWaitlistDate, clientWaitlistServiceId, clientWaitlistTimes,
        loadClientWaitlistRequests, setClientWaitlistError, setClientWaitlistMessage, setClientWaitlistSaving, setClientWaitlistTimes,
    } = site;

    function getWaitlistWeek(date: string) {
        const value = new Date(`${date}T12:00:00`);
        const monday = new Date(value);
        monday.setDate(value.getDate() - value.getDay());
        const saturday = new Date(monday);
        saturday.setDate(monday.getDate() + 6);
        return {start: monday.toLocaleDateString("pt-BR"), end: saturday.toLocaleDateString("pt-BR")};
    }

    async function createClientWaitlistRequest() {
        if (!clientWaitlistServiceId || !clientWaitlistDate || !clientWaitlistTimes.length) {
            setClientWaitlistError("Escolha o serviço, a semana e pelo menos um horário.");
            return;
        }
        setClientWaitlistSaving(true);
        setClientWaitlistError("");
        setClientWaitlistMessage("");
        try {
            const {error} = await supabase.rpc("create_my_waitlist_request", {
                p_service_id: Number(clientWaitlistServiceId),
                p_selected_date: clientWaitlistDate,
                p_preferred_times: clientWaitlistTimes,
            });
            if (error) {
                if (error.code === "23505") throw new Error("Você já está na lista de espera para esse serviço nesta semana.");
                throw error;
            }
            setClientWaitlistMessage("Você entrou na lista de espera.");
            setClientWaitlistTimes([]);
            await loadClientWaitlistRequests();
        } catch (error) {
            const details = error as {code?: string; message?: string};
            console.error("Erro ao criar solicitação de lista de espera:", details.code ?? "unknown", details.message ?? error);
            if (details.code === "23505" || (details.message ?? "").includes("solicitação ativa") || (details.message ?? "").startsWith("Você já está")) setClientWaitlistError("Você já está na lista de espera para este serviço nesta semana.");
            else if (details.code === "42501") setClientWaitlistError("Sua sessão expirou. Entre novamente para entrar na lista de espera.");
            else if (details.code === "22023") setClientWaitlistError(details.message ?? "Escolha um serviço e uma data válidos.");
            else setClientWaitlistError("Não foi possível entrar na lista de espera.");
        } finally {
            setClientWaitlistSaving(false);
        }
    }

    async function cancelClientWaitlistRequest(request: SharedWaitlistRequest) {
        if (!window.confirm("Deseja sair desta lista de espera?")) return;
        const {error} = await supabase.rpc("cancel_my_waitlist_request", {p_request_id: request.id});
        if (error) { setClientWaitlistError("Não foi possível cancelar a solicitação."); return; }
        await loadClientWaitlistRequests();
    }

    useEffect(() => {
        if (!clientProfile || (clientAccountSection !== "waitlist" && clientAccountSection !== "notifications")) return;
        void loadClientWaitlistRequests();
        const channel = supabase.channel(`client-waitlist-${clientProfile.id}`)
            .on("postgres_changes", {event: "*", schema: "public", table: "waiting_list_requests", filter: `client_id=eq.${clientProfile.id}`}, () => void loadClientWaitlistRequests())
            .subscribe();
        const refresh = () => { if (document.visibilityState === "visible") void loadClientWaitlistRequests(); };
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => { void supabase.removeChannel(channel); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
    }, [clientProfile, clientAccountSection]);

    return {
        cancelClientWaitlistRequest, createClientWaitlistRequest, getWaitlistWeek,
    };
}

export type ClientWaitlist = ReturnType<typeof useClientWaitlist>;
