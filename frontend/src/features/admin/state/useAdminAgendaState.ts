import {useRef, useState} from "react";
import {formatDateForInput} from "../../../shared/domain";

/** Datas e filtros da agenda e do financeiro. */
export function useAdminAgendaState() {
    const [agendaDate, setAgendaDate] = useState(formatDateForInput(new Date()));

    const [monthlyAgendaMonth, setMonthlyAgendaMonth] = useState(() =>
        formatDateForInput(new Date()).slice(0, 7),
    );

    const [agendaWeekReferenceDate, setAgendaWeekReferenceDate] = useState(
        formatDateForInput(new Date()),
    );

    const [showAgendaDatePicker, setShowAgendaDatePicker] = useState(false);
    const [showAgendaMonthCalendar, setShowAgendaMonthCalendar] = useState(true);

    const [agendaCalendarMonth, setAgendaCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });

    const [financeMonth, setFinanceMonth] = useState(() => formatDateForInput(new Date()).slice(0, 7));
    const hasInitializedFinanceMonthRef = useRef(false);
    const [financeMonthPickerOpen, setFinanceMonthPickerOpen] = useState(false);

    return {
        agendaCalendarMonth, agendaDate, agendaWeekReferenceDate, financeMonth, financeMonthPickerOpen,
        hasInitializedFinanceMonthRef, monthlyAgendaMonth, setAgendaCalendarMonth, setAgendaDate,
        setAgendaWeekReferenceDate, setFinanceMonth, setFinanceMonthPickerOpen, setMonthlyAgendaMonth,
        setShowAgendaDatePicker, setShowAgendaMonthCalendar, showAgendaDatePicker, showAgendaMonthCalendar,
    };
}

export type AdminAgendaState = ReturnType<typeof useAdminAgendaState>;
