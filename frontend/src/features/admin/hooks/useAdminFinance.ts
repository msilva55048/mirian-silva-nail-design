import {useEffect, useMemo} from "react";
import {supabase} from "../../../lib/supabase";
import {formatDateForInput} from "../../../shared/domain";
import {summarizeFinanceServices} from "../financeServiceGroups";
import {type AdminAgendaState} from "../state/useAdminAgendaState";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment} from "../types";
import {getAppointmentDateTime} from "../utils";

/** Resumo financeiro e pagamentos. */
export function useAdminFinance(admin: AdminSessionState & AdminAgendaState & AppointmentEditorState & AdminClientsState) {
    const {
        adminNow, adminServices, appointments, financeMonth, hasInitializedFinanceMonthRef, isAuthenticated,
        isLoading, isLoadingHistory, setAppointments, setFinanceMonth, setPanelError, setSelectedAdminAppointment,
        setSelectedClient, setUpdatingPaymentAppointmentIds, updatingPaymentAppointmentIds,
    } = admin;

    function addMonthsToFinanceMonth(monthValue: string, amount: number) {
        const [year, month] = monthValue.split("-").map(Number);
        const date = new Date(year, month - 1 + amount, 1, 12, 0, 0);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    }

    const financeMonthLabel = useMemo(() => {
        const [year, month] = financeMonth.split("-").map(Number);
        return new Date(year, month - 1, 1, 12, 0, 0).toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [financeMonth]);

    const financeMonthBounds = useMemo(() => {
        const currentMonth = formatDateForInput(new Date()).slice(0, 7);
        const financialAppointmentMonths = appointments
            .filter((appointment) => !["cancelled", "no-show"].includes(appointment.status))
            .map((appointment) => appointment.appointment_date.slice(0, 7));
        const firstMonths = financialAppointmentMonths.sort();
        const futureActiveAppointments = appointments
            .filter((appointment) => !["cancelled", "no-show"].includes(appointment.status) && appointment.appointment_date >= currentMonth + "-01")
            .map((appointment) => appointment.appointment_date.slice(0, 7))
            .sort();
        return {
            first: firstMonths[0] ?? currentMonth,
            last: futureActiveAppointments.at(-1) ?? currentMonth,
        };
    }, [appointments]);

    const financeMonthOptions = useMemo(() => {
        const [firstYear, firstMonth] = financeMonthBounds.first.split("-").map(Number);
        const [lastYear, lastMonth] = financeMonthBounds.last.split("-").map(Number);
        const count = Math.max(1, (lastYear - firstYear) * 12 + lastMonth - firstMonth + 1);
        return Array.from({length: count}, (_, index) => {
        const value = addMonthsToFinanceMonth(financeMonthBounds.first, index);
        const [year, month] = value.split("-").map(Number);
        return {value, label: new Date(year, month - 1, 1, 12).toLocaleDateString("pt-BR", {month: "long", year: "numeric"})};
        });
    }, [financeMonthBounds]);

    useEffect(() => {
        if (!isAuthenticated || isLoading || isLoadingHistory || hasInitializedFinanceMonthRef.current) return;
        setFinanceMonth(financeMonthBounds.first);
        hasInitializedFinanceMonthRef.current = true;
    }, [isAuthenticated, isLoading, isLoadingHistory, financeMonthBounds.first, hasInitializedFinanceMonthRef, setFinanceMonth]);

    const financeAppointments = useMemo(
        () => appointments.filter((appointment) => appointment.appointment_date.startsWith(financeMonth)),
        [appointments, financeMonth],
    );

    const completedFinanceAppointments = useMemo(
        () => financeAppointments.filter(
            (appointment) =>
                appointment.status !== "cancelled" &&
                appointment.status !== "no-show" &&
                (
                    appointment.status === "completed" ||
                    getAppointmentDateTime(appointment).getTime() <= adminNow.getTime()
                ),
        ),
        [financeAppointments, adminNow],
    );

    const scheduledFinanceAppointments = useMemo(
        () => financeAppointments.filter(
            (appointment) =>
                appointment.status !== "cancelled" &&
                appointment.status !== "no-show" &&
                appointment.status !== "completed" &&
                getAppointmentDateTime(appointment).getTime() > adminNow.getTime(),
        ),
        [financeAppointments, adminNow],
    );

    const financeServiceSummary = useMemo(() => {
        return summarizeFinanceServices(
            [...completedFinanceAppointments, ...scheduledFinanceAppointments].map((appointment) => ({
                serviceName: appointment.service_name,
                durationMinutes: appointment.duration_minutes,
                priceCents: appointment.price_cents,
                isCompleted:
                    appointment.status === "completed" ||
                    getAppointmentDateTime(appointment).getTime() <= adminNow.getTime(),
            })),
            adminServices.map((service) => ({
                name: service.name,
                durationMinutes: service.duration_minutes,
            })),
        );
    }, [completedFinanceAppointments, scheduledFinanceAppointments, adminNow, adminServices]);

    const financeReceivedCents = financeServiceSummary.reduce((total, service) => total + service.completedCents, 0);

    const financeReceivableCents = financeServiceSummary.reduce((total, service) => total + service.scheduledCents, 0);

    const financeAppointmentCount = financeServiceSummary.reduce((total, service) => total + service.completedCount + service.scheduledCount, 0);

    async function toggleAppointmentPayment(appointment: AdminAppointment) {
        if (updatingPaymentAppointmentIds.includes(appointment.id)) return;

        const nextPaymentStatus = !appointment.is_paid;

        setPanelError("");
        setUpdatingPaymentAppointmentIds((current) => [
            ...current,
            appointment.id,
        ]);

        try {
            const {data, error} = await supabase
                .from("appointments")
                .update({is_paid: nextPaymentStatus})
                .eq("id", appointment.id)
                .select("id, is_paid")
                .single();

            if (error || !data) {
                throw error ?? new Error("O agendamento não retornou o status do pagamento.");
            }

            const savedPaymentStatus = Boolean(data.is_paid);
            const updatePayment = (item: AdminAppointment) =>
                item.id === appointment.id
                    ? {...item, is_paid: savedPaymentStatus}
                    : item;

            setAppointments((current) => current.map(updatePayment));
            setSelectedAdminAppointment((current) =>
                current ? updatePayment(current) : current,
            );
            setSelectedClient((current) =>
                current
                    ? {
                        ...current,
                        appointments: current.appointments.map(updatePayment),
                        lastAppointment: current.lastAppointment
                            ? updatePayment(current.lastAppointment)
                            : null,
                        nextAppointment: current.nextAppointment
                            ? updatePayment(current.nextAppointment)
                            : null,
                    }
                    : current,
            );
        } catch (error) {
            console.error("Erro ao atualizar pagamento do agendamento:", error);
            setPanelError("Não foi possível atualizar o pagamento deste agendamento.");
        } finally {
            setUpdatingPaymentAppointmentIds((current) =>
                current.filter((id) => id !== appointment.id),
            );
        }
    }

    return {
        financeAppointmentCount, financeMonthLabel, financeMonthOptions, financeReceivableCents,
        financeReceivedCents, financeServiceSummary, toggleAppointmentPayment,
    };
}

export type AdminFinance = ReturnType<typeof useAdminFinance>;
