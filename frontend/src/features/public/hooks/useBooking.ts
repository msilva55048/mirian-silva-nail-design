import {supabase} from "../../../lib/supabase";
import {isUnavailableBookingError, unavailableBookingMessage} from "../../../shared/bookingErrors";
import {
    type Appointment,
    formatBrazilianPhone,
    formatDateForInput,
    intervalsOverlap,
    type ScheduleBlock,
    type ScheduleTimeOverride,
    timeToMinutes,
} from "../../../shared/domain";
import {
    canServiceUseClientStart,
    getAgendaDurationMinutes,
    getClientBookingStartContext,
} from "../../../shared/dynamicSchedule";
import {useBackNavigation} from "../../../shared/backNavigation";
import {isClientBookingDateBlocked} from "../bookingDateRules";
import {type BookingState} from "../state/useBookingState";
import {type ClientFormsState} from "../state/useClientFormsState";
import {type ClientNotificationsState} from "../state/useClientNotificationsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type BookingCalendar} from "./useBookingCalendar";
import {type ClientAppointments} from "./useClientAppointments";
import {type ClientData} from "./useClientData";
import {type ClientOpportunity} from "./useClientOpportunity";
import {type ClientProfileEditor} from "./useClientProfileEditor";

/** Escolha, confirmação e fechamento do agendamento. */
export function useBooking(site: ClientSessionState & ClientFormsState & ClientNotificationsState & BookingState & ClientData & ClientOpportunity & ClientProfileEditor & ClientAppointments & BookingCalendar) {
    const {
        bookingStep, claimClientOpportunity, clientAccountSection, clientHomeActive, clientName,
        clientOpportunity, clientPhone, clientProfile, clientUserEmail, closeClientAccountModal,
        closeClientProfileEditor, editingClientAppointment, loadClientAppointments, loadReferralSummary,
        scheduleTimeOverrides, selectedDate, selectedServiceInformation, selectedTime, setAppointments,
        setAuthError, setAuthSuccess, setBookingError, setBookingStep, setClientAccountSection, setClientName,
        setClientPhone, setEditingClientAppointment, setIsConfirmingBooking, setRecoveryConfirmPassword,
        setRecoveryNewPassword, setRecoveryRequestError, setRecoveryRequestSuccess, setRecoveryResetError,
        setRecoveryResetSuccess, setRecoverySessionUserId, setScheduleBlocks, setScheduleTimeOverrides,
        setSelectedDate, setSelectedService, setSelectedTime, setShowClientAccount, setShowClientAuth,
        setShowMonthCalendar, setShowPasswordRecoveryRequest, setShowPasswordRecoveryReset,
        setWeekReferenceDate, showClientAccount, showClientAuth, showClientProfileEditor,
        showPasswordRecoveryRequest, showPasswordRecoveryReset,
    } = site;

    function selectService(serviceName: string) {
        setSelectedService(serviceName);
        setSelectedDate("");
        setSelectedTime("");
        setBookingError("");
    }

    function startNewClientBooking(serviceName: string, date = formatDateForInput(new Date()), time = "") {
        setShowClientAccount(false);
        setEditingClientAppointment(null);
        selectService(serviceName);
        setSelectedDate(date);
        setSelectedTime(time);
        setWeekReferenceDate(date);
        setShowMonthCalendar(true);
        setClientName(clientProfile?.full_name ?? "");
        setClientPhone(clientProfile ? formatBrazilianPhone(clientProfile.phone) : "");
        setBookingStep(2);
    }

    // Quem estava trocando um horário volta para a lista de onde saiu.
    function closeBooking() {
        if (editingClientAppointment) {
            setClientAccountSection("appointments");
            setShowClientAccount(true);
        }
        setBookingStep(1);
        setClientName(clientProfile?.full_name ?? "");
        setClientPhone(clientProfile ? formatBrazilianPhone(clientProfile.phone) : "");
        setSelectedService("");
        setSelectedDate("");
        setSelectedTime("");
        setWeekReferenceDate(formatDateForInput(new Date()));
        setShowMonthCalendar(true);
        setEditingClientAppointment(null);
        setBookingError("");
    }

    // Sem nenhuma seção aberta, mostra o início em vez de uma tela vazia.
    const isClientHomeVisible = clientHomeActive ||
        (clientAccountSection !== "profile" && !showClientAccount && bookingStep === 1);

    // Voltar fecha o que está por cima, depois vai para o início e só então sai do site.
    const isAwayFromHome = Boolean(clientProfile) && (!isClientHomeVisible || showClientAccount);
    const hasOverlay = bookingStep !== 1 || showClientAuth || showPasswordRecoveryRequest ||
        showPasswordRecoveryReset || showClientProfileEditor;

    useBackNavigation(Number(isAwayFromHome) + Number(hasOverlay), () => {
        if (showClientProfileEditor) {
            closeClientProfileEditor();
            return;
        }

        if (showPasswordRecoveryReset) {
            setShowPasswordRecoveryReset(false);
            setRecoverySessionUserId(null);
            setRecoveryNewPassword("");
            setRecoveryConfirmPassword("");
            setRecoveryResetError("");
            setRecoveryResetSuccess("");
            return;
        }

        if (showPasswordRecoveryRequest) {
            setShowPasswordRecoveryRequest(false);
            setRecoveryRequestError("");
            setRecoveryRequestSuccess("");
            return;
        }

        if (showClientAuth) {
            setShowClientAuth(false);
            setAuthError("");
            setAuthSuccess("");
            return;
        }

        if (bookingStep !== 1) {
            closeBooking();
            // Quem começou a troca pelo início volta para ele, não para a lista de agendamentos.
            if (editingClientAppointment && clientHomeActive) closeClientAccountModal();
            return;
        }

        if (isAwayFromHome) closeClientAccountModal();
    });

    async function confirmBooking() {
        if (clientOpportunity) {
            await claimClientOpportunity();
            return;
        }
        setBookingError("");

        if (!selectedServiceInformation || !selectedDate || !selectedTime || isClientBookingDateBlocked(selectedDate)) {
            setBookingError("Revise o serviço, a data e o horário selecionados.");
            return;
        }

        setIsConfirmingBooking(true);

        try {
            const [
                {data: latestAppointments, error: appointmentLoadError},
                {data: latestBlocks, error: blockLoadError},
                {data: latestOverrides, error: overrideLoadError},
            ] = await Promise.all([
                supabase
                    .from("occupied_appointments")
                    .select(
                        "id, appointment_date, start_time, duration_minutes, status",
                    )
                    .eq("appointment_date", selectedDate)
                    .neq("status", "cancelled"),
                supabase
                    .from("client_schedule_blocks")
                    .select("id, block_date, start_time, end_time")
                    .eq("block_date", selectedDate),
                supabase
                    .from("schedule_time_overrides")
                    .select("id, override_date, start_time, is_available, created_at, updated_at")
                    .eq("override_date", selectedDate),
            ]);

            if (overrideLoadError) {
                console.warn("Não foi possível revalidar exceções de horário:", overrideLoadError);
            }

            if (appointmentLoadError || blockLoadError) {
                throw appointmentLoadError || blockLoadError;
            }

            const appointmentsForSelectedDate: Appointment[] = (
                latestAppointments ?? []
            ).map((appointment) => ({
                id: appointment.id,
                clientName: "",
                clientPhone: "",
                clientEmail: "",
                serviceName: "",
                date: appointment.appointment_date,
                startTime: String(appointment.start_time).slice(0, 5),
                durationMinutes: appointment.duration_minutes,
                status: appointment.status as Appointment["status"],
            }));

            const blocksForSelectedDate: ScheduleBlock[] = (
                latestBlocks ?? []
            ).map((block) => ({
                id: block.id,
                date: block.block_date,
                startTime: String(block.start_time).slice(0, 5),
                endTime: String(block.end_time).slice(0, 5),
                reason: "",
            }));

            const latestDateOverrides: ScheduleTimeOverride[] = (latestOverrides ?? []).map(
                (item) => ({
                    id: item.id,
                    override_date: item.override_date,
                    start_time: String(item.start_time).slice(0, 5),
                    is_available: Boolean(item.is_available),
                    created_at: item.created_at,
                    updated_at: item.updated_at,
                }),
            );

            if (!overrideLoadError) {
                setScheduleTimeOverrides((current) => [
                    ...current.filter((item) => item.override_date !== selectedDate),
                    ...latestDateOverrides,
                ]);
            }

            const selectedStart = timeToMinutes(selectedTime);
            const selectedAgendaDuration = getAgendaDurationMinutes(
                selectedServiceInformation.durationMinutes,
            );
            const selectedEnd = selectedStart + selectedAgendaDuration;

            const overridesForValidation = overrideLoadError
                ? scheduleTimeOverrides
                : latestDateOverrides;

            const startContextForValidation = getClientBookingStartContext(
                selectedDate,
                appointmentsForSelectedDate,
                overridesForValidation,
                editingClientAppointment?.id,
            );

            if (
                !startContextForValidation.allStarts.includes(selectedStart) ||
                !canServiceUseClientStart(
                    selectedStart,
                    selectedServiceInformation.durationMinutes,
                    startContextForValidation,
                )
            ) {
                setSelectedTime("");
                setBookingStep(2);
                setBookingError(
                    "Este horário não comporta o serviço selecionado sem ultrapassar o próximo horário fixo. Escolha outro horário.",
                );
                return;
            }

            const hasAppointmentConflict =
                appointmentsForSelectedDate.some((appointment) => {
                    if (appointment.id === editingClientAppointment?.id) {
                        return false;
                    }

                    const appointmentStart = timeToMinutes(
                        appointment.startTime,
                    );
                    const appointmentEnd =
                        appointmentStart +
                        getAgendaDurationMinutes(appointment.durationMinutes);

                    return intervalsOverlap(
                        selectedStart,
                        selectedEnd,
                        appointmentStart,
                        appointmentEnd,
                    );
                });

            const hasBlockConflict = blocksForSelectedDate.some((block) =>
                intervalsOverlap(
                    selectedStart,
                    selectedEnd,
                    timeToMinutes(block.startTime),
                    timeToMinutes(block.endTime),
                ),
            );

            if (hasAppointmentConflict || hasBlockConflict) {
                setAppointments((currentAppointments) => [
                    ...currentAppointments.filter(
                        (appointment) => appointment.date !== selectedDate,
                    ),
                    ...appointmentsForSelectedDate,
                ]);
                setScheduleBlocks((currentBlocks) => [
                    ...currentBlocks.filter(
                        (block) => block.date !== selectedDate,
                    ),
                    ...blocksForSelectedDate,
                ]);
                setSelectedTime("");
                setBookingStep(2);
                setBookingError(
                    "Este horário acabou de ficar indisponível. Escolha outro horário.",
                );
                return;
            }

            if (editingClientAppointment) {
                const {error: rescheduleError} = await supabase.rpc("reschedule_my_appointment", {
                    p_appointment_id: editingClientAppointment.id,
                    p_new_date: selectedDate,
                    p_new_time: selectedTime,
                });

                if (rescheduleError) {
                    throw rescheduleError;
                }
            } else {
                const {error: insertError} = await supabase.rpc(
                    "create_my_appointment",
                    {
                        p_service_name: selectedServiceInformation.name,
                        p_appointment_date: selectedDate,
                        p_start_time: selectedTime,
                    },
                );

                if (insertError) {
                    throw insertError;
                }

            }

            if (!editingClientAppointment) {
                const newAppointment: Appointment = {
                    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                    clientName: clientName.trim(),
                    clientPhone: clientPhone.trim(),
                    clientEmail: clientProfile?.email ?? clientUserEmail,
                    serviceName: selectedServiceInformation.name,
                    date: selectedDate,
                    startTime: selectedTime,
                    durationMinutes: selectedServiceInformation.durationMinutes,
                    status: "confirmed",
                };

                setAppointments((currentAppointments) => [
                    ...currentAppointments,
                    newAppointment,
                ]);
            }

            if (clientProfile) {
                await Promise.all([
                    loadClientAppointments(clientProfile.id),
                    loadReferralSummary(),
                ]);
            }

            closeBooking();
        } catch (error) {
            console.error("Erro ao confirmar agendamento:", error);
            if (isUnavailableBookingError(error)) {
                setSelectedTime("");
                setBookingStep(2);
                setBookingError(unavailableBookingMessage);
            } else {
                setBookingError("Não foi possível salvar o agendamento online. Tente novamente em instantes.");
            }
        } finally {
            setIsConfirmingBooking(false);
        }
    }

    return {
        closeBooking, confirmBooking, isClientHomeVisible, startNewClientBooking,
    };
}

export type Booking = ReturnType<typeof useBooking>;
