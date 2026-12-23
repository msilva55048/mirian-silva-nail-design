import {useMemo} from "react";
import {supabase} from "../../../lib/supabase";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment, type AdminClient} from "../types";
import {getAppointmentDateTime} from "../utils";
import {type ClientList} from "./useClientList";
import {type ClientLookup} from "./useClientLookup";

/** Troca e cessão de horários entre clientes. */
export function useAppointmentSwap(admin: AdminSessionState & AppointmentEditorState & ClientLookup & ClientList) {
    const {
        adminClientProfiles, clients, isSwapping, normalizeClientPhone, setAppointments, setIsSwapping,
        setPanelSuccess, setSwapClientSearch, setSwapError, setSwapFirstAppointment, setSwapFirstClient,
        setSwapSecondAppointment, setSwapSecondClient, setSwapStep, swapClientSearch, swapFirstAppointment,
        swapFirstClient, swapSecondAppointment, swapSecondClient,
    } = admin;

    const swapClientCandidates = useMemo(() => {
        const query = swapClientSearch.trim().toLocaleLowerCase("pt-BR");
        const digits = normalizeClientPhone(swapClientSearch);
        return clients.filter((candidate) => {
            if (candidate.key === swapFirstClient?.key) return false;
            if (!query) return true;
            return candidate.name.toLocaleLowerCase("pt-BR").includes(query)
                || (digits.length > 0 && normalizeClientPhone(candidate.phone).includes(digits));
        });
    }, [clients, swapClientSearch, swapFirstClient]);

    function getSwappableAppointments(client: AdminClient) {
        return client.appointments
            .filter((item) => (item.status === "pending" || item.status === "confirmed") && getAppointmentDateTime(item).getTime() > Date.now())
            .sort((a, b) => getAppointmentDateTime(a).getTime() - getAppointmentDateTime(b).getTime());
    }

    function beginAppointmentSwap(client: AdminClient) {
        setSwapError("");
        setSwapFirstClient(client);
        setSwapSecondClient(null);
        setSwapFirstAppointment(null);
        setSwapSecondAppointment(null);
        setSwapClientSearch("");
        setSwapStep("first");
    }

    function chooseFirstSwapAppointment(appointment: AdminAppointment) {
        setSwapFirstAppointment(appointment);
        setSwapSecondClient(null);
        setSwapSecondAppointment(null);
        setSwapStep("client");
    }

    function openSwapClientAppointments(client: AdminClient) {
        if (swapFirstClient?.key === client.key) return;
        setSwapSecondClient(client);
        setSwapSecondAppointment(null);
        setSwapError("");
        setSwapStep(getSwappableAppointments(client).length ? "second" : "cede-confirm");
    }

    function chooseSecondSwapAppointment(appointment: AdminAppointment, client: AdminClient) {
        setSwapSecondClient(client);
        setSwapSecondAppointment(appointment);
        setSwapStep("confirm");
    }

    function closeAppointmentSwap(force = false) {
        if (isSwapping && !force) return;
        setSwapStep(null);
        setSwapFirstClient(null);
        setSwapSecondClient(null);
        setSwapFirstAppointment(null);
        setSwapSecondAppointment(null);
        setSwapError("");
        setSwapClientSearch("");
    }

    async function confirmAppointmentSwap() {
        if (!swapFirstAppointment || !swapSecondAppointment || isSwapping) return;
        setIsSwapping(true);
        setSwapError("");
        const {data, error} = await supabase.rpc("admin_swap_appointments", {
            p_first_appointment_id: swapFirstAppointment.id,
            p_second_appointment_id: swapSecondAppointment.id,
        });
        if (error) {
            setSwapError(error.message || "Não foi possível trocar os horários.");
            setIsSwapping(false);
            return;
        }
        const result = data as {first_new_date?: string; first_new_time?: string; second_new_date?: string; second_new_time?: string} | null;
        setAppointments((current) => current.map((item) => {
            if (item.id === swapFirstAppointment.id) return {...item, appointment_date: result?.first_new_date ?? swapSecondAppointment.appointment_date, start_time: result?.first_new_time ?? swapSecondAppointment.start_time};
            if (item.id === swapSecondAppointment.id) return {...item, appointment_date: result?.second_new_date ?? swapFirstAppointment.appointment_date, start_time: result?.second_new_time ?? swapFirstAppointment.start_time};
            return item;
        }));
        setPanelSuccess("Horários trocados com sucesso.");
        setIsSwapping(false);
        closeAppointmentSwap(true);
    }

    async function confirmAppointmentCession() {
        if (!swapFirstClient || !swapSecondClient || !swapFirstAppointment || isSwapping) return;
        const recipientProfileId = swapSecondClient.key.startsWith("profile:")
            ? swapSecondClient.key.slice("profile:".length)
            : adminClientProfiles.find((profile) => normalizeClientPhone(profile.phone ?? "") === normalizeClientPhone(swapSecondClient.phone))?.id;
        const expectedClientId = swapFirstAppointment.client_id ?? (swapFirstClient.key.startsWith("profile:")
            ? swapFirstClient.key.slice("profile:".length)
            : adminClientProfiles.find((profile) => normalizeClientPhone(profile.phone ?? "") === normalizeClientPhone(swapFirstClient.phone))?.id ?? null);
        if (!recipientProfileId) {
            setSwapError("Não foi possível identificar o cadastro das duas clientes para transferir o horário.");
            return;
        }
        setIsSwapping(true);
        setSwapError("");
        const {error} = await supabase.rpc("admin_transfer_appointment_to_client", {
            p_appointment_id: swapFirstAppointment.id,
            p_expected_client_id: expectedClientId,
            p_expected_date: swapFirstAppointment.appointment_date,
            p_expected_time: swapFirstAppointment.start_time,
            p_new_client_id: recipientProfileId,
        });
        if (error) {
            setSwapError(error.message || "Não foi possível transferir o horário.");
            setIsSwapping(false);
            return;
        }
        const recipientProfile = adminClientProfiles.find((profile) => profile.id === recipientProfileId);
        setAppointments((current) => current.map((item) => item.id === swapFirstAppointment.id ? {
            ...item,
            client_id: recipientProfileId,
            client_name: swapSecondClient.name,
            client_phone: swapSecondClient.phone,
            client_email: recipientProfile?.email ?? null,
            musical_taste: recipientProfile?.musical_taste ?? null,
            confirmation_sent_at: null,
        } : item));
        setPanelSuccess(`Horário cedido para ${swapSecondClient.name}.`);
        setIsSwapping(false);
        closeAppointmentSwap(true);
    }

    return {
        beginAppointmentSwap, chooseFirstSwapAppointment, chooseSecondSwapAppointment, closeAppointmentSwap,
        confirmAppointmentCession, confirmAppointmentSwap, getSwappableAppointments, openSwapClientAppointments,
        swapClientCandidates,
    };
}

export type AppointmentSwap = ReturnType<typeof useAppointmentSwap>;
