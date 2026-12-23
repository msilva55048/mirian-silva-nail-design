import {useEffect, useMemo} from "react";
import {formatDateForInput, intervalsOverlap, minutesToTime, type TimeInterval} from "../../../shared/domain";
import {getAgendaDurationMinutes, getClientBookingStartContext} from "../../../shared/dynamicSchedule";
import {mergeAdminAgendaItems} from "../adminAgendaBlocks";
import {hasScheduleBlockConflict} from "../scheduleBlockConflicts";
import {type AdminAgendaState} from "../state/useAdminAgendaState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment} from "../types";
import {addDaysToInputDate, getAppointmentDateTime, getMinutesFromTime} from "../utils";
import {type AppointmentEditor} from "./useAppointmentEditor";

/** Agenda do dia, da semana e do mês. */
export function useAdminAgenda(admin: AdminSessionState & AdminAgendaState & AppointmentEditorState & AppointmentEditor) {
    const {
        adminBlocks, adminNow, adminTimeOverrides, adminView, agendaCalendarMonth, agendaDate,
        agendaWeekReferenceDate, appointments, getManualWeekDates, monthlyAgendaMonth,
        pendingAppointmentNavigationId, setAgendaCalendarMonth, setAgendaDate, setAgendaWeekReferenceDate,
        setExpandedAppointmentCardId, setPendingAppointmentNavigationId, setShowAgendaDatePicker,
        setShowAgendaMonthCalendar,
    } = admin;

    const weekDates = useMemo(() => {
        const selected = new Date(`${agendaDate}T12:00:00`);
        const mondayOffset = selected.getDay() === 0 ? -6 : 1 - selected.getDay();
        const monday = addDaysToInputDate(agendaDate, mondayOffset);
        return Array.from({length: 7}, (_, index) => addDaysToInputDate(monday, index));
    }, [agendaDate]);

    const agendaVisibleWeekDates = useMemo(
        () => getManualWeekDates(agendaWeekReferenceDate),
        [agendaWeekReferenceDate],
    );

    function selectAgendaPickerDate(date: string) {
        // A agenda administrativa também funciona como histórico.
        // Por isso, datas anteriores a hoje podem ser selecionadas normalmente.
        setAgendaDate(date);
        setAgendaWeekReferenceDate(date);
        setShowAgendaMonthCalendar(true);
        setShowAgendaDatePicker(false);
    }

    function moveAgendaPickerWeek(amount: number) {
        const currentWeek = getManualWeekDates(agendaWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);

        setAgendaWeekReferenceDate(nextReference);
        setShowAgendaMonthCalendar(true);
    }

    function openAgendaMonthCalendar() {
        const reference = new Date(`${agendaDate || agendaWeekReferenceDate}T12:00:00`);
        setAgendaCalendarMonth(
            new Date(reference.getFullYear(), reference.getMonth(), 1),
        );
        setShowAgendaMonthCalendar((current) => !current);
    }

    function getAgendaMonthCalendarCells() {
        const year = agendaCalendarMonth.getFullYear();
        const month = agendaCalendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({ length: leadingEmpty }, () => null),
            ...Array.from({ length: daysInMonth }, (_, index) =>
                formatDateForInput(new Date(year, month, index + 1)),
            ),
        ];
    }

    const agendaPickerMonthLabel = useMemo(() => {
        const reference = new Date(`${agendaWeekReferenceDate}T12:00:00`);
        return reference.toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [agendaWeekReferenceDate]);

    function shouldShowAppointmentInAdminAgenda(appointment: AdminAppointment) {
        if (
            appointment.status === "cancelled" ||
            appointment.status === "completed" ||
            appointment.status === "no-show"
        ) {
            return false;
        }

        return getAppointmentDateTime(appointment).getTime() > adminNow.getTime();
    }

    function shouldShowAppointmentCardInAdminAgenda(appointment: AdminAppointment) {
        const today = formatDateForInput(new Date());

        // Datas passadas e o dia de hoje funcionam também como histórico:
        // mantém visíveis todos os cards que existiram naquele dia, incluindo
        // atendimentos realizados/concluídos e cancelados. Isso não altera a
        // disponibilidade dos horários nem transforma cancelados em ocupados.
        if (appointment.appointment_date <= today) {
            return true;
        }

        // Em datas futuras, cancelamentos também permanecem visíveis apenas
        // para controle da Mirian; o horário continua livre para novo agendamento.
        if (appointment.status === "cancelled") {
            return true;
        }

        return shouldShowAppointmentInAdminAgenda(appointment);
    }

    function compareAdminAgendaAppointments(
        first: AdminAppointment,
        second: AdminAppointment,
    ) {
        const firstIsFinished =
            first.status === "completed" || first.status === "cancelled";
        const secondIsFinished =
            second.status === "completed" || second.status === "cancelled";

        if (firstIsFinished !== secondIsFinished) {
            return firstIsFinished ? 1 : -1;
        }

        return getMinutesFromTime(first.start_time) -
            getMinutesFromTime(second.start_time);
    }

    const agendaAppointments = useMemo(() =>
            appointments
                .filter(
                    (item) =>
                        item.appointment_date === agendaDate &&
                        shouldShowAppointmentCardInAdminAgenda(item),
                )
                .sort(compareAdminAgendaAppointments),
        [appointments, agendaDate, adminNow]);

    const agendaDateAppointmentCount = useMemo(() => appointments.filter((appointment) => appointment.appointment_date === agendaDate && !["cancelled", "no-show"].includes(appointment.status) && shouldShowAppointmentCardInAdminAgenda(appointment)).length, [appointments, agendaDate, adminNow]);

    const dailyAgendaEntries = useMemo(
        () => mergeAdminAgendaItems(
            agendaAppointments,
            adminBlocks.filter((block) => block.block_date === agendaDate),
            true,
        ).sort((first, second) => {
            const firstFinished = first.kind === "appointment" && ["completed", "cancelled", "no-show"].includes(first.appointment.status);
            const secondFinished = second.kind === "appointment" && ["completed", "cancelled", "no-show"].includes(second.appointment.status);
            if (firstFinished !== secondFinished) return firstFinished ? 1 : -1;
            return first.startTime.slice(0, 5).localeCompare(second.startTime.slice(0, 5));
        }),
        [agendaAppointments, adminBlocks, agendaDate],
    );

    const agendaAvailableTimes = useMemo(() => {
        if (!agendaDate) return [] as string[];

        const today = formatDateForInput(adminNow);

        // Datas passadas são somente para consulta do histórico.
        // Não oferecemos horários para criar novos agendamentos no passado.
        if (agendaDate < today) return [] as string[];

        const candidateStarts = getClientBookingStartContext(
            agendaDate,
            appointments.map((appointment) => ({
                id: appointment.id,
                clientName: appointment.client_name,
                clientPhone: appointment.client_phone,
                clientEmail: appointment.client_email ?? "",
                serviceName: appointment.service_name,
                date: appointment.appointment_date,
                startTime: String(appointment.start_time).slice(0, 5),
                durationMinutes: appointment.duration_minutes,
                status: appointment.status,
            })),
            adminTimeOverrides,
        ).allStarts;

        const occupiedIntervals: TimeInterval[] = appointments
            .filter(
                (appointment) =>
                    appointment.appointment_date === agendaDate &&
                    appointment.status !== "cancelled" &&
                    appointment.status !== "no-show",
            )
            .map((appointment) => {
                const start = getMinutesFromTime(appointment.start_time);
                const duration = getAgendaDurationMinutes(Math.max(1, Number(appointment.duration_minutes) || 1));

                return {
                    start,
                    end: start + duration,
                };
            });

        const now = adminNow;
        const currentMinutes = now.getHours() * 60 + now.getMinutes();

        return candidateStarts
            .filter((candidateStart) => {
                const isPastToday =
                    agendaDate === today &&
                    candidateStart <= currentMinutes;

                const isOccupied = occupiedIntervals.some(
                    (interval) =>
                        intervalsOverlap(candidateStart, candidateStart + 30, interval.start, interval.end),
                );

                const isBlocked = hasScheduleBlockConflict(
                    adminBlocks, agendaDate, minutesToTime(candidateStart), 30,
                );
                return !isPastToday && !isOccupied && !isBlocked;
            })
            .map(minutesToTime);
    }, [agendaDate, appointments, adminTimeOverrides, adminBlocks, adminNow]);

    const weeklyAppointments = useMemo(() =>
            appointments
                .filter(
                    (item) =>
                        weekDates.includes(item.appointment_date) &&
                        shouldShowAppointmentInAdminAgenda(item),
                )
                .sort((a, b) => `${a.appointment_date}${String(a.start_time).slice(0, 5)}`.localeCompare(`${b.appointment_date}${String(b.start_time).slice(0, 5)}`)),
        [appointments, weekDates, adminNow]);

    const weeklyAgendaEntries = useMemo(
        () => mergeAdminAgendaItems(
            weeklyAppointments,
            adminBlocks.filter((block) => block.is_personal_commitment && weekDates.includes(block.block_date)),
        ),
        [weeklyAppointments, adminBlocks, weekDates],
    );

    const monthlyPersonalBlocksByDate = useMemo(
        () => adminBlocks.filter((block) =>
            block.is_personal_commitment && block.block_date.startsWith(monthlyAgendaMonth),
        ),
        [adminBlocks, monthlyAgendaMonth],
    );

    useEffect(() => {
        if (adminView !== "agenda" || !pendingAppointmentNavigationId) return;
        const targetAppointment = agendaAppointments.find(
            (appointment) => appointment.id === pendingAppointmentNavigationId,
        );
        if (!targetAppointment) return;
        setExpandedAppointmentCardId(targetAppointment.id);
        const frame = window.requestAnimationFrame(() => {
            document.getElementById(`admin-appointment-card-${targetAppointment.id}`)
                ?.scrollIntoView({behavior: "smooth", block: "center"});
            setPendingAppointmentNavigationId(null);
        });
        return () => window.cancelAnimationFrame(frame);
    }, [adminView, agendaAppointments, pendingAppointmentNavigationId, setExpandedAppointmentCardId, setPendingAppointmentNavigationId]);

    function addMonthsToAgendaMonth(monthValue: string, amount: number) {
        const [year, month] = monthValue.split("-").map(Number);
        const date = new Date(year, month - 1 + amount, 1, 12, 0, 0);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    }

    const monthlyAgendaMonthLabel = useMemo(() => {
        const [year, month] = monthlyAgendaMonth.split("-").map(Number);
        return new Date(year, month - 1, 1, 12, 0, 0).toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [monthlyAgendaMonth]);

    const monthlyAgendaAppointments = useMemo(
        () =>
            appointments
                .filter(
                    (item) =>
                        item.appointment_date.startsWith(monthlyAgendaMonth) &&
                        shouldShowAppointmentInAdminAgenda(item),
                )
                .sort((a, b) =>
                    `${a.appointment_date}${String(a.start_time).slice(0, 5)}`.localeCompare(
                        `${b.appointment_date}${String(b.start_time).slice(0, 5)}`,
                    ),
                ),
        [appointments, monthlyAgendaMonth, adminNow],
    );

    const monthlyAgendaDates = useMemo(
        () =>
            Array.from(
                new Set(
                    [
                        ...monthlyAgendaAppointments.map((appointment) => appointment.appointment_date),
                        ...monthlyPersonalBlocksByDate.map((block) => block.block_date),
                    ],
                ),
            ).sort(),
        [monthlyAgendaAppointments, monthlyPersonalBlocksByDate],
    );

    return {
        addMonthsToAgendaMonth, agendaAvailableTimes, agendaDateAppointmentCount, agendaPickerMonthLabel,
        agendaVisibleWeekDates, dailyAgendaEntries, getAgendaMonthCalendarCells, monthlyAgendaAppointments,
        monthlyAgendaDates, monthlyAgendaMonthLabel, monthlyPersonalBlocksByDate, moveAgendaPickerWeek,
        openAgendaMonthCalendar, selectAgendaPickerDate, weekDates, weeklyAgendaEntries,
    };
}

export type AdminAgenda = ReturnType<typeof useAdminAgenda>;
