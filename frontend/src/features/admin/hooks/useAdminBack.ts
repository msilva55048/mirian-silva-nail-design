import {useBackNavigation} from "../../../shared/backNavigation";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminNavigation} from "./useAdminNavigation";
import {type ClientHistory} from "./useClientHistory";

/** Voltar no painel: fecha o que está aberto, depois vai para os agendamentos do dia e só então sai do site. */
export function useAdminBack(admin: AdminSessionState & AppointmentEditorState & AdminClientsState & ClientHistory & AdminNavigation) {
    const {
        adminView, closeClientHistory, editingClient, isAuthenticated, isSavingPasswordReset, openAdminDashboardView,
        passwordResetClient, selectedAdminAppointment, selectedClient, setEditingClient, setPasswordResetClient,
        setSelectedAdminAppointment,
    } = admin;

    const hasOverlay = Boolean(selectedAdminAppointment || selectedClient || editingClient || passwordResetClient);
    const depth = isAuthenticated ? Number(adminView !== "agenda") + Number(hasOverlay) : 0;

    useBackNavigation(depth, () => {
        if (passwordResetClient) {
            if (!isSavingPasswordReset) setPasswordResetClient(null);
        } else if (editingClient) {
            setEditingClient(null);
        } else if (selectedClient) {
            closeClientHistory();
        } else if (selectedAdminAppointment) {
            setSelectedAdminAppointment(null);
        } else if (adminView !== "agenda") {
            openAdminDashboardView("agenda");
        }
    });
}
