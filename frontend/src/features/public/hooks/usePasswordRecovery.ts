import {supabase} from "../../../lib/supabase";
import {type ClientFormsState} from "../state/useClientFormsState";

/** Recuperação de senha. */
export function usePasswordRecovery(site: ClientFormsState) {
    const {
        authEmail, isSendingRecoveryEmail, isUpdatingRecoveryPassword, recoveryConfirmPassword, recoveryEmail,
        recoveryNewPassword, recoverySessionUserId, setIsSendingRecoveryEmail, setIsUpdatingRecoveryPassword,
        setRecoveryConfirmPassword, setRecoveryEmail, setRecoveryNewPassword, setRecoveryRequestError,
        setRecoveryRequestSuccess, setRecoveryResetError, setRecoveryResetSuccess, setRecoverySessionUserId,
        setShowClientAuth, setShowPasswordRecoveryRequest, setShowPasswordRecoveryReset,
        setShowRecoveryPassword,
    } = site;

    function openPasswordRecoveryRequest() {
        setRecoveryEmail(authEmail.trim().toLowerCase());
        setRecoveryRequestError("");
        setRecoveryRequestSuccess("");
        setShowClientAuth(false);
        setShowPasswordRecoveryRequest(true);
    }

    function closePasswordRecoveryRequest() {
        if (isSendingRecoveryEmail) return;

        setShowPasswordRecoveryRequest(false);
        setRecoveryRequestError("");
        setRecoveryRequestSuccess("");
    }

    async function submitPasswordRecoveryRequest(
        event: React.FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();

        const email = recoveryEmail.trim().toLowerCase();

        setRecoveryRequestError("");
        setRecoveryRequestSuccess("");

        if (!email) {
            setRecoveryRequestError("Informe o e-mail usado no cadastro.");
            return;
        }

        setIsSendingRecoveryEmail(true);

        try {
            const redirectTo = `${window.location.origin}/?password-recovery=1`;

            const {error} = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo,
            });

            if (error) {
                console.error("Erro ao solicitar recuperação de senha:", error);
                throw error;
            }

            setRecoveryRequestSuccess(
                "Se existir uma conta com esse e-mail, você receberá um link para criar uma nova senha. Confira também a pasta de spam.",
            );
        } catch (error) {
            console.error("Erro na recuperação de senha:", error);
            setRecoveryRequestError(
                "Não foi possível enviar o e-mail de recuperação agora. Tente novamente em alguns minutos.",
            );
        } finally {
            setIsSendingRecoveryEmail(false);
        }
    }

    function closePasswordRecoveryReset() {
        if (isUpdatingRecoveryPassword) return;

        setShowPasswordRecoveryReset(false);
        setRecoverySessionUserId(null);
        setRecoveryNewPassword("");
        setRecoveryConfirmPassword("");
        setShowRecoveryPassword(false);
        setRecoveryResetError("");
        setRecoveryResetSuccess("");

        const cleanUrl = `${window.location.pathname}${window.location.search
            .replace(/[?&]password-recovery=1(&|$)/, "$1")
            .replace(/[?&]$/, "")}`;

        window.history.replaceState(
            {},
            document.title,
            cleanUrl || "/",
        );
    }

    async function ensurePasswordRecoverySession() {
        const {
            data: {session},
            error,
        } = await supabase.auth.getSession();

        if (error) {
            console.error("Erro ao verificar sessão de recuperação:", error);
            return null;
        }

        if (!session?.user) {
            return null;
        }

        if (
            recoverySessionUserId &&
            session.user.id !== recoverySessionUserId
        ) {
            console.error(
                "A sessão atual não corresponde ao usuário que abriu o link de recuperação.",
            );
            return null;
        }

        setRecoverySessionUserId(session.user.id);
        return session;
    }

    async function submitPasswordRecoveryReset(
        event: React.FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();

        setRecoveryResetError("");
        setRecoveryResetSuccess("");

        if (recoveryNewPassword.length < 8) {
            setRecoveryResetError(
                "A nova senha precisa ter pelo menos 8 caracteres.",
            );
            return;
        }

        if (recoveryNewPassword !== recoveryConfirmPassword) {
            setRecoveryResetError("As duas senhas precisam ser iguais.");
            return;
        }

        setIsUpdatingRecoveryPassword(true);

        try {
            const recoverySession = await ensurePasswordRecoverySession();

            if (!recoverySession?.user) {
                setRecoveryResetError(
                    "O link de recuperação não criou uma sessão válida. Solicite um novo link, abra o e-mail mais recente e faça a troca nesse mesmo navegador.",
                );
                return;
            }

            const {error} = await supabase.auth.updateUser({
                password: recoveryNewPassword,
            });

            if (error) {
                console.error("Erro ao atualizar senha:", error);
                throw error;
            }

            setRecoverySessionUserId(recoverySession.user.id);
            setRecoveryNewPassword("");
            setRecoveryConfirmPassword("");
            setRecoveryResetSuccess(
                "Senha alterada com sucesso. Sua conta já está pronta para usar.",
            );

            window.history.replaceState(
                {},
                document.title,
                window.location.pathname || "/",
            );
        } catch (error) {
            console.error("Erro ao salvar nova senha:", error);

            const originalMessage =
                error instanceof Error
                    ? error.message
                    : "Não foi possível alterar a senha.";

            const message = originalMessage.toLowerCase();

            if (
                message.includes("different from the old password") ||
                message.includes("same password") ||
                message.includes("new password should be different")
            ) {
                setRecoveryResetError(
                    "A nova senha precisa ser diferente da senha anterior.",
                );
            } else if (
                message.includes("session") ||
                message.includes("jwt") ||
                message.includes("token") ||
                message.includes("auth session missing")
            ) {
                setRecoveryResetError(
                    "A sessão de recuperação não está válida. Solicite um novo link e abra somente o e-mail mais recente.",
                );
            } else if (
                message.includes("password") &&
                message.includes("characters")
            ) {
                setRecoveryResetError(
                    "A senha não atende aos requisitos do Supabase. Escolha outra senha com pelo menos 8 caracteres.",
                );
            } else {
                setRecoveryResetError(
                    `Não foi possível alterar a senha: ${originalMessage}`,
                );
            }
        } finally {
            setIsUpdatingRecoveryPassword(false);
        }
    }

    return {
        closePasswordRecoveryRequest, closePasswordRecoveryReset, openPasswordRecoveryRequest,
        submitPasswordRecoveryRequest, submitPasswordRecoveryReset,
    };
}

export type PasswordRecovery = ReturnType<typeof usePasswordRecovery>;
