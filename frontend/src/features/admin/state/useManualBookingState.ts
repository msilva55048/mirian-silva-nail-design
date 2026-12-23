import {useState} from "react";
import {fallbackServices, formatDateForInput} from "../../../shared/domain";
import {type AdminBookingClient} from "../types";

/** Novo agendamento feito pela Mirian. */
export function useManualBookingState() {
    const [showManualForm, setShowManualForm] = useState(false);

    const [manualClientSearch, setManualClientSearch] = useState("");
    const [selectedManualClient, setSelectedManualClient] = useState<AdminBookingClient | null>(null);
    const [manualServiceName, setManualServiceName] = useState(fallbackServices[0].name);
    const [manualDate, setManualDate] = useState(formatDateForInput(new Date()));
    const [manualWeekReferenceDate, setManualWeekReferenceDate] = useState(formatDateForInput(new Date()));
    const [manualTime, setManualTime] = useState("");
    const [showManualMonthCalendar, setShowManualMonthCalendar] = useState(true);

    const [manualCalendarMonth, setManualCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });

    const [manualError, setManualError] = useState("");
    const [manualSuccess, setManualSuccess] = useState("");
    const [isSavingManualAppointment, setIsSavingManualAppointment] = useState(false);

    return {
        isSavingManualAppointment, manualCalendarMonth, manualClientSearch, manualDate, manualError,
        manualServiceName, manualSuccess, manualTime, manualWeekReferenceDate, selectedManualClient,
        setIsSavingManualAppointment, setManualCalendarMonth, setManualClientSearch, setManualDate,
        setManualError, setManualServiceName, setManualSuccess, setManualTime, setManualWeekReferenceDate,
        setSelectedManualClient, setShowManualForm, setShowManualMonthCalendar, showManualForm,
        showManualMonthCalendar,
    };
}

export type ManualBookingState = ReturnType<typeof useManualBookingState>;
