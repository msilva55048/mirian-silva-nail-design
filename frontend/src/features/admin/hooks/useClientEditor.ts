import {type FormEvent} from "react";
import {supabase} from "../../../lib/supabase";
import {formatBrazilianPhone} from "../../../shared/domain";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminClient, type ClientAnamnesisForm, type ClientProfile, emptyClientAnamnesis} from "../types";
import {type AdminSession} from "./useAdminSession";
import {type ClientLookup} from "./useClientLookup";

/** Cadastro, anamnese e remoção de clientes. */
export function useClientEditor(admin: AdminSessionState & AdminClientsState & AdminSession & ClientLookup) {
    const {
        adminClientProfiles, clearNailRecordsForSelectionChange, clientAnamnesis, editClientEmail,
        editClientMusicTaste, editClientName, editClientPhone, editingClient, findClientProfile, newClientEmail,
        newClientName, newClientPhone, normalizeClientPhone, setAdminClientProfiles, setAppointments,
        setClientAnamnesis, setClientAppointmentFilter, setClientEditError, setClientPendingRemoval,
        setClientSearch, setDeletingClientKey, setEditClientEmail, setEditClientMusicTaste, setEditClientName,
        setEditClientPhone, setEditingClient, setExpandedClientCardKey, setIsCreatingClient,
        setIsLoadingClientAnamnesis, setIsSavingClient, setNewClientEmail, setNewClientError, setNewClientName,
        setNewClientPhone, setNewClientSuccess, setPanelError, setSelectedClient, setShowClientCreateForm,
    } = admin;

    function formatBirthDateForDisplay(value: string | null | undefined) {
        if (!value) return "";

        const isoMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!isoMatch) return value;

        return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }

    function formatBirthDateForDatabase(value: string) {
        const trimmed = value.trim();
        if (!trimmed) return null;

        const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        if (brMatch) {
            return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
        }

        return trimmed;
    }

    function updateClientAnamnesisField(
        field: keyof ClientAnamnesisForm,
        value: string,
    ) {
        setClientAnamnesis((current) => ({
            ...current,
            [field]: value,
        }));
    }

    async function loadClientAnamnesis(profileId: string) {
        setIsLoadingClientAnamnesis(true);

        const {data, error} = await supabase
            .from("client_anamnesis")
            .select(
                "profession, work_schedule, birth_date, referral, diabetes, bariatric, chemotherapy, thyroid, nail_biting, allergies, continuous_medication, cleaning_products",
            )
            .eq("client_id", profileId)
            .maybeSingle();

        if (error) {
            console.error("Erro ao carregar ficha de anamnese:", error);
            setClientAnamnesis(emptyClientAnamnesis);
            setIsLoadingClientAnamnesis(false);
            return;
        }

        setClientAnamnesis({
            profession: data?.profession ?? "",
            workSchedule: data?.work_schedule ?? "",
            birthDate: formatBirthDateForDisplay(data?.birth_date),
            referral: data?.referral ?? "",
            diabetes: data?.diabetes ?? "",
            bariatric: data?.bariatric ?? "",
            chemotherapy: data?.chemotherapy ?? "",
            thyroid: data?.thyroid ?? "",
            nailBiting: data?.nail_biting ?? "",
            allergies: data?.allergies ?? "",
            continuousMedication: data?.continuous_medication ?? "",
            cleaningProducts: data?.cleaning_products ?? "",
        });

        setIsLoadingClientAnamnesis(false);
    }

    async function createAdminClient(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const fullName = newClientName.trim();
        const phone = formatBrazilianPhone(newClientPhone);
        const phoneDigits = normalizeClientPhone(phone);
        const email = newClientEmail.trim().toLowerCase();
        if (!fullName || phoneDigits.length < 10) {
            setNewClientError("Informe o nome completo e um telefone válido.");
            return;
        }
        if (adminClientProfiles.some((profile) => normalizeClientPhone(profile.phone ?? "") === phoneDigits)) {
            setNewClientError("Já existe um cadastro com este telefone. Pesquise pelo nome ou telefone na lista.");
            return;
        }

        setIsCreatingClient(true);
        setNewClientError("");
        setNewClientSuccess("");
        try {
            const {data, error} = await supabase.from("client_profiles").insert({
                full_name: fullName,
                phone,
                email: email || null,
            }).select("id, full_name, phone, email, musical_taste, phone_digits, user_id, profile_photo_path, created_at, updated_at").single();
            if (error) throw error;
            const profile = data as ClientProfile;
            setAdminClientProfiles((current) => [...current, profile]);
            setClientAppointmentFilter("all");
            setClientSearch(profile.full_name);
            setExpandedClientCardKey(`profile:${profile.id}`);
            setNewClientName("");
            setNewClientPhone("");
            setNewClientEmail("");
            setShowClientCreateForm(false);
            setNewClientSuccess(`Cadastro de ${profile.full_name} criado. A cliente poderá vincular o acesso ao criar a conta com este telefone.`);
            window.setTimeout(() => document.getElementById(`admin-client-card-${encodeURIComponent(`profile:${profile.id}`)}`)?.scrollIntoView({behavior: "smooth", block: "center"}), 80);
        } catch (error) {
            const detail = error as {message?: string; code?: string};
            setNewClientError(detail.code === "23505" ? "Já existe um cadastro com estes dados." : detail.message || "Não foi possível cadastrar a cliente. Tente novamente.");
        } finally {
            setIsCreatingClient(false);
        }
    }

    async function openClientEditor(client: AdminClient) {
        setEditingClient(client);
        setEditClientName(client.name);
        setEditClientPhone(client.phone);
        setEditClientEmail(client.email);
        setClientAnamnesis(emptyClientAnamnesis);

        const phoneDigits = normalizeClientPhone(client.phone);
        const profile = adminClientProfiles.find(
            (item) => normalizeClientPhone(item.phone ?? "") === phoneDigits,
        );

        setEditClientMusicTaste(
            profile?.musical_taste ?? client.musicalTaste ?? "",
        );
        setClientEditError("");

        if (profile?.id) {
            await loadClientAnamnesis(profile.id);
        }
    }

    async function saveClientChanges() {
        if (!editingClient) return;

        if (
            editClientName.trim().length < 3 ||
            editClientPhone.replace(/\D/g, "").length < 10
        ) {
            setClientEditError("Informe nome completo e telefone válido.");
            return;
        }

        setIsSavingClient(true);
        setClientEditError("");

        const ids = editingClient.appointments.map((item) => item.id);
        const normalizedPhone = formatBrazilianPhone(editClientPhone);
        const musicalTaste = editClientMusicTaste.trim() || null;

        try {
            if (ids.length) {
                const {error: appointmentError} = await supabase
                    .from("appointments")
                    .update({
                        client_name: editClientName.trim(),
                        client_phone: normalizedPhone,
                        client_email: editClientEmail.trim() || null,
                        musical_taste: musicalTaste,
                    })
                    .in("id", ids);

                if (appointmentError) throw appointmentError;
            }

            const existingProfile = await findClientProfile(editingClient);

            if (existingProfile) {
                const {data: updatedProfile, error: profileError} = await supabase
                    .from("client_profiles")
                    .update({
                        full_name: editClientName.trim(),
                        phone: normalizedPhone,
                        email: editClientEmail.trim() || null,
                        musical_taste: musicalTaste,
                        updated_at: new Date().toISOString(),
                    })
                    .eq("id", existingProfile.id)
                    .select(
                        "id, full_name, phone, email, musical_taste, phone_digits, user_id, created_at, updated_at",
                    )
                    .single();

                if (profileError) throw profileError;

                setAdminClientProfiles((current) =>
                    current.map((profile) =>
                        profile.id === existingProfile.id
                            ? updatedProfile as ClientProfile
                            : profile,
                    ),
                );
            }

            if (existingProfile) {
                const {error: anamnesisError} = await supabase
                    .from("client_anamnesis")
                    .upsert(
                        {
                            client_id: existingProfile.id,
                            profession: clientAnamnesis.profession.trim() || null,
                            work_schedule: clientAnamnesis.workSchedule.trim() || null,
                            birth_date: formatBirthDateForDatabase(
                                clientAnamnesis.birthDate,
                            ),
                            referral: clientAnamnesis.referral.trim() || null,
                            diabetes: clientAnamnesis.diabetes.trim() || null,
                            bariatric: clientAnamnesis.bariatric.trim() || null,
                            chemotherapy: clientAnamnesis.chemotherapy.trim() || null,
                            thyroid: clientAnamnesis.thyroid.trim() || null,
                            nail_biting: clientAnamnesis.nailBiting.trim() || null,
                            allergies: clientAnamnesis.allergies.trim() || null,
                            continuous_medication:
                                clientAnamnesis.continuousMedication.trim() || null,
                            cleaning_products:
                                clientAnamnesis.cleaningProducts.trim() || null,
                            updated_at: new Date().toISOString(),
                        },
                        {
                            onConflict: "client_id",
                        },
                    );

                if (anamnesisError) {
                    throw anamnesisError;
                }
            }

            setAppointments((current) =>
                current.map((item) =>
                    ids.includes(item.id)
                        ? {
                            ...item,
                            client_name: editClientName.trim(),
                            client_phone: normalizedPhone,
                            client_email: editClientEmail.trim() || null,
                            musical_taste: musicalTaste,
                        }
                        : item,
                ),
            );

            setEditingClient(null);
        } catch (error) {
            console.error("Erro ao atualizar cadastro da cliente:", error);
            setClientEditError("Não foi possível atualizar o cadastro.");
        } finally {
            setIsSavingClient(false);
        }
    }

    async function deleteClient(client: AdminClient) {
        const appointmentIds = client.appointments.map((appointment) => appointment.id);

        if (!appointmentIds.length) {
            clearNailRecordsForSelectionChange();
            setSelectedClient(null);
            setClientPendingRemoval(null);
            return;
        }

        setDeletingClientKey(client.key);
        setPanelError("");

        try {
            const {error} = await supabase
                .from("appointments")
                .update({client_hidden: true})
                .in("id", appointmentIds);

            if (error) {
                throw error;
            }

            setAppointments((current) =>
                current.map((appointment) =>
                    appointmentIds.includes(appointment.id)
                        ? {...appointment, client_hidden: true}
                        : appointment,
                ),
            );

            clearNailRecordsForSelectionChange();
            setSelectedClient(null);
            setClientPendingRemoval(null);
        } catch (error) {
            console.error("Erro ao remover cliente da lista:", error);
            setPanelError("Não foi possível remover a cliente da lista.");
        } finally {
            setDeletingClientKey("");
        }
    }

    return {
        createAdminClient, deleteClient, openClientEditor, saveClientChanges, updateClientAnamnesisField,
    };
}

export type ClientEditor = ReturnType<typeof useClientEditor>;
