import {useState} from "react";

/** Configuração dos serviços. */
export function useAdminServicesState() {
    const [settingsError, setSettingsError] = useState("");
    const [settingsSuccess, setSettingsSuccess] = useState("");
    const [savingServiceId, setSavingServiceId] = useState<number | null>(null);
    const [serviceFormName, setServiceFormName] = useState("");
    const [serviceFormPrice, setServiceFormPrice] = useState("");
    const [serviceFormDuration, setServiceFormDuration] = useState("");
    const [showServiceForm, setShowServiceForm] = useState(false);
    const [serviceAvailabilitySavingId, setServiceAvailabilitySavingId] = useState<number | null>(null);
    const [servicePendingDeleteId, setServicePendingDeleteId] = useState<number | null>(null);
    const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
    const [expandedServiceId, setExpandedServiceId] = useState<number | null>(null);
    const [deletingServiceId, setDeletingServiceId] = useState<number | null>(null);

    return {
        deletingServiceId, editingServiceId, expandedServiceId, savingServiceId, serviceAvailabilitySavingId,
        serviceFormDuration, serviceFormName, serviceFormPrice, servicePendingDeleteId, setDeletingServiceId,
        setEditingServiceId, setExpandedServiceId, setSavingServiceId, setServiceAvailabilitySavingId,
        setServiceFormDuration, setServiceFormName, setServiceFormPrice, setServicePendingDeleteId,
        setSettingsError, setSettingsSuccess, setShowServiceForm, settingsError, settingsSuccess,
        showServiceForm,
    };
}

export type AdminServicesState = ReturnType<typeof useAdminServicesState>;
