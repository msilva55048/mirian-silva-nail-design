import {useEffect} from "react";
import {getAdminPushState} from "../../../lib/adminPush";
import {supabase} from "../../../lib/supabase";
import {clearMirianLastAccessMode, setMirianLastAccessMode} from "../../../shared/accessMode";
import {MIRIAN_ADMIN_EMAIL, type ScheduleTimeOverride} from "../../../shared/domain";
import {fetchAllRows} from "../../../shared/fetchAllRows";
import {initialWeek} from "../adminHistory";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type ManualBookingState} from "../state/useManualBookingState";
import {
    type AdminAppointment,
    type AdminReferral,
    type AdminScheduleBlock,
    type AdminServiceSetting,
    type ClientProfile,
} from "../types";

/** Entrada da Mirian e carregamento do painel. */
export function useAdminSession(admin: AdminSessionState & ManualBookingState & AdminClientsState) {
    const {
        authBootstrapRef, email, hasLoadedAdminReferralsRef, isAuthenticated, nailRecordLoadVersionRef,
        password, setAdminBlocks, setAdminClientProfiles, setAdminNow, setAdminPushMessage, setAdminPushState,
        setAdminReferrals, setAdminReferralsError, setAdminServices, setAdminTimeOverrides, setAppointments,
        setIsAuthenticated, setIsCheckingSession, setIsLoading, setIsLoadingAdminReferrals, setIsLoadingHistory,
        setIsLoadingNailRecords, setIsLoggingIn, setLoginError, setManualServiceName, setNailRecords,
        setNotificationClock, setPanelError, setPassword, setShowAdminBackToTop,
    } = admin;

    useEffect(() => {
        if (!isAuthenticated) return;
        let active = true;
        const load = async () => {
            if (!hasLoadedAdminReferralsRef.current) setIsLoadingAdminReferrals(true);
            const {data, error} = await supabase.rpc("get_admin_referrals");
            if (!active) return;
            if (error) {
                if (!hasLoadedAdminReferralsRef.current) setAdminReferralsError("Não foi possível carregar as indicações agora.");
                console.warn("Visão administrativa de indicações indisponível:", error);
                setIsLoadingAdminReferrals(false);
                return;
            }
            setAdminReferralsError("");
            setAdminReferrals((data ?? []) as AdminReferral[]);
            hasLoadedAdminReferralsRef.current = true;
            setIsLoadingAdminReferrals(false);
        };
        void load();
        const timer = window.setInterval(() => {
            void load();
        }, 15000);
        return () => { active = false; window.clearInterval(timer); };
    }, [isAuthenticated, hasLoadedAdminReferralsRef, setAdminReferrals, setAdminReferralsError, setIsLoadingAdminReferrals]);

    useEffect(() => {
        const timer = window.setInterval(() => setNotificationClock(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, [setNotificationClock]);

    useEffect(() => {
        const clock = window.setInterval(() => {
            setAdminNow(new Date());
        }, 30000);

        return () => window.clearInterval(clock);
    }, [setAdminNow]);

    useEffect(() => {
        function updateBackToTopVisibility() {
            setShowAdminBackToTop(Math.max(window.scrollY, document.querySelector(".admin-page")?.scrollTop ?? 0) > 320);
        }

        updateBackToTopVisibility();

        // No painel quem rola é o conteúdo (.admin-page), por isso a escuta em captura.
        window.addEventListener("scroll", updateBackToTopVisibility, {
            passive: true,
            capture: true,
        });

        return () => {
            window.removeEventListener("scroll", updateBackToTopVisibility, {capture: true});
        };
    }, [setShowAdminBackToTop]);

    useEffect(() => {
        function sessionIsMirianAdmin(session: {user?: {email?: string | null}} | null) {
            return session?.user?.email?.trim().toLowerCase() === MIRIAN_ADMIN_EMAIL;
        }

        async function checkSession() {
            const {data: {session}} = await supabase.auth.getSession();
            authBootstrapRef.current.sessionRead = true;
            const isMirianAdminSession = sessionIsMirianAdmin(session);

            if (isMirianAdminSession) {
                setMirianLastAccessMode("admin");
            } else {
                clearNailRecordsForSelectionChange();
            }

            if (authBootstrapRef.current.initialEventSeen) {
                setIsAuthenticated(isMirianAdminSession);
                setIsCheckingSession(false);
            }
        }

        void checkSession();

        const {data: {subscription}} = supabase.auth.onAuthStateChange((event, session) => {
            if (event === "INITIAL_SESSION") authBootstrapRef.current.initialEventSeen = true;
            if (event === "TOKEN_REFRESHED") return;

            if (!authBootstrapRef.current.sessionRead && event === "SIGNED_OUT") return;
            if (event === "INITIAL_SESSION" && !authBootstrapRef.current.sessionRead) return;

            const isMirianAdminSession = sessionIsMirianAdmin(session);

            if (isMirianAdminSession) {
                setMirianLastAccessMode("admin");
            }

            setIsAuthenticated(isMirianAdminSession);
            setIsCheckingSession(false);
        });

        return () => subscription.unsubscribe();
    }, [authBootstrapRef, setIsAuthenticated, setIsCheckingSession]);

    useEffect(() => {
        if (!isAuthenticated) {
            setAppointments([]);
            setAdminClientProfiles([]);
            return;
        }

        let isPushStateCurrent = true;
        void getAdminPushState().then((state) => {
            if (!isPushStateCurrent) return;
            setAdminPushState(state);
            setAdminPushMessage(state === "configuration-error"
                ? "Configuração Web Push indisponível."
                : state === "blocked" ? "Permissão de notificações bloqueada no navegador."
                    : state === "unsupported" ? "Este navegador não oferece suporte a Web Push."
                        : "");
        }).catch((error: unknown) => {
            if (!isPushStateCurrent) return;
            setAdminPushState("error");
            setAdminPushMessage(error instanceof Error
                ? `${error.message} Toque no sino para tentar novamente.`
                : "Não foi possível confirmar o estado no backend. Toque no sino para tentar novamente.");
        });

        let hasLoadedAdminData = false;
        setIsLoadingHistory(true);
        let latestLoad = 0;
        let pendingReload: number | undefined;

        // "week": só a semana atual, para a agenda abrir logo. "rest": passado e futuro. "all": releituras.
        async function loadAdminData(part: "week" | "rest" | "all" = "all"): Promise<boolean> {
            const currentLoad = ++latestLoad;
            const week = initialWeek(new Date());
            type DateFilter<Query> = {gte: (column: string, value: string) => Query; lte: (column: string, value: string) => Query; or: (filters: string) => Query};
            const byPart = <Query extends DateFilter<Query>>(query: Query, column: "appointment_date" | "block_date") => {
                if (part === "all") return query;
                if (column === "appointment_date") return part === "week"
                    ? query.gte("appointment_date", week.first).lte("appointment_date", week.last)
                    : query.or(`appointment_date.lt.${week.first},appointment_date.gt.${week.last}`);
                return part === "week"
                    ? query.gte("block_date", week.first).lte("block_date", week.last)
                    : query.or(`block_date.lt.${week.first},block_date.gt.${week.last}`);
            };
            if (!hasLoadedAdminData) setIsLoading(true);
            setPanelError("");
            const [
                {data: appointmentData, error: appointmentError},
                {data: blockData, error: blockLoadError},
                {data: serviceData, error: serviceLoadError},
                {data: clientProfileData, error: clientProfileLoadError},
                {data: timeOverrideData, error: timeOverrideLoadError},
            ] = await Promise.all([
                (async () => {
                    const withAnticipation = await fetchAllRows((from, to) => byPart(supabase.from("appointments")
                        .select("id, client_id, client_name, client_phone, client_email, musical_taste, service_name, appointment_date, start_time, duration_minutes, price_cents, original_price_cents, referral_discount_percent, referral_reward_id, is_referred_first_appointment, is_paid, client_hidden, status, confirmation_sent_at, anticipated_from_date, anticipated_from_time, completion_recorded_without_time, created_at")
                        .order("appointment_date", {ascending: true}).order("start_time", {ascending: true}).order("id"), "appointment_date").range(from, to));
                    if (!withAnticipation.error || !["42703", "PGRST204"].includes(withAnticipation.error.code ?? "")) return withAnticipation;
                    return fetchAllRows((from, to) => byPart(supabase.from("appointments")
                        .select("id, client_id, client_name, client_phone, client_email, musical_taste, service_name, appointment_date, start_time, duration_minutes, price_cents, original_price_cents, referral_discount_percent, referral_reward_id, is_referred_first_appointment, is_paid, client_hidden, status, confirmation_sent_at, created_at")
                        .order("appointment_date", {ascending: true}).order("start_time", {ascending: true}).order("id"), "appointment_date").range(from, to));
                })(),
                fetchAllRows((from, to) => byPart(supabase.rpc("admin_list_schedule_blocks", {p_block_date: null}).order("block_date").order("start_time").order("id"), "block_date").range(from, to)),
                supabase.from("services")
                    .select("id, name, description, duration_minutes, price_cents, display_order, is_active")
                    .order("price_cents", {ascending: false})
                    .order("name", {ascending: true}),
                fetchAllRows((from, to) => supabase.from("client_profiles")
                    .select("id, full_name, phone, email, musical_taste, phone_digits, user_id, profile_photo_path, created_at, updated_at")
                    .order("full_name", {ascending: true}).order("id").range(from, to)),
                fetchAllRows((from, to) => supabase.from("schedule_time_overrides")
                    .select("id, override_date, start_time, is_available, created_at, updated_at")
                    .order("override_date", {ascending: true})
                    .order("start_time", {ascending: true}).order("id").range(from, to)),
            ]);

            // Uma leitura mais nova já está a caminho: ignora a resposta atrasada.
            if (currentLoad !== latestLoad) return false;

            if (timeOverrideLoadError) {
                console.warn("Exceções de horário ainda não disponíveis no ADM:", timeOverrideLoadError);
            }

            if (appointmentError || blockLoadError || serviceLoadError || clientProfileLoadError) {
                console.error("Erro ao carregar painel:", appointmentError || blockLoadError || serviceLoadError || clientProfileLoadError);
                setPanelError("Não foi possível carregar os dados do painel. Atualize a página.");
                setIsLoading(false);
                return false;
            }

            if (part === "rest") {
                // Passado e futuro cercam a semana já carregada: reordena como o servidor entregaria.
                const byDateAndTime = (first: string, second: string) => first < second ? -1 : first > second ? 1 : 0;
                setAppointments((current) => [...current, ...(appointmentData ?? []) as AdminAppointment[]]
                    .sort((a, b) => byDateAndTime(a.appointment_date + a.start_time + a.id, b.appointment_date + b.start_time + b.id)));
                setAdminBlocks((current) => [...current, ...(blockData ?? []) as AdminScheduleBlock[]]
                    .sort((a, b) => byDateAndTime(a.block_date + a.start_time + a.id, b.block_date + b.start_time + b.id)));
                setIsLoadingHistory(false);
                return true;
            }

            setAppointments((appointmentData ?? []) as AdminAppointment[]);
            setAdminBlocks((blockData ?? []) as AdminScheduleBlock[]);
            setAdminServices((serviceData ?? []) as AdminServiceSetting[]);
            setAdminClientProfiles((clientProfileData ?? []) as ClientProfile[]);
            setAdminTimeOverrides(
                ((timeOverrideData ?? []) as ScheduleTimeOverride[]).map((item) => ({
                    ...item,
                    start_time: String(item.start_time).slice(0, 5),
                })),
            );
            // Só na primeira carga: nas atualizações, mantém o serviço que a Mirian escolheu.
            if (!hasLoadedAdminData && serviceData?.length) setManualServiceName(serviceData[0].name);
            hasLoadedAdminData = true;
            setIsLoading(false);
            if (part === "all") setIsLoadingHistory(false);
            return true;
        }

        async function initializeAdminData() {
            // Uma releitura no meio do caminho já traz tudo, então o histórico não é pedido de novo.
            if (await loadAdminData("week")) await loadAdminData("rest");
        }

        void initializeAdminData();
        // Uma única ação pode mudar várias linhas; junta os avisos em uma leitura só.
        const reloadSoon = () => {
            window.clearTimeout(pendingReload);
            pendingReload = window.setTimeout(() => void loadAdminData(), 400);
        };
        const appointmentsChannel = supabase.channel("admin-appointments-updates")
            .on("postgres_changes", {event: "*", schema: "public", table: "appointments"}, reloadSoon)
            .subscribe();
        const clientProfilesChannel = supabase.channel("admin-client-profiles-updates")
            .on(
                "postgres_changes",
                {event: "*", schema: "public", table: "client_profiles"},
                reloadSoon,
            )
            .subscribe();

        const timeOverridesChannel = supabase.channel("admin-schedule-time-overrides-updates")
            .on(
                "postgres_changes",
                {event: "*", schema: "public", table: "schedule_time_overrides"},
                reloadSoon,
            )
            .subscribe();
        // Os canais acima avisam na hora; bloqueios de horário não têm aviso e chegam por esta releitura.
        const refresh = () => { if (document.visibilityState === "visible") void loadAdminData(); };
        const refreshTimer = window.setInterval(refresh, 120000);
        window.addEventListener("focus", refresh);

        return () => {
            isPushStateCurrent = false;
            void supabase.removeChannel(appointmentsChannel);
            void supabase.removeChannel(clientProfilesChannel);
            void supabase.removeChannel(timeOverridesChannel);
            latestLoad += 1;
            window.clearTimeout(pendingReload);
            window.clearInterval(refreshTimer);
            window.removeEventListener("focus", refresh);
        };
    }, [isAuthenticated, setAdminBlocks, setAdminClientProfiles, setAdminPushMessage, setAdminPushState, setAdminServices, setAdminTimeOverrides, setAppointments, setIsLoading, setIsLoadingHistory, setManualServiceName, setPanelError]);

    async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setLoginError("");
        setIsLoggingIn(true);

        const normalizedEmail = email.trim().toLowerCase();

        if (normalizedEmail !== MIRIAN_ADMIN_EMAIL) {
            setLoginError("Esta conta não possui acesso ao painel administrativo.");
            setIsLoggingIn(false);
            return;
        }

        const {data, error} = await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
        });

        if (error || data.user?.email?.trim().toLowerCase() !== MIRIAN_ADMIN_EMAIL) {
            if (data.session) {
                await supabase.auth.signOut({scope: "local"});
            }

            setLoginError("E-mail ou senha incorretos.");
            setIsLoggingIn(false);
            return;
        }

        setMirianLastAccessMode("admin");
        setPassword("");
        setIsAuthenticated(true);
        setIsLoggingIn(false);
    }

    async function handleLogout() {
        clearMirianLastAccessMode();
        await supabase.auth.signOut({scope: "local"});
        window.location.replace("/");
    }

    function scrollAdminToTop() {
        document.querySelector(".admin-page")?.scrollTo({top: 0, behavior: "smooth"});
        window.scrollTo({
            top: 0,
            behavior: "smooth",
        });
    }

    function clearNailRecordsForSelectionChange() {
        nailRecordLoadVersionRef.current += 1;
        setNailRecords([]);
        setIsLoadingNailRecords(false);
    }

    return {
        clearNailRecordsForSelectionChange, handleLogin, handleLogout, scrollAdminToTop,
    };
}

export type AdminSession = ReturnType<typeof useAdminSession>;
