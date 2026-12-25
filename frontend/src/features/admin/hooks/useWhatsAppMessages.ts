import {type MouseEvent, useCallback, useEffect, useMemo, useState} from "react";
import {supabase} from "../../../lib/supabase";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminAppointment} from "../types";
import {getAppointmentDateTime, normalizePhoneForWhatsApp, type WhatsAppNotificationType} from "../utils";
import {buildWhatsAppMessage} from "../whatsappMessage";

/** Mensagens de WhatsApp e situação do atendimento. */
export function useWhatsAppMessages(admin: AdminSessionState) {
    const {
        appointments, notificationClock, setAppointments, setPanelError,
    } = admin;

    // Confirmações que o robô envia sozinho saem da lista manual. Sem robô no ar, a lista vem vazia.
    const [robotAppointments, setRobotAppointments] = useState<ReadonlySet<string>>(() => new Set<string>());
    useEffect(() => {
        let active = true;
        void supabase.rpc("admin_whatsapp_robot_appointments").then(({data, error}) => {
            if (active) setRobotAppointments(new Set<string>(!error && Array.isArray(data) ? data as string[] : []));
        });
        return () => { active = false; };
    }, [appointments, notificationClock]);

    function getNotificationKey(appointmentId: string, type: WhatsAppNotificationType) {
        return `${appointmentId}:${type}`;
    }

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

    async function markConfirmationSent(appointment: AdminAppointment) {
        setPanelError("");
        const {data, error} = await supabase.rpc("mark_appointment_confirmation_sent", {p_appointment_id: appointment.id});
        if (error || typeof data !== "string") {
            setPanelError("Não foi possível registrar a confirmação. A mensagem continua pendente.");
            return false;
        }
        setAppointments((current) => current.map((item) => item.id === appointment.id
            ? {...item, confirmation_sent_at: data} : item));
        return true;
    }

    async function openWhatsAppNotification(
        event: MouseEvent<HTMLAnchorElement>, appointment: AdminAppointment, type: WhatsAppNotificationType,
    ) {
        event.preventDefault();
        if (!await markConfirmationSent(appointment)) return;
        window.open(getWhatsAppUrl(appointment, type), "_blank", "noopener,noreferrer");
    }

    function getWhatsAppUrl(
        appointment: AdminAppointment,
        type: WhatsAppNotificationType,
    ) {
        const phone = normalizePhoneForWhatsApp(appointment.client_phone);
        const message = buildWhatsAppMessage(appointment, type);
        return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    }

    const getDueNotificationTypes = useCallback((appointment: AdminAppointment) => {
        if (!["pending", "confirmed"].includes(appointment.status)) return [] as WhatsAppNotificationType[];
        if (robotAppointments.has(appointment.id)) return [] as WhatsAppNotificationType[];

        const appointmentTime = getAppointmentDateTime(appointment).getTime();
        const [year, month, day] = appointment.appointment_date.split("-").map(Number);
        const availableFrom = new Date(year, month - 1, day - 1, 6, 0, 0, 0).getTime();
        const types: WhatsAppNotificationType[] = [];

        if (notificationClock >= availableFrom && notificationClock < appointmentTime) {
            types.push("attendance-confirmation");
        }

        // A segunda mensagem automática, que aparecia quando faltavam
        // As confirmações ficam disponíveis às 6h do dia anterior,
        // independentemente do horário marcado.
        return types;
    }, [notificationClock, robotAppointments]);

    const pendingWhatsAppNotifications = useMemo(() => {
        return appointments
            .flatMap((appointment) =>
                getDueNotificationTypes(appointment).map((type) => ({
                    appointment,
                    type,
                    key: getNotificationKey(appointment.id, type),
                })),
            )
            .filter((notification) => !notification.appointment.confirmation_sent_at)
            .sort(
                (first, second) =>
                    getAppointmentDateTime(first.appointment).getTime() -
                    getAppointmentDateTime(second.appointment).getTime(),
            );
    }, [appointments, getDueNotificationTypes]);

    function getAppointmentStatusLabel(status: AdminAppointment["status"]) {
        if (status === "completed") return "Concluído";
        if (status === "cancelled") return "Cancelado";
        if (status === "no-show") return "Não compareceu";
        if (status === "pending") return "Pendente";
        return "Confirmado";
    }

    return {
        getAdminAppointmentDisplayStatusLabel, getAdminAppointmentStatusClassName, getAppointmentStatusLabel, isActiveReferralAppointment,
        isActiveReferredFirstAppointment, getDueNotificationTypes, getWhatsAppUrl, openWhatsAppNotification, pendingWhatsAppNotifications,
    };
}

export type WhatsAppMessages = ReturnType<typeof useWhatsAppMessages>;
