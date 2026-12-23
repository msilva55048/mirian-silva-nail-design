import {useMemo} from "react";
import {getNextClientAppointment} from "../../../shared/clientNextAppointment";
import {type ClientSessionState} from "../state/useClientSessionState";

/** Próximo atendimento e lembrete. */
export function useAppointmentReminder(site: ClientSessionState) {
    const {
        clientAppointments, clientProfile, clientUserId,
    } = site;

    const reminderAppointmentId = typeof window !== "undefined" && window.location.pathname === "/client/reminder"
        ? new URLSearchParams(window.location.search).get("appointment_id")
        : null;

    const mockReminder = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mock") === "1";

    const reminderAppointment = reminderAppointmentId
        ? clientAppointments.find((appointment) => appointment.id === reminderAppointmentId) ?? null
        : null;

    const nextClientAppointment = useMemo(
        () => getNextClientAppointment(clientAppointments),
        [clientAppointments],
    );

    const shouldShowReminderModal = mockReminder || Boolean(
        reminderAppointmentId && clientUserId && clientProfile && reminderAppointment,
    );

    function closeReminderModal() {
        window.history.back();
    }

    return {
        closeReminderModal, mockReminder, nextClientAppointment, reminderAppointment, shouldShowReminderModal,
    };
}

export type AppointmentReminder = ReturnType<typeof useAppointmentReminder>;
