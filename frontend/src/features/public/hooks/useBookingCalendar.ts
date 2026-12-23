import {useMemo} from "react";
import {addDays, getWeekDates, parseLocalDate, startOfCalendarWeek} from "../../../shared/calendar";
import {formatCurrency, formatDateForInput, formatDuration, minutesToTime} from "../../../shared/domain";
import {isClientBookingDateBlocked} from "../bookingDateRules";
import {getAvailableClientStarts} from "../clientAvailability";
import {type BookingState} from "../state/useBookingState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type PublicSchedule} from "./usePublicSchedule";

/** Calendário e horários disponíveis para a cliente. */
export function useBookingCalendar(site: ClientSessionState & BookingState & PublicSchedule) {
    const {
        appointments, calendarMonth, editingClientAppointment, referralSummary, scheduleBlocks,
        scheduleTimeOverrides, selectedDate, selectedService, services, setBookingError, setCalendarMonth,
        setSelectedDate, setSelectedTime, setShowMonthCalendar, setWeekReferenceDate, today, weekReferenceDate,
    } = site;

    const selectedServiceInformation =
        services.find((service) => service.name === selectedService) ??
        (editingClientAppointment &&
        editingClientAppointment.service_name === selectedService
            ? {
                name: editingClientAppointment.service_name,
                description: "",
                duration: formatDuration(editingClientAppointment.duration_minutes),
                durationMinutes: editingClientAppointment.duration_minutes,
                price: formatCurrency(editingClientAppointment.price_cents ?? 0),
                priceCents: editingClientAppointment.price_cents ?? 0,
            }
            : undefined);

    const referralDiscountAppliesToCurrentBooking = Boolean(
        referralSummary &&
        (referralSummary.reward_status === "available" ||
            (referralSummary.reward_status === "reserved" &&
                referralSummary.discounted_appointment_id === editingClientAppointment?.id)),
    );

    const selectedServiceDiscountedPriceCents = selectedServiceInformation
        ? Math.round(
            selectedServiceInformation.priceCents *
            (100 - (referralSummary?.discount_percent ?? 30)) /
            100,
        )
        : null;

    function selectBookingDate(date: string) {
        if (date < today || isClientBookingDateBlocked(date)) return;

        setSelectedDate(date);
        setWeekReferenceDate(date);
        setSelectedTime("");
        setBookingError("");
        setShowMonthCalendar(true);
    }

    function moveBookingWeek(amount: number) {
        const currentStart = startOfCalendarWeek(parseLocalDate(weekReferenceDate));
        const nextReference = formatDateForInput(addDays(currentStart, amount * 7));
        setWeekReferenceDate(nextReference);

        const nextWeek = getWeekDates(nextReference);
        const firstSelectable = nextWeek.find((date) => date >= today);

        if (firstSelectable) {
            setSelectedDate(firstSelectable);
            setSelectedTime("");
            setBookingError("");
        }
    }

    function openMonthCalendar() {
        const reference = selectedDate || weekReferenceDate || today;
        const parsed = parseLocalDate(reference);
        setCalendarMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
        setShowMonthCalendar((current) => !current);
    }

    function moveCalendarMonth(amount: number) {
        setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
    }

    function getMonthCalendarCells() {
        const year = calendarMonth.getFullYear();
        const month = calendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        // Grade começa no domingo.
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({length: leadingEmpty}, () => null),
            ...Array.from({length: daysInMonth}, (_, index) => {
                const date = new Date(year, month, index + 1);
                return formatDateForInput(date);
            }),
        ];
    }

    const visibleWeekDates = useMemo(
        () => getWeekDates(weekReferenceDate),
        [weekReferenceDate],
    );

    function isPastTime(date: string, startMinutes: number) {
        if (date !== today) return false;

        const now = new Date();
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        return startMinutes <= currentMinutes;
    }

    function getAvailableTimes(date: string, serviceDurationMinutes: number) {
        if (!date || isClientBookingDateBlocked(date)) return [];
        return getAvailableClientStarts(
            date,
            serviceDurationMinutes,
            appointments,
            scheduleBlocks,
            scheduleTimeOverrides,
            selectedServiceInformation?.name,
            editingClientAppointment?.id,
        )
            .filter((start) => !isPastTime(date, start))
            .map(minutesToTime);
    }

    const availableTimes = useMemo(() => {
        if (!selectedServiceInformation || !selectedDate) return [];

        return getAvailableTimes(
            selectedDate,
            selectedServiceInformation.durationMinutes,
        );
    }, [
        appointments,
        scheduleBlocks,
        scheduleTimeOverrides,
        selectedDate,
        selectedServiceInformation,
        editingClientAppointment,
    ]);

    return {
        availableTimes, getMonthCalendarCells, moveBookingWeek, moveCalendarMonth, openMonthCalendar,
        referralDiscountAppliesToCurrentBooking, selectBookingDate, selectedServiceDiscountedPriceCents,
        selectedServiceInformation, visibleWeekDates,
    };
}

export type BookingCalendar = ReturnType<typeof useBookingCalendar>;
