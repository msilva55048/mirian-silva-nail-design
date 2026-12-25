import {supabase} from "../../../lib/supabase";
import {setMirianLastAccessMode} from "../../../shared/accessMode";
import {formatBrazilianPhone, MIRIAN_ADMIN_EMAIL} from "../../../shared/domain";
import {EXISTING_EMAIL_SIGNUP_MESSAGE, isExistingEmailSignupError} from "../../../shared/signupErrors";
import {type ClientFormsState} from "../state/useClientFormsState";
import {type ClientSessionState} from "../state/useClientSessionState";
import {type ClientData} from "./useClientData";

/** Entrar, criar conta e acesso administrativo. */
export function useClientAuth(site: ClientSessionState & ClientFormsState & ClientData) {
    const {
        adminLoginEmail, adminLoginPassword, authEmail, authFullName, authPassword, authPhone, clientAuthMode,
        loadAuthenticatedClient, setAdminLoginError, setAuthError, setAuthPassword, setAuthSuccess,
        setClientAuthMode, setIsSubmittingAdminLogin, setIsSubmittingAuth, setShowAuthPassword,
        setShowClientAccount, setShowClientAuth,
    } = site;

    function resetAuthMessages() {
        setAuthError("");
        setAuthSuccess("");
    }

    function openClientAuth(mode: "login" | "signup") {
        setClientAuthMode(mode);
        setShowAuthPassword(false);
        resetAuthMessages();
        setShowClientAuth(true);
    }

    async function submitAdminLogin(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setAdminLoginError("");
        setIsSubmittingAdminLogin(true);

        const normalizedEmail = adminLoginEmail.trim().toLowerCase();
        if (normalizedEmail !== MIRIAN_ADMIN_EMAIL) {
            setAdminLoginError("Esta conta não possui acesso ao painel administrativo.");
            setIsSubmittingAdminLogin(false);
            return;
        }

        const {data, error} = await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password: adminLoginPassword,
        });

        if (error || data.user?.email?.trim().toLowerCase() !== MIRIAN_ADMIN_EMAIL) {
            if (data.session) await supabase.auth.signOut({scope: "local"});
            setAdminLoginError("E-mail ou senha incorretos.");
            setIsSubmittingAdminLogin(false);
            return;
        }

        // Sem deixar a página de entrada no histórico: voltar do início do painel sai do site.
        window.location.replace("/admin");
    }

    async function submitClientAuth(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        resetAuthMessages();

        const email = authEmail.trim().toLowerCase();
        const password = authPassword;
        const phoneDigits = authPhone.replace(/\D/g, "");
        const fullName = authFullName.trim().replace(/\s+/g, " ");

        if (!email || !password) {
            setAuthError("Informe e-mail e senha.");
            return;
        }

        // Quem já tem senha antiga de 6 ou 7 caracteres continua entrando normalmente.
        const minimumLength = clientAuthMode === "signup" ? 8 : 6;
        if (password.length < minimumLength) {
            setAuthError(`A senha precisa ter pelo menos ${minimumLength} caracteres.`);
            return;
        }

        if (clientAuthMode === "signup") {
            if (fullName.length < 3) {
                setAuthError("Informe seu nome completo.");
                return;
            }

            if (phoneDigits.length < 10 || phoneDigits.length > 11) {
                setAuthError("Informe um telefone válido com DDD.");
                return;
            }
        }

        setIsSubmittingAuth(true);

        try {
            if (clientAuthMode === "signup") {
                const formattedPhone = formatBrazilianPhone(phoneDigits);

                // A Mirian já possui uma conta no Supabase Auth usada pelo painel ADM.
                // Em vez de tentar criar um segundo usuário com o mesmo e-mail,
                // autenticamos a conta existente e vinculamos também um perfil de cliente.
                if (email === MIRIAN_ADMIN_EMAIL) {
                    const {data: adminClientData, error: adminClientError} =
                        await supabase.auth.signInWithPassword({
                            email,
                            password,
                        });

                    if (adminClientError || !adminClientData.user) {
                        setAuthError(
                            "Para cadastrar a Mirian como cliente, informe a mesma senha usada no acesso ADM.",
                        );
                        return;
                    }

                    const {error: claimError} = await supabase.rpc("claim_client_profile", {
                        p_full_name: fullName,
                        p_phone: formattedPhone,
                        p_email: email,
                    });

                    if (claimError) {
                        console.error("Erro ao criar/vincular o perfil de cliente da Mirian:", claimError);
                        throw claimError;
                    }

                    setMirianLastAccessMode("client");
                    await loadAuthenticatedClient(adminClientData.user);
                    setShowClientAuth(false);
                    setShowClientAccount(false);
                    setShowAuthPassword(false);
                    setAuthPassword("");
                    return;
                }

                const {data, error} = await supabase.auth.signUp({
                    email,
                    password,
                    options: {
                        data: {
                            full_name: fullName,
                            phone: formattedPhone,
                        },
                    },
                });

                if (error) throw error;

                if (data.session?.user) {
                    await loadAuthenticatedClient(data.session.user);
                    setShowClientAuth(false);
                    setShowClientAccount(false);
                    setShowAuthPassword(false);
                    setAuthPassword("");
                } else {
                    setAuthSuccess("Conta criada. Confira seu e-mail para confirmar o cadastro e depois faça login.");
                    setAuthPassword("");
                }
            } else {
                const {data, error} = await supabase.auth.signInWithPassword({
                    email,
                    password,
                });

                if (error) throw error;

                if (data.user?.email?.trim().toLowerCase() === MIRIAN_ADMIN_EMAIL) {
                    setMirianLastAccessMode("client");
                }

                if (data.user) {
                    await loadAuthenticatedClient(data.user);
                }

                setShowClientAuth(false);
                setShowClientAccount(false);
                setShowAuthPassword(false);
                setAuthPassword("");
            }
        } catch (error) {
            console.error("Erro na autenticação da cliente:", error);
            setAuthError(
                clientAuthMode === "signup" && isExistingEmailSignupError(error)
                    ? EXISTING_EMAIL_SIGNUP_MESSAGE
                    : clientAuthMode === "signup"
                        ? "Não foi possível criar a conta. Verifique os dados ou tente outro e-mail."
                        : "E-mail ou senha inválidos.",
            );
        } finally {
            setIsSubmittingAuth(false);
        }
    }

    return {
        openClientAuth, resetAuthMessages, submitAdminLogin, submitClientAuth,
    };
}

export type ClientAuth = ReturnType<typeof useClientAuth>;
