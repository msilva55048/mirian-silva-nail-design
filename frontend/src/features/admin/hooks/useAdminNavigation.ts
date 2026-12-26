import {formatDateForInput} from "../../../shared/domain";
import {type AdminAgendaState} from "../state/useAdminAgendaState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type ManualBookingState} from "../state/useManualBookingState";

export type AdminDashboardView =
        | "agenda"
        | "week"
        | "month"
        | "new"
        | "waiting"
        | "clients"
        | "finance"
        | "schedule"
        | "settings"
        | "blocks"
        | "notifications";

/** Troca de tela no painel. */
export function useAdminNavigation(admin: AdminSessionState & AdminAgendaState & ManualBookingState) {
    const {
        isSavingManualAppointment, setAdminView, setAgendaDate, setAgendaWeekReferenceDate,
        setManualClientSearch, setManualError, setManualSuccess, setManualTime, setSelectedManualClient,
        setShowAgendaDatePicker, setShowAgendaMonthCalendar, setShowManualForm,
    } = admin;

    function openAdminDashboardView(view: AdminDashboardView) {
        if (isSavingManualAppointment) return;
        if (view === "waiting" || view === "notifications") {
            setShowManualForm(false);
            setSelectedManualClient(null);
            setManualClientSearch("");
            setManualTime("");
            setManualError("");
            setManualSuccess("");
        }
        setAdminView(view);

        if (view === "agenda") {
            const today = formatDateForInput(new Date());
            setAgendaDate(today);
            setAgendaWeekReferenceDate(today);
            setShowAgendaDatePicker(true);
            setShowAgendaMonthCalendar(true);
        }

        if (view === "new") {
            setShowManualForm(true);
            setManualError("");
            setManualSuccess("");
        }

        // O menu mora no card do topo: ao trocar de tela, o painel volta para o começo.
        window.setTimeout(() => {
            document.querySelector(".admin-page")?.scrollTo({top: 0, behavior: "smooth"});
            window.scrollTo({top: 0, behavior: "smooth"});
        }, 40);
    }

    return {
        openAdminDashboardView,
    };
}

export type AdminNavigation = ReturnType<typeof useAdminNavigation>;
