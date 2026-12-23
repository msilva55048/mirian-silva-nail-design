import {supabase} from "../../../lib/supabase";
import {type AdminServicesState} from "../state/useAdminServicesState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminServiceSetting} from "../types";

/** Cadastro dos serviços. */
export function useServiceSettings(admin: AdminSessionState & AdminServicesState) {
    const {
        editingServiceId, expandedServiceId, serviceAvailabilitySavingId, serviceFormDuration, serviceFormName,
        serviceFormPrice, setAdminServices, setDeletingServiceId, setEditingServiceId, setExpandedServiceId,
        setSavingServiceId, setServiceAvailabilitySavingId, setServiceFormDuration, setServiceFormName,
        setServiceFormPrice, setServicePendingDeleteId, setSettingsError, setSettingsSuccess,
        setShowServiceForm,
    } = admin;

    function resetServiceForm() {
        setServiceFormName("");
        setServiceFormPrice("");
        setServiceFormDuration("");
        setEditingServiceId(null);
        setShowServiceForm(false);
    }

    function openServiceEditor(service: AdminServiceSetting) {
        setServiceFormName(service.name);
        setServiceFormPrice((service.price_cents / 100).toFixed(2).replace(".", ","));
        setServiceFormDuration(String(service.duration_minutes));
        setEditingServiceId(service.id);
        setShowServiceForm(true);
        setExpandedServiceId(service.id);
        setSettingsError("");
        setSettingsSuccess("");

        window.setTimeout(() => {
            document.getElementById("admin-service-form")?.scrollIntoView({
                behavior: "smooth",
                block: "start",
            });
        }, 50);
    }

    async function saveServiceFromForm() {
        setSettingsError("");
        setSettingsSuccess("");

        const name = serviceFormName.trim();
        const normalizedPrice = serviceFormPrice.replace(",", ".").trim();
        const priceValue = Number(normalizedPrice);
        const durationValue = Number(serviceFormDuration);

        if (
            name.length < 2 ||
            !Number.isFinite(priceValue) ||
            priceValue < 0 ||
            !Number.isFinite(durationValue) ||
            durationValue <= 0
        ) {
            setSettingsError("Confira o nome, o valor e a duração do serviço.");
            return;
        }

        const priceCents = Math.round(priceValue * 100);
        const durationMinutes = Math.round(durationValue);

        if (editingServiceId !== null) {
            setSavingServiceId(editingServiceId);

            const {data, error} = await supabase
                .from("services")
                .update({
                    name,
                    price_cents: priceCents,
                    duration_minutes: durationMinutes,
                })
                .eq("id", editingServiceId)
                .select("id, name, description, duration_minutes, price_cents, display_order, is_active")
                .single();

            if (error || !data) {
                console.error("Erro ao editar serviço:", error);
                setSettingsError(
                    error?.message?.includes("services_name_unique")
                        ? "Já existe um serviço com esse nome."
                        : "Não foi possível atualizar o serviço.",
                );
                setSavingServiceId(null);
                return;
            }

            setAdminServices((current) =>
                current
                    .map((service) =>
                        service.id === editingServiceId
                            ? data as AdminServiceSetting
                            : service,
                    )
                    .sort(
                        (first, second) =>
                            second.price_cents - first.price_cents ||
                            first.name.localeCompare(second.name, "pt-BR"),
                    ),
            );

            setSettingsSuccess(`Serviço “${name}” atualizado com sucesso.`);
            setSavingServiceId(null);
            resetServiceForm();
            return;
        }

        setSavingServiceId(-1);

        const {data, error} = await supabase
            .from("services")
            .insert({
                name,
                description: "",
                price_cents: priceCents,
                duration_minutes: durationMinutes,
                is_active: true,
                display_order: 0,
            })
            .select("id, name, description, duration_minutes, price_cents, display_order, is_active")
            .single();

        if (error || !data) {
            console.error("Erro ao adicionar serviço:", error);
            setSettingsError(
                error?.message?.includes("services_name_unique")
                    ? "Já existe um serviço com esse nome."
                    : "Não foi possível adicionar o serviço.",
            );
            setSavingServiceId(null);
            return;
        }

        setAdminServices((current) =>
            [
                data as AdminServiceSetting,
                ...current,
            ].sort(
                (first, second) =>
                    second.price_cents - first.price_cents ||
                    first.name.localeCompare(second.name, "pt-BR"),
            ),
        );

        setSettingsSuccess(`Serviço “${name}” adicionado com sucesso.`);
        setSavingServiceId(null);
        resetServiceForm();
    }

    async function toggleServiceAvailability(service: AdminServiceSetting) {
        if (serviceAvailabilitySavingId !== null) return;
        setSettingsError("");
        setSettingsSuccess("");
        setServiceAvailabilitySavingId(service.id);
        const {data, error} = await supabase
            .from("services")
            .update({is_active: !service.is_active})
            .eq("id", service.id)
            .select("id, is_active")
            .single();
        if (error || !data) {
            console.error("Erro ao alterar disponibilidade do serviço:", error);
            setSettingsError("Não foi possível alterar a disponibilidade do serviço.");
            setServiceAvailabilitySavingId(null);
            return;
        }
        setAdminServices((current) => current.map((item) => item.id === service.id ? {...item, is_active: Boolean(data.is_active)} : item));
        setSettingsSuccess(data.is_active ? `Serviço “${service.name}” disponível para agendamento.` : `Serviço “${service.name}” indisponível para agendamento.`);
        setServiceAvailabilitySavingId(null);
    }

    async function deleteAdminService(service: AdminServiceSetting) {
        setSettingsError("");
        setSettingsSuccess("");
        setDeletingServiceId(service.id);

        const {error} = await supabase
            .from("services")
            .delete()
            .eq("id", service.id);

        if (error) {
            console.error("Erro ao excluir serviço:", error);
            setSettingsError("Não foi possível excluir o serviço.");
            setDeletingServiceId(null);
            return;
        }

        setAdminServices((current) =>
            current.filter((item) => item.id !== service.id),
        );

        if (editingServiceId === service.id) {
            resetServiceForm();
        }

        if (expandedServiceId === service.id) {
            setExpandedServiceId(null);
        }

        setSettingsSuccess(`Serviço “${service.name}” excluído.`);
        setDeletingServiceId(null);
        setServicePendingDeleteId(null);
    }

    return {
        deleteAdminService, openServiceEditor, resetServiceForm, saveServiceFromForm, toggleServiceAvailability,
    };
}

export type ServiceSettings = ReturnType<typeof useServiceSettings>;
