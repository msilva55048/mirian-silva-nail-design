import {useRef, useState} from "react";
import {captureReferralCodeFromCurrentUrl} from "../referralCode";
import {
    type ActiveReferral,
    type PublicClientAppointment,
    type PublicClientProfile,
    type ReferralSummary,
} from "../types";

export type ClientAccountSection = "profile" | "appointments" | "referral" | "waitlist" | "notifications";

/** Conta da cliente: sessão, perfil, agendamentos e indicações. */
export function useClientSessionState() {
    const [pendingReferralCode, setPendingReferralCode] = useState<string | null>(
        captureReferralCodeFromCurrentUrl,
    );

    const pendingReferralCodeRef = useRef(pendingReferralCode);
    const clientAuthRequestIdRef = useRef(0);
    const clientAuthUserIdRef = useRef<string | null>(null);

    const [clientUserId, setClientUserId] = useState<string | null>(null);
    const [clientUserEmail, setClientUserEmail] = useState("");
    const [clientProfile, setClientProfile] = useState<PublicClientProfile | null>(null);
    const [clientAppointments, setClientAppointments] = useState<PublicClientAppointment[]>([]);

    const [referralSummary, setReferralSummary] = useState<ReferralSummary | null>(null);
    const [activeReferrals, setActiveReferrals] = useState<ActiveReferral[]>([]);
    const [isLoadingReferralSummary, setIsLoadingReferralSummary] = useState(false);
    const [, setIsCheckingClientSession] = useState(true);
    const [isLoadingClientAccount, setIsLoadingClientAccount] = useState(false);

    const [showClientAccount, setShowClientAccount] = useState(false);
    const [clientAccountSection, setClientAccountSection] = useState<ClientAccountSection>("profile");
    const [clientHomeActive, setClientHomeActive] = useState(true);

    const [, setFocusClientAppointments] = useState(false);

    return {
        activeReferrals, clientAccountSection, clientAppointments, clientAuthRequestIdRef, clientAuthUserIdRef,
        clientHomeActive, clientProfile, clientUserEmail, clientUserId, isLoadingClientAccount,
        isLoadingReferralSummary, pendingReferralCode, pendingReferralCodeRef, referralSummary,
        setActiveReferrals, setClientAccountSection, setClientAppointments, setClientHomeActive,
        setClientProfile, setClientUserEmail, setClientUserId, setFocusClientAppointments,
        setIsCheckingClientSession, setIsLoadingClientAccount, setIsLoadingReferralSummary,
        setPendingReferralCode, setReferralSummary, setShowClientAccount, showClientAccount,
    };
}

export type ClientSessionState = ReturnType<typeof useClientSessionState>;
