import {supabase} from "../../../lib/supabase";
import {formatBrazilianPhone} from "../../../shared/domain";
import {type BookingState} from "../state/useBookingState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type PublicClientAppointment} from "../types";
import {type ClientData} from "./useClientData";

/** Meus agendamentos: abrir, trocar e cancelar. */
export function useClientAppointments(site: ClientSessionState & BookingState & ClientData) {
    const {
        clientProfile, editingClientAppointment, loadClientAppointments, loadReferralSummary, setBookingError,
        setBookingStep, setClientAccountSection, setClientHomeActive, setClientName, setClientPhone,
        setEditingClientAppointment, setFocusClientAppointments, setIsCancellingClientAppointment,
        setSelectedDate, setSelectedService, setSelectedTime, setShowClientAccount, setWeekReferenceDate,
    } = site;

    function closeClientAccountModal() {
        setShowClientAccount(false);
        setClientHomeActive(true);
    }

    function isClientAppointmentEditable(appointment: PublicClientAppointment) {
        if (appointment.status !== "confirmed" && appointment.status !== "pending") {
            return false;
        }

        const appointmentMoment = new Date(
            `${appointment.appointment_date}T${String(appointment.start_time).slice(0, 5)}:00`,
        );

        return appointmentMoment.getTime() > Date.now();
    }

    function openEditClientAppointment(appointment: PublicClientAppointment) {
        if (!isClientAppointmentEditable(appointment)) return;

        setEditingClientAppointment(appointment);
        setSelectedService(appointment.service_name);
        setSelectedDate(appointment.appointment_date);
        setWeekReferenceDate(appointment.appointment_date);
        setSelectedTime("");
        setBookingError("");
        setClientName(clientProfile?.full_name ?? "");
        setClientPhone(clientProfile ? formatBrazilianPhone(clientProfile.phone) : "");
        setShowClientAccount(false);
        setBookingStep(2);
    }

    async function cancelEditingClientAppointment() {
        if (!editingClientAppointment || !clientProfile) return;

        const confirmed = window.confirm(
            "Deseja realmente cancelar este agendamento? O horário ficará disponível para outra cliente.",
        );

        if (!confirmed) return;

        setIsCancellingClientAppointment(true);
        setBookingError("");

        try {
            const {error} = await supabase.rpc("cancel_my_appointment", {
                p_appointment_id: editingClientAppointment.id,
            });

            if (error) throw error;

            await Promise.all([
                loadClientAppointments(clientProfile.id),
                loadReferralSummary(),
            ]);
            setEditingClientAppointment(null);
            setSelectedService("");
            setSelectedDate("");
            setSelectedTime("");
            setBookingStep(1);
            setShowClientAccount(true);
        } catch (error) {
            console.error("Erro ao cancelar agendamento:", error);
            setBookingError("Não foi possível cancelar o agendamento. Tente novamente.");
        } finally {
            setIsCancellingClientAppointment(false);
        }
    }

    function openClientAppointments() {
        setFocusClientAppointments(true);
        setClientAccountSection("appointments");
        setShowClientAccount(true);
        void Promise.all([
            clientProfile ? loadClientAppointments(clientProfile.id) : Promise.resolve(),
            loadReferralSummary(),
        ]);

        window.setTimeout(() => {
            document.getElementById("client-account-appointments")?.scrollIntoView({
                behavior: "auto",
                block: "start",
            });
        }, 0);
    }

    function getClientAppointmentDisplayStatus(appointment: PublicClientAppointment) {
        if (appointment.completion_recorded_without_time) return {label: "Antecipada", className: "completed"};
        if (appointment.status === "cancelled") return {label: "Cancelado", className: "cancelled"};
        if (appointment.status === "completed") return {label: "Realizado", className: "completed"};
        if (appointment.confirmation_sent_at) return {label: "Confirmado", className: "confirmed"};
        return {label: "Agendado", className: "pending"};
    }

    return {
        cancelEditingClientAppointment, closeClientAccountModal, getClientAppointmentDisplayStatus,
        isClientAppointmentEditable, openClientAppointments, openEditClientAppointment,
    };
}

export type ClientAppointments = ReturnType<typeof useClientAppointments>;
