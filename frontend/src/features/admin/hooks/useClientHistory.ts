import {useEffect} from "react";
import {supabase} from "../../../lib/supabase";
import {useCloseOverlayOnBrowserBack} from "../../../shared/hooks/useCloseOverlayOnBrowserBack";
import {type AdminAgendaState} from "../state/useAdminAgendaState";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment, type AdminClient} from "../types";
import {type AdminSession} from "./useAdminSession";
import {type AppointmentEditor} from "./useAppointmentEditor";

/** Histórico da cliente, senha e volta do celular. */
export function useClientHistory(admin: AdminSessionState & AdminAgendaState & AppointmentEditorState & AdminClientsState & AdminSession & AppointmentEditor) {
    const {
        adminClientProfiles, clearNailRecordsForSelectionChange, editingClient, isSavingPasswordReset,
        openAppointmentDetails, passwordResetAuthorized, passwordResetClient, passwordResetConfirmation,
        passwordResetPassword, selectedAdminAppointment, selectedClient, setAdminView, setAgendaDate,
        setAppointmentConfirmation, setAppointmentSearch, setEditingClient, setIsSavingPasswordReset,
        setNailRecordError, setNailRecordFiles, setNailRecordNotes, setNailRecordSuccess,
        setPasswordResetAuthorized, setPasswordResetClient, setPasswordResetConfirmation, setPasswordResetError,
        setPasswordResetPassword, setPasswordResetSuccess, setPasswordResetVisible,
        setPendingAppointmentNavigationId, setSelectedAdminAppointment, setSelectedClient,
        setShowNailRecordForm, swapFirstClient, swapStep,
    } = admin;

    function resetNailRecordForm() {
        setShowNailRecordForm(false);
        setNailRecordNotes("");
        setNailRecordFiles([]);
        setNailRecordError("");
        setNailRecordSuccess("");
    }

    function openClientHistory(client: AdminClient) {
        resetNailRecordForm();
        clearNailRecordsForSelectionChange();
        setSelectedClient(client);
    }

    useEffect(() => {
        if (!selectedClient && !editingClient && !passwordResetClient && !selectedAdminAppointment && !swapStep) return;
        const timer = window.setTimeout(() => {
            const selector = selectedAdminAppointment
                ? `#admin-appointment-card-${selectedAdminAppointment.id} .admin-appointment-edit-backdrop`
                : swapStep && swapFirstClient
                    ? `#admin-client-flow-${encodeURIComponent(swapFirstClient.key)} .admin-client-swap-flow`
                    : ".admin-client-flow-backdrop";
            document.querySelector(selector)?.scrollIntoView({behavior: "smooth", block: "nearest"});
        }, 60);
        return () => window.clearTimeout(timer);
    }, [selectedClient, editingClient, passwordResetClient, selectedAdminAppointment, swapStep, swapFirstClient]);

    function openPasswordReset(client: AdminClient) {
        const profileId = client.key.startsWith("profile:") ? client.key.slice("profile:".length) : "";
        const profile = adminClientProfiles.find((item) => item.id === profileId);
        setPasswordResetError("");
        if (!profile?.user_id) {
            setPasswordResetError("Esta cliente não possui uma conta de acesso vinculada.");
            return;
        }
        setPasswordResetClient(profile);
        setPasswordResetPassword("");
        setPasswordResetConfirmation("");
        setPasswordResetVisible(false);
        setPasswordResetAuthorized(false);
    }

    async function saveClientPasswordReset(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPasswordResetError("");
        if (!passwordResetClient?.user_id) return setPasswordResetError("Esta cliente não possui uma conta de acesso vinculada.");
        if (passwordResetPassword !== passwordResetConfirmation) return setPasswordResetError("As senhas não coincidem.");
        if (!passwordResetAuthorized) return;

        setIsSavingPasswordReset(true);
        const {data, error} = await supabase.functions.invoke("admin-reset-client-password", {
            body: {clientProfileId: passwordResetClient.id, password: passwordResetPassword, clientAuthorized: true},
        });
        setIsSavingPasswordReset(false);
        if (error || !data?.ok) {
            setPasswordResetError(data?.error || "Não foi possível redefinir a senha.");
            return;
        }
        setPasswordResetSuccess("Senha redefinida com sucesso! A cliente já pode acessar sua conta utilizando a nova senha.");
        setPasswordResetClient(null);
        setPasswordResetPassword("");
        setPasswordResetConfirmation("");
        window.setTimeout(() => setPasswordResetSuccess(""), 7000);
    }

    function openAppointmentFromClientHistory(appointment: AdminAppointment) {
        closeClientHistory();
        setAppointmentSearch("");
        setAgendaDate(appointment.appointment_date);
        setPendingAppointmentNavigationId(appointment.id);
        setAdminView("agenda");
        openAppointmentDetails(appointment);
    }

    function openNailRecordForClient(client: AdminClient) {
        resetNailRecordForm();
        clearNailRecordsForSelectionChange();
        setSelectedClient(client);
        setShowNailRecordForm(true);
    }

    function closeClientHistory() {
        resetNailRecordForm();
        clearNailRecordsForSelectionChange();
        setSelectedClient(null);
        setAppointmentConfirmation(null);
    }

    const adminOverlayKey = selectedAdminAppointment || selectedClient || editingClient || passwordResetClient
        ? "admin-overlay"
        : null;

    useCloseOverlayOnBrowserBack(adminOverlayKey, () => {
        if (passwordResetClient) {
            if (!isSavingPasswordReset) setPasswordResetClient(null);
            return;
        }
        if (editingClient) {
            setEditingClient(null);
            return;
        }

        if (selectedClient) {
            closeClientHistory();
            return;
        }

        if (selectedAdminAppointment) {
            setSelectedAdminAppointment(null);
        }
    });

    return {
        closeClientHistory, openAppointmentFromClientHistory, openClientHistory, openNailRecordForClient,
        openPasswordReset, resetNailRecordForm, saveClientPasswordReset,
    };
}

export type ClientHistory = ReturnType<typeof useClientHistory>;
