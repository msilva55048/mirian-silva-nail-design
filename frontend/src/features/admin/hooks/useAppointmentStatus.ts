import {type AdminAppointment} from "../types";

/** Situação do atendimento. */
export function useAppointmentStatus() {
    function getAdminAppointmentDisplayStatusLabel(appointment: AdminAppointment) {
        if (appointment.completion_recorded_without_time) return "Antecipada";
        if (appointment.status === "cancelled") return "Cancelado";
        if (appointment.status === "completed") return "Realizado";
        if (appointment.status === "no-show") return "Não compareceu";
        return appointment.confirmation_sent_at ? "Confirmado" : "Agendado";
    }

    /** Primeiro horário, ainda em aberto, de uma cliente que veio por indicação. */
    function isActiveReferredFirstAppointment(appointment: AdminAppointment) {
        return ["pending", "confirmed"].includes(appointment.status) && Boolean(appointment.is_referred_first_appointment);
    }

    function isActiveReferralAppointment(appointment: AdminAppointment) {
        const isOpenAppointment =
            appointment.status === "pending" ||
            appointment.status === "confirmed";

        return isOpenAppointment && Boolean(
            appointment.referral_reward_id ||
            appointment.referral_discount_percent === 30,
        );
    }

    function getAdminAppointmentStatusClassName(
        appointment: AdminAppointment,
    ) {
        const displayStatus = getAdminAppointmentDisplayStatusLabel(appointment);

        if (displayStatus === "Agendado") {
            return "admin-status admin-status--scheduled";
        }

        if (displayStatus === "Realizado") {
            return "admin-status admin-status--completed";
        }

        return `admin-status admin-status--${appointment.status}`;
    }

    function getAppointmentStatusLabel(status: AdminAppointment["status"]) {
        if (status === "completed") return "Concluído";
        if (status === "cancelled") return "Cancelado";
        if (status === "no-show") return "Não compareceu";
        if (status === "pending") return "Pendente";
        return "Confirmado";
    }

    return {
        getAdminAppointmentDisplayStatusLabel, getAdminAppointmentStatusClassName, getAppointmentStatusLabel, isActiveReferralAppointment,
        isActiveReferredFirstAppointment,
    };
}

export type AppointmentStatus = ReturnType<typeof useAppointmentStatus>;
