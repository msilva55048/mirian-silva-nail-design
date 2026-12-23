import {useRef, useState} from "react";
import {type ClientAppointmentFilter} from "../clientFilters";
import {
    type AdminClient,
    type ClientAnamnesisForm,
    type ClientProfile,
    emptyClientAnamnesis,
    type NailRecord,
} from "../types";

/** Cadastro, histórico e registros das clientes. */
export function useAdminClientsState() {
    const [expandedClientCardKey, setExpandedClientCardKey] = useState<string | null>(null);

    const [clientSearch, setClientSearch] = useState("");
    const [showClientCreateForm, setShowClientCreateForm] = useState(false);
    const [newClientName, setNewClientName] = useState("");
    const [newClientPhone, setNewClientPhone] = useState("");
    const [newClientEmail, setNewClientEmail] = useState("");
    const [newClientError, setNewClientError] = useState("");
    const [newClientSuccess, setNewClientSuccess] = useState("");
    const [isCreatingClient, setIsCreatingClient] = useState(false);
    const [clientAppointmentFilter, setClientAppointmentFilter] = useState<ClientAppointmentFilter>("all");
    const [pendingClientNavigationKey, setPendingClientNavigationKey] = useState<string | null>(null);
    const [selectedClient, setSelectedClient] = useState<AdminClient | null>(null);
    const [editingClient, setEditingClient] = useState<AdminClient | null>(null);
    const [editClientName, setEditClientName] = useState("");
    const [editClientPhone, setEditClientPhone] = useState("");
    const [editClientEmail, setEditClientEmail] = useState("");
    const [editClientMusicTaste, setEditClientMusicTaste] = useState("");

    const [clientAnamnesis, setClientAnamnesis] =
        useState<ClientAnamnesisForm>(emptyClientAnamnesis);

    const [isLoadingClientAnamnesis, setIsLoadingClientAnamnesis] = useState(false);
    const [clientEditError, setClientEditError] = useState("");
    const [isSavingClient, setIsSavingClient] = useState(false);
    const [passwordResetClient, setPasswordResetClient] = useState<ClientProfile | null>(null);
    const [passwordResetPassword, setPasswordResetPassword] = useState("");
    const [passwordResetConfirmation, setPasswordResetConfirmation] = useState("");
    const [passwordResetVisible, setPasswordResetVisible] = useState(false);
    const [passwordResetAuthorized, setPasswordResetAuthorized] = useState(false);
    const [passwordResetError, setPasswordResetError] = useState("");
    const [passwordResetSuccess, setPasswordResetSuccess] = useState("");
    const [isSavingPasswordReset, setIsSavingPasswordReset] = useState(false);

    const [deletingClientKey, setDeletingClientKey] = useState("");
    const [clientPendingRemoval, setClientPendingRemoval] = useState<AdminClient | null>(null);

    const [nailRecords, setNailRecords] = useState<NailRecord[]>([]);
    const [isLoadingNailRecords, setIsLoadingNailRecords] = useState(false);
    const nailRecordLoadVersionRef = useRef(0);
    const [showNailRecordForm, setShowNailRecordForm] = useState(false);
    const [nailRecordNotes, setNailRecordNotes] = useState("");
    const [nailRecordFiles, setNailRecordFiles] = useState<File[]>([]);
    const [nailRecordError, setNailRecordError] = useState("");
    const [nailRecordSuccess, setNailRecordSuccess] = useState("");
    const [isSavingNailRecord, setIsSavingNailRecord] = useState(false);
    const [deletingNailRecordId, setDeletingNailRecordId] = useState<string | null>(null);

    return {
        clientAnamnesis, clientAppointmentFilter, clientEditError, clientPendingRemoval, clientSearch,
        deletingClientKey, deletingNailRecordId, editClientEmail, editClientMusicTaste, editClientName,
        editClientPhone, editingClient, expandedClientCardKey, isCreatingClient, isLoadingClientAnamnesis,
        isLoadingNailRecords, isSavingClient, isSavingNailRecord, isSavingPasswordReset, nailRecordError,
        nailRecordFiles, nailRecordLoadVersionRef, nailRecordNotes, nailRecords, nailRecordSuccess,
        newClientEmail, newClientError, newClientName, newClientPhone, newClientSuccess,
        passwordResetAuthorized, passwordResetClient, passwordResetConfirmation, passwordResetError,
        passwordResetPassword, passwordResetSuccess, passwordResetVisible, pendingClientNavigationKey,
        selectedClient, setClientAnamnesis, setClientAppointmentFilter, setClientEditError,
        setClientPendingRemoval, setClientSearch, setDeletingClientKey, setDeletingNailRecordId,
        setEditClientEmail, setEditClientMusicTaste, setEditClientName, setEditClientPhone, setEditingClient,
        setExpandedClientCardKey, setIsCreatingClient, setIsLoadingClientAnamnesis, setIsLoadingNailRecords,
        setIsSavingClient, setIsSavingNailRecord, setIsSavingPasswordReset, setNailRecordError,
        setNailRecordFiles, setNailRecordNotes, setNailRecords, setNailRecordSuccess, setNewClientEmail,
        setNewClientError, setNewClientName, setNewClientPhone, setNewClientSuccess, setPasswordResetAuthorized,
        setPasswordResetClient, setPasswordResetConfirmation, setPasswordResetError, setPasswordResetPassword,
        setPasswordResetSuccess, setPasswordResetVisible, setPendingClientNavigationKey, setSelectedClient,
        setShowClientCreateForm, setShowNailRecordForm, showClientCreateForm, showNailRecordForm,
    };
}

export type AdminClientsState = ReturnType<typeof useAdminClientsState>;
