import {waitsForHistory} from "../adminHistory";
import {useMemo} from "react";
import {supabase} from "../../../lib/supabase";
import {
    formatBrazilianPhone,
    formatDateForInput,
    getConfiguredAdminStartMinutes,
    intervalsOverlap,
    mergeIntervals,
    minutesToTime,
    type TimeInterval,
} from "../../../shared/domain";
import {type AdminAgendaState} from "../state/useAdminAgendaState";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment, type AdminServiceSetting} from "../types";
import {addDaysToInputDate, getAppointmentDateTime, getMinutesFromTime} from "../utils";

/** Edição e cancelamento de um agendamento. */
export function useAppointmentEditor(admin: AdminSessionState & AdminAgendaState & AppointmentEditorState & AdminClientsState) {
    const {
        adminBlocks, adminNow, adminServices, adminTimeOverrides, appointments, appointmentToRestore,
        editAppointmentDate, editAppointmentEmail, editAppointmentMusicTaste, editAppointmentName,
        editAppointmentPhone, editAppointmentService, editAppointmentTime, editCalendarMonth,
        editWeekReferenceDate, expandedAppointmentCardId, isLoadingHistory, isRestoringAppointment, selectedAdminAppointment,
        setAgendaDate, setAppointmentConfirmation, setAppointmentEditError, setAppointments,
        setAppointmentToRestore, setClearingCancelledAppointmentId, setDeletingConfirmedAppointmentId,
        setEditAppointmentDate, setEditAppointmentEmail, setEditAppointmentMusicTaste, setEditAppointmentName,
        setEditAppointmentPhone, setEditAppointmentService, setEditAppointmentTime, setEditCalendarMonth,
        setEditWeekReferenceDate, setExpandedAppointmentCardId, setIsCancellingAdminAppointment,
        setIsRestoringAppointment, setIsSavingAppointment, setPanelError, setPanelSuccess,
        setSelectedAdminAppointment, setSelectedClient, setShowEditDateTimePicker, setShowEditMonthCalendar,
    } = admin;

    function appointmentConflicts(
        appointmentId: string,
        date: string,
        time: string,
        durationMinutes: number,
    ) {
        const start = getMinutesFromTime(time);
        const end = start + durationMinutes;
        const conflictsAppointment = appointments.some((appointment) => {
            if (
                appointment.id === appointmentId ||
                appointment.status === "cancelled" ||
                appointment.status === "no-show" ||
                appointment.appointment_date !== date
            ) return false;
            const existingStart = getMinutesFromTime(appointment.start_time);
            return intervalsOverlap(start, end, existingStart, existingStart + appointment.duration_minutes);
        });
        const conflictsBlock = adminBlocks.some((block) =>
            block.block_date === date &&
            intervalsOverlap(start, end, getMinutesFromTime(block.start_time), getMinutesFromTime(block.end_time)),
        );
        return conflictsAppointment || conflictsBlock;
    }

    function openAppointmentDetails(appointment: AdminAppointment) {
        setAppointmentConfirmation(null);
        setSelectedAdminAppointment(appointment);
        setExpandedAppointmentCardId(appointment.id);
        setEditAppointmentName(appointment.client_name);
        setEditAppointmentPhone(appointment.client_phone);
        setEditAppointmentEmail(appointment.client_email ?? "");
        setEditAppointmentMusicTaste(appointment.musical_taste ?? "");
        setEditAppointmentService(appointment.service_name);
        setEditAppointmentDate(appointment.appointment_date);
        setEditAppointmentTime(String(appointment.start_time).slice(0, 5));
        setEditWeekReferenceDate(appointment.appointment_date);

        const appointmentDate = new Date(`${appointment.appointment_date}T12:00:00`);
        setEditCalendarMonth(
            new Date(appointmentDate.getFullYear(), appointmentDate.getMonth(), 1),
        );

        setShowEditDateTimePicker(true);
        setShowEditMonthCalendar(true);
        setAppointmentEditError("");
    }

    const editVisibleWeekDates = useMemo(
        () => getManualWeekDates(editWeekReferenceDate),
        [editWeekReferenceDate],
    );

    function selectEditAppointmentDate(date: string) {
        const today = formatDateForInput(new Date());
        const canAnticipate = Boolean(selectedAdminAppointment && ["pending", "confirmed"].includes(selectedAdminAppointment.status) && getAppointmentDateTime(selectedAdminAppointment).getTime() > Date.now());
        if (date < today && !canAnticipate) return;

        setEditAppointmentDate(date);
        setEditWeekReferenceDate(date);
        setEditAppointmentTime("");
        setAppointmentEditError("");
        setShowEditMonthCalendar(true);
    }

    function moveEditAppointmentWeek(amount: number) {
        const currentWeek = getManualWeekDates(editWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);
        const nextWeek = getManualWeekDates(nextReference);
        const today = formatDateForInput(new Date());
        const firstSelectable = selectedAdminAppointment && ["pending", "confirmed"].includes(selectedAdminAppointment.status) && getAppointmentDateTime(selectedAdminAppointment).getTime() > Date.now() ? nextWeek[0] : nextWeek.find((date) => date >= today);

        setEditWeekReferenceDate(nextReference);
        setEditAppointmentTime("");
        setAppointmentEditError("");

        if (firstSelectable) {
            setEditAppointmentDate(firstSelectable);
        }
    }

    function openEditAppointmentMonthCalendar() {
        const reference = new Date(
            `${editAppointmentDate || editWeekReferenceDate}T12:00:00`,
        );

        setEditCalendarMonth(
            new Date(reference.getFullYear(), reference.getMonth(), 1),
        );
        setShowEditMonthCalendar((current) => !current);
    }

    function getEditAppointmentMonthCells() {
        const year = editCalendarMonth.getFullYear();
        const month = editCalendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({length: leadingEmpty}, () => null),
            ...Array.from({length: daysInMonth}, (_, index) =>
                formatDateForInput(new Date(year, month, index + 1)),
            ),
        ];
    }

    const editSelectedService =
        adminServices.find((service) => service.name === editAppointmentService) ??
        (selectedAdminAppointment &&
        selectedAdminAppointment.service_name === editAppointmentService
            ? {
                id: -1,
                name: selectedAdminAppointment.service_name,
                description: "",
                duration_minutes: selectedAdminAppointment.duration_minutes,
                price_cents: selectedAdminAppointment.price_cents ?? 0,
                display_order: 0,
                is_active: true,
            } satisfies AdminServiceSetting
            : undefined);

    const editCanAnticipatePastDate = Boolean(selectedAdminAppointment && ["pending", "confirmed"].includes(selectedAdminAppointment.status) && getAppointmentDateTime(selectedAdminAppointment).getTime() > Date.now());

    const editAppointmentAvailableTimes = useMemo(() => {
        if (
            !selectedAdminAppointment ||
            !editAppointmentDate ||
            !editSelectedService
        ) {
            return [] as string[];
        }

        // Sem a agenda completa, um horário ocupado apareceria como livre.
        if (waitsForHistory(isLoadingHistory, editAppointmentDate)) return [] as string[];

        const candidateStarts = getConfiguredAdminStartMinutes(editAppointmentDate, adminTimeOverrides);

        const occupied: TimeInterval[] = [
            ...appointments
                .filter(
                    (appointment) =>
                        appointment.id !== selectedAdminAppointment.id &&
                        appointment.appointment_date === editAppointmentDate &&
                        appointment.status !== "cancelled" &&
                        appointment.status !== "no-show",
                )
                .map((appointment) => {
                    const start = getMinutesFromTime(appointment.start_time);

                    return {
                        start,
                        end: start + appointment.duration_minutes,
                    };
                }),
            ...adminBlocks
                .filter((block) => block.block_date === editAppointmentDate)
                .map((block) => ({
                    start: getMinutesFromTime(block.start_time),
                    end: getMinutesFromTime(block.end_time),
                })),
        ];

        const merged = mergeIntervals(occupied);
        const now = new Date();
        const today = formatDateForInput(now);
        const currentMinutes = now.getHours() * 60 + now.getMinutes();

        return candidateStarts
            .filter((start) => {
                const end = start + editSelectedService.duration_minutes;
                const isPastToday =
                    editAppointmentDate === today &&
                    start <= currentMinutes;

                const hasConflict = merged.some((interval) =>
                    intervalsOverlap(
                        start,
                        end,
                        interval.start,
                        interval.end,
                    ),
                );

                return !isPastToday && !hasConflict;
            })
            .map(minutesToTime);
    }, [
        selectedAdminAppointment,
        editAppointmentDate,
        editSelectedService,
        appointments,
        adminBlocks,
        adminTimeOverrides,
        isLoadingHistory,
    ]);

    async function saveAppointmentChanges(confirmReopen = false) {
        if (!selectedAdminAppointment) return;
        const service = editSelectedService;
        if (!service) {
            setAppointmentEditError("Escolha um serviço válido.");
            return;
        }

        const isAnticipatedCompletion = Boolean(editAppointmentDate && editAppointmentDate < formatDateForInput(new Date()));
        if (!editAppointmentDate || (!isAnticipatedCompletion && !editAppointmentTime)) {
            setAppointmentEditError("Escolha a nova data e o horário.");
            return;
        }
        if (isAnticipatedCompletion) {
            if (!["pending", "confirmed"].includes(selectedAdminAppointment.status) || getAppointmentDateTime(selectedAdminAppointment).getTime() <= Date.now()) {
                setAppointmentEditError("Somente um agendamento ativo futuro pode ser antecipado.");
                return;
            }
            setIsSavingAppointment(true);
            try {
                const {data, error} = await supabase.rpc("admin_anticipate_appointment", {p_appointment_id: selectedAdminAppointment.id, p_expected_client_id: selectedAdminAppointment.client_id, p_expected_status: selectedAdminAppointment.status, p_expected_date: selectedAdminAppointment.appointment_date, p_expected_time: selectedAdminAppointment.start_time, p_completed_date: editAppointmentDate});
                if (error) throw error;
                const updated = (Array.isArray(data) ? data[0] : data) as AdminAppointment | null;
                if (!updated?.id) throw new Error("O banco não retornou o atendimento atualizado.");
                const anticipated = {...updated, completion_recorded_without_time: true, anticipated_from_date: selectedAdminAppointment.appointment_date, anticipated_from_time: selectedAdminAppointment.start_time};
                setAppointments((current) => current.map((item) => item.id === anticipated.id ? anticipated : item));
                setSelectedAdminAppointment(null);
                setAgendaDate(editAppointmentDate);
                setAppointmentEditError("");
            } catch (error) {
                setAppointmentEditError(error instanceof Error ? error.message : "Não foi possível registrar a manutenção antecipada.");
            } finally { setIsSavingAppointment(false); }
            return;
        }
        if (editAppointmentName.trim().length < 3 || editAppointmentPhone.replace(/\D/g, "").length < 10) {
            setAppointmentEditError("Informe nome completo e telefone válido.");
            return;
        }
        // Como o banco: trocar só o serviço (mesma duração) não mexe no período ocupado.
        const intervalChanged = selectedAdminAppointment.appointment_date !== editAppointmentDate
            || selectedAdminAppointment.start_time.slice(0, 5) !== editAppointmentTime.slice(0, 5)
            || selectedAdminAppointment.duration_minutes !== service.duration_minutes;
        if (intervalChanged && appointmentConflicts(selectedAdminAppointment.id, editAppointmentDate, editAppointmentTime, service.duration_minutes)) {
            setAppointmentEditError("O novo período entra em conflito com outro agendamento ou bloqueio.");
            return;
        }

        const scheduleChanged = selectedAdminAppointment.appointment_date !== editAppointmentDate
            || selectedAdminAppointment.start_time.slice(0, 5) !== editAppointmentTime.slice(0, 5);
        const reopening = scheduleChanged && ["completed", "cancelled", "no-show"].includes(selectedAdminAppointment.status);
        if (reopening && !confirmReopen) {
            setAppointmentConfirmation({kind: "reopen", appointment: selectedAdminAppointment});
            return;
        }

        setIsSavingAppointment(true);

        try {
            const updates = {
                client_name: editAppointmentName.trim(),
                client_phone: formatBrazilianPhone(editAppointmentPhone),
                client_email: editAppointmentEmail.trim() || null,
                musical_taste: editAppointmentMusicTaste.trim() || null,
                service_name: service.name,
                appointment_date: editAppointmentDate,
                start_time: editAppointmentTime,
                duration_minutes: service.duration_minutes,
                ...(reopening ? {status: "confirmed" as const} : {}),
            };

            const {data, error} = await supabase.rpc("admin_reschedule_appointment", {
                p_appointment_id: selectedAdminAppointment.id,
                p_expected_status: selectedAdminAppointment.status,
                p_expected_date: selectedAdminAppointment.appointment_date,
                p_expected_time: selectedAdminAppointment.start_time,
                p_client_name: updates.client_name,
                p_client_phone: updates.client_phone,
                p_client_email: updates.client_email,
                p_musical_taste: updates.musical_taste,
                p_service_name: updates.service_name,
                p_new_date: updates.appointment_date,
                p_new_time: updates.start_time,
                p_new_duration_minutes: updates.duration_minutes,
                p_new_status: updates.status ?? null,
            });

            if (error) {
                const detail = `${error.message} ${error.details ?? ""}`.toLowerCase();
                const friendlyMessage = error.code === "PGRST116" || error.code === "40001"
                    ? "Este agendamento foi atualizado por outra rotina. Reabra o atendimento e confira o status antes de salvar."
                    : detail.includes("reabertura") || detail.includes("concluído")
                        ? error.message
                    : detail.includes("horário ocupado") || detail.includes("conflito")
                    ? "O horário escolhido está ocupado por outro atendimento."
                    : detail.includes("horário bloqueado") || detail.includes("compromisso administrativo bloqueado")
                        ? "O horário escolhido está bloqueado por um compromisso administrativo."
                        : detail.includes("já passou")
                            ? "Não é possível mover para um horário que já passou."
                            : "Não foi possível salvar as alterações. Tente novamente.";
                setAppointmentEditError(friendlyMessage + (error.code ? ` Código: ${error.code}` : ""));
                return;
            }

            // Use the persisted row, including any fields reset by the database.
            const updated = (Array.isArray(data) ? data[0] : data) as AdminAppointment | null;
            if (!updated) {
                setAppointmentEditError("O banco não retornou o atendimento atualizado.");
                return;
            }
            setAppointments((current) => current.map((item) => item.id === updated.id ? updated : item));
            setSelectedAdminAppointment(updated);
            setAppointmentConfirmation(null);
            setAgendaDate(editAppointmentDate);
            setAppointmentEditError("");
        } catch {
            setAppointmentEditError("Não foi possível salvar as alterações. Tente novamente.");
        } finally {
            setIsSavingAppointment(false);
        }
    }

    function cancelAppointment(appointment: AdminAppointment) {
        setAppointmentConfirmation({kind: "cancel", appointment});
    }

    async function confirmCancelAppointment(appointment: AdminAppointment) {
        setIsCancellingAdminAppointment(true);
        try {
            const {error} = await supabase.from("appointments").update({status: "cancelled"}).eq("id", appointment.id);
            if (error) throw error;
            setAppointments((current) => current.map((item) => item.id === appointment.id ? {...item, status: "cancelled"} : item));
            setAppointmentConfirmation(null);
            setSelectedAdminAppointment(null);
        } catch {
            setPanelError("Não foi possível cancelar o agendamento.");
        } finally {
            setIsCancellingAdminAppointment(false);
        }
    }

    async function permanentlyDeleteAppointment(appointmentId: string, expectedStatus: string) {
        const rpcResult = await supabase.rpc("admin_delete_appointment", {
            p_appointment_id: appointmentId,
            p_expected_status: expectedStatus,
        });
        const rpcDeleted = rpcResult.data === true ||
            (Array.isArray(rpcResult.data) && rpcResult.data[0] === true) ||
            (rpcResult.data && typeof rpcResult.data === "object" &&
                "admin_delete_appointment" in rpcResult.data &&
                (rpcResult.data as {admin_delete_appointment?: unknown}).admin_delete_appointment === true);
        if (!rpcResult.error && rpcDeleted) return;

        const directResult = await supabase.from("appointments").delete().eq("id", appointmentId).select("id");
        if (directResult.error) throw rpcResult.error ?? directResult.error;
        if (!directResult.data || directResult.data.length === 0) {
            throw rpcResult.error ?? new Error("O agendamento não foi removido do banco.");
        }
    }

    async function clearCancelledAppointmentFromHistory(
        appointment: AdminAppointment,
    ) {
        if (appointment.status !== "cancelled") return;
        setAppointmentConfirmation({kind: "clear-cancelled", appointment});
    }

    async function confirmClearCancelledAppointment(appointment: AdminAppointment) {

        setClearingCancelledAppointmentId(appointment.id);
        setPanelError("");

        try {
            await permanentlyDeleteAppointment(appointment.id, "cancelled");

            setAppointments((current) =>
                current.filter((item) => item.id !== appointment.id),
            );
            setAppointmentConfirmation(null);

            setSelectedClient((current) =>
                current
                    ? {
                        ...current,
                        appointments: current.appointments.filter(
                            (item) => item.id !== appointment.id,
                        ),
                    }
                    : current,
            );
        } catch (error) {
            console.error(
                "Erro ao limpar agendamento cancelado do histórico:",
                error,
            );
            const detail = error instanceof Error
                ? error.message
                : (error && typeof error === "object"
                    ? String((error as {message?: unknown}).message ?? JSON.stringify(error))
                    : String(error ?? "Erro desconhecido"));
            setPanelError(
                `Não foi possível limpar o agendamento cancelado (ID: ${appointment.id}): ${detail}`,
            );
        } finally {
            setClearingCancelledAppointmentId(null);
        }
    }

    async function deleteConfirmedAppointmentFromHistory(
        appointment: AdminAppointment,
    ) {
        if (
            appointment.status !== "confirmed" &&
            appointment.status !== "pending"
        ) return;

        setAppointmentConfirmation({kind: "delete", appointment});
    }

    async function confirmDeleteAppointment(appointment: AdminAppointment) {

        setDeletingConfirmedAppointmentId(appointment.id);
        setPanelError("");

        try {
            await permanentlyDeleteAppointment(appointment.id, appointment.status);

            setAppointments((current) =>
                current.filter((item) => item.id !== appointment.id),
            );
            setAppointmentConfirmation(null);

            setSelectedClient((current) =>
                current
                    ? {
                        ...current,
                        appointments: current.appointments.filter(
                            (item) => item.id !== appointment.id,
                        ),
                        nextAppointment:
                            current.nextAppointment?.id === appointment.id
                                ? null
                                : current.nextAppointment,
                    }
                    : current,
            );

            setSelectedAdminAppointment((current) =>
                current?.id === appointment.id ? null : current,
            );
        } catch (error) {
            console.error(
                "Erro ao excluir agendamento confirmado pelo ADM:",
                error,
            );
            const detail = error instanceof Error
                ? error.message
                : (error && typeof error === "object"
                    ? String((error as {message?: unknown}).message ?? JSON.stringify(error))
                    : String(error ?? "Erro desconhecido"));
            setPanelError(
                `Não foi possível excluir o agendamento confirmado (ID: ${appointment.id}): ${detail}`,
            );
        } finally {
            setDeletingConfirmedAppointmentId(null);
        }
    }

    const isSelectedAppointmentEditorInline = Boolean(selectedAdminAppointment && selectedAdminAppointment.id === expandedAppointmentCardId);

    function getManualWeekDates(referenceDate: string) {
        const reference = new Date(`${referenceDate}T12:00:00`);
        const day = reference.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        reference.setDate(reference.getDate() + diffToMonday);

        return Array.from({length: 7}, (_, index) => {
            const date = new Date(reference);
            date.setDate(reference.getDate() + index);
            return formatDateForInput(date);
        });
    }

    async function restoreCancelledAppointment() {
        if (!appointmentToRestore || isRestoringAppointment) return;
        setIsRestoringAppointment(true);
        setPanelError("");
        setPanelSuccess("");
        const {data, error} = await supabase.rpc(
            "admin_restore_cancelled_appointment_as_completed",
            {p_appointment_id: appointmentToRestore.id},
        );
        if (error || data !== true) {
            setPanelError(error?.message || "Este atendimento não pode mais ser restaurado. Atualize a página.");
            setIsRestoringAppointment(false);
            return;
        }
        const updated = {...appointmentToRestore, status: "completed" as const};
        setAppointments((current) => current.map((item) => item.id === updated.id ? updated : item));
        setSelectedClient((current) => current
            ? {...current, appointments: current.appointments.map((item) => item.id === updated.id ? updated : item)}
            : current);
        setSelectedAdminAppointment((current) => current?.id === updated.id ? updated : current);
        setAppointmentToRestore(null);
        setIsRestoringAppointment(false);
        setPanelSuccess("Atendimento restaurado como realizado.");
    }

    function canRestoreCancelledAppointment(appointment: AdminAppointment) {
        return appointment.status === "cancelled" &&
            getAppointmentDateTime(appointment).getTime() < adminNow.getTime();
    }

    return {
        cancelAppointment, canRestoreCancelledAppointment, clearCancelledAppointmentFromHistory,
        confirmCancelAppointment, confirmClearCancelledAppointment, confirmDeleteAppointment,
        deleteConfirmedAppointmentFromHistory, editAppointmentAvailableTimes, editCanAnticipatePastDate,
        editSelectedService, editVisibleWeekDates, getEditAppointmentMonthCells, getManualWeekDates,
        isSelectedAppointmentEditorInline, moveEditAppointmentWeek, openAppointmentDetails,
        openEditAppointmentMonthCalendar, restoreCancelledAppointment, saveAppointmentChanges,
        selectEditAppointmentDate,
    };
}

export type AppointmentEditor = ReturnType<typeof useAppointmentEditor>;
