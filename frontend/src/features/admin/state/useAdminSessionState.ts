import {useRef, useState} from "react";
import {type AdminPushState} from "../../../lib/adminPush";
import {type ScheduleTimeOverride} from "../../../shared/domain";
import {
    type AdminAppointment,
    type AdminReferral,
    type AdminScheduleBlock,
    type AdminServiceSetting,
    type ClientProfile,
} from "../types";

/** Sessão da Mirian, dados carregados e avisos do painel. */
export function useAdminSessionState() {
    const [isCheckingSession, setIsCheckingSession] = useState(true);
    const [adminNow, setAdminNow] = useState(() => new Date());
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [showAdminBackToTop, setShowAdminBackToTop] = useState(false);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loginError, setLoginError] = useState("");
    const [isLoggingIn, setIsLoggingIn] = useState(false);
    const [adminPushState, setAdminPushState] = useState<AdminPushState>("loading");
    const [isUpdatingAdminPush, setIsUpdatingAdminPush] = useState(false);
    const [adminPushMessage, setAdminPushMessage] = useState("");
    const [showAdminNotifications, setShowAdminNotifications] = useState(false);
    const authBootstrapRef = useRef({sessionRead: false, initialEventSeen: false});
    const adminNotificationsTriggerRef = useRef<HTMLButtonElement | null>(null);
    const adminNotificationsCloseRef = useRef<HTMLButtonElement | null>(null);
    const [appointments, setAppointments] = useState<AdminAppointment[]>([]);
    const [adminBlocks, setAdminBlocks] = useState<AdminScheduleBlock[]>([]);
    const [adminServices, setAdminServices] = useState<AdminServiceSetting[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [panelError, setPanelError] = useState("");
    const [panelSuccess, setPanelSuccess] = useState("");
    const [notificationClock, setNotificationClock] = useState(() => Date.now());
    const [adminReferrals, setAdminReferrals] = useState<AdminReferral[]>([]);
    const [adminReferralsError, setAdminReferralsError] = useState("");
    const [isLoadingAdminReferrals, setIsLoadingAdminReferrals] = useState(false);
    const hasLoadedAdminReferralsRef = useRef(false);

    const [adminView, setAdminView] = useState<
        "agenda" | "week" | "month" | "new" | "waiting" | "clients" | "finance" | "schedule" | "settings" | "blocks"
    >("agenda");

    const [adminClientProfiles, setAdminClientProfiles] = useState<ClientProfile[]>([]);

    const [adminTimeOverrides, setAdminTimeOverrides] = useState<ScheduleTimeOverride[]>([]);

    return {
        adminBlocks, adminClientProfiles, adminNotificationsCloseRef, adminNotificationsTriggerRef, adminNow,
        adminPushMessage, adminPushState, adminReferrals, adminReferralsError, adminServices,
        adminTimeOverrides, adminView, appointments, authBootstrapRef, email, hasLoadedAdminReferralsRef,
        isAuthenticated, isCheckingSession, isLoading, isLoadingAdminReferrals, isLoggingIn,
        isUpdatingAdminPush, loginError, notificationClock, panelError, panelSuccess, password, setAdminBlocks,
        setAdminClientProfiles, setAdminNow, setAdminPushMessage, setAdminPushState, setAdminReferrals,
        setAdminReferralsError, setAdminServices, setAdminTimeOverrides, setAdminView, setAppointments,
        setEmail, setIsAuthenticated, setIsCheckingSession, setIsLoading, setIsLoadingAdminReferrals,
        setIsLoggingIn, setIsUpdatingAdminPush, setLoginError, setNotificationClock, setPanelError,
        setPanelSuccess, setPassword, setShowAdminBackToTop, setShowAdminNotifications, showAdminBackToTop,
        showAdminNotifications,
    };
}

export type AdminSessionState = ReturnType<typeof useAdminSessionState>;
