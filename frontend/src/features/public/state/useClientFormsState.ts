import {useState} from "react";

/** Formulários de acesso, cadastro, perfil e recuperação de senha. */
export function useClientFormsState() {
    const [showClientAuth, setShowClientAuth] = useState(false);

    const [showClientProfileEditor, setShowClientProfileEditor] = useState(false);
    const [profileEditName, setProfileEditName] = useState("");
    const [profileEditPhone, setProfileEditPhone] = useState("");
    const [profileEditEmail, setProfileEditEmail] = useState("");
    const [profileEditPassword, setProfileEditPassword] = useState("");
    const [profileEditPasswordConfirm, setProfileEditPasswordConfirm] = useState("");
    const [showProfileEditPassword, setShowProfileEditPassword] = useState(false);
    const [showAdminLogin, setShowAdminLogin] = useState(false);
    const [adminLoginEmail, setAdminLoginEmail] = useState("");
    const [adminLoginPassword, setAdminLoginPassword] = useState("");
    const [adminLoginError, setAdminLoginError] = useState("");
    const [isSubmittingAdminLogin, setIsSubmittingAdminLogin] = useState(false);
    const [profileEditError, setProfileEditError] = useState("");
    const [profileEditSuccess, setProfileEditSuccess] = useState("");
    const [isSavingProfileEdit, setIsSavingProfileEdit] = useState(false);

    const [clientAuthMode, setClientAuthMode] = useState<"login" | "signup">("login");
    const [authFullName, setAuthFullName] = useState("");
    const [authPhone, setAuthPhone] = useState("");
    const [authEmail, setAuthEmail] = useState("");
    const [authPassword, setAuthPassword] = useState("");
    const [showAuthPassword, setShowAuthPassword] = useState(false);
    const [authError, setAuthError] = useState("");
    const [authSuccess, setAuthSuccess] = useState("");
    const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

    const [showPasswordRecoveryRequest, setShowPasswordRecoveryRequest] = useState(false);
    const [recoveryEmail, setRecoveryEmail] = useState("");
    const [recoveryRequestError, setRecoveryRequestError] = useState("");
    const [recoveryRequestSuccess, setRecoveryRequestSuccess] = useState("");
    const [isSendingRecoveryEmail, setIsSendingRecoveryEmail] = useState(false);
    const [showPasswordRecoveryReset, setShowPasswordRecoveryReset] = useState(false);
    const [recoverySessionUserId, setRecoverySessionUserId] = useState<string | null>(null);
    const [recoveryNewPassword, setRecoveryNewPassword] = useState("");
    const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState("");
    const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
    const [recoveryResetError, setRecoveryResetError] = useState("");
    const [recoveryResetSuccess, setRecoveryResetSuccess] = useState("");
    const [isUpdatingRecoveryPassword, setIsUpdatingRecoveryPassword] = useState(false);

    return {
        adminLoginEmail, adminLoginError, adminLoginPassword, authEmail, authError, authFullName, authPassword,
        authPhone, authSuccess, clientAuthMode, isSavingProfileEdit, isSendingRecoveryEmail,
        isSubmittingAdminLogin, isSubmittingAuth, isUpdatingRecoveryPassword, profileEditEmail,
        profileEditError, profileEditName, profileEditPassword, profileEditPasswordConfirm, profileEditPhone,
        profileEditSuccess, recoveryConfirmPassword, recoveryEmail, recoveryNewPassword, recoveryRequestError,
        recoveryRequestSuccess, recoveryResetError, recoveryResetSuccess, recoverySessionUserId,
        setAdminLoginEmail, setAdminLoginError, setAdminLoginPassword, setAuthEmail, setAuthError,
        setAuthFullName, setAuthPassword, setAuthPhone, setAuthSuccess, setClientAuthMode,
        setIsSavingProfileEdit, setIsSendingRecoveryEmail, setIsSubmittingAdminLogin, setIsSubmittingAuth,
        setIsUpdatingRecoveryPassword, setProfileEditEmail, setProfileEditError, setProfileEditName,
        setProfileEditPassword, setProfileEditPasswordConfirm, setProfileEditPhone, setProfileEditSuccess,
        setRecoveryConfirmPassword, setRecoveryEmail, setRecoveryNewPassword, setRecoveryRequestError,
        setRecoveryRequestSuccess, setRecoveryResetError, setRecoveryResetSuccess, setRecoverySessionUserId,
        setShowAdminLogin, setShowAuthPassword, setShowClientAuth, setShowClientProfileEditor,
        setShowPasswordRecoveryRequest, setShowPasswordRecoveryReset, setShowProfileEditPassword,
        setShowRecoveryPassword, showAdminLogin, showAuthPassword, showClientAuth, showClientProfileEditor,
        showPasswordRecoveryRequest, showPasswordRecoveryReset, showProfileEditPassword, showRecoveryPassword,
    };
}

export type ClientFormsState = ReturnType<typeof useClientFormsState>;
