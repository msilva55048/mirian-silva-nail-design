import {useState} from "react";
import {
    type Appointment,
    fallbackServices,
    formatDateForInput,
    type ScheduleBlock,
    type ScheduleTimeOverride,
    type Service,
} from "../../../shared/domain";
import {type PublicClientAppointment} from "../types";

/** Agendamento em andamento e agenda pública. */
export function useBookingState() {
    const [bookingStep, setBookingStep] = useState(1);
    const [clientName, setClientName] = useState("");
    const [clientPhone, setClientPhone] = useState("");
    const [selectedService, setSelectedService] = useState("");
    const [selectedDate, setSelectedDate] = useState("");
    const [selectedTime, setSelectedTime] = useState("");
    const [bookingError, setBookingError] = useState("");
    const [appointments, setAppointments] = useState<Appointment[]>([]);
    const [scheduleBlocks, setScheduleBlocks] = useState<ScheduleBlock[]>([]);
    const [scheduleTimeOverrides, setScheduleTimeOverrides] = useState<ScheduleTimeOverride[]>([]);
    const [isLoadingAppointments, setIsLoadingAppointments] = useState(true);
    const [isConfirmingBooking, setIsConfirmingBooking] = useState(false);
    const [services, setServices] = useState<Service[]>(fallbackServices);

    const [editingClientAppointment, setEditingClientAppointment] = useState<PublicClientAppointment | null>(null);
    const [isCancellingClientAppointment, setIsCancellingClientAppointment] = useState(false);
    const [weekReferenceDate, setWeekReferenceDate] = useState(() => formatDateForInput(new Date()));
    const [showMonthCalendar, setShowMonthCalendar] = useState(true);

    const [calendarMonth, setCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });

    return {
        appointments, bookingError, bookingStep, calendarMonth, clientName, clientPhone,
        editingClientAppointment, isCancellingClientAppointment, isConfirmingBooking, isLoadingAppointments,
        scheduleBlocks, scheduleTimeOverrides, selectedDate, selectedService, selectedTime, services,
        setAppointments, setBookingError, setBookingStep, setCalendarMonth, setClientName, setClientPhone,
        setEditingClientAppointment, setIsCancellingClientAppointment, setIsConfirmingBooking,
        setIsLoadingAppointments, setScheduleBlocks, setScheduleTimeOverrides, setSelectedDate,
        setSelectedService, setSelectedTime, setServices, setShowMonthCalendar, setWeekReferenceDate,
        showMonthCalendar, weekReferenceDate,
    };
}

export type BookingState = ReturnType<typeof useBookingState>;
