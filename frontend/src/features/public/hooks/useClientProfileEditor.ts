import {supabase} from "../../../lib/supabase";
import {formatBrazilianPhone} from "../../../shared/domain";
import {type BookingState} from "../state/useBookingState";
import {type ClientFormsState} from "../state/useClientFormsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type PublicClientProfile} from "../types";
import {type ClientData} from "./useClientData";

/** Edição do cadastro da cliente. */
export function useClientProfileEditor(site: ClientSessionState & ClientFormsState & BookingState & ClientData) {
    const {
        clientProfile, clientUserEmail, clientUserId, isSavingProfileEdit, loadClientAppointments,
        normalizeRpcRow, profileEditEmail, profileEditName, profileEditPassword, profileEditPasswordConfirm,
        profileEditPhone, setClientName, setClientPhone, setClientProfile, setClientUserEmail,
        setIsSavingProfileEdit, setProfileEditEmail, setProfileEditError, setProfileEditName,
        setProfileEditPassword, setProfileEditPasswordConfirm, setProfileEditPhone, setProfileEditSuccess,
        setShowClientProfileEditor, setShowProfileEditPassword,
    } = site;

    function openClientProfileEditor() {
        if (!clientProfile) return;

        setProfileEditName(clientProfile.full_name);
        setProfileEditPhone(formatBrazilianPhone(clientProfile.phone));
        setProfileEditEmail(clientProfile.email || clientUserEmail);
        setProfileEditPassword("");
        setProfileEditPasswordConfirm("");
        setShowProfileEditPassword(false);
        setProfileEditError("");
        setProfileEditSuccess("");
        setShowClientProfileEditor(true);
    }

    function closeClientProfileEditor() {
        if (isSavingProfileEdit) return;

        setShowClientProfileEditor(false);
        setProfileEditPassword("");
        setProfileEditPasswordConfirm("");
        setProfileEditError("");
        setProfileEditSuccess("");
    }

    async function saveClientProfileChanges(
        event: React.FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();

        if (!clientProfile || !clientUserId) return;

        setProfileEditError("");
        setProfileEditSuccess("");

        const fullName = profileEditName.trim().replace(/\s+/g, " ");
        const phone = formatBrazilianPhone(profileEditPhone);
        const phoneDigits = phone.replace(/\D/g, "");
        const email = profileEditEmail.trim().toLowerCase();
        const newPassword = profileEditPassword;

        if (fullName.length < 3) {
            setProfileEditError("Informe seu nome completo.");
            return;
        }

        if (phoneDigits.length < 10 || phoneDigits.length > 11) {
            setProfileEditError("Informe um telefone válido com DDD.");
            return;
        }

        if (!email || !email.includes("@")) {
            setProfileEditError("Informe um e-mail válido.");
            return;
        }

        if (newPassword && newPassword.length < 8) {
            setProfileEditError("A nova senha precisa ter pelo menos 8 caracteres.");
            return;
        }

        if (newPassword !== profileEditPasswordConfirm) {
            setProfileEditError("A confirmação da nova senha não confere.");
            return;
        }

        setIsSavingProfileEdit(true);

        try {
            const {data: profileData, error: profileError} = await supabase.rpc(
                "update_my_client_profile",
                {
                    p_full_name: fullName,
                    p_phone: phone,
                    p_email: email,
                },
            );

            if (profileError) {
                throw profileError;
            }

            const updatedProfile = normalizeRpcRow<PublicClientProfile>(
                profileData as
                    | PublicClientProfile[]
                    | PublicClientProfile
                    | null,
            );

            if (!updatedProfile) {
                throw new Error("O perfil atualizado não foi retornado.");
            }

            const authUpdates: {
                email?: string;
                password?: string;
                data: {
                    full_name: string;
                    phone: string;
                };
            } = {
                data: {
                    full_name: fullName,
                    phone,
                },
            };

            if (email !== clientUserEmail.trim().toLowerCase()) {
                authUpdates.email = email;
            }

            if (newPassword) {
                authUpdates.password = newPassword;
            }

            const {data: authData, error: authError} =
                await supabase.auth.updateUser(authUpdates);

            if (authError) {
                throw authError;
            }

            setClientProfile(updatedProfile);
            setClientName(updatedProfile.full_name);
            setClientPhone(formatBrazilianPhone(updatedProfile.phone));
            setClientUserEmail(
                authData.user?.email ?? updatedProfile.email ?? email,
            );

            await loadClientAppointments(updatedProfile.id);

            setProfileEditPassword("");
            setProfileEditPasswordConfirm("");

            const emailChanged =
                email !== clientUserEmail.trim().toLowerCase();

            setProfileEditSuccess(
                emailChanged
                    ? "Perfil atualizado. Se o Supabase solicitar confirmação do novo e-mail, confirme pelo link recebido."
                    : "Perfil atualizado com sucesso.",
            );
        } catch (error) {
            console.error("Erro ao atualizar perfil da cliente:", error);

            const message =
                error instanceof Error
                    ? error.message
                    : "Não foi possível atualizar o perfil.";

            if (
                message.toLowerCase().includes("duplicate") ||
                message.toLowerCase().includes("already") ||
                message.toLowerCase().includes("unique")
            ) {
                setProfileEditError(
                    "Este telefone ou e-mail já está vinculado a outra conta.",
                );
            } else {
                setProfileEditError(
                    "Não foi possível atualizar o perfil. Confira os dados e tente novamente.",
                );
            }
        } finally {
            setIsSavingProfileEdit(false);
        }
    }

    return {
        closeClientProfileEditor, openClientProfileEditor, saveClientProfileChanges,
    };
}

export type ClientProfileEditor = ReturnType<typeof useClientProfileEditor>;
