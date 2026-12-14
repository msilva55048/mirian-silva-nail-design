import {isUnavailableBookingError, unavailableBookingMessage} from "./shared/bookingErrors";
import {getClientBookingStartContext, canServiceUseClientStart, getAgendaDurationMinutes} from "./shared/dynamicSchedule";
import {getPublicBaseStartMinutes, usesTuesday2027Schedule} from "./shared/publicSchedule";
import {isClientBookingDateBlocked} from "./features/public/bookingDateRules";
import {getAvailableClientStarts} from "./features/public/clientAvailability";
import {SelectedClientCard} from "./features/admin/SelectedClientCard";
import {useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent, type MouseEvent} from "react";
import {supabase} from "./lib/supabase";
import {filterAdminClients, type ClientAppointmentFilter} from "./features/admin/clientFilters";
import {isClientInactive} from "./features/admin/clientWithoutAppointment";
import {SharedWaitlist} from "./features/admin/SharedWaitlist";
import {ServicePicker} from "./features/shared/ServicePicker";
import ProfilePhoto from "./features/shared/ProfilePhoto";
import {PersonalBlockTimePicker} from "./features/admin/PersonalBlockTimePicker";
import {hasScheduleBlockConflict} from "./features/admin/scheduleBlockConflicts";
import {
    mergeAdminAgendaItems,
    type AdminAgendaEntry,
} from "./features/admin/adminAgendaBlocks";
import {buildWhatsAppMessage} from "./features/admin/whatsappMessage";
import {summarizeFinanceServices} from "./features/admin/financeServiceGroups";
import {findClientKeyForAppointment} from "./features/admin/clientNavigation";
import {normalizeBrazilianWhatsAppNumber} from "./shared/whatsapp";
import {formatClientAppointmentDate} from "./shared/clientDate";
import {formatClientUpcomingDate, getNextClientAppointment} from "./shared/clientNextAppointment";
import {
    disableAdminPush,
    enableAdminPush,
    getAdminPushState,
    type AdminPushState,
} from "./lib/adminPush";
import {disableClientPush, enableClientPush, getClientPushState, isClientPushRegistered, isIOSDevice, isStandaloneDisplay, type ClientPushState} from "./lib/clientPush";
import "./App.css";
import prototypeRedesignStyles from "./prototype-redesign.css?inline";

declare global {
    interface Navigator {
        standalone?: boolean;
    }
}

function useCloseOverlayOnBrowserBack(overlayKey: string | null, closeOverlay: () => void) {
    const closeOverlayRef = useRef(closeOverlay);
    const historyEntryIsActiveRef = useRef(false);
    const closedByBrowserBackRef = useRef(false);

    useEffect(() => {
        closeOverlayRef.current = closeOverlay;
    });

    useEffect(() => {
        if (!overlayKey || typeof window === "undefined") return;

        const modalHistoryId = `mirian-modal-${Date.now()}-${Math.random()}`;

        window.history.pushState(
            {
                ...(window.history.state ?? {}),
                mirianModalHistoryId: modalHistoryId,
            },
            document.title,
            window.location.href,
        );

        historyEntryIsActiveRef.current = true;
        closedByBrowserBackRef.current = false;

        const handleBrowserBack = () => {
            if (!historyEntryIsActiveRef.current) return;

            historyEntryIsActiveRef.current = false;
            closedByBrowserBackRef.current = true;
            closeOverlayRef.current();
        };

        window.addEventListener("popstate", handleBrowserBack);

        return () => {
            window.removeEventListener("popstate", handleBrowserBack);

            if (
                historyEntryIsActiveRef.current &&
                !closedByBrowserBackRef.current
            ) {
                historyEntryIsActiveRef.current = false;
                window.history.back();
            }

            closedByBrowserBackRef.current = false;
        };
    }, [overlayKey]);
}

const IS_PUBLIC_ROUTE =
    typeof window !== "undefined" &&
    !window.location.pathname.toLowerCase().startsWith("/admin");

const IS_BROWSER_SHORTCUT_MODE =
    typeof window !== "undefined" &&
    (
        window.matchMedia?.("(display-mode: standalone)").matches === true ||
        window.matchMedia?.("(display-mode: fullscreen)").matches === true ||
        window.navigator.standalone === true
    );

if (IS_PUBLIC_ROUTE && typeof document !== "undefined") {
    /*
     * Executa no carregamento do módulo, antes da primeira renderização do React.
     * Evita que Android Chrome e iOS Safari restaurem uma viewport/rolagem antiga
     * por alguns frames quando o site é aberto ou atualizado pelo atalho.
     */
    try {
        window.history.scrollRestoration = "manual";
    } catch {
        // Alguns WebViews podem não permitir alterar scrollRestoration.
    }

    const startupStyleId = "mirian-public-startup-stability";

    if (!document.getElementById(startupStyleId)) {
        const startupStyle = document.createElement("style");
        startupStyle.id = startupStyleId;
        startupStyle.textContent = `
            html.mirian-public-starting,
            html.mirian-public-starting body {
                overflow: hidden !important;
                overscroll-behavior: none;
            }

            html,
            body,
            #root {
                margin: 0;
                width: 100%;
                max-width: 100%;
                min-height: 100%;
                overflow-x: hidden;
            }

            @supports (overflow: clip) {
                html,
                body,
                #root {
                    overflow-x: clip;
                }
            }

            @media (max-width: 700px) {
                .home {
                    width: 100%;
                    max-width: 100%;
                    min-height: 100%;
                    overflow-x: hidden;
                }

                .home > .hero {
                    min-height: auto !important;
                    height: auto !important;
                    padding-bottom: 28px !important;
                    margin-bottom: 0 !important;
                    box-sizing: border-box;
                }

                .home > .hero,
                .home > .hero *,
                .home > .hero *::before,
                .home > .hero *::after {
                    animation: none !important;
                    animation-delay: 0s !important;
                }
            }

            @media (display-mode: standalone), (display-mode: fullscreen) {
                html,
                body,
                #root,
                .home {
                    min-height: 100%;
                }

                body {
                    padding-top: env(safe-area-inset-top, 0px);
                    padding-right: env(safe-area-inset-right, 0px);
                    padding-bottom: env(safe-area-inset-bottom, 0px);
                    padding-left: env(safe-area-inset-left, 0px);
                    box-sizing: border-box;
                }
            }
        `;
        document.head.appendChild(startupStyle);
    }

    document.documentElement.classList.add("mirian-public-starting");

    const finishPublicStartup = () => {
        window.scrollTo({top: 0, left: 0, behavior: "auto"});

        window.requestAnimationFrame(() => {
            window.scrollTo({top: 0, left: 0, behavior: "auto"});

            window.requestAnimationFrame(() => {
                window.scrollTo({top: 0, left: 0, behavior: "auto"});
                document.documentElement.classList.remove("mirian-public-starting");
            });
        });
    };

    /*
     * pageshow cobre inclusive restauração de página do Safari/iOS e Chrome.
     * O primeiro requestAnimationFrame cobre carregamento normal e refresh.
     */
    window.addEventListener("pageshow", finishPublicStartup, {once: true});
    window.requestAnimationFrame(finishPublicStartup);

    if (IS_BROWSER_SHORTCUT_MODE) {
        /*
         * Em modo atalho/standalone, reforça somente durante a inicialização.
         * Não mexemos na rolagem depois que a pessoa começa a usar o site.
         */
        window.setTimeout(() => {
            if (document.documentElement.classList.contains("mirian-public-starting")) {
                finishPublicStartup();
            }
        }, 120);
    }
}

type Service = {
    name: string;
    description: string;
    duration: string;
    durationMinutes: number;
    price: string;
    priceCents: number;
};

type Appointment = {
    id: string;
    clientName: string;
    clientPhone: string;
    clientEmail: string;
    serviceName: string;
    date: string;
    startTime: string;
    durationMinutes: number;
    status: "pending" | "confirmed" | "completed" | "cancelled" | "no-show";
};

type ScheduleBlock = {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    reason?: string;
};

type TimeInterval = {
    start: number;
    end: number;
};

type ScheduleTimeOverride = {
    id: string;
    override_date: string;
    start_time: string;
    is_available: boolean;
    created_at?: string;
    updated_at?: string;
};

const fallbackServices: Service[] = [
    {
        name: "Esmaltação em Gel Decorada",
        description:
            "Esmaltação em gel com decoração personalizada e acabamento exclusivo.",
        duration: "2h",
        durationMinutes: 120,
        price: "R$ 70,00",
        priceCents: 7000,
    },
    {
        name: "Esmaltação em Gel Básica",
        description:
            "Acabamento elegante, duradouro e com brilho intenso para suas unhas.",
        duration: "1h30",
        durationMinutes: 90,
        price: "R$ 60,00",
        priceCents: 6000,
    },
    {
        name: "Reparo de Unha (Unitário)",
        description:
            "Reparo rápido e cuidadoso para recuperar uma unha danificada.",
        duration: "20 min",
        durationMinutes: 20,
        price: "R$ 10,00",
        priceCents: 1000,
    },
];

function formatDateForInput(date: Date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatEstablishmentDate(date: Date) {
    const parts = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit", month: "2-digit", year: "numeric",
    }).formatToParts(date);
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
}

function parseLocalDate(date: string) {
    return new Date(`${date}T12:00:00`);
}

function addDays(date: Date, amount: number) {
    const result = new Date(date);
    result.setDate(result.getDate() + amount);
    return result;
}

function startOfCalendarWeek(date: Date) {
    const result = new Date(date);
    const day = result.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    result.setDate(result.getDate() + diffToMonday);
    return result;
}

function getWeekDates(referenceDate: string) {
    const start = startOfCalendarWeek(parseLocalDate(referenceDate));
    return Array.from({length: 7}, (_, index) => formatDateForInput(addDays(start, index)));
}

function timeToMinutes(time: string) {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
}

function minutesToTime(totalMinutes: number) {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function mergeIntervals(intervals: TimeInterval[]) {
    const sorted = [...intervals].sort((a, b) => a.start - b.start);

    return sorted.reduce<TimeInterval[]>((merged, current) => {
        const previous = merged[merged.length - 1];

        if (!previous || current.start > previous.end) {
            merged.push({...current});
            return merged;
        }

        previous.end = Math.max(previous.end, current.end);
        return merged;
    }, []);
}

function intervalsOverlap(
    firstStart: number,
    firstEnd: number,
    secondStart: number,
    secondEnd: number,
) {
    return firstStart < secondEnd && firstEnd > secondStart;
}

const OCTOBER_2026_SCHEDULE_CHANGE_DATE = "2026-10-14";

const ADMIN_WEEKDAY_START_MINUTES_FROM_OCTOBER_14_2026 = [
    ...Array.from({length: 13}, (_, index) => 7 * 60 + index * 30),
    ...Array.from({length: 5}, (_, index) => 17 * 60 + index * 30),
]; // 07:00-13:00 e 17:00-19:00, de 30 em 30 minutos.

const ADMIN_WEEKEND_START_MINUTES_FROM_OCTOBER_14_2026 = Array.from(
    {length: 13},
    (_, index) => 7 * 60 + index * 30,
); // 07:00-13:00, de 30 em 30 minutos.

const ADMIN_WEEKDAY_START_MINUTES = Array.from(
    {length: 29},
    (_, index) => 7 * 60 + index * 30,
); // 07:00 até 21:00 direto, de 30 em 30 minutos.

const ADMIN_WEEKEND_START_MINUTES = Array.from(
    {length: 17},
    (_, index) => 7 * 60 + index * 30,
); // ADM sábado e domingo até 13/10/2026: 07:00 até 15:00, de 30 em 30 minutos.

function isWeekendDate(date: string) {
    const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
    return dayOfWeek === 0 || dayOfWeek === 6;
}

function getMonthCellsForDate(value: string) {
    const reference = value ? new Date(`${value}T12:00:00`) : new Date();
    const first = new Date(reference.getFullYear(), reference.getMonth(), 1);
    const days = new Date(reference.getFullYear(), reference.getMonth() + 1, 0).getDate();
    // Calendário no padrão domingo a sábado.
    const leading = first.getDay();
    return [
        ...Array.from({length: leading}, () => ""),
        ...Array.from({length: days}, (_, index) =>
            formatDateForInput(new Date(reference.getFullYear(), reference.getMonth(), index + 1)),
        ),
    ];
}

function getFixedClientStartMinutes(date: string) {
    return getPublicBaseStartMinutes(date);
}

function getFixedAdminManualStartMinutes(date: string) {
    if (!date) return [] as number[];

    if (date >= OCTOBER_2026_SCHEDULE_CHANGE_DATE) {
        return isWeekendDate(date)
            ? [...ADMIN_WEEKEND_START_MINUTES_FROM_OCTOBER_14_2026]
            : [...ADMIN_WEEKDAY_START_MINUTES_FROM_OCTOBER_14_2026];
    }

    // Grade exclusiva do painel ADM para criar/editar agendamentos.
    return isWeekendDate(date)
        ? [...ADMIN_WEEKEND_START_MINUTES]
        : [...ADMIN_WEEKDAY_START_MINUTES];
}

function getConfiguredClientStartMinutes(
    date: string,
    overrides: ScheduleTimeOverride[] = [],
) {
    if (!date || isClientBookingDateBlocked(date)) return [] as number[];

    const baseStarts = getFixedClientStartMinutes(date);
    const dateOverrides = overrides.filter(
        (item) => item.override_date === date,
    );

    const removedStarts = new Set(
        dateOverrides
            .filter((item) => !item.is_available)
            .map((item) => timeToMinutes(String(item.start_time).slice(0, 5))),
    );

    const addedStarts = dateOverrides
        .filter((item) => item.is_available)
        .map((item) => timeToMinutes(String(item.start_time).slice(0, 5)));

    // Os horários-base e qualquer horário adicionado pelo painel são âncoras fixas.
    // Um horário removido pelo painel não pode reaparecer como horário disponível.
    return [...new Set([...baseStarts, ...addedStarts])]
        .filter((start) => start !== 15 * 60 && !removedStarts.has(start))
        .sort((a, b) => a - b);
}

// A configuração do painel é a fonte única dos inícios administrativos.
// Diferente do fluxo público, o Admin não aplica o bloqueio de domingo.
function getConfiguredAdminStartMinutes(
    date: string,
    overrides: ScheduleTimeOverride[] = [],
) {
    if (!date) return [] as number[];
    const baseStarts = [...getFixedAdminManualStartMinutes(date), ...(usesTuesday2027Schedule(date) ? getPublicBaseStartMinutes(date) : [])];
    const dateOverrides = overrides.filter((item) => item.override_date === date);
    const removed = new Set(dateOverrides.filter((item) => !item.is_available).map((item) => timeToMinutes(String(item.start_time).slice(0, 5))));
    const added = dateOverrides.filter((item) => item.is_available).map((item) => timeToMinutes(String(item.start_time).slice(0, 5)));
    return [...new Set([...baseStarts, ...added])].filter((start) => !removed.has(start)).sort((a, b) => a - b);
}

function getConfiguredClientBlockEndMinutes(start: number, configuredStarts: number[]) {
    // O último horário preserva o fallback de 30 minutos, sem criar fechamento.
    return configuredStarts.find((candidate) => candidate > start) ?? start + 30;
}

function normalizeBrazilianPhoneDigits(value: string) {
    let digits = value.replace(/\D/g, "");

    // Se vier com código do país (+55), remove antes de formatar.
    // Ex.: 5548999999999 -> 48999999999.
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
        digits = digits.slice(2);
    }

    return digits.slice(0, 11);
}

function formatBrazilianPhone(value: string) {
    const digits = normalizeBrazilianPhoneDigits(value);

    if (digits.length <= 2) {
        return digits.length ? `(${digits}` : "";
    }

    if (digits.length <= 6) {
        return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    }

    if (digits.length <= 10) {
        return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }

    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function formatCurrency(priceCents: number) {
    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
    }).format(priceCents / 100);
}

function formatDuration(minutes: number) {
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return remainingMinutes ? `${hours}h${String(remainingMinutes).padStart(2, "0")}` : `${hours}h`;
}

const MIRIAN_SITE_URL = "https://agendamentosmiriansilva.com.br/";
const REFERRAL_QUERY_PARAMETER = "indicacao";
const REFERRAL_STORAGE_KEY = "mirian-pending-referral-code";

function normalizeReferralCode(value: string | null | undefined) {
    const normalized = (value ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");

    return normalized.length >= 6 && normalized.length <= 32
        ? normalized
        : "";
}

function captureReferralCodeFromCurrentUrl() {
    if (typeof window === "undefined") return null;

    try {
        const url = new URL(window.location.href);
        const codeFromUrl = normalizeReferralCode(
            url.searchParams.get(REFERRAL_QUERY_PARAMETER),
        );

        if (codeFromUrl) {
            window.localStorage.setItem(REFERRAL_STORAGE_KEY, codeFromUrl);
            url.searchParams.delete(REFERRAL_QUERY_PARAMETER);
            window.history.replaceState(
                {},
                document.title,
                `${url.pathname}${url.search}${url.hash}`,
            );
            return codeFromUrl;
        }

        return normalizeReferralCode(
            window.localStorage.getItem(REFERRAL_STORAGE_KEY),
        ) || null;
    } catch (error) {
        console.warn("Não foi possível guardar o código de indicação:", error);
        return null;
    }
}

type PublicClientProfile = {
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    phone_digits: string;
    user_id: string;
    profile_photo_path?: string | null;
};

type PublicClientAppointment = {
    id: string;
    client_id: string | null;
    service_name: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    price_cents: number | null;
    status: "pending" | "confirmed" | "completed" | "cancelled" | "no-show";
    created_at: string;
    confirmation_sent_at?: string | null;
};

type ReferralSummary = {
    referral_code: string;
    pending_referrals: number;
    successful_referrals: number;
    reward_status: "none" | "available" | "reserved";
    discount_percent: number;
    discounted_appointment_id: string | null;
    original_price_cents: number | null;
    discounted_price_cents: number | null;
};

type ActiveReferral = {
    referral_id: string;
    referred_name: string;
    referral_status: "CADASTRADA" | "AGENDADA" | "REALIZADA";
    reward_id: string | null;
    reward_status: "available" | "reserved" | null;
    discount_percent: number | null;
};

type AdminReferral = ActiveReferral & {
    referrer_id: string;
    referrer_name: string;
};

type ClientNotification = {
    id: string;
    type: string;
    title: string;
    message: string;
    data: Record<string, unknown>;
    entity_type: string | null;
    entity_id: string | null;
    created_at: string;
    read_at: string | null;
};

type SharedWaitlistRequest = {
    id: string;
    client_id: string;
    service_id: number;
    service_name_snapshot: string;
    selected_date: string;
    week_start: string;
    week_end: string;
    source: "client" | "admin";
    status: "active" | "fulfilled" | "cancelled" | "expired";
    created_at: string;
};

type ClientWaitlistOpportunity = {
    id: string;
    service_id?: number;
    service_name: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    status?: string;
    expires_at?: string;
    available: boolean;
};

const clientAccountStyles = `
.client-navbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}
.client-auth-button,
.client-account-button {
    border: 1px solid rgba(255,255,255,.55);
    border-radius: 999px;
    padding: 10px 15px;
    background: rgba(255,255,255,.12);
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
    backdrop-filter: blur(8px);
}
.client-account-button {
    background: #fff;
    color: #6d3445;
}
.client-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    padding: 18px;
    background: rgba(31,19,23,.58);
    backdrop-filter: blur(7px);
}
.client-modal {
    position: relative;
    width: min(100%, 520px);
    max-height: calc(100vh - 36px);
    overflow: auto;
    box-sizing: border-box;
    border-radius: 24px;
    padding: 28px;
    background: #fff;
    color: #35272c;
    box-shadow: 0 24px 80px rgba(33,17,22,.28);
}
.client-modal--account {
    width: min(100%, 760px);
}
.client-modal__close {
    position: absolute;
    top: 14px;
    right: 14px;
    width: 38px;
    height: 38px;
    border: 0;
    border-radius: 50%;
    background: #f3e7ea;
    color: #6d3445;
    font-size: 1.35rem;
    cursor: pointer;
}
.client-modal__eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #a05b70;
    font-size: .75rem;
    font-weight: 900;
    letter-spacing: .12em;
    text-transform: uppercase;
}
.client-modal h2 {
    margin: 0;
    color: #392a2f;
}
.client-modal > p {
    margin: 8px 0 22px;
    color: #80666e;
    line-height: 1.5;
}
.client-auth-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    margin-bottom: 20px;
    padding: 5px;
    border-radius: 14px;
    background: #f3e7ea;
}
.client-auth-tabs button {
    border: 0;
    border-radius: 10px;
    padding: 11px;
    background: transparent;
    color: #755961;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}
.client-auth-tabs button.is-active {
    background: #fff;
    color: #6d3445;
    box-shadow: 0 5px 16px rgba(83,48,58,.1);
}
.client-auth-form {
    display: grid;
    gap: 14px;
}
.client-auth-form label {
    display: grid;
    gap: 7px;
    color: #5f454d;
    font-size: .85rem;
    font-weight: 800;
}
.client-auth-form input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.client-password-field {
    position: relative;
}
.client-password-field input {
    padding-right: 88px;
}

.client-week-picker {
    display: grid;
    gap: 14px;
    margin-top: 14px;
}
.client-week-picker__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}
.client-week-picker__month {
    display: flex;
    align-items: center;
    gap: 10px;
    color: #4d363e;
    font-weight: 900;
    text-transform: capitalize;
}
.client-week-picker__calendar-button,
.client-week-picker__nav {
    border: 1px solid #dbc5cc;
    border-radius: 11px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-week-picker__calendar-button {
    padding: 9px 12px;
}
.client-week-picker__nav {
    width: 40px;
    height: 40px;
    padding: 0;
    font-size: 1.15rem;
}
.client-week-picker__navs {
    display: flex;
    gap: 7px;
}
.client-week-days {
    display: grid;
    gap: 6px;
    width: 100%;
    padding: 2px 1px 5px;
    overflow: visible;
}
.client-week-days__row {
    display: grid;
    gap: 6px;
    width: 100%;
}
.client-week-days__row--four {
    grid-template-columns: repeat(4, minmax(0, 1fr));
}
.client-week-days__row--three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}
.client-week-day {
    width: 100%;
    min-width: 0;
    border: 1px solid #e0d0d5;
    border-radius: 12px;
    padding: 8px 5px;
    background: #fff;
    color: #5d464d;
    text-align: center;
    font: inherit;
    cursor: pointer;
}
.client-week-day strong,
.client-week-day span {
    display: block;
}
.client-week-day span {
    font-size: .66rem;
    font-weight: 850;
    text-transform: capitalize;
    color: #8a7078;
}
.client-week-day strong {
    margin-top: 3px;
    font-size: .88rem;
}
.client-week-day.is-selected {
    border-color: #9a5368;
    background: #f7e9ed;
    color: #6d3445;
    box-shadow: 0 0 0 2px rgba(154,83,104,.12);
}
.client-week-day.is-selected span {
    color: #9a5368;
}
.client-week-day.is-past {
    opacity: .42;
    cursor: not-allowed;
}
.client-week-times {
    display: grid;
    gap: 8px;
}
.client-week-times__title {
    margin: 0;
    color: #4d363e;
    font-size: .84rem;
    font-weight: 900;
}
.client-week-times .booking-times {
    gap: 6px;
    grid-template-columns: repeat(auto-fit, minmax(62px, 1fr));
}
.client-week-times .booking-time {
    min-height: 36px;
    padding: 9px 8px;
    border-radius: 10px;
    font-size: .82rem;
}
.client-month-calendar {
    border: 1px solid #eadde1;
    border-radius: 18px;
    padding: 14px;
    background: #fff;
}
.client-month-calendar__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
}
.client-month-calendar__header strong {
    color: #4d363e;
    text-transform: capitalize;
}
.client-month-calendar__grid,
.client-month-calendar__weekdays {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 5px;
}
.client-month-calendar__weekdays span {
    padding: 4px 0;
    color: #9a7a84;
    font-size: .68rem;
    font-weight: 900;
    text-align: center;
    text-transform: uppercase;
}
.client-month-calendar__day {
    aspect-ratio: 1;
    border: 0;
    border-radius: 10px;
    background: #faf5f7;
    color: #5d464d;
    font: inherit;
    font-size: .78rem;
    cursor: pointer;
}
.client-month-calendar__day.is-selected {
    background: #8f3f58;
    color: #fff;
    font-weight: 900;
}
.client-month-calendar__day.is-past {
    opacity: .3;
    cursor: not-allowed;
}
.client-week-day.is-blocked,
.client-month-calendar__day.is-blocked {
    position: relative;
    background: #fff1f2;
    color: #79565e;
    cursor: not-allowed;
    opacity: 1;
}
.client-week-day.is-blocked::after,
.client-month-calendar__day.is-blocked::after {
    content: "X";
    position: absolute;
    top: 2px;
    right: 4px;
    color: #dc2626;
    font-size: 12px;
    font-weight: 900;
    line-height: 1;
}
.client-month-calendar__day.is-empty {
    visibility: hidden;
}
@media (max-width: 700px) {
    .client-week-picker__top {
        align-items: flex-start;
        flex-wrap: wrap;
    }
    .client-week-days {
        width: 100%;
        overflow: visible;
    }
    .client-week-day {
        width: 100%;
        min-width: 0;
    }
}

.client-password-toggle {
    position: absolute;
    top: 50%;
    right: 10px;
    transform: translateY(-50%);
    border: 0;
    border-radius: 9px;
    padding: 7px 9px;
    background: #f4e8eb;
    color: #6d3445;
    font: inherit;
    font-size: .76rem;
    font-weight: 900;
    cursor: pointer;
}
.client-auth-submit,
.client-account__primary,
.client-account__logout {
    border: 0;
    border-radius: 12px;
    padding: 13px 16px;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-auth-submit,
.client-account__primary {
    background: var(--color-primary-action);
    color: #fff;
}
.client-auth-submit:disabled {
    opacity: .6;
    cursor: wait;
}
.client-auth-message {
    margin: 0;
    border-radius: 12px;
    padding: 11px 12px;
    font-size: .86rem;
}
.client-auth-message.is-error {
    background: #fff0f1;
    color: #a02f3d;
}
.client-auth-message.is-success {
    background: #edf8f1;
    color: #287044;
}

.client-forgot-password {
    justify-self: end;
    margin-top: -4px;
    border: 0;
    padding: 2px 0;
    background: transparent;
    color: #8b485d;
    font: inherit;
    font-size: .82rem;
    font-weight: 850;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
}

.client-recovery-actions {
    display: grid;
    gap: 9px;
}

.client-recovery-secondary {
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 15px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}

.client-recovery-secondary:disabled {
    opacity: .55;
    cursor: wait;
}

.client-recovery-success-actions {
    display: grid;
    gap: 9px;
    margin-top: 4px;
}
.client-account__profile {
    display: grid;
    grid-template-columns: repeat(3, minmax(0,1fr));
    gap: 10px;
    margin: 20px 0;
}
.admin-booking-card__client-heading{display:flex;align-items:center;gap:8px}
.client-account__profile div {
    padding: 13px;
    border-radius: 14px;
    background: #faf5f7;
}
.client-account__profile span,
.client-account__profile strong {
    display: block;
}
.client-account__profile span {
    margin-bottom: 5px;
    color: #8a7078;
    font-size: .72rem;
    font-weight: 850;
    text-transform: uppercase;
}
.client-account__profile strong {
    overflow-wrap: anywhere;
    color: #4d363e;
    font-size: .9rem;
}
.client-account__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 24px;
}
.client-account__logout {
    background: var(--color-primary-action);
    color: #fff;
}
.client-account__referral-button {
    flex: 1 1 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    width: 100%;
    border: 1px solid var(--color-primary-action);
    border-radius: 13px;
    padding: 13px 15px;
    background: var(--color-primary-action);
    color: #fff;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
    box-shadow: 0 7px 18px rgba(83, 48, 58, .05);
}
.client-account__referral-button:hover {
    border-color: #b9798e;
    background: linear-gradient(135deg, #fffafb, #f3dce4);
}
.client-account__referral-button:disabled {
    opacity: .6;
    cursor: wait;
}
.client-waitlist-submit-button,
.client-waitlist-submit-button:hover,
.client-waitlist-submit-button:focus-visible,
.client-waitlist-submit-button:disabled {
    background: var(--color-primary-action);
    background-color: var(--color-primary-action);
    color: #fff;
    opacity: 1;
    filter: none;
}
.client-waitlist-submit-button:disabled {
    cursor: not-allowed;
}
.client-account__referral-summary {
    display: grid;
    gap: 9px;
    margin: 18px 0 22px;
    border: 1px solid #ead9de;
    border-radius: 16px;
    padding: 15px;
    background: linear-gradient(145deg, #fffafb, #fbf1f4);
}
.client-account__referral-summary strong {
    color: #633b49;
    font-size: .94rem;
}
.client-account__referral-summary p {
    margin: 0;
    color: #80666e;
    font-size: .82rem;
    line-height: 1.45;
}
.client-account__referral-summary.is-ready {
    border-color: #d6b0bd;
    background: linear-gradient(145deg, #fff7fa, #f8e6ec);
}
.client-account__referral-summary.is-reserved {
    border-color: #d9c5a5;
    background: linear-gradient(145deg, #fffaf0, #f8efe0);
}
.client-referral-invite {
    border-radius: 12px;
    padding: 11px 12px;
    background: #f8e7ec;
    color: #fff;
    font-size: .84rem;
    line-height: 1.45;
}
.client-account__appointment-discount {
    margin-top: 7px !important;
    color: #287044 !important;
    font-weight: 850;
}
.booking-modal__discount {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
}
.booking-modal__discount span {
    color: #287044;
    font-weight: 850;
}
.booking-modal__discount strong {
    color: #287044;
}
.booking-modal__discount s {
    margin-right: 7px;
    color: #9a7d86;
    font-weight: 500;
}
.client-account__edit-profile {
    flex: 1 1 100%;
    display: grid;
    grid-template-columns: 42px minmax(0, 1fr) 28px;
    align-items: center;
    gap: 11px;
    width: 100%;
    border: 1px solid #ead9de;
    border-radius: 16px;
    padding: 12px 14px;
    background: var(--color-primary-action);
    color: #fff;
    text-align: left;
    font: inherit;
    cursor: pointer;
    box-shadow: 0 7px 18px rgba(83, 48, 58, .05);
}
.client-account__edit-profile-icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 13px;
    background: rgba(255,255,255,.18);
    color: #fff;
    font-size: 1.1rem;
    font-weight: 900;
}
.client-account__edit-profile > span:nth-child(2) {
    min-width: 0;
    display: grid;
    gap: 2px;
}
.client-account__edit-profile strong {
    color: #fff;
    font-size: .91rem;
}
.client-account__edit-profile small {
    color: rgba(255,255,255,.82);
    font-size: .71rem;
}
.client-account__edit-profile-arrow {
    color: #fff;
    font-size: 1.35rem;
    font-weight: 900;
}
.client-profile-editor {
    width: min(540px, calc(100% - 28px));
}
.client-profile-editor__form {
    display: grid;
    gap: 14px;
}
.client-profile-editor__form label {
    display: grid;
    gap: 7px;
    color: #5f454d;
    font-size: .85rem;
    font-weight: 800;
}
.client-profile-editor__form input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.client-profile-editor__form input:focus {
    outline: none;
    border-color: #a86175;
    box-shadow: 0 0 0 3px rgba(168, 97, 117, .1);
}
.client-profile-editor__hint {
    color: #9a7d86;
    font-weight: 500;
    font-size: .72rem;
}
.client-profile-editor__actions {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 9px;
    margin-top: 4px;
}
.client-profile-editor__save,
.client-profile-editor__cancel {
    border: 0;
    border-radius: 13px;
    padding: 13px 15px;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-profile-editor__save {
    background: linear-gradient(135deg, #8d4960, #6e3447);
    color: #fff;
}
.client-profile-editor__cancel {
    background: #eee4e7;
    color: #6d4853;
}
.client-profile-editor__save:disabled,
.client-profile-editor__cancel:disabled {
    opacity: .6;
    cursor: wait;
}
.client-account__section {
    margin-top: 22px;
}
.client-account__section h3 {
    margin: 0 0 12px;
    color: #4a343b;
}
.client-account__appointments {
    display: grid;
    gap: 10px;
}
.client-account__appointment {
    display: grid;
    grid-template-columns: minmax(0,1fr) auto;
    gap: 14px;
    align-items: center;
    width: 100%;
    box-sizing: border-box;
    padding: 14px;
    border: 1px solid #eadde1;
    border-radius: 14px;
    background: #fff;
    color: inherit;
    text-align: left;
    font: inherit;
}
.client-account__appointment.is-editable {
    cursor: pointer;
    transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease;
}
.client-account__appointment.is-editable:hover {
    transform: translateY(-1px);
    border-color: #c995a5;
    box-shadow: 0 8px 22px rgba(83,48,58,.08);
}
.client-account__appointment-hint {
    margin-top: 7px !important;
    color: #9a5368 !important;
    font-weight: 800;
}
.client-account__appointment strong,
.client-account__appointment span {
    display: block;
}
.client-account__appointment span {
    margin-top: 4px;
    color: #80666e;
    font-size: .82rem;
}
.client-account__status {
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    border-radius: 999px;
    padding: 7px 10px;
    background: #f3e7ea;
    color: #6d3445;
    font-size: .72rem;
    font-weight: 900;
    white-space: nowrap;
}
.client-edit-actions {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px;
    margin-top: 16px;
}
.client-edit-cancel {
    width: 100%;
    border: 1px solid #e0b8c2;
    border-radius: 13px;
    padding: 13px 16px;
    background: #fff1f3;
    color: #a23f4d;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-edit-cancel:disabled {
    opacity: .6;
    cursor: wait;
}
.client-edit-current {
    margin: 14px 0 4px;
    padding: 13px 14px;
    border-radius: 13px;
    background: #faf5f7;
    color: #6d4a55;
}
.client-edit-current strong,
.client-edit-current span {
    display: block;
}
.client-edit-current span {
    margin-bottom: 4px;
    font-size: .72rem;
    font-weight: 850;
    text-transform: uppercase;
    color: #9a6c79;
}

.client-account__empty {
    padding: 18px;
    border-radius: 14px;
    background: #faf5f7;
    color: #80666e;
    text-align: center;
}
.client-booking-gate {
    position: relative;
    overflow: hidden;
    padding: clamp(28px, 5vw, 46px);
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 26px;
    background:
        radial-gradient(circle at top right, rgba(188, 112, 136, .18), transparent 20rem),
        linear-gradient(145deg, #fff, #fbf4f6);
    box-shadow: 0 20px 55px rgba(83, 48, 58, .09);
}
.client-booking-gate__badge {
    display: inline-flex;
    margin-bottom: 14px;
    border-radius: 999px;
    padding: 7px 11px;
    background: #f2e0e6;
    color: #8a465b;
    font-size: .72rem;
    font-weight: 900;
    letter-spacing: .09em;
    text-transform: uppercase;
}
.client-booking-gate h3 {
    max-width: 660px;
    margin: 0;
    color: #35272c;
    font-size: clamp(1.75rem, 4vw, 2.65rem);
    line-height: 1.08;
}
.client-booking-gate > p {
    max-width: 650px;
    margin: 15px 0 0;
    color: #755961;
    font-size: 1rem;
    line-height: 1.65;
}
.client-booking-gate__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 11px;
    margin-top: 24px;
}
.client-booking-gate__primary,
.client-booking-gate__secondary {
    border-radius: 13px;
    padding: 13px 18px;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-booking-gate__primary {
    border: 0;
    background: var(--color-primary-action);
    color: #fff;
    box-shadow: 0 10px 24px rgba(109, 52, 69, .2);
}
.client-booking-gate__secondary {
    border: 1px solid #d7c0c7;
    background: #fff;
    color: #6d3445;
}
.client-booking-gate__benefits {
    display: grid;
    grid-template-columns: repeat(3, minmax(0,1fr));
    gap: 10px;
    margin-top: 28px;
}
.client-booking-gate__benefits div {
    padding: 14px;
    border-radius: 14px;
    background: rgba(255,255,255,.8);
    border: 1px solid rgba(125, 78, 91, .09);
}
.client-booking-gate__benefits strong,
.client-booking-gate__benefits span {
    display: block;
}
.client-booking-gate__benefits strong {
    color: #5a3e47;
    font-size: .86rem;
}
.client-booking-gate__benefits span {
    margin-top: 4px;
    color: #8a7078;
    font-size: .75rem;
    line-height: 1.4;
}
.client-booking-panel {
    padding: clamp(22px, 4vw, 34px);
    border: 1px solid rgba(125, 78, 91, .13);
    border-radius: 24px;
    background: #fff;
    box-shadow: 0 18px 50px rgba(83,48,58,.08);
}
.client-booking-panel__welcome {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 18px;
    margin-bottom: 22px;
}
.client-booking-panel__welcome h3 {
    margin: 4px 0 0;
    color: #35272c;
    font-size: clamp(1.5rem, 3vw, 2rem);
}
.client-booking-panel__welcome p {
    margin: 8px 0 0;
    color: #80666e;
}
.client-booking-panel__account {
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 10px 13px;
    background: #faf5f7;
    color: #6d3445;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
    white-space: nowrap;
}
.client-booking-panel__identity {
    display: grid;
    grid-template-columns: repeat(2, minmax(0,1fr));
    gap: 10px;
    margin-bottom: 20px;
}
.client-booking-panel__identity div {
    padding: 12px 13px;
    border-radius: 13px;
    background: #faf5f7;
}
.client-booking-panel__identity span,
.client-booking-panel__identity strong {
    display: block;
}
.client-booking-panel__identity span {
    margin-bottom: 4px;
    color: #8a7078;
    font-size: .7rem;
    font-weight: 850;
    text-transform: uppercase;
}
.client-booking-panel__identity strong {
    color: #4d363e;
    font-size: .87rem;
    overflow-wrap: anywhere;
}
.client-booking-panel__service {
    display: grid;
    gap: 8px;
}
.client-booking-panel__service label {
    color: #5f454d;
    font-size: .86rem;
    font-weight: 900;
}
.client-booking-panel__service select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 13px;
    padding: 13px 14px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.client-booking-panel__continue {
    width: 100%;
    margin-top: 17px;
    border: 0;
    border-radius: 13px;
    padding: 14px 18px;
    background: var(--color-primary-action);
    color: #fff;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.client-booking-panel__continue:disabled {
    opacity: .55;
    cursor: not-allowed;
}
.client-session-loading {
    padding: 32px;
    border-radius: 22px;
    background: #fff;
    color: #80666e;
    text-align: center;
    box-shadow: 0 16px 42px rgba(83,48,58,.06);
}
@media (max-width: 760px) {
    .client-booking-gate__benefits {
        grid-template-columns: 1fr;
    }
    .client-booking-panel__welcome {
        flex-direction: column;
    }
    .client-booking-panel__account {
        width: 100%;
    }
    .client-booking-panel__identity {
        grid-template-columns: 1fr;
    }
    .client-navbar-actions {
        gap: 5px;
    }
    .client-auth-button,
    .client-account-button {
        padding: 8px 10px;
        font-size: .78rem;
    }
    .client-account__profile {
        grid-template-columns: 1fr;
    }
    .client-account__appointment {
        grid-template-columns: 1fr;
    }
    .client-profile-editor__actions {
        grid-template-columns: 1fr;
    }
}
`;

function PublicSite() {
    type ClientAccountSection = "profile" | "appointments" | "referral" | "waitlist";
    const [pendingReferralCode, setPendingReferralCode] = useState<string | null>(
        captureReferralCodeFromCurrentUrl,
    );
    const pendingReferralCodeRef = useRef(pendingReferralCode);
    const clientAuthRequestIdRef = useRef(0);
    const clientAuthUserIdRef = useRef<string | null>(null);
    const [bookingStep, setBookingStep] = useState(1);
    const [clientName, setClientName] = useState("");
    const [clientPhone, setClientPhone] = useState("");
    const [selectedService, setSelectedService] = useState("");
    const [selectedDate, setSelectedDate] = useState("");
    const [selectedTime, setSelectedTime] = useState("");
    const [bookingError, setBookingError] = useState("");
    const [appointments, setAppointments] = useState<Appointment[]>([]);
    const [scheduleBlocks, setScheduleBlocks] = useState<ScheduleBlock[]>([]);
    const [scheduleTimeOverrides, setScheduleTimeOverrides] = useState<ScheduleTimeOverride[]>([]);
    const [isLoadingAppointments, setIsLoadingAppointments] = useState(true);
    const [isConfirmingBooking, setIsConfirmingBooking] = useState(false);
    const [services, setServices] = useState<Service[]>(fallbackServices);
    const [clientUserId, setClientUserId] = useState<string | null>(null);
    const [clientUserEmail, setClientUserEmail] = useState("");
    const [clientProfile, setClientProfile] = useState<PublicClientProfile | null>(null);
    const [clientAppointments, setClientAppointments] = useState<PublicClientAppointment[]>([]);
    const [clientWaitlistRequests, setClientWaitlistRequests] = useState<SharedWaitlistRequest[]>([]);
    const [clientWaitlistServiceId, setClientWaitlistServiceId] = useState("");
    const [clientWaitlistDate, setClientWaitlistDate] = useState("");
    const [clientWaitlistMonth, setClientWaitlistMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    const [clientWaitlistLoading, setClientWaitlistLoading] = useState(false);
    const [clientWaitlistSaving, setClientWaitlistSaving] = useState(false);
    const [clientWaitlistMessage, setClientWaitlistMessage] = useState("");
    const [clientWaitlistError, setClientWaitlistError] = useState("");
    const [clientWaitlistServices, setClientWaitlistServices] = useState<{id: number; name: string}[]>([]);
    const [referralSummary, setReferralSummary] = useState<ReferralSummary | null>(null);
    const [activeReferrals, setActiveReferrals] = useState<ActiveReferral[]>([]);
    const [isLoadingReferralSummary, setIsLoadingReferralSummary] = useState(false);
    const [, setIsCheckingClientSession] = useState(true);
    const [isLoadingClientAccount, setIsLoadingClientAccount] = useState(false);
    const [showClientAuth, setShowClientAuth] = useState(false);
    const [showClientAccount, setShowClientAccount] = useState(false);
    const [clientAccountSection, setClientAccountSection] = useState<ClientAccountSection>("profile");
    const [isClientMenuOpen, setIsClientMenuOpen] = useState(false);
    const clientMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
    const clientMenuContainerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!isClientMenuOpen) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setIsClientMenuOpen(false);
            clientMenuTriggerRef.current?.focus();
        };
        const closeOnOutsidePointer = (event: PointerEvent) => {
            if (event.target instanceof Node && !clientMenuContainerRef.current?.contains(event.target)) {
                setIsClientMenuOpen(false);
            }
        };
        document.addEventListener("keydown", closeOnEscape);
        document.addEventListener("pointerdown", closeOnOutsidePointer);
        return () => {
            document.removeEventListener("keydown", closeOnEscape);
            document.removeEventListener("pointerdown", closeOnOutsidePointer);
        };
    }, [isClientMenuOpen]);
    const [showClientProfileEditor, setShowClientProfileEditor] = useState(false);
    const [profileEditName, setProfileEditName] = useState("");
    const [profileEditPhone, setProfileEditPhone] = useState("");
    const [profileEditEmail, setProfileEditEmail] = useState("");
    const [profileEditPassword, setProfileEditPassword] = useState("");
    const [profileEditPasswordConfirm, setProfileEditPasswordConfirm] = useState("");
    const [showProfileEditPassword, setShowProfileEditPassword] = useState(false);
    const [profileEditError, setProfileEditError] = useState("");
    const [profileEditSuccess, setProfileEditSuccess] = useState("");
    const [isSavingProfileEdit, setIsSavingProfileEdit] = useState(false);
    const [, setFocusClientAppointments] = useState(false);
    const [clientAuthMode, setClientAuthMode] = useState<"login" | "signup">("login");
    const [authFullName, setAuthFullName] = useState("");
    const [authPhone, setAuthPhone] = useState("");
    const [authEmail, setAuthEmail] = useState("");
    const [authPassword, setAuthPassword] = useState("");
    const [showAuthPassword, setShowAuthPassword] = useState(false);
    const [authError, setAuthError] = useState("");
    const [authSuccess, setAuthSuccess] = useState("");
    const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
    const [clientPushState, setClientPushState] = useState<ClientPushState>("loading");
    const [clientPushError, setClientPushError] = useState("");
    const [showIosPushGuide, setShowIosPushGuide] = useState(false);
    const [showClientNotifications, setShowClientNotifications] = useState(false);
    const [clientNotifications, setClientNotifications] = useState<ClientNotification[]>([]);
    const unreadClientNotificationCount = clientNotifications.filter((item) => !item.read_at).length;
    const [clientOpportunity, setClientOpportunity] = useState<ClientWaitlistOpportunity | null>(null);
    const [clientOpportunityLoading, setClientOpportunityLoading] = useState(false);
    const [clientOpportunityClaiming, setClientOpportunityClaiming] = useState(false);
    const [clientOpportunityError, setClientOpportunityError] = useState("");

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
    const [editingClientAppointment, setEditingClientAppointment] = useState<PublicClientAppointment | null>(null);
    const [isCancellingClientAppointment, setIsCancellingClientAppointment] = useState(false);
    const [weekReferenceDate, setWeekReferenceDate] = useState(() => formatDateForInput(new Date()));
    const [showMonthCalendar, setShowMonthCalendar] = useState(true);
    const [calendarMonth, setCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });

    useEffect(() => {
        if (!clientProfile) { setClientPushState("inactive"); return; }
        setClientPushState("loading");
        void (async () => {
            try {
                const state = await getClientPushState();
                setClientPushState(state === "active" && !(await isClientPushRegistered()) ? "inactive" : state);
                setClientPushError(state === "configuration-error"
                    ? "As notificações estão disponíveis, mas a configuração Web Push não está publicada."
                    : state === "ios-home-screen" ? "Para receber notificações no iPhone, adicione este site à Tela de Início e abra pelo ícone criado."
                    : state === "blocked" ? "A permissão de notificações está bloqueada nas configurações do navegador."
                        : state === "unsupported" ? "Este navegador não oferece suporte a notificações Web Push."
                            : "");
            } catch (error) {
                setClientPushState("error");
                setClientPushError(error instanceof Error ? error.message : "Não foi possível verificar as notificações. Tente novamente.");
            }
        })();
    }, [clientProfile]);

    useEffect(() => {
        if (!clientProfile) {
            setClientNotifications([]);
            return;
        }
        let active = true;
        const load = async () => {
            const {data, error} = await supabase
                .from("client_notifications")
                .select("id, type, title, message, data, entity_type, entity_id, created_at, read_at")
                .order("created_at", {ascending: false})
                .limit(20);
            if (active && !error) setClientNotifications((data ?? []) as ClientNotification[]);
        };
        void load();
        const channel = supabase.channel(`client-notifications-${clientProfile.id}`)
            .on("postgres_changes", {event: "*", schema: "public", table: "client_notifications", filter: `client_id=eq.${clientProfile.id}`}, () => void load())
            .subscribe();
        return () => { active = false; void supabase.removeChannel(channel); };
    }, [clientProfile]);

    async function markClientNotificationRead(notification: ClientNotification) {
        if (notification.read_at) return;
        await supabase.rpc("mark_client_notification_read", {p_notification_id: notification.id});
        setClientNotifications((current) => current.map((item) => item.id === notification.id ? {...item, read_at: new Date().toISOString()} : item));
    }

    async function markAllClientNotificationsRead() {
        await supabase.rpc("mark_all_client_notifications_read");
        setClientNotifications((current) => current.map((item) => item.read_at ? item : {...item, read_at: new Date().toISOString()}));
    }

    function openClientNotification(notification: ClientNotification) {
        void markClientNotificationRead(notification);
        if (notification.type.startsWith("appointment-")) setClientAccountSection("appointments");
        else if (notification.type.startsWith("referral-")) setClientAccountSection("referral");
        else if (notification.type === "waitlist-opportunity") setClientAccountSection("waitlist");
        setShowClientNotifications(false);
        setShowClientAccount(true);
    }

    const closeClientAccountForOpportunity = useEffectEvent(() => {
        setShowClientAccount(false);
    });
    const clientProfileId = clientProfile?.id;

    useEffect(() => {
        const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
        const opportunityId = params.get("opportunity");
        if (!opportunityId || !clientProfileId) return;
        let active = true;
        queueMicrotask(() => {
            if (active) setClientOpportunityLoading(true);
        });
        void (async () => {
            try {
                const {data, error} = await supabase.rpc("get_my_waitlist_opportunity", {p_opportunity_id: opportunityId});
                if (!active) return;
                closeClientAccountForOpportunity();
                const opportunity = normalizeRpcRow<ClientWaitlistOpportunity>(data as ClientWaitlistOpportunity[] | ClientWaitlistOpportunity | null);
                if (!error && opportunity) {
                    setClientOpportunity(opportunity);
                    if (opportunity.available) await supabase.rpc("mark_waitlist_opportunity_opened", {p_opportunity_id: opportunityId});
                    if (!active) return;
                    if (opportunity.available) {
                        setClientOpportunityError("");
                    } else {
                        setClientOpportunityError("Esta vaga não está mais disponível.");
                        setShowClientAccount(false);
                        setBookingStep(1);
                    }
                } else {
                    setClientOpportunity(null);
                    setClientOpportunityError("Esta vaga não está mais disponível.");
                    setShowClientAccount(false);
                    setBookingStep(1);
                }
            } catch (error) {
                if (!active) return;
                console.error("Erro ao carregar oportunidade da lista de espera:", error);
                setClientOpportunity(null);
                setClientOpportunityError("Não foi possível carregar esta oportunidade. Tente novamente.");
                setShowClientAccount(false);
                setBookingStep(1);
            } finally {
                if (active) setClientOpportunityLoading(false);
            }
        })();
        return () => {
            active = false;
        };
    }, [clientProfileId]);

    async function toggleClientPush() {
        if (clientPushState === "loading") return;
        setClientPushError("");
        if (clientPushState !== "active" && isIOSDevice() && !isStandaloneDisplay()) { setShowIosPushGuide(true); return; }
        setClientPushState("loading");
        try {
            if (clientPushState === "active") { await disableClientPush(); setClientPushState("inactive"); }
            else { await enableClientPush(); setClientPushState(await isClientPushRegistered() ? "active" : "inactive"); }
        } catch (error) {
            setClientPushState(await getClientPushState().catch((): ClientPushState => "error"));
            setClientPushError(error instanceof Error ? error.message : "Não foi possível ativar os lembretes.");
        }
    }

    async function claimClientOpportunity() {
        if (!clientOpportunity || clientOpportunityClaiming) return;
        setClientOpportunityClaiming(true); setClientOpportunityError("");
        const {data, error} = await supabase.rpc("claim_waitlist_opportunity", {p_opportunity_id: clientOpportunity.id});
        const result = data?.result;
        if (error || !result) setClientOpportunityError(error?.message || "Não foi possível confirmar esta vaga.");
        else if (result === "claimed") {
            setClientOpportunity(null);
            clearOpportunityRoute();
            await Promise.all([
                loadClientAppointments(clientProfile?.id ?? ""),
                loadClientWaitlistRequests(),
            ]);
        }
        else if (result === "already_claimed_by_you") setClientOpportunityError("Você já agendou esta vaga.");
        else if (result === "already_claimed") setClientOpportunityError("Esta vaga já foi preenchida.");
        else setClientOpportunityError("Esta vaga não está mais disponível.");
        setClientOpportunityClaiming(false);
    }
    function clearOpportunityRoute() {
        if (typeof window === "undefined") return;
        const url = new URL(window.location.href);
        url.searchParams.delete("opportunity");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }
    async function dismissClientOpportunity() {
        const opportunityId = clientOpportunity?.id ?? opportunityDeepLinkId;
        if (opportunityId) await supabase.rpc("dismiss_waitlist_opportunity", {p_opportunity_id: opportunityId});
        setClientOpportunity(null);
        setClientOpportunityError("");
        setClientOpportunityLoading(false);
        clearOpportunityRoute();
    }
    const reminderAppointmentId = typeof window !== "undefined" && window.location.pathname === "/client/reminder"
        ? new URLSearchParams(window.location.search).get("appointment_id")
        : null;
    const mockReminder = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mock") === "1";
    const reminderAppointment = reminderAppointmentId
        ? clientAppointments.find((appointment) => appointment.id === reminderAppointmentId) ?? null
        : null;
    const nextClientAppointment = useMemo(
        () => getNextClientAppointment(clientAppointments),
        [clientAppointments],
    );
    const shouldShowReminderModal = mockReminder || Boolean(
        reminderAppointmentId && clientUserId && clientProfile && reminderAppointment,
    );

    function closeReminderModal() {
        window.history.back();
    }

    function normalizeRpcRow<T>(data: T | T[] | null): T | null {
        if (!data) return null;
        return Array.isArray(data) ? (data[0] ?? null) : data;
    }
    async function loadClientAppointments(profileId: string, isCurrent = () => true) {
        const {data, error} = await supabase.rpc("get_my_client_appointments_v2");
        if (!isCurrent()) return;

        if (error) {
            console.error("Erro ao carregar agendamentos da cliente:", error);
            setClientAppointments([]);
            return;
        }

        const loaded = ((data ?? []) as PublicClientAppointment[])
            .filter((appointment) => appointment.client_id === profileId)
            .sort((a, b) => {
                const first = new Date(`${a.appointment_date}T${String(a.start_time).slice(0, 5)}:00`).getTime();
                const second = new Date(`${b.appointment_date}T${String(b.start_time).slice(0, 5)}:00`).getTime();
                return second - first;
            });

        setClientAppointments(loaded);
    }

    useEffect(() => {
        if (!clientProfileId || clientAccountSection !== "appointments") return;
        let active = true;
        let revision = 0;
        const refresh = () => {
            if (document.visibilityState !== "visible") return;
            const current = ++revision;
            void loadClientAppointments(clientProfileId, () => active && current === revision);
        };
        refresh();
        const timer = window.setInterval(refresh, 15000);
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            active = false;
            window.clearInterval(timer);
            window.removeEventListener("focus", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [clientProfileId, clientAccountSection]);

    async function loadReferralSummary(userId = clientUserId, isCurrent = () => true) {
        if (!userId) return null;

        setIsLoadingReferralSummary(true);

        try {
            const {data, error} = await supabase.rpc("get_my_referral_summary");
            if (!isCurrent()) return null;

            if (error) {
                // A migração do programa pode ainda não ter sido aplicada no projeto.
                // Não interrompemos o login nem o painel por causa disso.
                console.warn("Resumo de indicação indisponível:", error);
                setReferralSummary(null);
                return null;
            }

            const summary = normalizeRpcRow<ReferralSummary>(
                data as ReferralSummary[] | ReferralSummary | null,
            );

            setReferralSummary(summary);
            const {data: referrals, error: referralsError} = await supabase.rpc("get_my_active_referrals");
            if (!isCurrent()) return null;
            if (!referralsError) setActiveReferrals((referrals ?? []) as ActiveReferral[]);
            return summary;
        } finally {
            if (isCurrent()) setIsLoadingReferralSummary(false);
        }
    }

    async function registerPendingReferral(userId = clientUserId, isCurrent = () => true) {
        let storedReferralCode = "";
        try {
            storedReferralCode = window.localStorage.getItem(REFERRAL_STORAGE_KEY) ?? "";
        } catch {
            // O fluxo continua usando o código mantido no estado quando o storage é bloqueado.
        }

        const referralCode = normalizeReferralCode(
            pendingReferralCodeRef.current || storedReferralCode,
        );

        if (!referralCode || !userId || !isCurrent()) return;

        try {
            const {data, error} = await supabase.rpc("register_my_referral", {
                p_referral_code: referralCode,
            });
            if (!isCurrent()) return;

            if (error) {
                console.warn("Não foi possível registrar a indicação:", error);
                return;
            }

            const result = String(
                Array.isArray(data) ? data[0] ?? "" : data ?? "",
            );

            // Depois que o vínculo foi aceito, recusado por autoindicação ou
            // identificado como cliente antiga, não reaplicamos o mesmo código.
            if (result && result !== "profile_not_found") {
                try {
                    window.localStorage.removeItem(REFERRAL_STORAGE_KEY);
                } catch {
                    // O estado local ainda impede uma nova tentativa nesta sessão.
                }
                pendingReferralCodeRef.current = null;
                setPendingReferralCode(null);
            }
        } catch (error) {
            console.warn("Erro ao registrar código de indicação:", error);
        }
    }

    async function shareReferralOnWhatsApp() {
        let summary = referralSummary;

        if (!summary?.referral_code) {
            summary = await loadReferralSummary();
        }

        if (!summary?.referral_code) {
            window.alert(
                "Não foi possível gerar seu link de indicação agora. Tente novamente em alguns instantes.",
            );
            return;
        }

        const referralUrl = `${MIRIAN_SITE_URL}?${REFERRAL_QUERY_PARAMETER}=${encodeURIComponent(summary.referral_code)}`;
        const message = [
            "Oi! Quero te indicar a Mirian Silva Nail Design 💅",
            "",
            "Crie sua conta e agende seu horário pelo link:",
            referralUrl,
        ].join("\n");

        window.open(
            `https://wa.me/?text=${encodeURIComponent(message)}`,
            "_blank",
            "noopener,noreferrer",
        );
    }

    async function resolveClientProfile(
        user: {id: string; email?: string | null; user_metadata?: Record<string, unknown>},
        isCurrent = () => true,
    ) {
        const {data: profileData, error: profileError} = await supabase.rpc("get_my_client_profile");
        if (!isCurrent()) return null;

        if (profileError) {
            console.error("Erro ao carregar perfil da cliente:", profileError);
        }

        let profile = normalizeRpcRow<PublicClientProfile>(profileData as PublicClientProfile[] | PublicClientProfile | null);

        if (!profile) {
            const metadata = user.user_metadata ?? {};
            const metadataName = typeof metadata.full_name === "string" ? metadata.full_name : "";
            const metadataPhone = typeof metadata.phone === "string" ? metadata.phone : "";

            if (metadataName && metadataPhone) {
                const {data: claimedData, error: claimError} = await supabase.rpc("claim_client_profile", {
                    p_full_name: metadataName,
                    p_phone: metadataPhone,
                    p_email: user.email ?? null,
                });
                if (!isCurrent()) return null;

                if (claimError) {
                    console.error("Erro ao vincular perfil da cliente:", claimError);
                    setAuthError("Sua conta foi autenticada, mas não foi possível vincular o perfil. Fale com a Mirian.");
                } else {
                    profile = normalizeRpcRow<PublicClientProfile>(claimedData as PublicClientProfile[] | PublicClientProfile | null);
                }
            }
        }

        setClientProfile(profile);

        if (profile) {
            setClientName(profile.full_name);
            setClientPhone(formatBrazilianPhone(profile.phone));
            await loadClientAppointments(profile.id, isCurrent);
        } else {
            setClientAppointments([]);
        }

        return profile;
    }

    async function loadAuthenticatedClient(
        user: {id: string; email?: string | null; user_metadata?: Record<string, unknown>},
        requestId = ++clientAuthRequestIdRef.current,
    ) {
        const isCurrent = () => requestId === clientAuthRequestIdRef.current;
        if (!isCurrent()) return;
        if (clientAuthUserIdRef.current && clientAuthUserIdRef.current !== user.id) {
            setClientProfile(null);
            setClientName("");
            setClientPhone("");
            setClientAppointments([]);
            setReferralSummary(null);
            setActiveReferrals([]);
        }
        clientAuthUserIdRef.current = user.id;
        setIsLoadingClientAccount(true);
        setClientUserId(user.id);
        setClientUserEmail(user.email ?? "");
        try {
            const profile = await resolveClientProfile(user, isCurrent);
            if (!isCurrent()) return;
            if (profile) {
                await registerPendingReferral(user.id, isCurrent);
                if (!isCurrent()) return;
                await loadReferralSummary(user.id, isCurrent);
            } else {
                setReferralSummary(null);
                setActiveReferrals([]);
            }
        } catch (error) {
            if (!isCurrent()) return;
            console.error("Erro ao carregar dados da conta da cliente:", error);
            setAuthError("Não foi possível carregar os dados da conta. Verifique sua conexão e tente novamente.");
            setClientProfile(null);
            setClientName("");
            setClientPhone("");
            setClientAppointments([]);
            setReferralSummary(null);
            setActiveReferrals([]);
        } finally {
            if (isCurrent()) setIsLoadingClientAccount(false);
        }
    }

    const loadAuthenticatedClientRef = useRef(loadAuthenticatedClient);
    useEffect(() => {
        loadAuthenticatedClientRef.current = loadAuthenticatedClient;
    });

    useEffect(() => {
        let mounted = true;

        async function initializeClientSession() {
            const requestId = ++clientAuthRequestIdRef.current;
            const {data: {session}} = await supabase.auth.getSession();

            if (!mounted || requestId !== clientAuthRequestIdRef.current) return;

            const sessionEmail =
                session?.user?.email?.trim().toLowerCase() ?? "";

            if (
                session?.user &&
                sessionEmail === MIRIAN_ADMIN_EMAIL &&
                getMirianLastAccessMode() === "admin"
            ) {
                window.location.replace("/admin");
                return;
            }

            if (session?.user) {
                await loadAuthenticatedClientRef.current(session.user, requestId);
            } else {
                clientAuthUserIdRef.current = null;
                setClientUserId(null);
                setClientUserEmail("");
                setClientProfile(null);
                setClientAppointments([]);
                setReferralSummary(null);
                setClientName("");
                setClientPhone("");
                setActiveReferrals([]);
                if (pendingReferralCodeRef.current) {
                    setClientAuthMode("signup");
                    setShowClientAuth(true);
                }
            }

            if (mounted) setIsCheckingClientSession(false);
        }

        void initializeClientSession();

        const {data: authListener} = supabase.auth.onAuthStateChange((event, session) => {
            // Renovação silenciosa do token não é um novo login: preserve toda
            // a navegação, seleção e modais enquanto os dados permanecem na tela.
            if (event === "TOKEN_REFRESHED") return;
            const requestId = ++clientAuthRequestIdRef.current;

            if (event === "PASSWORD_RECOVERY") {
                setRecoverySessionUserId(session?.user?.id ?? null);
                setShowClientAuth(false);
                setShowClientAccount(false);
                setShowPasswordRecoveryRequest(false);
                setRecoveryNewPassword("");
                setRecoveryConfirmPassword("");
                setShowRecoveryPassword(false);
                setRecoveryResetError("");
                setRecoveryResetSuccess("");
                setShowPasswordRecoveryReset(true);
            }

            window.setTimeout(() => {
                if (!mounted || requestId !== clientAuthRequestIdRef.current) return;

                if (session?.user) {
                    const sessionEmail =
                        session.user.email?.trim().toLowerCase() ?? "";

                    if (
                        event === "INITIAL_SESSION" &&
                        sessionEmail === MIRIAN_ADMIN_EMAIL &&
                        getMirianLastAccessMode() === "admin"
                    ) {
                        window.location.replace("/admin");
                        return;
                    }

                    void loadAuthenticatedClientRef.current(session.user, requestId);
                } else {
                    clientAuthUserIdRef.current = null;
                    setClientUserId(null);
                    setClientUserEmail("");
                    setClientProfile(null);
                    setClientAppointments([]);
                    setReferralSummary(null);
                    setClientName("");
                    setClientPhone("");
                    setActiveReferrals([]);
                    setShowClientAccount(false);
                    setIsLoadingClientAccount(false);
                }

                setIsCheckingClientSession(false);
            }, 0);
        });

        return () => {
            mounted = false;
            authListener.subscription.unsubscribe();
        };
    }, []);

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

        if (recoveryNewPassword.length < 6) {
            setRecoveryResetError(
                "A nova senha precisa ter pelo menos 6 caracteres.",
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
                    "A senha não atende aos requisitos do Supabase. Escolha outra senha com pelo menos 6 caracteres.",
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

        if (password.length < 6) {
            setAuthError("A senha precisa ter pelo menos 6 caracteres.");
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

        if (newPassword && newPassword.length < 6) {
            setProfileEditError("A nova senha precisa ter pelo menos 6 caracteres.");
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

    async function logoutClient() {
        clearMirianLastAccessMode();
        await supabase.auth.signOut({scope: "local"});
        setShowClientAccount(false);
        setShowClientProfileEditor(false);
        setClientProfile(null);
        setClientAppointments([]);
        setReferralSummary(null);
        setActiveReferrals([]);
        setClientUserId(null);
        clientAuthUserIdRef.current = null;
        setClientUserEmail("");
        setClientName("");
        setClientPhone("");
    }

    function isClientAppointmentEditable(appointment: PublicClientAppointment) {
        if (appointment.status !== "confirmed" && appointment.status !== "pending") {
            return false;
        }

        const appointmentMoment = new Date(
            `${appointment.appointment_date}T${String(appointment.start_time).slice(0, 5)}:00`,
        );

        return appointmentMoment.getTime() > Date.now();
    }

    function openEditClientAppointment(appointment: PublicClientAppointment) {
        if (!isClientAppointmentEditable(appointment)) return;

        setEditingClientAppointment(appointment);
        setSelectedService(appointment.service_name);
        setSelectedDate(appointment.appointment_date);
        setWeekReferenceDate(appointment.appointment_date);
        setSelectedTime("");
        setBookingError("");
        setClientName(clientProfile?.full_name ?? "");
        setClientPhone(clientProfile ? formatBrazilianPhone(clientProfile.phone) : "");
        setShowClientAccount(false);
        setBookingStep(2);
    }

    async function cancelEditingClientAppointment() {
        if (!editingClientAppointment || !clientProfile) return;

        const confirmed = window.confirm(
            "Deseja realmente cancelar este agendamento? O horário ficará disponível para outra cliente.",
        );

        if (!confirmed) return;

        setIsCancellingClientAppointment(true);
        setBookingError("");

        try {
            const {error} = await supabase.rpc("cancel_my_appointment", {
                p_appointment_id: editingClientAppointment.id,
            });

            if (error) throw error;

            await Promise.all([
                loadClientAppointments(clientProfile.id),
                loadReferralSummary(),
            ]);
            setEditingClientAppointment(null);
            setSelectedService("");
            setSelectedDate("");
            setSelectedTime("");
            setBookingStep(1);
            setShowClientAccount(true);
        } catch (error) {
            console.error("Erro ao cancelar agendamento:", error);
            setBookingError("Não foi possível cancelar o agendamento. Tente novamente.");
        } finally {
            setIsCancellingClientAppointment(false);
        }
    }

    function openClientAppointments() {
        setFocusClientAppointments(true);
        setClientAccountSection("appointments");
        setShowClientAccount(true);
        window.scrollTo({ top: 0, behavior: "auto" });
        void Promise.all([
            clientProfile ? loadClientAppointments(clientProfile.id) : Promise.resolve(),
            loadReferralSummary(),
        ]);

        window.setTimeout(() => {
            document.getElementById("client-account-appointments")?.scrollIntoView({
                behavior: "auto",
                block: "start",
            });
        }, 0);
    }


    function getClientAppointmentDisplayStatus(appointment: PublicClientAppointment) {
        if (appointment.status === "cancelled") return {label: "Cancelado", className: "cancelled"};
        if (appointment.status === "completed") return {label: "Realizado", className: "completed"};
        if (appointment.confirmation_sent_at) return {label: "Confirmado", className: "confirmed"};
        return {label: "Agendado", className: "pending"};
    }

        async function loadClientWaitlistRequests() {
        setClientWaitlistLoading(true);
        try {
            const {data, error} = await supabase.rpc("get_my_waitlist_requests");
            if (error) throw error;
            setClientWaitlistRequests((data ?? []) as SharedWaitlistRequest[]);
            setClientWaitlistError("");
        } catch {
            setClientWaitlistError("Não foi possível carregar suas solicitações.");
        } finally {
            setClientWaitlistLoading(false);
        }
    }

    function getWaitlistWeek(date: string) {
        const value = new Date(`${date}T12:00:00`);
        const monday = new Date(value);
        monday.setDate(value.getDate() - value.getDay());
        const saturday = new Date(monday);
        saturday.setDate(monday.getDate() + 6);
        return {start: monday.toLocaleDateString("pt-BR"), end: saturday.toLocaleDateString("pt-BR")};
    }

    async function createClientWaitlistRequest() {
        if (!clientWaitlistServiceId || !clientWaitlistDate) {
            setClientWaitlistError("Escolha um serviço e uma data útil.");
            return;
        }
        setClientWaitlistSaving(true);
        setClientWaitlistError("");
        setClientWaitlistMessage("");
        try {
            const {error} = await supabase.rpc("create_my_waitlist_request", {
                p_service_id: Number(clientWaitlistServiceId),
                p_selected_date: clientWaitlistDate,
            });
            if (error) {
                if (error.code === "23505") throw new Error("Você já está na lista de espera para esse serviço nesta semana.");
                throw error;
            }
            setClientWaitlistMessage("Você entrou na lista de espera.");
            await loadClientWaitlistRequests();
        } catch (error) {
            const details = error as {code?: string; message?: string};
            console.error("Erro ao criar solicitação de lista de espera:", details.code ?? "unknown", details.message ?? error);
            if (details.code === "23505" || (details.message ?? "").includes("solicitação ativa") || (details.message ?? "").startsWith("Você já está")) setClientWaitlistError("Você já está na lista de espera para este serviço nesta semana.");
            else if (details.code === "42501") setClientWaitlistError("Sua sessão expirou. Entre novamente para entrar na lista de espera.");
            else if (details.code === "22023") setClientWaitlistError(details.message ?? "Escolha um serviço e uma data válidos.");
            else setClientWaitlistError("Não foi possível entrar na lista de espera.");
        } finally {
            setClientWaitlistSaving(false);
        }
    }

    async function cancelClientWaitlistRequest(request: SharedWaitlistRequest) {
        if (!window.confirm("Deseja sair desta lista de espera?")) return;
        const {error} = await supabase.rpc("cancel_my_waitlist_request", {p_request_id: request.id});
        if (error) { setClientWaitlistError("Não foi possível cancelar a solicitação."); return; }
        await loadClientWaitlistRequests();
    }

    useEffect(() => {
        if (!clientProfile || clientAccountSection !== "waitlist") return;
        void loadClientWaitlistRequests();
        const channel = supabase.channel(`client-waitlist-${clientProfile.id}`)
            .on("postgres_changes", {event: "*", schema: "public", table: "waiting_list_requests", filter: `client_id=eq.${clientProfile.id}`}, () => void loadClientWaitlistRequests())
            .subscribe();
        const refresh = () => { if (document.visibilityState === "visible") void loadClientWaitlistRequests(); };
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => { void supabase.removeChannel(channel); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
    }, [clientProfile, clientAccountSection]);

    useEffect(() => {
        async function loadPublicSettings() {
            const {data: serviceData, error: serviceError} = await supabase
                .from("services")
                .select("id, name, description, duration_minutes, price_cents, display_order")
                .eq("is_active", true)
                .order("price_cents", {ascending: false})
                .order("name", {ascending: true});

            if (!serviceError && serviceData?.length) {
                setClientWaitlistServices(serviceData.map((service) => ({id: Number(service.id), name: service.name})));
                setServices(
                    serviceData.map((service) => ({
                        name: service.name,
                        description: service.description ?? "",
                        duration: formatDuration(service.duration_minutes),
                        durationMinutes: service.duration_minutes,
                        price: formatCurrency(service.price_cents),
                        priceCents: service.price_cents,
                    })),
                );
            }
        }

        void loadPublicSettings();
    }, []);


    useEffect(() => {
        let hasLoadedPublicSchedule = false;

        async function loadAppointments() {
            if (!hasLoadedPublicSchedule) setIsLoadingAppointments(true);

            const [
                {data: appointmentData, error: appointmentError},
                {data: blockData, error: blockError},
                {data: overrideData, error: overrideError},
            ] = await Promise.all([
                supabase
                    .from("occupied_appointments")
                    .select(
                        "id, appointment_date, start_time, duration_minutes, status",
                    )
                    .neq("status", "cancelled"),
                supabase
                    .from("client_schedule_blocks")
                    .select("id, block_date, start_time, end_time"),
                supabase
                    .from("schedule_time_overrides")
                    .select("id, override_date, start_time, is_available, created_at, updated_at"),
            ]);

            if (overrideError) {
                console.warn("Exceções de horário ainda não disponíveis:", overrideError);
            }

            if (appointmentError || blockError) {
                console.error(
                    "Erro ao carregar horários:",
                    appointmentError || blockError,
                );
                setBookingError(
                    "Não foi possível carregar os horários ocupados. Atualize a página e tente novamente.",
                );
                setIsLoadingAppointments(false);
                return;
            }

            const loadedAppointments: Appointment[] = (
                appointmentData ?? []
            ).map((appointment) => ({
                id: appointment.id,
                clientName: "",
                clientPhone: "",
                clientEmail: "",
                serviceName: "",
                date: appointment.appointment_date,
                startTime: String(appointment.start_time).slice(0, 5),
                durationMinutes: appointment.duration_minutes,
                status: appointment.status as Appointment["status"],
            }));

            const loadedBlocks: ScheduleBlock[] = (blockData ?? []).map(
                (block) => ({
                    id: block.id,
                    date: block.block_date,
                    startTime: String(block.start_time).slice(0, 5),
                    endTime: String(block.end_time).slice(0, 5),
                    reason: "",
                }),
            );

            const loadedOverrides: ScheduleTimeOverride[] = (overrideData ?? []).map(
                (item) => ({
                    id: item.id,
                    override_date: item.override_date,
                    start_time: String(item.start_time).slice(0, 5),
                    is_available: Boolean(item.is_available),
                    created_at: item.created_at,
                    updated_at: item.updated_at,
                }),
            );

            setAppointments(loadedAppointments);
            setScheduleBlocks(loadedBlocks);
            setScheduleTimeOverrides(loadedOverrides);
            hasLoadedPublicSchedule = true;
            setIsLoadingAppointments(false);
        }

        void loadAppointments();
        const refreshPublicSchedule = () => {
            if (document.visibilityState === "visible") void loadAppointments();
        };
        const scheduleRefreshTimer = window.setInterval(refreshPublicSchedule, 30000);
        window.addEventListener("focus", refreshPublicSchedule);

        const appointmentsChannel = supabase
            .channel("public-appointments-updates")
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "appointments",
                },
                () => {
                    void loadAppointments();
                },
            )
            .subscribe();

        const scheduleOverridesChannel = supabase
            .channel("public-schedule-time-overrides-updates")
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "schedule_time_overrides",
                },
                () => {
                    void loadAppointments();
                },
            )
            .subscribe();

    return () => {
            void supabase.removeChannel(appointmentsChannel);
            void supabase.removeChannel(scheduleOverridesChannel);
            window.clearInterval(scheduleRefreshTimer);
            window.removeEventListener("focus", refreshPublicSchedule);
        };
    }, []);

    const todayDate = new Date();
    const today = formatDateForInput(todayDate);

    const selectedServiceInformation =
        services.find((service) => service.name === selectedService) ??
        (editingClientAppointment &&
        editingClientAppointment.service_name === selectedService
            ? {
                name: editingClientAppointment.service_name,
                description: "",
                duration: formatDuration(editingClientAppointment.duration_minutes),
                durationMinutes: editingClientAppointment.duration_minutes,
                price: formatCurrency(editingClientAppointment.price_cents ?? 0),
                priceCents: editingClientAppointment.price_cents ?? 0,
            }
            : undefined);
    const referralDiscountAppliesToCurrentBooking = Boolean(
        referralSummary &&
        (referralSummary.reward_status === "available" ||
            (referralSummary.reward_status === "reserved" &&
                referralSummary.discounted_appointment_id === editingClientAppointment?.id)),
    );
    const selectedServiceDiscountedPriceCents = selectedServiceInformation
        ? Math.round(
            selectedServiceInformation.priceCents *
            (100 - (referralSummary?.discount_percent ?? 30)) /
            100,
        )
        : null;

    function selectBookingDate(date: string) {
        if (date < today || isClientBookingDateBlocked(date)) return;

        setSelectedDate(date);
        setWeekReferenceDate(date);
        setSelectedTime("");
        setBookingError("");
        setShowMonthCalendar(true);
    }

    function moveBookingWeek(amount: number) {
        const currentStart = startOfCalendarWeek(parseLocalDate(weekReferenceDate));
        const nextReference = formatDateForInput(addDays(currentStart, amount * 7));
        setWeekReferenceDate(nextReference);

        const nextWeek = getWeekDates(nextReference);
        const firstSelectable = nextWeek.find((date) => date >= today);

        if (firstSelectable) {
            setSelectedDate(firstSelectable);
            setSelectedTime("");
            setBookingError("");
        }
    }

    function openMonthCalendar() {
        const reference = selectedDate || weekReferenceDate || today;
        const parsed = parseLocalDate(reference);
        setCalendarMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
        setShowMonthCalendar((current) => !current);
    }

    function moveCalendarMonth(amount: number) {
        setCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
    }

    function getMonthCalendarCells() {
        const year = calendarMonth.getFullYear();
        const month = calendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        // Grade começa no domingo.
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({length: leadingEmpty}, () => null),
            ...Array.from({length: daysInMonth}, (_, index) => {
                const date = new Date(year, month, index + 1);
                return formatDateForInput(date);
            }),
        ];
    }

    const visibleWeekDates = useMemo(
        () => getWeekDates(weekReferenceDate),
        [weekReferenceDate],
    );

    function isPastTime(date: string, startMinutes: number) {
        if (date !== today) return false;

        const now = new Date();
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        return startMinutes <= currentMinutes;
    }

    function getAvailableTimes(date: string, serviceDurationMinutes: number) {
        if (!date || isClientBookingDateBlocked(date)) return [];
        return getAvailableClientStarts(
            date,
            serviceDurationMinutes,
            appointments,
            scheduleBlocks,
            scheduleTimeOverrides,
            selectedServiceInformation?.name,
            editingClientAppointment?.id,
        )
            .filter((start) => !isPastTime(date, start))
            .map(minutesToTime);
    }

    const availableTimes = useMemo(() => {
        if (!selectedServiceInformation || !selectedDate) return [];

        return getAvailableTimes(
            selectedDate,
            selectedServiceInformation.durationMinutes,
        );
    }, [
        appointments,
        scheduleBlocks,
        scheduleTimeOverrides,
        selectedDate,
        selectedServiceInformation,
        editingClientAppointment,
    ]);

    useEffect(() => {
        if (!selectedDate) return;
        let disposed = false;

        async function refreshSelectedDateAvailability() {
            const [
                {data: appointmentData, error: appointmentError},
                {data: blockData, error: blockError},
                {data: overrideData, error: overrideError},
            ] = await Promise.all([
                supabase.from("occupied_appointments").select("id, appointment_date, start_time, duration_minutes, status").eq("appointment_date", selectedDate).neq("status", "cancelled"),
                supabase.from("client_schedule_blocks").select("id, block_date, start_time, end_time").eq("block_date", selectedDate),
                supabase.from("schedule_time_overrides").select("id, override_date, start_time, is_available, created_at, updated_at").eq("override_date", selectedDate),
            ]);

            if (disposed || appointmentError || blockError || overrideError) return;

            const refreshedAppointments = (appointmentData ?? []).map((appointment) => ({
                id: appointment.id,
                clientName: "",
                clientPhone: "",
                clientEmail: "",
                serviceName: "",
                date: appointment.appointment_date,
                startTime: String(appointment.start_time).slice(0, 5),
                durationMinutes: appointment.duration_minutes,
                status: appointment.status as Appointment["status"],
            }));
            const refreshedBlocks = (blockData ?? []).map((block) => ({
                id: block.id,
                date: block.block_date,
                startTime: String(block.start_time).slice(0, 5),
                endTime: String(block.end_time).slice(0, 5),
                reason: "",
            }));
            const refreshedOverrides = (overrideData ?? []).map((item) => ({
                id: item.id,
                override_date: item.override_date,
                start_time: String(item.start_time).slice(0, 5),
                is_available: Boolean(item.is_available),
                created_at: item.created_at,
                updated_at: item.updated_at,
            }));

            setAppointments((current) => [...current.filter((item) => item.date !== selectedDate), ...refreshedAppointments]);
            setScheduleBlocks((current) => [...current.filter((item) => item.date !== selectedDate), ...refreshedBlocks]);
            setScheduleTimeOverrides((current) => [...current.filter((item) => item.override_date !== selectedDate), ...refreshedOverrides]);
        }

        void refreshSelectedDateAvailability();
        return () => { disposed = true; };
    }, [selectedDate]);

    function formatSelectedDate() {
        if (!selectedDate) return "";

        return new Date(`${selectedDate}T12:00:00`).toLocaleDateString("pt-BR", {
            weekday: "long",
            day: "2-digit",
            month: "long",
            year: "numeric",
        });
    }

    function selectService(serviceName: string) {
        setSelectedService(serviceName);
        setSelectedDate("");
        setSelectedTime("");
        setBookingError("");
    }

    function startNewClientBooking(serviceName: string, date = formatDateForInput(new Date()), time = "") {
        setShowClientAccount(false);
        setEditingClientAppointment(null);
        selectService(serviceName);
        setSelectedDate(date);
        setSelectedTime(time);
        setWeekReferenceDate(date);
        setShowMonthCalendar(true);
        setClientName(clientProfile?.full_name ?? "");
        setClientPhone(clientProfile ? formatBrazilianPhone(clientProfile.phone) : "");
        setBookingStep(2);
    }

    function closeBooking() {
        setBookingStep(1);
        setClientName(clientProfile?.full_name ?? "");
        setClientPhone(clientProfile ? formatBrazilianPhone(clientProfile.phone) : "");
        setSelectedService("");
        setSelectedDate("");
        setSelectedTime("");
        setWeekReferenceDate(formatDateForInput(new Date()));
        setShowMonthCalendar(true);
        setEditingClientAppointment(null);
        setBookingError("");
    }

    const publicOverlayKey =
        bookingStep !== 1 ||
        showClientAuth ||
        showPasswordRecoveryRequest ||
        showPasswordRecoveryReset ||
        showClientAccount ||
        showClientProfileEditor
            ? "public-overlay"
            : null;

    const opportunityDeepLinkId = typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("opportunity")
        : null;
    const hasOpportunityDeepLink = Boolean(opportunityDeepLinkId);
    const shouldShowOpportunityModal = hasOpportunityDeepLink && Boolean(clientProfile) &&
        (clientOpportunityLoading || Boolean(clientOpportunity) || Boolean(clientOpportunityError));

    useCloseOverlayOnBrowserBack(publicOverlayKey, () => {
        if (showClientProfileEditor) {
            closeClientProfileEditor();
            return;
        }

        if (showClientAccount) {
            setShowClientAccount(false);
            return;
        }

        if (showPasswordRecoveryReset) {
            setShowPasswordRecoveryReset(false);
            setRecoverySessionUserId(null);
            setRecoveryNewPassword("");
            setRecoveryConfirmPassword("");
            setRecoveryResetError("");
            setRecoveryResetSuccess("");
            return;
        }

        if (showPasswordRecoveryRequest) {
            setShowPasswordRecoveryRequest(false);
            setRecoveryRequestError("");
            setRecoveryRequestSuccess("");
            return;
        }

        if (showClientAuth) {
            setShowClientAuth(false);
            setAuthError("");
            setAuthSuccess("");
            return;
        }

        if (bookingStep !== 1) {
            closeBooking();
        }
    });

    async function confirmBooking() {
        if (clientOpportunity) {
            await claimClientOpportunity();
            return;
        }
        setBookingError("");

        if (!selectedServiceInformation || !selectedDate || !selectedTime || isClientBookingDateBlocked(selectedDate)) {
            setBookingError("Revise o serviço, a data e o horário selecionados.");
            return;
        }

        setIsConfirmingBooking(true);

        try {
            const [
                {data: latestAppointments, error: appointmentLoadError},
                {data: latestBlocks, error: blockLoadError},
                {data: latestOverrides, error: overrideLoadError},
            ] = await Promise.all([
                supabase
                    .from("occupied_appointments")
                    .select(
                        "id, appointment_date, start_time, duration_minutes, status",
                    )
                    .eq("appointment_date", selectedDate)
                    .neq("status", "cancelled"),
                supabase
                    .from("client_schedule_blocks")
                    .select("id, block_date, start_time, end_time")
                    .eq("block_date", selectedDate),
                supabase
                    .from("schedule_time_overrides")
                    .select("id, override_date, start_time, is_available, created_at, updated_at")
                    .eq("override_date", selectedDate),
            ]);

            if (overrideLoadError) {
                console.warn("Não foi possível revalidar exceções de horário:", overrideLoadError);
            }

            if (appointmentLoadError || blockLoadError) {
                throw appointmentLoadError || blockLoadError;
            }

            const appointmentsForSelectedDate: Appointment[] = (
                latestAppointments ?? []
            ).map((appointment) => ({
                id: appointment.id,
                clientName: "",
                clientPhone: "",
                clientEmail: "",
                serviceName: "",
                date: appointment.appointment_date,
                startTime: String(appointment.start_time).slice(0, 5),
                durationMinutes: appointment.duration_minutes,
                status: appointment.status as Appointment["status"],
            }));

            const blocksForSelectedDate: ScheduleBlock[] = (
                latestBlocks ?? []
            ).map((block) => ({
                id: block.id,
                date: block.block_date,
                startTime: String(block.start_time).slice(0, 5),
                endTime: String(block.end_time).slice(0, 5),
                reason: "",
            }));

            const latestDateOverrides: ScheduleTimeOverride[] = (latestOverrides ?? []).map(
                (item) => ({
                    id: item.id,
                    override_date: item.override_date,
                    start_time: String(item.start_time).slice(0, 5),
                    is_available: Boolean(item.is_available),
                    created_at: item.created_at,
                    updated_at: item.updated_at,
                }),
            );

            if (!overrideLoadError) {
                setScheduleTimeOverrides((current) => [
                    ...current.filter((item) => item.override_date !== selectedDate),
                    ...latestDateOverrides,
                ]);
            }

            const selectedStart = timeToMinutes(selectedTime);
            const selectedAgendaDuration = getAgendaDurationMinutes(
                selectedServiceInformation.durationMinutes,
            );
            const selectedEnd = selectedStart + selectedAgendaDuration;

            const overridesForValidation = overrideLoadError
                ? scheduleTimeOverrides
                : latestDateOverrides;

            const startContextForValidation = getClientBookingStartContext(
                selectedDate,
                appointmentsForSelectedDate,
                overridesForValidation,
                editingClientAppointment?.id,
            );

            if (
                !startContextForValidation.allStarts.includes(selectedStart) ||
                !canServiceUseClientStart(
                    selectedStart,
                    selectedServiceInformation.durationMinutes,
                    startContextForValidation,
                )
            ) {
                setSelectedTime("");
                setBookingStep(3);
                setBookingError(
                    "Este horário não comporta o serviço selecionado sem ultrapassar o próximo horário fixo. Escolha outro horário.",
                );
                return;
            }

            const hasAppointmentConflict =
                appointmentsForSelectedDate.some((appointment) => {
                    if (appointment.id === editingClientAppointment?.id) {
                        return false;
                    }

                    const appointmentStart = timeToMinutes(
                        appointment.startTime,
                    );
                    const appointmentEnd =
                        appointmentStart +
                        getAgendaDurationMinutes(appointment.durationMinutes);

                    return intervalsOverlap(
                        selectedStart,
                        selectedEnd,
                        appointmentStart,
                        appointmentEnd,
                    );
                });

            const hasBlockConflict = blocksForSelectedDate.some((block) =>
                intervalsOverlap(
                    selectedStart,
                    selectedEnd,
                    timeToMinutes(block.startTime),
                    timeToMinutes(block.endTime),
                ),
            );

            if (hasAppointmentConflict || hasBlockConflict) {
                setAppointments((currentAppointments) => [
                    ...currentAppointments.filter(
                        (appointment) => appointment.date !== selectedDate,
                    ),
                    ...appointmentsForSelectedDate,
                ]);
                setScheduleBlocks((currentBlocks) => [
                    ...currentBlocks.filter(
                        (block) => block.date !== selectedDate,
                    ),
                    ...blocksForSelectedDate,
                ]);
                setSelectedTime("");
                setBookingStep(3);
                setBookingError(
                    "Este horário acabou de ficar indisponível. Escolha outro horário.",
                );
                return;
            }

            if (editingClientAppointment) {
                const {error: rescheduleError} = await supabase.rpc("reschedule_my_appointment", {
                    p_appointment_id: editingClientAppointment.id,
                    p_new_date: selectedDate,
                    p_new_time: selectedTime,
                });

                if (rescheduleError) {
                    throw rescheduleError;
                }
            } else {
                const {error: insertError} = await supabase.rpc(
                    "create_my_appointment",
                    {
                        p_service_name: selectedServiceInformation.name,
                        p_appointment_date: selectedDate,
                        p_start_time: selectedTime,
                    },
                );

                if (insertError) {
                    throw insertError;
                }


            }

            if (!editingClientAppointment) {
                const newAppointment: Appointment = {
                    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                    clientName: clientName.trim(),
                    clientPhone: clientPhone.trim(),
                    clientEmail: clientProfile?.email ?? clientUserEmail,
                    serviceName: selectedServiceInformation.name,
                    date: selectedDate,
                    startTime: selectedTime,
                    durationMinutes: selectedServiceInformation.durationMinutes,
                    status: "confirmed",
                };

                setAppointments((currentAppointments) => [
                    ...currentAppointments,
                    newAppointment,
                ]);
            }

            if (clientProfile) {
                await Promise.all([
                    loadClientAppointments(clientProfile.id),
                    loadReferralSummary(),
                ]);
            }

            closeBooking();
        } catch (error) {
            console.error("Erro ao confirmar agendamento:", error);
            if (isUnavailableBookingError(error)) {
                setSelectedTime("");
                setBookingStep(3);
                setBookingError(unavailableBookingMessage);
            } else {
                setBookingError("Não foi possível salvar o agendamento online. Tente novamente em instantes.");
            }
        } finally {
            setIsConfirmingBooking(false);
        }
    }

    const renderClientAppointmentCards = (items: PublicClientAppointment[]) => items.length ? (
        <div className="client-account__appointments">
            {items.map((appointment) => (
                <button className={isClientAppointmentEditable(appointment) ? "client-account__appointment is-editable" : "client-account__appointment is-history"} key={appointment.id} type="button" disabled={!isClientAppointmentEditable(appointment)} onClick={() => openEditClientAppointment(appointment)}>
                    <div>
                        <strong>{appointment.service_name}</strong>
                        <span>{formatClientAppointmentDate(appointment.appointment_date)}{" às "}{String(appointment.start_time).slice(0, 5)}</span>
                        {referralSummary?.discounted_appointment_id === appointment.id && <span className="client-account__appointment-discount">30% de desconto de indicação aplicado</span>}
                        {isClientAppointmentEditable(appointment) && <span className="client-account__appointment-hint">Toque para alterar dia, horário ou cancelar</span>}
                    </div>
                    <span className={`client-account__status status-${getClientAppointmentDisplayStatus(appointment).className}`}>{getClientAppointmentDisplayStatus(appointment).label}</span>
                </button>
            ))}
        </div>
    ) : <div className="client-account__empty">Nenhum agendamento nesta seção.</div>;

    return (
        <main className="home">
            {shouldShowOpportunityModal && (
                <div className="client-reminder-overlay" role="presentation">
                    <section className="client-reminder-modal waitlist-opportunity-modal" role="dialog" aria-modal="true" aria-labelledby="waitlist-opportunity-title">
                        <header className="client-reminder-modal__header">
                            <img src="/logo-mirian.png" alt="" />
                            <div><strong>Mirian Silva</strong><span>Nail Design</span></div>
                        </header>
                        <div className="client-reminder-modal__body">
                            <h1 id="waitlist-opportunity-title">Vaga disponível na sua semana 💅</h1>
                            {clientOpportunityLoading ? (
                                <p>Verificando uma vaga compatível com a sua lista de espera...</p>
                            ) : clientOpportunity?.available ? (
                                <>
                                    <p>Surgiu uma vaga compatível com a sua lista de espera. Se desejar, confirme abaixo para reservar este horário.</p>
                                    <dl>
                                        <div><dt>Serviço</dt><dd>{clientOpportunity.service_name}</dd></div>
                                        <div><dt>Dia</dt><dd>{new Date(`${clientOpportunity.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")}</dd></div>
                                        <div><dt>Horário</dt><dd>{String(clientOpportunity.start_time).slice(0, 5)}</dd></div>
                                    </dl>
                                    {clientOpportunityError && <p className="booking-modal__error">{clientOpportunityError}</p>}
                                    <div className="waitlist-opportunity-modal__actions">
                                        <button type="button" className="booking-modal__button primary-action" disabled={clientOpportunityClaiming} onClick={() => void claimClientOpportunity()}>{clientOpportunityClaiming ? "Confirmando..." : "Confirmar agendamento"}</button>
                                        <button type="button" className="client-reminder-modal__action waitlist-opportunity-modal__decline" disabled={clientOpportunityClaiming} onClick={() => void dismissClientOpportunity()}>Recusar agendamento</button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <p>{clientOpportunityError || "Esta vaga não está mais disponível."}</p>
                                    <button type="button" className="client-reminder-modal__action waitlist-opportunity-modal__decline" onClick={() => void dismissClientOpportunity()}>Recusar agendamento</button>
                                </>
                            )}
                        </div>
                    </section>
                </div>
            )}
            {shouldShowReminderModal && (
                <div className="client-reminder-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) closeReminderModal(); }}>
                    <section className="client-reminder-modal" role="dialog" aria-modal="true" aria-labelledby="client-reminder-title">
                        <header className="client-reminder-modal__header">
                            <img src="/logo-mirian.png" alt="" />
                            <div><strong>Mirian Silva</strong><span>Nail Design</span></div>
                            <button type="button" className="client-reminder-modal__close" aria-label="Fechar lembrete" onClick={closeReminderModal}>×</button>
                        </header>
                        <div className="client-reminder-modal__body">
                            <h1 id="client-reminder-title">Lembrete de horário</h1>
                            {mockReminder ? (
                                <><p>Olá, MOISÉS! ✨</p><p>Passando para te lembrar do <strong>agendamento</strong> comigo daqui a pouco.</p><dl><div><dt>💅 Serviço</dt><dd>Esmaltação em Gel com Blindagem</dd></div><div><dt>🗓️ Data</dt><dd>25/12/2026</dd></div><div><dt>🕐 Horário</dt><dd>12:00</dd></div></dl><p>Te aguardo!</p></>
                            ) : (
                                <><p>Olá, {clientProfile?.full_name.split(/\s+/)[0].toUpperCase()}! ✨</p><p>Passando para te lembrar do <strong>agendamento</strong> comigo daqui a pouco.</p><dl><div><dt>💅 Serviço</dt><dd>{reminderAppointment?.service_name}</dd></div><div><dt>🗓️ Data</dt><dd>{reminderAppointment && new Date(`${reminderAppointment.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")}</dd></div><div><dt>🕐 Horário</dt><dd>{reminderAppointment && String(reminderAppointment.start_time).slice(0, 5)}</dd></div></dl><p>Te aguardo!</p></>
                            )}
                            <button type="button" className="client-reminder-modal__action" onClick={closeReminderModal}>Voltar para meus agendamentos</button>
                        </div>
                    </section>
                </div>
            )}
            <style>{`.client-reminder-overlay{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:rgba(42,30,31,.42);backdrop-filter:blur(3px)}.client-reminder-modal{width:min(560px,100%);max-height:min(760px,calc(100vh - 40px));overflow:auto;background:#fffdfc;color:#2b2423;border:1px solid #dca997;border-radius:28px;box-shadow:0 24px 70px rgba(53,30,24,.28)}.client-reminder-modal__header{display:flex;align-items:center;gap:14px;padding:20px 24px;border-bottom:1px solid #f0d9d1}.client-reminder-modal__header img{width:58px;height:58px;object-fit:contain}.client-reminder-modal__header div{display:flex;flex-direction:column;gap:2px}.client-reminder-modal__header strong{font:600 1.2rem/1.2 Georgia,serif}.client-reminder-modal__header span{color:#a56f61;font-size:.92rem;letter-spacing:.06em}.client-reminder-modal__close{margin-left:auto;border:0;background:transparent;color:#9b6d61;font-size:2rem;line-height:1;cursor:pointer;padding:4px 8px}.client-reminder-modal__body{padding:28px 30px 30px}.client-reminder-modal__body h1{margin:0 0 24px;color:#754c43;font:600 clamp(1.45rem,4vw,2rem)/1.2 Georgia,serif}.client-reminder-modal__body p{margin:0 0 16px;font-size:1.08rem;line-height:1.55}.client-reminder-modal__body p:first-of-type{font-weight:700;font-size:1.18rem}.client-reminder-modal__body dl{margin:24px 0}.client-reminder-modal__body dl div{display:flex;justify-content:space-between;gap:18px;padding:14px 0;border-bottom:1px solid #f1e1dc}.client-reminder-modal__body dt{color:#8f6459}.client-reminder-modal__body dd{margin:0;text-align:right;font-weight:700}.client-reminder-modal__action{border:1px solid #c98e7b;border-radius:999px;background:#fff5f1;color:#754c43;padding:12px 18px;font:inherit;font-weight:700;cursor:pointer}@media(max-width:600px){.client-reminder-overlay{padding:12px}.client-reminder-modal{max-height:calc(100vh - 24px);border-radius:22px}.client-reminder-modal__header{padding:16px 18px}.client-reminder-modal__body{padding:22px 20px 24px}.client-reminder-modal__body p{font-size:1rem}.client-reminder-modal__body dl div{align-items:flex-start;flex-direction:column;gap:5px}.client-reminder-modal__body dd{text-align:left}}`}</style>
            <style>{clientAccountStyles}</style>
            <style>{`\n.client-week-days, .admin-manual-week-days, .admin-agenda-date-picker__week-days { display: none !important; }\n.client-month-calendar, .admin-manual-month-calendar { display: block !important; }\n.client-week-picker__calendar-button, .admin-manual-week-picker__month button { display: none !important; }\n.client-week-picker__top > .client-week-picker__navs, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display: none !important; }\n`}</style>
            <style>{`
                @media (max-width: 700px) {
                    .home {
                        min-height: 100%;
                        width: 100%;
                        max-width: 100%;
                        overflow-x: hidden;
                    }

                    @supports (height: 100svh) {
                        .home {
                            min-height: 100svh;
                        }
                    }

                    @media (display-mode: standalone), (display-mode: fullscreen) {
                        .home {
                            min-height: 100%;
                        }
                    }

                    html,
                    body,
                    #root {
                        width: 100%;
                        max-width: 100%;
                        overflow-x: hidden;
                    }

                    .home,
                    .home > * {
                        max-width: 100%;
                        box-sizing: border-box;
                    }

                    .home > .hero,
                    .home > .hero *,
                    .home > .hero *::before,
                    .home > .hero *::after {
                        animation: none !important;
                        animation-delay: 0s !important;
                    }

                    .home > .hero {
                        min-height: auto !important;
                        height: auto !important;
                        padding-bottom: 28px !important;
                        margin-bottom: 0 !important;
                        box-sizing: border-box;
                    }

                    .home > .hero .hero__content {
                        padding-bottom: 0 !important;
                        margin-bottom: 0 !important;
                    }

                    .home > .hero .hero__content > div:last-of-type {
                        margin-bottom: 0 !important;
                    }
                }
            `}</style>

            <style>{prototypeRedesignStyles}</style>
            {clientUserId && clientProfile ? (
                <div className={`client-logged-page${showClientAccount ? "" : " client-logged-page--home"}`} id="inicio">

                    <style>{`
                .client-logged-page {
                    min-height: 100vh;
                    background: #fff8fa;
                    padding: 24px 0 64px;
                }
                .client-logged-header {
                    width: min(1160px, calc(100% - 32px));
                    margin: 0 auto 22px;
                    display: flex;
                    flex-direction: column;
                    align-items: stretch;
                    gap: 16px;
                    padding: 14px 16px;
                    border: 1px solid rgba(125, 78, 91, .12);
                    border-radius: 18px;
                    background: #fff;
                    box-shadow: 0 10px 28px rgba(83, 48, 58, .06);
                }
                .client-logged-header__brand {
                    display: flex;
                    align-items: center;
                    gap: 11px;
                    min-width: 0;
                    flex: 1 1 auto;
                }
                .client-logged-header__brand img {
                    width: 44px;
                    height: 44px;
                    border-radius: 50%;
                    object-fit: cover;
                }
                .client-logged-header__brand strong,
                .client-logged-header__brand span {
                    display: block;
                }
                .client-logged-header__brand strong {
                    color: #4d363e;
                    font-size: .98rem;
                }
                .client-logged-header__brand span {
                    margin-top: 2px;
                    color: #8a7078;
                    font-size: .76rem;
                }
                .client-logged-header__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
                .client-logged-header__brand > div { min-width: 0; }
                .client-logged-header__brand strong,
                .client-logged-header__brand span { overflow: visible; white-space: normal; }
                .client-logged-header__actions {
                    display: flex;
                    width: auto;
                    flex: 0 0 auto;
                    margin-left: auto;
                    align-items: center;
                }
                .client-logged-header__actions button {
                    border: 0;
                    border-radius: 14px;
                    padding: 16px 18px;
                    font: inherit;
                    font-size: 1.02rem;
                    font-weight: 850;
                    cursor: pointer;
                }
                .client-logged-header__appointments {
                    background: #6d3445;
                    color: #fff;
                    width: min(440px, 100%);
                    margin-top: 14px;
                }
                .client-bottom-menu {
                    position: fixed;
                    z-index: 900;
                    right: max(20px, env(safe-area-inset-right));
                    bottom: max(18px, env(safe-area-inset-bottom));
                    display: flex;
                    flex-direction: column-reverse;
                    align-items: flex-end;
                    gap: 10px;
                }
                .client-bottom-menu__trigger,
                .client-bottom-menu__option {
                    min-height: 48px;
                    border: 1px solid #ead9df;
                    border-radius: 999px;
                    padding: 0 20px;
                    background: #6d3445;
                    color: #fff;
                    font: inherit;
                    font-weight: 800;
                    cursor: pointer;
                    box-shadow: 0 8px 26px rgba(54, 30, 39, .2);
                }
                .client-bottom-menu__options {
                    display: grid;
                    gap: 8px;
                    width: min(280px, calc(100vw - 40px));
                    max-height: min(55dvh, 420px);
                    overflow: auto;
                    padding: 10px;
                    border: 1px solid #ead9df;
                    border-radius: 20px;
                    background: #fff;
                    box-shadow: 0 12px 36px rgba(54, 30, 39, .2);
                }
                .client-bottom-menu__option {
                    width: 100%;
                    border-radius: 14px;
                    background: #fff8fa;
                    color: #6d3445;
                    text-align: left;
                    box-shadow: none;
                }
                .client-bottom-menu__option:hover,
                .client-bottom-menu__option.is-active { background: #6d3445; color: #fff; }
                .client-bottom-menu button:focus-visible { outline: 3px solid #d39aaa; outline-offset: 3px; }
                .client-account__section-title { margin: 22px 0 12px; color: #5f3c47; }
                .client-account__appointment { cursor: default; }
                .client-account__appointment.is-editable { cursor: pointer; }
                .client-account__appointment.is-history { opacity: .92; }
                .client-account__status.status-confirmed { background: #e7f7eb; color: #397348; }
                .client-account__status.status-pending { background: #fff5d9; color: #8a6500; }
                .client-account__status.status-completed { background: #e8f0ff; color: #315c9b; }
                .client-account__status.status-cancelled { background: #fff0f0; color: #a85454; }
                .client-account__status.status-no-show { background: #f2edf4; color: #725d78; }
                .client-waitlist-field { display: grid; gap: 6px; margin: 12px 0; color: #6d3445; font-weight: 700; }
                .client-waitlist-field select { border: 1px solid #ead9df; border-radius: 10px; padding: 10px; font: inherit; }
                .client-waitlist-services { margin: 14px 0 18px; }
                .client-waitlist-services .service-card { padding: 22px 20px; }
                .client-waitlist-services .service-card.is-selected { border-color: #9a5368; box-shadow: 0 0 0 2px rgba(154,83,104,.12); }
                .client-waitlist-services .service-card__button[aria-pressed="true"] { background: var(--color-primary-action); color: #fff; }
                .client-waitlist-calendar { margin: 12px 0; }
                .client-waitlist-request { display: grid; gap: 4px; border: 1px solid #ead9df; border-radius: 12px; padding: 12px; margin-top: 8px; color: #6d5961; }
                .client-waitlist-request strong { color: #5f3c47; }
                .client-waitlist-request button { justify-self: start; border: 0; background: transparent; color: #a85454; font-weight: 700; cursor: pointer; padding: 4px 0; }
                .client-logged-header__actions {
                    gap: 9px;
                }
                .client-push-bell {
                    position: relative;
                    flex: 0 0 auto !important;
                    width: 48px !important;
                    padding: 10px !important;
                    border: 1px solid #ead9df !important;
                    background: #fff !important;
                    color: #6d3445;
                    font-size: 1.3rem !important;
                }
                .client-push-bell.is-enabled { background: #f0faf2 !important; border-color: #9bcaa3 !important; color: #397348; }
                .client-push-bell.is-loading { background: #faf7f8 !important; border-color: #ead9df !important; color: #a58d96; cursor: wait; opacity: .8; }
                .client-push-hint { margin: 6px 0 0; color: #8a7078; font-size: .75rem; text-align: right; }
                .client-notification-badge { position: absolute; top: -5px; right: -5px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; background: #b94b70; color: #fff; font-size: .68rem; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; }
                .client-notifications-modal { max-height: min(78vh, 680px); overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; touch-action: pan-y; }
                .client-notifications-modal__header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
                .client-notifications-modal__header button { border: 0; background: transparent; color: #a54870; font: inherit; font-size: .78rem; cursor: pointer; }
                .client-notifications-list { display: grid; gap: 8px; margin-top: 14px; }
                .client-notification-push-control { display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid #cdb57a; border-radius: 12px; padding: 12px 14px; margin-top: 14px; background: #fffdf9; }
                .client-notification-push-control__copy { display: grid; gap: 3px; }
                .client-notification-push-control__copy strong { font-size: .9rem; }
                .client-notification-push-control__copy span { color: #806c74; font-size: .76rem; }
                .client-notification-push-toggle { position: relative; flex: 0 0 auto; width: 54px; height: 30px; border: 0; border-radius: 999px; padding: 0; background: #bd5364; cursor: pointer; transition: background .2s ease; }
                .client-notification-push-toggle.is-active { background: #4d9b68; }
                .client-notification-push-toggle:disabled { cursor: wait; opacity: .65; }
                .client-notification-push-toggle::after { content: ""; position: absolute; top: 4px; left: 4px; width: 22px; height: 22px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.2); transition: transform .2s ease; }
                .client-notification-push-toggle.is-active::after { transform: translateX(24px); }
                .client-notification-item { display: grid; gap: 4px; width: 100%; text-align: left; border: 1px solid #ead9df; border-radius: 12px; padding: 12px; background: #fff; color: #382d31; font: inherit; cursor: pointer; }
                .client-notification-item.is-unread { background: #fff8fa; border-color: #cdb57a; }
                .client-notification-item strong { font-size: .92rem; }
                .client-notification-item p, .client-notification-item small { margin: 0; color: #806c74; }
                .client-notification-item small { font-size: .72rem; }
                .client-push-settings { display: grid; gap: 5px; border-top: 1px solid #ead9df; padding-top: 12px; }
                .client-push-settings button { justify-self: start; border: 0; border-radius: 999px; padding: 7px 12px; background: #c95891; color: #fff; font: inherit; cursor: pointer; }
                .client-logged-page .services {
                    padding-top: 4px;
                }
                .client-next-appointment {
                    width: min(1160px, calc(100% - 32px));
                    margin: 0 auto 18px;
                    padding: 13px 16px;
                    border: 1px solid #cdb57a;
                    border-radius: 14px;
                    background: #fffdf8;
                    color: #5f3c47;
                    text-align: center;
                    box-sizing: border-box;
                }
                .client-next-appointment p { margin: 0 0 8px; font-size: .86rem; line-height: 1.45; }
                .client-next-appointment > strong { display: block; font-size: .95rem; }
                .client-next-appointment__status { display: block; margin: 9px auto 0; padding: 6px 10px; border-radius: 999px; font-size: .78rem; font-weight: 800; }
                .client-next-appointment__status.is-scheduled { background: #fff5d9; color: #8a6500; }
                .client-next-appointment__status.is-confirmed { background: #e7f7eb; color: #397348; }
                .client-logged-page .services__grid {
                    gap: 18px;
                }
                .client-logged-page .service-card {
                    padding: 28px 24px;
                    min-height: unset;
                }
                .client-logged-page .service-card__button {
                    width: 100%;
                    box-sizing: border-box;
                    cursor: pointer;
                    font: inherit;
                }
                @media (max-width: 700px) {
                    .client-logged-header {
                        align-items: stretch;
                    }
                    .client-logged-header__actions {
                        width: auto;
                    }
                }
            `}</style>
                    <style>{prototypeRedesignStyles}</style>

                    <header className="client-logged-header">
                        <div className="client-logged-header__top">
                          <div className="client-logged-header__brand">
                            <img src="/logo-mirian.png" alt="Mirian Silva Nail Design" />
                            <div>
                                <strong>Mirian Silva Nail Design</strong>
                                <span>Olá, {clientProfile?.full_name.split(/\s+/)[0]}</span>
                            </div>
                          </div>

                          <div className="client-logged-header__actions">
                            <button
                                className="client-push-bell"
                                type="button"
                                onClick={() => setShowClientNotifications(true)}
                                aria-label="Notificações"
                                title="Notificações"
                            >
                                🔔{unreadClientNotificationCount > 0 && <span className="client-notification-badge">{unreadClientNotificationCount > 9 ? "9+" : unreadClientNotificationCount}</span>}
                            </button>
                          </div>
                        </div>
                        {clientPushError && <p className="client-push-hint">{clientPushError}</p>}
                        {showIosPushGuide && <div className="client-modal-backdrop"><section className="client-modal" role="dialog" aria-modal="true"><button className="client-modal__close" type="button" onClick={() => setShowIosPushGuide(false)}>×</button><span className="client-modal__eyebrow">Ative as notificações no iPhone</span><h2>Adicione este site à Tela de Início</h2><p>Toque em Compartilhar → Adicionar à Tela de Início. Depois abra pelo novo ícone e toque novamente no sino.</p><button type="button" className="booking-modal__button primary-action" onClick={() => setShowIosPushGuide(false)}>Entendi</button></section></div>}
                        {showClientNotifications && <div className="client-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowClientNotifications(false); }}><section className="client-modal client-notifications-modal" role="dialog" aria-modal="true" aria-labelledby="client-notifications-title"><button className="client-modal__close" type="button" onClick={() => setShowClientNotifications(false)}>×</button><div className="client-notifications-modal__header"><div><span className="client-modal__eyebrow">Central de notificações</span><h2 id="client-notifications-title">Notificações</h2></div>{unreadClientNotificationCount > 0 && <button type="button" onClick={() => void markAllClientNotificationsRead()}>Marcar todas como lidas</button>}</div><div className="client-notification-push-control"><div className="client-notification-push-control__copy"><strong>Ativar notificações</strong><span>{clientPushState === "active" ? "Notificações ativadas" : clientPushState === "loading" ? "Verificando status..." : clientPushState === "ios-home-screen" ? "Adicione à Tela de Início para ativar" : "Notificações desativadas"}</span></div><button type="button" role="switch" aria-checked={clientPushState === "active"} aria-label={clientPushState === "active" ? "Desativar notificações" : "Ativar notificações"} className={`client-notification-push-toggle${clientPushState === "active" ? " is-active" : ""}`} disabled={clientPushState === "loading"} onClick={() => void toggleClientPush()} /></div>{clientPushError && <p className="client-push-hint" role="status">{clientPushError}</p>}<section className="referral-state-card"><span className="client-modal__eyebrow">Indicações</span><h3>Acompanhe suas indicações e seus descontos.</h3>{activeReferrals.length ? activeReferrals.map((referral) => <article key={referral.referral_id} className="referral-state-card__item"><strong>{referral.referred_name}</strong><span className={`referral-state-badge referral-state-badge--${referral.referral_status.toLowerCase()}`}>{referral.referral_status}</span>{referral.referral_status === "REALIZADA" && (referral.reward_id ? <small>Desconto de {referral.discount_percent ?? 30}% {referral.reward_status === "reserved" ? "reservado" : "disponível"}</small> : <small>Atendimento concluído; desconto pendente de regularização.</small>)}</article>) : <p>Você não possui indicações ativas para resgatar desconto no momento. Compartilhe seu link de indicação e acompanhe por aqui o status das suas amigas indicadas.</p>}</section><div className="client-notifications-list">{clientNotifications.length ? clientNotifications.map((notification) => <button key={notification.id} type="button" className={`client-notification-item${notification.read_at ? "" : " is-unread"}`} onClick={() => openClientNotification(notification)}><strong>{notification.title}</strong><p>{notification.message}</p><small>{new Date(notification.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</small></button>) : <p className="client-account__empty">Nenhuma notificação por enquanto.</p>}</div></section></div>}
                    </header>

                    <nav className="client-desktop-sidebar" aria-label="Navegação da cliente">
                        <span className="redesign-sidebar-eyebrow">NAVEGAÇÃO</span>
                        <button type="button" className={!showClientAccount ? "is-active" : ""} aria-current={!showClientAccount ? "page" : undefined} onClick={() => { setShowClientAccount(false); window.scrollTo({top: 0, behavior: "smooth"}); }}><span aria-hidden="true">⌂</span><span>Início</span></button>
                        <button type="button" onClick={() => document.getElementById("servicos")?.scrollIntoView({behavior: "smooth", block: "start"})}><span aria-hidden="true">＋</span><span>Agendar</span></button>
                        <button type="button" className={showClientAccount && clientAccountSection === "appointments" ? "is-active" : ""} aria-current={showClientAccount && clientAccountSection === "appointments" ? "page" : undefined} onClick={openClientAppointments}><span aria-hidden="true">▣</span><span>Meus horários</span></button>
                        <button type="button" className={showClientAccount && clientAccountSection === "profile" ? "is-active" : ""} aria-current={showClientAccount && clientAccountSection === "profile" ? "page" : undefined} onClick={() => { setClientAccountSection("profile"); setShowClientAccount(true); window.scrollTo({ top: 0, behavior: "auto" }); }}><span aria-hidden="true">◉</span><span>Meu perfil</span></button>
                        <div className="redesign-sidebar-secondary"><button type="button" className={showClientAccount && clientAccountSection === "referral" ? "is-active" : ""} aria-current={showClientAccount && clientAccountSection === "referral" ? "page" : undefined} onClick={() => { setClientAccountSection("referral"); setShowClientAccount(true); window.scrollTo({ top: 0, behavior: "auto" }); void loadReferralSummary(); }}>Indicação</button><button type="button" className={showClientAccount && clientAccountSection === "waitlist" ? "is-active" : ""} aria-current={showClientAccount && clientAccountSection === "waitlist" ? "page" : undefined} onClick={() => { setClientAccountSection("waitlist"); setShowClientAccount(true); window.scrollTo({ top: 0, behavior: "auto" }); }}>Lista de espera</button></div>
                        <footer>Mirian Silva Nail Design<br/><small>Experiência feita para cuidar de você.</small></footer>
                    </nav>
                    <section className="client-redesign-heading" aria-label="Área da cliente"><span>ÁREA DA CLIENTE</span><h1>{showClientAccount ? clientAccountSection === "appointments" ? "Meus horários" : clientAccountSection === "profile" ? "Meu perfil" : clientAccountSection === "referral" ? "Indicação" : "Lista de espera" : "Início"}</h1><p>{showClientAccount ? clientAccountSection === "appointments" ? "Acompanhe seus próximos atendimentos e seu histórico." : clientAccountSection === "profile" ? "Gerencie seus dados e acesse as opções da sua conta." : clientAccountSection === "referral" ? "Acompanhe suas indicações e benefícios." : "Veja e gerencie suas solicitações de espera." : "Serviços e próximos horários em um só lugar."}</p></section>
                    <div
                        className="client-bottom-menu"
                        ref={clientMenuContainerRef}
                        onBlur={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsClientMenuOpen(false);
                        }}
                    >
                        <button
                            ref={clientMenuTriggerRef}
                            className="client-bottom-menu__trigger"
                            type="button"
                            aria-expanded={isClientMenuOpen}
                            aria-controls="client-navigation-options"
                            onClick={() => setIsClientMenuOpen((open) => !open)}
                        >Menu</button>
                        {isClientMenuOpen && <nav id="client-navigation-options" className="client-bottom-menu__options" aria-label="Navegação da cliente">
                            <header className="redesign-menu-heading"><div><span>MIRIAN SILVA NAIL DESIGN</span><h2>Menu</h2><small>CLIENTE</small></div><button className="redesign-menu-close" type="button" aria-label="Fechar menu" onClick={() => { setIsClientMenuOpen(false); clientMenuTriggerRef.current?.focus(); }}>×</button></header>
                            <button className={`client-bottom-menu__option${!showClientAccount ? " is-active" : ""}`} type="button" aria-current={!showClientAccount ? "page" : undefined} onClick={() => { setShowClientAccount(false); setIsClientMenuOpen(false); clientMenuTriggerRef.current?.focus(); window.scrollTo({top: 0, behavior: "smooth"}); }}><span aria-hidden="true">⌂</span>Início</button>
                            <button className="client-bottom-menu__option" type="button" onClick={() => { setIsClientMenuOpen(false); clientMenuTriggerRef.current?.focus(); document.getElementById("servicos")?.scrollIntoView({behavior: "smooth", block: "start"}); }}><span aria-hidden="true">＋</span>Agendar</button>
                            {(["profile", "appointments", "referral", "waitlist"] as const).map((section) => (
                                <button
                                    key={section}
                                    className={`client-bottom-menu__option${clientAccountSection === section ? " is-active" : ""}`}
                                    type="button"
                                    aria-current={clientAccountSection === section ? "page" : undefined}
                                    onClick={() => {
                                        if (section === "appointments") openClientAppointments();
                                        else {
                                            setClientAccountSection(section);
                                            setShowClientAccount(true);
                                            window.scrollTo({ top: 0, behavior: "auto" });
                                            if (section === "referral") void loadReferralSummary();
                                        }
                                        setIsClientMenuOpen(false);
                                        clientMenuTriggerRef.current?.focus();
                                    }}
                                >
                                    {section === "profile" ? "Meu perfil" : section === "appointments" ? "Meus horários" : section === "referral" ? "Indicação" : "Lista de espera"}
                                </button>
                            ))}
                    </nav>}
                    </div>

                    {clientOpportunityError && !clientOpportunityLoading && opportunityDeepLinkId && (
                        <p className="client-auth-message is-error">{clientOpportunityError}</p>
                    )}

                    <section className="client-next-appointment" aria-live="polite">
                        {nextClientAppointment ? (
                            <>
                                <div className="client-next-appointment__mobile">
                                    <p className="client-next-appointment__date">
                                        {new Date(`${nextClientAppointment.appointment_date}T12:00:00`)
                                            .toLocaleDateString("pt-BR", {weekday: "short", day: "2-digit", month: "long"})
                                            .replace(/^([^,]+),/, (_match, weekday: string) => `${weekday.replace(/\./g, "").toLocaleUpperCase("pt-BR")},`)}
                                    </p>
                                    <strong className="client-next-appointment__service">{nextClientAppointment.service_name}</strong>
                                    <p className="client-next-appointment__details">
                                        {String(nextClientAppointment.start_time).slice(0, 5)} · Status: {nextClientAppointment.confirmation_sent_at ? "Confirmado" : "Agendado"}
                                    </p>
                                    <button className="client-next-appointment__link" type="button" onClick={openClientAppointments}>
                                        Ver meus horários
                                    </button>
                                </div>
                                <p className="client-next-appointment__desktop">
                                    {nextClientAppointment.confirmation_sent_at
                                        ? `Olá, ${clientProfile.full_name}. Seu próximo agendamento está confirmado para:`
                                        : `Olá, ${clientProfile.full_name}. Seu próximo agendamento está marcado para:`}
                                </p>
                                <strong className="client-next-appointment__desktop">{formatClientUpcomingDate(nextClientAppointment.appointment_date, nextClientAppointment.start_time)}</strong>
                                <span className={`client-next-appointment__status client-next-appointment__desktop ${nextClientAppointment.confirmation_sent_at ? "is-confirmed" : "is-scheduled"}`}>
                                    {nextClientAppointment.confirmation_sent_at ? "Confirmado" : "Agendado"}
                                </span>
                            </>
                        ) : (
                            <>
                                <p>Seu próximo horário</p>
                                <strong>Você ainda não tem um agendamento próximo.</strong>
                            </>
                        )}
                    </section>

                    <section className="services" id="servicos">
                        <div className="services__grid">
                            {services.map((service, index) => (
                                <article className="service-card" key={service.name}>
                                    <span className="service-card__number">{String(index + 1).padStart(2, "0")}</span>
                                    <div className="service-card__content"><h3>{service.name}</h3>
                                    </div>
                                    <div className="service-card__footer">
                                        <div><span>Duração</span><strong>{service.duration}</strong></div>
                                        <div><span>Valor</span><strong>{service.price}</strong></div>
                                    </div>
                                    <button
                                        type="button"
                                        className="service-card__button"
                                        onClick={() => {
                                            startNewClientBooking(service.name);
                                        }}
                                        aria-label={`Agendar ${service.name}`}
                                    >
                                        Agendar
                                    </button>
                                </article>
                            ))}
                        </div>
                    </section>


                    {bookingStep === 2 && <div className="booking-modal">
                        <div className="booking-modal__content">
                            <button
                                className="booking-modal__close"
                                type="button"
                                onClick={() => {
                                    setBookingError("");
                                    setShowMonthCalendar(true);
                                    setBookingStep(1);
                                }}
                                aria-label="Fechar agenda"
                            >
                                ×
                            </button>

                            <span className="section-label">
                            {editingClientAppointment ? "Editar agendamento" : "Escolha data e horário"}
                        </span>
                            <h3>
                                {editingClientAppointment ? "Escolha o novo dia e horário" : "Quando fica melhor para você?"}
                            </h3>

                            {editingClientAppointment && (
                                <div className="client-edit-current">
                                    <span>Agendamento atual</span>
                                    <strong>
                                        {new Date(`${editingClientAppointment.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")}
                                        {" às "}
                                        {String(editingClientAppointment.start_time).slice(0, 5)}
                                    </strong>
                                </div>
                            )}

                            <div className="client-week-picker">
                                <div className="client-week-picker__top">
                                    <div className="client-week-picker__month">
                                        <strong>
                                            {parseLocalDate(selectedDate || weekReferenceDate).toLocaleDateString("pt-BR", {
                                                month: "long",
                                                year: "numeric",
                                            })}
                                        </strong>
                                        <button
                                            className="client-week-picker__calendar-button"
                                            type="button"
                                            onClick={openMonthCalendar}
                                            aria-label="Abrir calendário do mês"
                                        >
                                            📅
                                        </button>
                                    </div>

                                    <div className="client-week-picker__navs">
                                        <button
                                            className="client-week-picker__nav"
                                            type="button"
                                            onClick={() => moveBookingWeek(-1)}
                                            aria-label="Semana anterior"
                                        >
                                            ‹
                                        </button>
                                        <button
                                            className="client-week-picker__nav"
                                            type="button"
                                            onClick={() => moveBookingWeek(1)}
                                            aria-label="Próxima semana"
                                        >
                                            ›
                                        </button>
                                    </div>
                                </div>

                                {showMonthCalendar && (
                                    <div className="client-month-calendar">
                                        <div className="client-month-calendar__header">
                                            <button
                                                className="client-week-picker__nav"
                                                type="button"
                                                onClick={() => moveCalendarMonth(-1)}
                                                aria-label="Mês anterior"
                                            >
                                                ‹
                                            </button>
                                            <strong>
                                                {calendarMonth.toLocaleDateString("pt-BR", {
                                                    month: "long",
                                                    year: "numeric",
                                                })}
                                            </strong>
                                            <button
                                                className="client-week-picker__nav"
                                                type="button"
                                                onClick={() => moveCalendarMonth(1)}
                                                aria-label="Próximo mês"
                                            >
                                                ›
                                            </button>
                                        </div>

                                        <div className="client-month-calendar__weekdays">
                                            {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => (
                                                <span key={day}>{day}</span>
                                            ))}
                                        </div>

                                        <div className="client-month-calendar__grid">
                                            {getMonthCalendarCells().map((date, index) => {
                                                if (!date) {
                                                    return <span className="client-month-calendar__day is-empty" key={`empty-${index}`}/>;
                                                }

                                                const isPast = date < today;
                                                const isBlocked = isClientBookingDateBlocked(date);

                                                return (
                                                    <button
                                                        key={date}
                                                        type="button"
                                                        disabled={isPast || isBlocked}
                                                        aria-label={isBlocked ? `${parseLocalDate(date).toLocaleDateString("pt-BR")}: indisponível para agendamento` : undefined}
                                                        className={[
                                                            "client-month-calendar__day",
                                                            date === selectedDate ? "is-selected" : "",
                                                            isPast ? "is-past" : "",
                                                            isBlocked ? "is-blocked" : "",
                                                        ].filter(Boolean).join(" ")}
                                                        onClick={() => selectBookingDate(date)}
                                                    >
                                                        {parseLocalDate(date).getDate()}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div className="client-week-days">
                                    {[
                                        {dates: visibleWeekDates.slice(0, 4), rowClass: "client-week-days__row--four"},
                                        {dates: visibleWeekDates.slice(4, 7), rowClass: "client-week-days__row--three"},
                                    ].map((row, rowIndex) => (
                                        <div
                                            className={`client-week-days__row ${row.rowClass}`}
                                            key={`week-row-${rowIndex}`}
                                        >
                                            {row.dates.map((date) => {
                                                const parsed = parseLocalDate(date);
                                                const isPast = date < today;
                                                const isBlocked = isClientBookingDateBlocked(date);

                                                return (
                                                    <button
                                                        key={date}
                                                        type="button"
                                                        disabled={isPast || isBlocked}
                                                        aria-label={isBlocked ? `${parseLocalDate(date).toLocaleDateString("pt-BR")}: indisponível para agendamento` : undefined}
                                                        className={[
                                                            "client-week-day",
                                                            date === selectedDate ? "is-selected" : "",
                                                            isPast ? "is-past" : "",
                                                            isBlocked ? "is-blocked" : "",
                                                        ].filter(Boolean).join(" ")}
                                                        onClick={() => selectBookingDate(date)}
                                                    >
                                                    <span>
                                                        {parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}
                                                    </span>
                                                        <strong>
                                                            {parsed.toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})}
                                                        </strong>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>

                                <div className="client-week-times">
                                    <p className="client-week-times__title">
                                        {selectedDate
                                            ? `Horários disponíveis em ${parseLocalDate(selectedDate).toLocaleDateString("pt-BR")}`
                                            : "Escolha um dia"}
                                    </p>

                                    {bookingError && <p className="booking-modal__error">{bookingError}</p>}

                                    {isLoadingAppointments ? (
                                        <p>Carregando horários disponíveis...</p>
                                    ) : selectedDate && availableTimes.length > 0 ? (
                                        <div className="booking-times">
                                            {availableTimes.map((time) => (
                                                <button
                                                    key={time}
                                                    className={
                                                        selectedTime === time
                                                            ? "booking-time booking-time--selected"
                                                            : "booking-time"
                                                    }
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedTime(time);
                                                        setBookingError("");
                                                    }}
                                                >
                                                    {time}
                                                </button>
                                            ))}
                                        </div>
                                    ) : selectedDate ? (
                                        <div className="booking-times__empty">
                                            <strong>Nenhum horário disponível neste dia.</strong>
                                            <span>Toque em outro dia da semana para consultar os horários.</span>
                                        </div>
                                    ) : null}
                                </div>

                                <div className="client-edit-actions">
                                    <button
                                        className="booking-modal__button primary-action"
                                        type="button"
                                        disabled={!selectedDate || !selectedTime}
                                        onClick={async () => {
                                            setBookingError("");
                                            setBookingStep(4);
                                        }}
                                    >
                                        Revisar agendamento
                                    </button>

                                    {editingClientAppointment && (
                                        <button
                                            className="client-edit-cancel"
                                            type="button"
                                            disabled={isCancellingClientAppointment}
                                            onClick={() => void cancelEditingClientAppointment()}
                                        >
                                            {isCancellingClientAppointment ? "Cancelando..." : "Cancelar agendamento"}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>}


                    {bookingStep === 4 && <div className="booking-modal">
                        <div className="booking-modal__content">
                            <button className="booking-modal__close" type="button" onClick={() => {
                                setBookingError("");
                                setBookingStep(2);
                            }} aria-label="Voltar para data e horários">←
                            </button>
                            <span className="section-label">{editingClientAppointment ? "Confirmar alteração" : "Confirmação"}</span>
                            <h3>{editingClientAppointment ? "Revise o novo dia e horário" : "Revise seu agendamento"}</h3>
                            <p>
                                {editingClientAppointment
                                    ? "Confira as novas informações antes de salvar a alteração."
                                    : "Confira as informações antes de confirmar a solicitação."}
                            </p>
                            <div className="booking-modal__summary">
                                <div><span>Cliente</span><strong>{clientName}</strong></div>
                                <div><span>Telefone</span><strong>{clientPhone}</strong></div>
                                <div><span>Serviço</span><strong>{selectedService}</strong></div>
                                <div><span>Data</span><strong>{formatSelectedDate()}</strong></div>
                                <div><span>Horário</span><strong>{selectedTime}</strong></div>
                                <div className={referralDiscountAppliesToCurrentBooking ? "booking-modal__discount" : ""}>
                                    <span>Valor</span>
                                    <strong>
                                        {referralDiscountAppliesToCurrentBooking && selectedServiceDiscountedPriceCents !== null ? (
                                            <>
                                                <s>{selectedServiceInformation?.price ?? ""}</s>
                                                {formatCurrency(selectedServiceDiscountedPriceCents)}
                                            </>
                                        ) : (
                                            selectedServiceInformation?.price ?? ""
                                        )}
                                    </strong>
                                </div>
                                {referralDiscountAppliesToCurrentBooking && (
                                    <div className="booking-modal__discount">
                                        <span>Benefício de indicação</span>
                                        <strong>30% de desconto</strong>
                                    </div>
                                )}
                            </div>
                            {bookingError && <p className="booking-modal__error">{bookingError}</p>}
                            <button className="booking-modal__button primary-action" type="button" disabled={isConfirmingBooking}
                                    onClick={confirmBooking}>
                                {isConfirmingBooking
                                    ? "Salvando..."
                                    : editingClientAppointment
                                        ? "Salvar novo dia e horário"
                                        : "Confirmar agendamento"}
                            </button>
                        </div>
                    </div>}


                </div>

            ) : (
                <>
                    <div className="public-client-home" id="inicio">
                        <header className="public-client-header">
                            <a className="public-client-brand" href="#inicio" aria-label="Mirian Silva Nail Design — início">
                                <span className="public-client-brand__mark" aria-hidden="true">M</span>
                                <span><strong>Mirian Silva</strong><small>Nail Design</small></span>
                            </a>
                            <div className="public-client-header__actions">
                                <a className="public-client-admin-link" href="/admin">Login ADM</a>
                                <button className="public-client-account-link" type="button" onClick={() => openClientAuth("signup")}>Criar conta / Entrar</button>
                            </div>
                        </header>

                        <section className="public-client-main" aria-labelledby="public-client-title">
                            <header className="public-client-heading">
                                <span>ÁREA DA CLIENTE</span>
                                <h1 id="public-client-title">Início</h1>
                                <p>Serviços e próximos horários em um só lugar.</p>
                            </header>

                            <div className="public-client-grid">
                                <section className="public-services-card" id="servicos" aria-labelledby="public-services-title">
                                    <header className="public-services-card__header">
                                        <h2 id="public-services-title">Serviços em destaque</h2>
                                        <span>Conheça as opções</span>
                                    </header>
                                    {services.length ? (
                                        <div className="public-services-list">
                                            {services.map((service, index) => (
                                                <article className="public-service-row" key={service.name}>
                                                    <span className="public-service-row__icon" aria-hidden="true">{["✦", "◇", "♡"][index % 3]}</span>
                                                    <div className="public-service-row__content">
                                                        <h3>{service.name}</h3>
                                                        {service.description && <p>{service.description}</p>}
                                                        <div className="public-service-row__details">
                                                            <span>Duração <strong>{service.duration}</strong></span>
                                                            <span>Valor <strong>{service.price}</strong></span>
                                                        </div>
                                                    </div>
                                                    <button className="public-service-row__action" type="button" aria-label={`Entrar para agendar ${service.name}`} onClick={() => openClientAuth("login")}>Agendar</button>
                                                </article>
                                            ))}
                                        </div>
                                    ) : <p className="public-services-empty" role="status">Os serviços estão sendo carregados.</p>}
                                </section>

                                <aside className="public-next-appointment" aria-labelledby="public-next-appointment-title">
                                    <div className="public-next-appointment__heading">
                                        <h2 id="public-next-appointment-title">Seu próximo horário</h2>
                                        <span className="public-next-appointment__status">Acesse sua conta</span>
                                    </div>
                                    <p>Entre para consultar seus agendamentos ou escolha um serviço para começar.</p>
                                    <button type="button" onClick={() => openClientAuth("login")}>Ver meus horários</button>
                                </aside>
                            </div>

                            <footer className="public-client-footer">
                                <p><strong>Suas unhas. Sua marca.</strong><span>O detalhe que completa você</span></p>
                                <nav aria-label="Redes e contato">
                                    <a href="https://www.instagram.com/nails.mirian.silva/" target="_blank" rel="noopener noreferrer">Instagram</a>
                                    <a href="https://wa.me/5548998074518?text=Ol%C3%A1%2C%20Mirian!%20Gostaria%20de%20mais%20informa%C3%A7%C3%B5es%20sobre%20os%20servi%C3%A7os." target="_blank" rel="noopener noreferrer">WhatsApp</a>
                                </nav>
                                <small>Desenvolvido por <a href="https://www.instagram.com/msilva55048/" target="_blank" rel="noopener noreferrer">@msilva55048</a></small>
                            </footer>
                        </section>
                    </div>

                    <section className="hero legacy-public-hero" id="legacy-hero">
                        <div className="hero__overlay"/>

                        <header className="navbar">
                            <a className="brand" href="#inicio">
                                <span className="brand__symbol">
                                    <img
                                        src="/logo-mirian.png"
                                        alt="Logo Mirian Silva Nail Design"
                                        style={{
                                            width: "100%",
                                            height: "100%",
                                            objectFit: "cover",
                                            borderRadius: "50%",
                                            display: "block",
                                        }}
                                    />
                                </span>
                                <span className="brand__text">
                                    <strong>Mirian Silva</strong>
                                    <small>Nail Design</small>
                                </span>
                            </a>

                            <a className="navbar__button" href="/admin">
                                Login ADM
                            </a>
                        </header>

                        <div className="hero__content">
                            <span className="hero__eyebrow">Beleza em cada detalhe</span>
                            <h1>Mirian Silva<span>Nail Design</span></h1>
                            <p>Cuidados exclusivos para unhas elegantes, saudáveis e cheias de personalidade.</p>

                            <div className="hero__actions">
                                <button
                                    className="button button--primary"
                                    type="button"
                                    onClick={() => openClientAuth("signup")}
                                >
                                    Criar conta / Entrar
                                </button>

                                <a
                                    className="button button--instagram"
                                    href="https://www.instagram.com/nails.mirian.silva/"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    Instagram
                                </a>

                                <a
                                    className="button button--whatsapp"
                                    href="https://wa.me/5548998074518?text=Olá%2C%20Mirian!%20Gostaria%20de%20mais%20informações%20sobre%20os%20serviços."
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    WhatsApp
                                </a>
                            </div>

                            <div
                                style={{
                                    marginTop: "42px",
                                    paddingTop: "26px",
                                    textAlign: "center",
                                }}
                            >
                                <strong
                                    style={{
                                        display: "block",
                                        fontFamily:
                                            '"Cormorant Garamond", Georgia, "Times New Roman", serif',
                                        fontSize:
                                            "clamp(1.75rem, 6.4vw, 3.2rem)",
                                        fontWeight: 500,
                                        fontStyle: "italic",
                                        letterSpacing: "-0.015em",
                                        lineHeight: 1.02,
                                        color: "#c77f91",
                                    }}
                                >
                                    Suas unhas. Sua marca.
                                </strong>

                                <span
                                    style={{
                                        display: "block",
                                        marginTop: "16px",
                                        fontSize:
                                            "clamp(1.18rem, 4.3vw, 1.48rem)",
                                        fontWeight: 800,
                                        letterSpacing: "0.02em",
                                        lineHeight: 1.3,
                                        color: "#6d4a55",
                                    }}
                                >
                                    O detalhe que completa você
                                </span>
                            </div>

                            <div
                                style={{
                                    marginTop: "34px",
                                    paddingTop: "18px",
                                    textAlign: "center",
                                    color: "#000000",
                                    fontSize: "clamp(0.95rem, 3.2vw, 1.08rem)",
                                    fontWeight: 700,
                                    letterSpacing: "0.02em",
                                    lineHeight: 1.3,
                                }}
                            >
                                Desenvolvido por{" "}
                                <a
                                    href="https://www.instagram.com/msilva55048/"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                        color: "inherit",
                                        textDecoration: "none",
                                        fontWeight: "inherit",
                                    }}
                                >
                                    @msilva55048
                                </a>
                            </div>
                        </div>

                        <div className="hero__decoration hero__decoration--one"/>
                        <div className="hero__decoration hero__decoration--two"/>
                    </section>
                </>
            )}


            {showClientAuth && (
                <div className="client-modal-backdrop" onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setShowClientAuth(false);
                }}>
                    <section className="client-modal client-modal--auth">
                        <button className="client-modal__close" type="button" onClick={() => setShowClientAuth(false)}>×</button>
                        <span className="client-modal__eyebrow">Área da cliente</span>
                        <h2>{clientAuthMode === "login" ? "Entrar na sua conta" : "Criar sua conta"}</h2>
                        <p>
                            {clientAuthMode === "login"
                                ? "Acesse seus agendamentos usando seu e-mail e senha."
                                : "Crie sua conta para manter seus agendamentos vinculados ao seu perfil."}
                        </p>
                        {pendingReferralCode && clientAuthMode === "signup" && (
                            <p className="client-referral-invite">
                                Você recebeu uma indicação. Crie sua conta por aqui para que a Mirian registre a indicação corretamente.
                            </p>
                        )}

                        <div className="client-auth-tabs">
                            <button
                                className={clientAuthMode === "login" ? "is-active" : ""}
                                type="button"
                                onClick={() => {
                                    setClientAuthMode("login");
                                    setShowAuthPassword(false);
                                    resetAuthMessages();
                                }}
                            >
                                Entrar
                            </button>
                            <button
                                className={clientAuthMode === "signup" ? "is-active" : ""}
                                type="button"
                                onClick={() => {
                                    setClientAuthMode("signup");
                                    setShowAuthPassword(false);
                                    resetAuthMessages();
                                }}
                            >
                                Criar conta
                            </button>
                        </div>

                        <form className="client-auth-form" onSubmit={submitClientAuth}>
                            {clientAuthMode === "signup" && (
                                <>
                                    <label>
                                        Nome completo
                                        <input
                                            value={authFullName}
                                            onChange={(event) => setAuthFullName(event.target.value)}
                                            autoComplete="name"
                                            maxLength={80}
                                            required
                                        />
                                    </label>
                                    <label>
                                        Telefone / WhatsApp
                                        <input
                                            type="tel"
                                            inputMode="numeric"
                                            value={authPhone}
                                            onChange={(event) => setAuthPhone(formatBrazilianPhone(event.target.value))}
                                            placeholder="(00) 00000-0000"
                                            maxLength={15}
                                            autoComplete="tel"
                                            required
                                        />
                                    </label>
                                </>
                            )}

                            <label>
                                E-mail
                                <input
                                    type="email"
                                    value={authEmail}
                                    onChange={(event) => setAuthEmail(event.target.value)}
                                    autoComplete="email"
                                    required
                                />
                            </label>

                            <label>
                                Senha
                                <div className="client-password-field">
                                    <input
                                        type={showAuthPassword ? "text" : "password"}
                                        value={authPassword}
                                        onChange={(event) => setAuthPassword(event.target.value)}
                                        autoComplete={clientAuthMode === "login" ? "current-password" : "new-password"}
                                        minLength={6}
                                        required
                                    />
                                    <button
                                        className="client-password-toggle"
                                        type="button"
                                        onClick={() => setShowAuthPassword((current) => !current)}
                                        aria-label={showAuthPassword ? "Ocultar senha" : "Mostrar senha"}
                                    >
                                        {showAuthPassword ? "Ocultar" : "Mostrar"}
                                    </button>
                                </div>
                            </label>

                            {clientAuthMode === "login" && (
                                <button
                                    className="client-forgot-password"
                                    type="button"
                                    onClick={openPasswordRecoveryRequest}
                                >
                                    Esqueci minha senha
                                </button>
                            )}

                            {authError && <p className="client-auth-message is-error">{authError}</p>}
                            {authSuccess && <p className="client-auth-message is-success">{authSuccess}</p>}

                            <button className="client-auth-submit" type="submit" disabled={isSubmittingAuth}>
                                {isSubmittingAuth
                                    ? "Aguarde..."
                                    : clientAuthMode === "login"
                                        ? "Entrar"
                                        : "Criar minha conta"}
                            </button>
                        </form>
                    </section>
                </div>
            )}

            {showPasswordRecoveryRequest && (
                <div
                    className="client-modal-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closePasswordRecoveryRequest();
                        }
                    }}
                >
                    <section className="client-modal">
                        <button
                            className="client-modal__close"
                            type="button"
                            onClick={closePasswordRecoveryRequest}
                            disabled={isSendingRecoveryEmail}
                        >
                            ×
                        </button>

                        <span className="client-modal__eyebrow">
                            Recuperar senha
                        </span>
                        <h2>Esqueceu sua senha?</h2>
                        <p>
                            Informe o mesmo e-mail usado no cadastro. Enviaremos
                            um link para você criar uma nova senha.
                        </p>

                        <form
                            className="client-auth-form"
                            onSubmit={submitPasswordRecoveryRequest}
                        >
                            <label>
                                E-mail
                                <input
                                    type="email"
                                    value={recoveryEmail}
                                    onChange={(event) =>
                                        setRecoveryEmail(event.target.value)
                                    }
                                    autoComplete="email"
                                    required
                                    autoFocus
                                />
                            </label>

                            {recoveryRequestError && (
                                <p className="client-auth-message is-error">
                                    {recoveryRequestError}
                                </p>
                            )}

                            {recoveryRequestSuccess && (
                                <p className="client-auth-message is-success">
                                    {recoveryRequestSuccess}
                                </p>
                            )}

                            <div className="client-recovery-actions">
                                <button
                                    className="client-auth-submit"
                                    type="submit"
                                    disabled={isSendingRecoveryEmail}
                                >
                                    {isSendingRecoveryEmail
                                        ? "Enviando..."
                                        : "Enviar link de recuperação"}
                                </button>

                                <button
                                    className="client-recovery-secondary"
                                    type="button"
                                    disabled={isSendingRecoveryEmail}
                                    onClick={() => {
                                        closePasswordRecoveryRequest();
                                        openClientAuth("login");
                                    }}
                                >
                                    Voltar para o login
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}

            {showPasswordRecoveryReset && (
                <div className="client-modal-backdrop">
                    <section className="client-modal">
                        <span className="client-modal__eyebrow">
                            Nova senha
                        </span>
                        <h2>Crie sua nova senha</h2>
                        <p>
                            Escolha uma nova senha com pelo menos 6 caracteres.
                        </p>

                        <form
                            className="client-auth-form"
                            onSubmit={submitPasswordRecoveryReset}
                        >
                            <label>
                                Nova senha
                                <div className="client-password-field">
                                    <input
                                        type={
                                            showRecoveryPassword
                                                ? "text"
                                                : "password"
                                        }
                                        value={recoveryNewPassword}
                                        onChange={(event) =>
                                            setRecoveryNewPassword(
                                                event.target.value,
                                            )
                                        }
                                        autoComplete="new-password"
                                        minLength={6}
                                        required
                                    />
                                    <button
                                        className="client-password-toggle"
                                        type="button"
                                        onClick={() =>
                                            setShowRecoveryPassword(
                                                (current) => !current,
                                            )
                                        }
                                    >
                                        {showRecoveryPassword
                                            ? "Ocultar"
                                            : "Mostrar"}
                                    </button>
                                </div>
                            </label>

                            <label>
                                Confirmar nova senha
                                <input
                                    type={
                                        showRecoveryPassword
                                            ? "text"
                                            : "password"
                                    }
                                    value={recoveryConfirmPassword}
                                    onChange={(event) =>
                                        setRecoveryConfirmPassword(
                                            event.target.value,
                                        )
                                    }
                                    autoComplete="new-password"
                                    minLength={6}
                                    required
                                />
                            </label>

                            {recoveryResetError && (
                                <p className="client-auth-message is-error">
                                    {recoveryResetError}
                                </p>
                            )}

                            {recoveryResetSuccess && (
                                <p className="client-auth-message is-success">
                                    {recoveryResetSuccess}
                                </p>
                            )}

                            {!recoveryResetSuccess ? (
                                <button
                                    className="client-auth-submit"
                                    type="submit"
                                    disabled={isUpdatingRecoveryPassword}
                                >
                                    {isUpdatingRecoveryPassword
                                        ? "Salvando..."
                                        : "Salvar nova senha"}
                                </button>
                            ) : (
                                <div className="client-recovery-success-actions">
                                    <button
                                        className="client-auth-submit"
                                        type="button"
                                        onClick={() => {
                                            closePasswordRecoveryReset();
                                            setShowClientAccount(true);
                                        }}
                                    >
                                        Ir para minha conta
                                    </button>
                                </div>
                            )}
                        </form>
                    </section>
                </div>
            )}

            {showClientAccount && clientUserId && !hasOpportunityDeepLink && (
                <div className="client-modal-backdrop client-account-screen-backdrop" onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setShowClientAccount(false);
                }}>
                    <section className="client-modal client-modal--account">
                        <button className="client-modal__close" type="button" onClick={() => setShowClientAccount(false)}>×</button>
                        <span className="client-modal__eyebrow">Minha conta</span>
                        <h2>{clientProfile ? `Olá, ${clientProfile.full_name.split(/\s+/)[0]}!` : "Sua conta"}</h2>


                        {isLoadingClientAccount ? (
                            <div className="client-account__empty">Carregando sua conta...</div>
                        ) : clientProfile ? (
                            <>
                                {clientAccountSection === "profile" && (
                                <div className="client-account__profile">
                                    <ProfilePhoto profileId={clientProfile.id} name={clientProfile.full_name} path={clientProfile.profile_photo_path} editable onSaved={(path) => setClientProfile((current) => current ? {...current, profile_photo_path: path} : current)} size={84} />
                                    <div><span>Nome</span><strong>{clientProfile.full_name}</strong></div>
                                    <div><span>Telefone</span><strong>{formatBrazilianPhone(clientProfile.phone)}</strong></div>
                                    <div><span>E-mail</span><strong>{clientProfile.email || clientUserEmail}</strong></div>
                                    <div className="client-push-settings"><strong>Notificações push</strong><span>{clientPushState === "active" ? "Ativadas" : clientPushState === "ios-home-screen" ? "Adicione à Tela de Início para ativar" : clientPushState === "unsupported" ? "Indisponíveis neste navegador" : clientPushState === "blocked" ? "Bloqueadas no navegador" : "Desativadas"}</span><button type="button" onClick={() => { if (clientPushState !== "loading") void toggleClientPush(); }}>{clientPushState === "active" ? "Desativar" : "Ativar"}</button></div>
                                </div>
                                )}

                                {clientAccountSection === "referral" && referralSummary && (
                                    <div
                                        className={`client-account__referral-summary${
                                            referralSummary.reward_status === "available"
                                                ? " is-ready"
                                                : referralSummary.reward_status === "reserved"
                                                    ? " is-reserved"
                                                    : ""
                                        }`}
                                    >
                                        <strong>Indique uma amiga e ganhe 30% de desconto na sua próxima manutenção.</strong>
                                        {referralSummary.reward_status === "available" ? (
                                            <p>
                                                Seu desconto de 30% está disponível e será aplicado automaticamente na sua próxima manutenção. Depois de usar, você poderá conquistar outro indicando uma nova amiga.
                                            </p>
                                        ) : referralSummary.reward_status === "reserved" ? (
                                            <p>
                                                Seu desconto de 30% já está reservado para o próximo agendamento. Ele será consumido somente quando esse atendimento for realizado.
                                            </p>
                                        ) : referralSummary.pending_referrals > 0 ? (
                                            <p>
                                                Você tem {referralSummary.pending_referrals === 1 ? "uma amiga" : `${referralSummary.pending_referrals} amigas`} indicada{referralSummary.pending_referrals === 1 ? "" : "s"}. O desconto será liberado quando ela realizar o atendimento.
                                            </p>
                                        ) : (
                                            <p>
                                                Compartilhe seu link pelo WhatsApp. Quando a nova cliente agendar e realizar o serviço, você recebe 30% na próxima manutenção.
                                            </p>
                                        )}
                                    </div>
                                )}

                                {clientAccountSection === "referral" && <button
                                    className="client-account__referral-button"
                                    type="button"
                                    disabled={isLoadingReferralSummary}
                                    onClick={() => void shareReferralOnWhatsApp()}
                                >
                                    Indicação
                                </button>}

                                {clientAccountSection === "profile" && <div className="client-account__actions">
                                    <button
                                        className="client-account__edit-profile"
                                        type="button"
                                        onClick={openClientProfileEditor}
                                    >
                                        <span className="client-account__edit-profile-icon">✎</span>
                                        <span>
                                            <strong>Editar perfil</strong>
                                            <small>Nome, telefone, e-mail e senha</small>
                                        </span>
                                        <span className="client-account__edit-profile-arrow">›</span>
                                    </button>
                                </div>}

                                {clientAccountSection === "appointments" && <section className="client-account__section" id="client-account-appointments">
                                    <div className="client-appointment-group"><h3 className="client-account__section-title">Próximos horários</h3>{renderClientAppointmentCards(clientAppointments.filter(isClientAppointmentEditable))}</div>
                                    <div className="client-appointment-group"><h3 className="client-account__section-title">Histórico</h3>{renderClientAppointmentCards(clientAppointments.filter((appointment) => !isClientAppointmentEditable(appointment)))}</div>
                                </section>}

                                {clientAccountSection === "waitlist" && (
                                    <section className="client-account__section">
                                        <h3 className="client-account__section-title">Lista de espera</h3>
                                        <ServicePicker services={clientWaitlistServices} value={clientWaitlistServiceId} onChange={(value) => { setClientWaitlistServiceId(value); setClientWaitlistError(""); }} />
                                        <div className="client-month-calendar client-waitlist-calendar">
                                            <div className="client-month-calendar__header">
                                                <button className="client-week-picker__nav" type="button" onClick={() => setClientWaitlistMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mês anterior">‹</button>
                                                <strong>{clientWaitlistMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                                <button className="client-week-picker__nav" type="button" onClick={() => setClientWaitlistMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Próximo mês">›</button>
                                            </div>
                                            <div className="client-month-calendar__weekdays">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => <span key={day}>{day}</span>)}</div>
                                            <div className="client-month-calendar__grid">
                                                {Array.from({length: clientWaitlistMonth.getDay()}, (_, index) => <span key={`empty-${index}`} />)}
                                                {Array.from({length: new Date(clientWaitlistMonth.getFullYear(), clientWaitlistMonth.getMonth() + 1, 0).getDate()}, (_, index) => {
                                                    const date = formatDateForInput(new Date(clientWaitlistMonth.getFullYear(), clientWaitlistMonth.getMonth(), index + 1));
                                                    const isPast = date < formatDateForInput(new Date());
                                                    const isBlocked = isClientBookingDateBlocked(date);
                                                    return <button key={date} type="button" disabled={isPast || isBlocked} className={["client-month-calendar__day", clientWaitlistDate === date ? "is-selected" : "", isPast ? "is-past" : "", isBlocked ? "is-blocked" : ""].filter(Boolean).join(" ")} onClick={() => { setClientWaitlistDate(date); setClientWaitlistError(""); }}>{index + 1}</button>;
                                                })}
                                            </div>
                                        </div>
                                        {clientWaitlistDate && <p>Seu interesse será considerado de {getWaitlistWeek(clientWaitlistDate).start} até {getWaitlistWeek(clientWaitlistDate).end}.</p>}
                                        {clientWaitlistError && <p className="client-auth-message is-error">{clientWaitlistError}</p>}
                                        {clientWaitlistMessage && <p className="client-auth-message is-success">{clientWaitlistMessage}</p>}
                                        <button type="button" className="client-account__referral-button client-waitlist-submit-button" disabled={clientWaitlistSaving || !clientWaitlistServiceId || !clientWaitlistDate} onClick={() => void createClientWaitlistRequest()}>{clientWaitlistSaving ? "Entrando..." : "Entrar na lista de espera"}</button>
                                        <h4>Minhas solicitações</h4>
                                        {clientWaitlistLoading ? <p>Carregando...</p> : clientWaitlistRequests.filter((request) => request.status === "active").length === 0 ? <div className="client-account__empty">Nenhuma solicitação encontrada.</div> : clientWaitlistRequests.filter((request) => request.status === "active").map((request) => <article className="client-waitlist-request" key={request.id}><strong>{request.service_name_snapshot}</strong><span>Data: {new Date(`${request.selected_date}T12:00:00`).toLocaleDateString("pt-BR")}</span><span>Semana: {new Date(`${request.week_start}T12:00:00`).toLocaleDateString("pt-BR")} a {new Date(`${request.week_end}T12:00:00`).toLocaleDateString("pt-BR")}</span><span>Na lista de espera</span><button type="button" onClick={() => void cancelClientWaitlistRequest(request)}>Sair da lista</button></article>)}
                                    </section>
                                )}

                                {clientAccountSection === "profile" && <button
                                    className="client-account__logout"
                                    type="button"
                                    onClick={() => void logoutClient()}
                                >
                                    Sair da conta
                                </button>}
                            </>
                        ) : (
                            <div className="client-account__empty">
                                Sua conta está autenticada, mas o perfil ainda não foi vinculado. Saia e entre novamente; se continuar, fale com a Mirian.
                            </div>
                        )}
                    </section>
                </div>
            )}

            {showClientProfileEditor && clientProfile && (
                <div
                    className="client-modal-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeClientProfileEditor();
                        }
                    }}
                >
                    <section className="client-modal client-profile-editor">
                        <button
                            className="client-modal__close"
                            type="button"
                            onClick={closeClientProfileEditor}
                            aria-label="Fechar edição do perfil"
                        >
                            ×
                        </button>

                        <span className="client-modal__eyebrow">Meu perfil</span>
                        <h2>Editar perfil</h2>

                        <form
                            className="client-profile-editor__form"
                            onSubmit={saveClientProfileChanges}
                        >
                            <label>
                                Nome completo
                                <input
                                    value={profileEditName}
                                    onChange={(event) =>
                                        setProfileEditName(event.target.value)
                                    }
                                    autoComplete="name"
                                    maxLength={80}
                                    required
                                />
                            </label>

                            <label>
                                Telefone / WhatsApp
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    value={profileEditPhone}
                                    onChange={(event) =>
                                        setProfileEditPhone(
                                            formatBrazilianPhone(
                                                event.target.value,
                                            ),
                                        )
                                    }
                                    placeholder="(00) 00000-0000"
                                    maxLength={15}
                                    autoComplete="tel"
                                    required
                                />
                            </label>

                            <label>
                                E-mail
                                <input
                                    type="email"
                                    value={profileEditEmail}
                                    onChange={(event) =>
                                        setProfileEditEmail(event.target.value)
                                    }
                                    autoComplete="email"
                                    required
                                />
                            </label>

                            <label>
                                Nova senha
                                <small className="client-profile-editor__hint">
                                    Deixe em branco para manter a senha atual.
                                </small>

                                <div className="client-password-field">
                                    <input
                                        type={
                                            showProfileEditPassword
                                                ? "text"
                                                : "password"
                                        }
                                        value={profileEditPassword}
                                        onChange={(event) =>
                                            setProfileEditPassword(
                                                event.target.value,
                                            )
                                        }
                                        autoComplete="new-password"
                                        minLength={6}
                                        placeholder="Nova senha"
                                    />

                                    <button
                                        className="client-password-toggle"
                                        type="button"
                                        onClick={() =>
                                            setShowProfileEditPassword(
                                                (current) => !current,
                                            )
                                        }
                                    >
                                        {showProfileEditPassword
                                            ? "Ocultar"
                                            : "Mostrar"}
                                    </button>
                                </div>
                            </label>

                            <label>
                                Confirmar nova senha
                                <input
                                    type={
                                        showProfileEditPassword
                                            ? "text"
                                            : "password"
                                    }
                                    value={profileEditPasswordConfirm}
                                    onChange={(event) =>
                                        setProfileEditPasswordConfirm(
                                            event.target.value,
                                        )
                                    }
                                    autoComplete="new-password"
                                    minLength={6}
                                    placeholder="Repita a nova senha"
                                />
                            </label>

                            {profileEditError && (
                                <p className="client-auth-message is-error">
                                    {profileEditError}
                                </p>
                            )}

                            {profileEditSuccess && (
                                <p className="client-auth-message is-success">
                                    {profileEditSuccess}
                                </p>
                            )}

                            <div className="client-profile-editor__actions">
                                <button
                                    type="submit"
                                    className="client-profile-editor__save"
                                    disabled={isSavingProfileEdit}
                                >
                                    {isSavingProfileEdit
                                        ? "Salvando..."
                                        : "Salvar alterações"}
                                </button>

                                <button
                                    type="button"
                                    className="client-profile-editor__cancel"
                                    onClick={closeClientProfileEditor}
                                    disabled={isSavingProfileEdit}
                                >
                                    Cancelar
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
            <div className="client-fixed-bottom-bar" aria-hidden="true" />
        </main>
    );
}


type AdminAppointment = {
    id: string;
    client_id?: string | null;
    client_name: string;
    client_phone: string;
    client_email: string | null;
    musical_taste: string | null;
    service_name: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    price_cents: number | null;
    original_price_cents?: number | null;
    referral_discount_percent?: number | null;
    referral_reward_id?: string | null;
    is_referred_first_appointment?: boolean | null;
    is_paid?: boolean | null;
    client_hidden: boolean;
    confirmation_sent_at?: string | null;
    status: "pending" | "confirmed" | "completed" | "cancelled" | "no-show";
    created_at: string;
};

type AdminScheduleBlock = {
    id: string;
    block_date: string;
    start_time: string;
    end_time: string;
    reason: string | null;
    created_at: string;
    is_personal_commitment?: boolean;
};

type AdminServiceSetting = {
    id: number;
    name: string;
    description: string;
    duration_minutes: number;
    price_cents: number;
    display_order: number;
};


type AdminClient = {
    key: string;
    name: string;
    phone: string;
    email: string;
    musicalTaste: string;
    appointments: AdminAppointment[];
    lastAppointment: AdminAppointment | null;
    nextAppointment: AdminAppointment | null;
};

type AdminSwapStep = "first" | "second" | "confirm";

type ClientAnamnesisForm = {
    profession: string;
    workSchedule: string;
    birthDate: string;
    referral: string;
    diabetes: string;
    bariatric: string;
    chemotherapy: string;
    thyroid: string;
    nailBiting: string;
    allergies: string;
    continuousMedication: string;
    cleaningProducts: string;
};

const emptyClientAnamnesis: ClientAnamnesisForm = {
    profession: "",
    workSchedule: "",
    birthDate: "",
    referral: "",
    diabetes: "",
    bariatric: "",
    chemotherapy: "",
    thyroid: "",
    nailBiting: "",
    allergies: "",
    continuousMedication: "",
    cleaningProducts: "",
};

type ClientProfile = {
    id: string;
    full_name: string;
    phone: string;
    email: string | null;
    musical_taste?: string | null;
    phone_digits?: string;
    user_id?: string | null;
    created_at?: string;
    updated_at?: string;
    profile_photo_path?: string | null;
};

type AdminBookingClient = {
    key: string;
    profileId: string | null;
    name: string;
    phone: string;
    email: string;
    userId?: string | null;
};

type NailRecordPhoto = {
    id: string;
    nail_record_id: string;
    photo_path: string;
    created_at: string;
    signedUrl?: string;
};

type NailRecord = {
    id: string;
    client_id: string;
    notes: string | null;
    created_at: string;
    photos: NailRecordPhoto[];
};



const adminSevenDaysOnlyStyles = `
/* Apenas ADM > Agendamentos */
.admin-agenda-date-picker__week-days--seven {
    display: grid !important;
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 3px !important;
    width: 100% !important;
}

.admin-agenda-date-picker__week-days--seven .client-week-day {
    width: 100% !important;
    min-width: 0 !important;
    padding: 8px 2px !important;
    border-radius: 10px !important;
    box-sizing: border-box !important;
}

.admin-agenda-date-picker__week-days--seven .client-week-day span {
    font-size: .68rem !important;
    white-space: nowrap;
}

.admin-agenda-date-picker__week-days--seven .client-week-day strong {
    margin-top: 2px !important;
    font-size: .74rem !important;
    white-space: nowrap;
}

/* Mesmo destaque visual usado no painel da cliente. */
.admin-agenda-date-picker__week-days--seven .client-week-day.is-selected,
.admin-manual-week-days--seven .admin-manual-week-day.is-selected {
    border-color: #9a5368 !important;
    background: #f7e9ed !important;
    color: #6d3445 !important;
    box-shadow: 0 0 0 2px rgba(154, 83, 104, .12) !important;
}

.admin-agenda-date-picker__week-days--seven .client-week-day.is-selected span,
.admin-manual-week-days--seven .admin-manual-week-day.is-selected span {
    color: #9a5368 !important;
}

/* Apenas ADM > Novo agendamento */
.admin-manual-week-days--seven {
    display: grid !important;
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 3px !important;
    width: 100% !important;
}

.admin-manual-week-days--seven .admin-manual-week-day {
    width: 100% !important;
    min-width: 0 !important;
    padding: 8px 2px !important;
    border-radius: 10px !important;
    box-sizing: border-box !important;
}

.admin-manual-week-days--seven .admin-manual-week-day span {
    font-size: .68rem !important;
    white-space: nowrap;
}

.admin-manual-week-days--seven .admin-manual-week-day strong {
    margin-top: 2px !important;
    font-size: .76rem !important;
    white-space: nowrap;
}

@media (max-width: 420px) {
    .admin-agenda-date-picker__week-days--seven,
    .admin-manual-week-days--seven {
        gap: 2px !important;
    }

    .admin-agenda-date-picker__week-days--seven .client-week-day,
    .admin-manual-week-days--seven .admin-manual-week-day {
        padding: 7px 1px !important;
    }

    .admin-agenda-date-picker__week-days--seven .client-week-day span,
    .admin-manual-week-days--seven .admin-manual-week-day span {
        font-size: .55rem !important;
    }

    .admin-agenda-date-picker__week-days--seven .client-week-day strong,
    .admin-manual-week-days--seven .admin-manual-week-day strong {
        font-size: .68rem !important;
    }
}
`;


const adminAgendaMonthSameSizeStyles = `
/* Calendário mensal de Agendamentos com o mesmo envelope útil do Novo agendamento. */
.admin-agenda-month-calendar--same-as-manual {
    width: calc(100% - 36px) !important;
    max-width: calc(100% - 36px) !important;
    min-width: 0 !important;
    margin: 0 auto !important;
    box-sizing: border-box !important;
    overflow: hidden !important;
}

.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__header,
.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__weekdays,
.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__grid {
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    box-sizing: border-box !important;
}

.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__weekdays,
.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__grid {
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 5px !important;
}

.admin-agenda-month-calendar--same-as-manual .admin-manual-month-calendar__grid button {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
    padding: 0 !important;
    box-sizing: border-box !important;
    aspect-ratio: 1 / 1 !important;
}

@media (max-width: 520px) {
    .admin-agenda-month-calendar--same-as-manual {
        width: calc(100% - 36px) !important;
        max-width: calc(100% - 36px) !important;
    }
}
`;


const adminMatchedCalendarAndWeekStyles = `
/* Agendamentos e Novo agendamento: calendário mensal exatamente do mesmo tamanho. */
.admin-month-calendar--same-size {
    width: min(320px, calc(100vw - 92px)) !important;
    max-width: 100% !important;
    min-width: 0 !important;
    margin: 12px auto 0 !important;
    box-sizing: border-box !important;
}

.admin-month-calendar--same-size .admin-manual-month-calendar__header,
.admin-month-calendar--same-size .admin-manual-month-calendar__weekdays,
.admin-month-calendar--same-size .admin-manual-month-calendar__grid {
    width: 100% !important;
    min-width: 0 !important;
    box-sizing: border-box !important;
}

.admin-month-calendar--same-size .admin-manual-month-calendar__weekdays,
.admin-month-calendar--same-size .admin-manual-month-calendar__grid {
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 5px !important;
}

.admin-month-calendar--same-size .admin-manual-month-calendar__grid button {
    width: 100% !important;
    min-width: 0 !important;
    max-width: 100% !important;
    padding: 0 !important;
    aspect-ratio: 1 / 1 !important;
    box-sizing: border-box !important;
}

/* Os 7 dias ficam abaixo do calendário e um pouco maiores, como no formato anterior. */
.admin-manual-week-days--seven {
    width: 100% !important;
    grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
    gap: 4px !important;
    margin-top: 14px !important;
}

.admin-manual-week-days--seven .admin-manual-week-day {
    min-width: 0 !important;
    min-height: 76px !important;
    padding: 9px 2px !important;
    display: flex !important;
    flex-direction: column !important;
    align-items: center !important;
    justify-content: center !important;
    border-radius: 12px !important;
    box-sizing: border-box !important;
}

.admin-manual-week-days--seven .admin-manual-week-day span {
    font-size: .60rem !important;
    line-height: 1.1 !important;
    white-space: nowrap !important;
}

.admin-manual-week-days--seven .admin-manual-week-day strong {
    margin-top: 6px !important;
    font-size: .78rem !important;
    line-height: 1.1 !important;
    white-space: nowrap !important;
}

@media (max-width: 390px) {
    .admin-month-calendar--same-size {
        width: min(300px, calc(100vw - 84px)) !important;
    }

    .admin-manual-week-days--seven {
        gap: 3px !important;
    }

    .admin-manual-week-days--seven .admin-manual-week-day {
        min-height: 70px !important;
        padding: 8px 1px !important;
    }

    .admin-manual-week-days--seven .admin-manual-week-day span {
        font-size: .56rem !important;
    }

    .admin-manual-week-days--seven .admin-manual-week-day strong {
        font-size: .72rem !important;
    }
}
`;

const adminStyles = `
.admin-page {
    min-height: 100vh;
    background:
        radial-gradient(circle at top left, rgba(216, 172, 184, 0.22), transparent 32rem),
        #f8f4f5;
    color: #251c1f;
    font-family: Arial, sans-serif;
}

.admin-login {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 24px;
}

.admin-login__card {
    width: min(100%, 430px);
    background: rgba(255, 255, 255, 0.96);
    border: 1px solid rgba(125, 78, 91, 0.14);
    border-radius: 24px;
    padding: 34px;
    box-shadow: 0 24px 70px rgba(83, 48, 58, 0.16);
}

.admin-login__brand {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 28px;
}

.admin-login__logo {
    width: 54px;
    height: 54px;
    display: block;
    object-fit: contain;
    flex: 0 0 54px;
}

.admin-login__brand strong,
.admin-login__brand span {
    display: block;
}

.admin-login__brand span {
    margin-top: 4px;
    color: #80666e;
    font-size: 0.88rem;
}

.admin-login h1 {
    margin: 0 0 8px;
    font-size: 1.75rem;
}

.admin-login > .admin-login__card > p {
    margin: 0 0 24px;
    color: #765f66;
    line-height: 1.5;
}

.admin-field {
    display: grid;
    gap: 8px;
    margin-bottom: 17px;
}

.admin-field label {
    font-weight: 700;
    font-size: 0.92rem;
}

.admin-field input,
.admin-toolbar input,
.admin-toolbar select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 12px;
    background: #fff;
    padding: 13px 14px;
    font: inherit;
    color: #251c1f;
}

.admin-field input:focus,
.admin-toolbar input:focus,
.admin-toolbar select:focus {
    outline: 2px solid rgba(184, 120, 139, 0.26);
    border-color: #a96679;
}

.admin-primary-button,
.admin-secondary-button,
.admin-action {
    border: 0;
    border-radius: 12px;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
    transition: transform 0.16s ease, opacity 0.16s ease;
}

.admin-primary-button:hover,
.admin-secondary-button:hover,
.admin-action:hover {
    transform: translateY(-2px);
}

.admin-primary-button {
    width: 100%;
    padding: 14px 18px;
    background: var(--color-primary-action);
    color: white;
}

.admin-primary-button:disabled,
.admin-action:disabled {
    opacity: 0.6;
    cursor: wait;
}

.admin-login__error,
.admin-panel__error {
    border-radius: 12px;
    padding: 12px 14px;
    background: #fff0f1;
    color: #a02f3d;
    margin: 0 0 16px;
}

.admin-panel {
    width: min(1240px, calc(100% - 32px));
    margin: 0 auto;
    padding: 24px 0 64px;
}

.admin-header {
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 20px;
    margin-bottom: 22px;
    padding: 16px 18px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.9);
    box-shadow: 0 10px 30px rgba(83, 48, 58, 0.08);
    backdrop-filter: blur(12px);
}

.admin-header h1 {
    margin: 0;
    font-size: clamp(1.55rem, 3vw, 2.35rem);
}

.admin-header p {
    margin: 6px 0 0;
    color: #765f66;
}

.admin-secondary-button {
    padding: 11px 16px;
    background: #fff;
    color: #6d3445;
    border: 1px solid #d7c0c7;
}

.admin-toolbar {
    display: grid;
    grid-template-columns: minmax(240px, 1fr) 210px 180px;
    gap: 12px;
    padding: 14px;
    margin-bottom: 16px;
    background: rgba(255, 255, 255, 0.94);
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 16px;
    box-shadow: 0 8px 24px rgba(83, 48, 58, 0.05);
}

.admin-list {
    display: grid;
    gap: 14px;
}

.admin-appointment {
    background: white;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 20px;
    padding: 20px;
    box-shadow: 0 12px 35px rgba(83, 48, 58, 0.06);
}

.admin-appointment__top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    margin-bottom: 16px;
}

.admin-appointment__time {
    color: #9a5368;
    font-weight: 800;
    font-size: 1.15rem;
}

.admin-appointment h2 {
    margin: 5px 0 0;
    font-size: 1.18rem;
}

.admin-status {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    min-width: 116px;
    box-sizing: border-box;
    border-radius: 999px;
    padding: 7px 14px;
    font-size: 0.78rem;
    font-weight: 800;
    line-height: 1.2;
    white-space: nowrap;
}

.admin-status--pending {
    background: #fff4d9;
    color: #8a6100;
}

.admin-status--scheduled {
    background: #fff4d9;
    color: #8a6100;
}

.admin-status--confirmed {
    background: #e7f7ed;
    color: #1d7540;
}

.admin-status--referral {
    background: #e4f0ff;
    color: #2f64a3;
}

.admin-status--referred-first {
    background: #f1e7ff;
    color: #7445a2;
}

.admin-status--completed {
    background: #e7eefb;
    color: #315a9b;
}

.admin-status--cancelled {
    background: #f8e7ea;
    color: #9b3646;
}

.admin-appointment__details {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
    padding-top: 15px;
    border-top: 1px solid #eee4e7;
}

.admin-detail span {
    display: block;
    color: #80666e;
    font-size: 0.78rem;
    margin-bottom: 5px;
}

.admin-detail strong,
.admin-detail a {
    color: #312428;
    text-decoration: none;
    overflow-wrap: anywhere;
}

.admin-appointment__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 18px;
}

.admin-action {
    padding: 10px 13px;
}

.admin-action--confirm {
    background: #287c4a;
    color: white;
}

.admin-action--cancel {
    background: #a23f4d;
    color: white;
}

.admin-action--whatsapp {
    display: inline-flex;
    align-items: center;
    text-decoration: none;
    border-radius: 12px;
    padding: 10px 13px;
    background: #1f9d59;
    color: white;
    font-weight: 700;
}

.admin-empty,
.admin-loading {
    padding: 34px 20px;
    text-align: center;
    background: white;
    border-radius: 18px;
    color: #765f66;
}


.admin-date-navigation button,
.admin-view-switch button,
.admin-new-appointment__toggle,
.admin-block-form button,
.admin-manual-form__save,
.admin-manual-form__cancel {
    transition:
        transform 0.16s ease,
        box-shadow 0.16s ease,
        background-color 0.16s ease;
}

.admin-date-navigation button:hover,
.admin-view-switch button:hover,
.admin-new-appointment__toggle:hover,
.admin-block-form button:hover,
.admin-manual-form__save:hover,
.admin-manual-form__cancel:hover {
    transform: translateY(-1px);
}

.admin-new-appointment,
.admin-block-manager {
    border-radius: 20px;
    box-shadow: 0 12px 34px rgba(83, 48, 58, 0.07);
}


.admin-clients {
    padding: 22px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 22px;
    background: rgba(255, 255, 255, 0.94);
    box-shadow: 0 14px 38px rgba(83, 48, 58, 0.07);
}

.admin-clients__header {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    align-items: flex-start;
    margin-bottom: 20px;
}

.admin-clients__eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #9a5368;
    font-size: 0.72rem;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
}

.admin-clients__header h2,
.admin-client-history h2,
.admin-client-editor h2 {
    margin: 0;
    color: #35272c;
}

.admin-clients__header p,
.admin-client-history > p {
    margin: 7px 0 0;
    color: #755961;
}

.admin-clients__count {
    min-width: 150px;
    padding: 13px 15px;
    border-radius: 16px;
    background: #f6e9ed;
    text-align: center;
}

.admin-clients__count strong,
.admin-clients__count span {
    display: block;
}

.admin-clients__count strong {
    color: #6d3445;
    font-size: 1.45rem;
}

.admin-clients__count span {
    margin-top: 3px;
    color: #755961;
    font-size: 0.75rem;
}

.admin-clients__search {
    margin-bottom: 20px;
}

.admin-appointments__search {
    margin-top: 18px;
}

.admin-clients__search label,
.admin-client-editor label {
    display: grid;
    gap: 7px;
    color: #5f454d;
    font-size: 0.82rem;
    font-weight: 800;
}

.admin-clients__search input,
.admin-client-editor input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 11px 12px;
    background: #fff;
    color: #35272c;
    font: inherit;
}

.admin-clients__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 15px;
}

.admin-client-card {
    padding: 17px;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 18px;
    background: #fff;
    box-shadow: 0 8px 24px rgba(83, 48, 58, 0.05);
}

.admin-client-card__top {
    display: flex;
    gap: 12px;
    align-items: center;
}

.admin-client-card__avatar {
    width: 46px;
    height: 46px;
    flex: 0 0 46px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: linear-gradient(135deg, #6d3445, #aa667a);
    color: #fff;
    font-weight: 900;
}

.admin-client-card__top h3 {
    margin: 0 0 4px;
    color: #35272c;
}

.admin-client-card__top a,
.admin-client-card__top span {
    display: block;
    color: #755961;
    font-size: 0.79rem;
    text-decoration: none;
}

.admin-client-card__metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin: 16px 0 12px;
}

.admin-client-card__metrics div,
.admin-client-card__next {
    padding: 11px;
    border-radius: 12px;
    background: #faf5f7;
}

.admin-client-card__metrics span,
.admin-client-card__next span {
    display: block;
    color: #8a7078;
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
}

.admin-client-card__metrics strong,
.admin-client-card__next strong {
    display: block;
    margin-top: 4px;
    color: #4d363e;
    font-size: 0.84rem;
}

.admin-client-card__next {
    margin-bottom: 12px;
    background: #f3e4e9;
    cursor: pointer;
}

.admin-client-card__actions {
    display: flex;
    gap: 8px;
}

.admin-client-card__actions button {
    flex: 1;
    border: 0;
    border-radius: 10px;
    padding: 10px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-size: 0.76rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-client-card__actions button.is-secondary {
    background: #eadde1;
    color: #6d3445;
}

.admin-client-card__actions button.is-nail-record {
    background: #9a5368;
    color: #fff;
}

.admin-client-history,
.admin-client-editor {
    position: relative;
    width: min(100%, 650px);
    max-height: calc(100vh - 40px);
    overflow: auto;
    box-sizing: border-box;
    padding: 24px;
    border-radius: 22px;
    background: #fff;
    box-shadow: 0 22px 60px rgba(45, 25, 31, 0.22);
}

.admin-password-reset { position: relative; width: min(100%, 520px); max-height: calc(100vh - 32px); overflow: auto; box-sizing: border-box; padding: 24px; border-radius: 22px; background: #fff; box-shadow: 0 22px 64px rgba(53, 31, 39, .22); }
.admin-password-reset form { display: grid; gap: 13px; }
.admin-password-reset form > label:not(.admin-password-reset__authorization) { display: grid; gap: 6px; color: #5e424b; font-size: .84rem; font-weight: 800; }
.admin-password-reset input:not([type="checkbox"]) { width: 100%; box-sizing: border-box; border: 1px solid #dbc8ce; border-radius: 11px; padding: 11px 12px; font: inherit; }
.admin-password-reset__authorization { display: flex; gap: 9px; align-items: flex-start; color: #5e424b; font-size: .82rem; line-height: 1.4; }
.admin-password-reset__authorization input { margin-top: 2px; accent-color: #6d3445; }
.admin-password-reset__actions { display: flex; gap: 9px; }
.admin-password-reset__actions button, .admin-password-reset form > button { border: 0; border-radius: 10px; padding: 11px 14px; background: #6d3445; color: #fff; font: inherit; font-weight: 850; cursor: pointer; }
.admin-password-reset__actions button { flex: 1; }
.admin-password-reset__actions button.is-secondary, .admin-password-reset form > button.is-secondary { background: #eadde1; color: #6d3445; }
.admin-password-reset__error { margin: 0; color: #a32642; font-size: .86rem; }
.admin-password-reset__toast { position: fixed; z-index: 1200; right: 18px; bottom: 18px; max-width: min(560px, calc(100vw - 36px)); padding: 15px 18px; border-radius: 14px; background: #315d47; color: #fff; box-shadow: 0 12px 32px rgba(0,0,0,.18); line-height: 1.45; }
.admin-password-reset__toast[role="alert"] { background: #8d3348; }
@media (max-width: 520px) { .admin-password-reset { padding: 18px; border-radius: 18px; } .admin-password-reset__actions { flex-direction: column; } }

.admin-client-editor {
    width: min(100%, 470px);
    display: grid;
    gap: 15px;
}

.admin-client-history__list {
    display: grid;
    gap: 9px;
    margin-top: 20px;
}

.admin-client-history__list article {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    padding: 13px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 13px;
    background: #faf6f7;
}

.admin-client-history__list article.is-cancelled-cleanable {
    cursor: pointer;
    border-color: rgba(162, 63, 77, .24);
    background: #fff7f8;
    transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease;
}

.admin-client-history__list article.is-confirmed-deletable {
    cursor: pointer;
    border-color: rgba(61, 117, 83, .22);
    background: #f8fcf9;
    transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease;
}

.admin-client-history__list article.is-confirmed-deletable:hover {
    transform: translateY(-1px);
    border-color: rgba(61, 117, 83, .4);
    box-shadow: 0 8px 20px rgba(83, 48, 58, .08);
}

.admin-client-history__list article.is-confirmed-deletable:focus-visible {
    outline: 3px solid rgba(61, 117, 83, .16);
    outline-offset: 2px;
}

.admin-client-history__list article.is-cancelled-cleanable:hover {
    transform: translateY(-1px);
    border-color: rgba(162, 63, 77, .42);
    box-shadow: 0 8px 20px rgba(83, 48, 58, .08);
}

.admin-client-history__list article.is-cancelled-cleanable:focus-visible {
    outline: 3px solid rgba(154, 83, 104, .2);
    outline-offset: 2px;
}

.admin-client-history__cancelled-action {
    display: grid;
    gap: 3px;
    text-align: right;
}

.admin-client-history__cancelled-action strong {
    color: #a23f4d;
    font-size: .78rem;
}

.admin-client-history__cancelled-action small {
    color: #9a7079;
    font-size: .68rem;
}

.admin-client-history__confirmed-action {
    display: grid;
    gap: 3px;
    text-align: right;
}

.admin-client-history__confirmed-action strong {
    color: #2f7750;
    font-size: .78rem;
}

.admin-client-history__confirmed-action small {
    color: #72867a;
    font-size: .68rem;
}

.admin-client-history__list article.is-clearing {
    opacity: .55;
    pointer-events: none;
}

.admin-client-history__list strong,
.admin-client-history__list span {
    display: block;
}

.admin-client-history__list div > span {
    margin-top: 3px;
    color: #755961;
    font-size: 0.78rem;
}

@media (max-width: 800px) {
    .admin-clients__grid {
        grid-template-columns: 1fr;
    }

    .admin-clients__header {
        flex-direction: column;
    }

    .admin-clients__count {
        width: 100%;
        box-sizing: border-box;
    }

    .admin-client-card__actions {
        flex-direction: column;
    }
}

@media (max-width: 800px) {
    .admin-summary {
        grid-template-columns: 1fr;
    }

    .admin-toolbar {
        grid-template-columns: 1fr;
    }

    .admin-appointment__details {
        grid-template-columns: 1fr 1fr;
    }
}


.admin-view-controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    margin-bottom: 16px;
    padding: 12px 14px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.88);
}

.admin-view-switch {
    display: inline-flex;
    gap: 5px;
    padding: 5px;
    border-radius: 14px;
    background: #efe3e7;
    box-shadow: inset 0 0 0 1px rgba(109, 52, 69, 0.05);
}

.admin-view-switch button {
    border: 0;
    border-radius: 10px;
    padding: 10px 16px;
    background: transparent;
    color: #71545d;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-view-switch button.is-active {
    background: #fff;
    color: #6d3445;
    box-shadow: 0 5px 16px rgba(83, 48, 58, 0.1);
}

.admin-date-navigation {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.admin-date-navigation button {
    border: 1px solid #d7c0c7;
    border-radius: 11px;
    padding: 9px 12px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 750;
    cursor: pointer;
}

.admin-selected-date {
    min-width: 225px;
    text-align: center;
    font-weight: 800;
    color: #4a343b;
    text-transform: capitalize;
}

.admin-agenda {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr);
    overflow: hidden;
    background: #fff;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 22px;
    box-shadow: 0 16px 42px rgba(83, 48, 58, 0.08);
}

.admin-agenda__hours {
    border-right: 1px solid #eadfe2;
    background: #fbf8f9;
}

.admin-agenda__hour-label {
    height: 76px;
    box-sizing: border-box;
    padding: 10px 12px 0 0;
    text-align: right;
    color: #8a7078;
    font-size: 0.8rem;
    border-bottom: 1px solid #f0e8ea;
}

.admin-agenda__canvas {
    position: relative;
    min-height: 1064px;
    background:
        repeating-linear-gradient(
            to bottom,
            transparent 0,
            transparent 75px,
            #f0e8ea 75px,
            #f0e8ea 76px
        );
}

.admin-agenda__appointment {
    transition:
        background-color 0.18s ease,
        border-color 0.18s ease,
        box-shadow 0.18s ease,
        transform 0.18s ease;
}

.admin-agenda__appointment {
    position: absolute;
    left: 12px;
    right: 12px;
    z-index: 2;
    overflow: auto;
    box-sizing: border-box;
    min-height: 48px;
    padding: 12px 14px;
    border: 1px solid #cfaab5;
    border-left: 5px solid #9a5368;
    border-radius: 14px;
    background: linear-gradient(135deg, #fff9fb, #f6e9ed);
    box-shadow: 0 8px 22px rgba(91, 50, 62, 0.11);
}

.admin-agenda__appointment.is-next {
    border-color: #d8aab6;
    border-left-color: #9f5065;
    background: #fff8fa;
    box-shadow: 0 8px 22px rgba(111, 48, 66, 0.14);
}

.admin-agenda__appointment.is-past {
    border-color: #ddd3d6;
    border-left-color: #aaa0a4;
    background: #f7f4f5;
    box-shadow: none;
    opacity: 0.68;
}

.admin-agenda__appointment.is-cancelled {
    border-color: #decbd0;
    border-left-color: #a9a0a3;
    background: #f4f1f2;
    opacity: 0.72;
}

.admin-agenda__appointment strong {
    display: block;
    color: #35272c;
    font-size: 1rem;
    line-height: 1.35;
}

.admin-agenda__appointment span {
    display: block;
    margin-top: 5px;
    color: #755961;
    font-size: 0.8rem;
    line-height: 1.35;
}

.admin-agenda__appointment span:first-of-type {
    font-weight: 700;
    color: #624850;
}

.admin-agenda__appointment span:nth-of-type(2) {
    color: #8a7078;
    font-size: 0.76rem;
}

.admin-agenda__appointment-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px;
    margin-top: 11px;
}

.admin-agenda__appointment-actions button,
.admin-agenda__appointment-actions a {
    min-height: 34px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 8px;
    padding: 7px 10px;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 800;
    line-height: 1;
    cursor: pointer;
    text-decoration: none;
}

.admin-agenda__appointment-actions button:focus-visible,
.admin-agenda__appointment-actions a:focus-visible {
    outline: 3px solid rgba(154, 83, 104, 0.28);
    outline-offset: 2px;
}

.admin-agenda__appointment-actions button {
    background: #a23f4d;
    color: #fff;
}

.admin-agenda__appointment-actions a {
    background: #1f9d59;
    color: #fff;
}

.admin-agenda__empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 30px;
    color: #80666e;
    text-align: center;
}

.admin-next-appointment {
    position: relative;
    overflow: hidden;
    margin-bottom: 18px;
    padding: 20px 22px;
    border: 1px solid rgba(154, 83, 104, 0.2);
    border-radius: 20px;
    background: linear-gradient(135deg, #633042, #aa667a);
    color: #fff;
    box-shadow: 0 14px 38px rgba(83, 48, 58, 0.16);
}

.admin-next-appointment::after {
    content: "";
    position: absolute;
    width: 150px;
    height: 150px;
    right: -55px;
    top: -70px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
}

.admin-next-appointment span {
    display: block;
    margin-bottom: 7px;
    font-size: 0.82rem;
    opacity: 0.84;
}

.admin-next-appointment strong {
    display: block;
    font-size: 1.08rem;
}

.admin-next-appointment small {
    display: block;
    margin-top: 5px;
    opacity: 0.9;
}


.admin-details-button {
    border: 0;
    border-radius: 8px;
    padding: 7px 9px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 800;
    cursor: pointer;
}

.admin-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    padding: 18px;
    background: rgba(35, 21, 26, 0.62);
    backdrop-filter: blur(4px);
}

.admin-modal {
    width: min(100%, 620px);
    max-height: calc(100vh - 36px);
    overflow: auto;
    border-radius: 22px;
    background: #fff;
    box-shadow: 0 28px 80px rgba(35, 21, 26, 0.3);
}

.admin-modal__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding: 22px 22px 16px;
    border-bottom: 1px solid #eee4e7;
}

.admin-modal__header h2 {
    margin: 0;
    font-size: 1.35rem;
}

.admin-modal__header p {
    margin: 6px 0 0;
    color: #80666e;
}

.admin-modal__close {
    width: 38px;
    height: 38px;
    flex: 0 0 auto;
    border: 0;
    border-radius: 50%;
    background: #f2e8eb;
    color: #6d3445;
    font-size: 1.2rem;
    cursor: pointer;
}

.admin-modal__body {
    padding: 20px 22px 24px;
}

.admin-modal__actions {
    display: flex;
    align-items: stretch;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 22px;
}

.admin-modal__actions button {
    min-height: 46px;
    min-width: 148px;
    flex: 1 1 0;
    padding: 12px 18px;
    white-space: nowrap;
}

.admin-page .admin-modal__actions .admin-swap-cancel-button {
    background: var(--gradient-primary-action) !important;
    background-image: var(--gradient-primary-action) !important;
    border: 0 !important;
    border-radius: 12px !important;
    color: #fff !important;
    font: inherit;
    font-weight: 700;
}

.admin-page .admin-modal__actions .admin-swap-cancel-button:hover {
    background: var(--gradient-primary-action-hover) !important;
    background-image: var(--gradient-primary-action-hover) !important;
    border-color: transparent !important;
    color: #fff !important;
}

.admin-swap-card {
    border-color: var(--color-gold-border) !important;
    border-radius: 14px;
}

.admin-swap-active-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    border: 1px solid var(--color-gold-border);
    border-radius: 14px;
    padding: 14px 16px;
    background: #fffdf8;
}

.admin-swap-confirm-card {
    border: 1px solid var(--color-gold-border);
    border-radius: 14px;
    padding: 14px 16px;
    background: #fffdf8;
}

.admin-swap-confirm-card p { margin: 0; }

@media (max-width: 520px) {
    .admin-swap-active-card { align-items: flex-start; flex-direction: column; }
}

@media (max-width: 520px) {
    .admin-modal__actions {
        flex-direction: column-reverse;
        gap: 10px;
    }

    .admin-modal__actions button {
        width: 100%;
        min-width: 0;
    }
}

.admin-modal__grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    margin-bottom: 22px;
}

.admin-modal__item {
    padding: 14px;
    border-radius: 14px;
    background: #faf6f7;
}

.admin-modal__item span {
    display: block;
    margin-bottom: 5px;
    color: #80666e;
    font-size: 0.78rem;
}

.admin-modal__item strong,
.admin-modal__item a {
    color: #312428;
    text-decoration: none;
    overflow-wrap: anywhere;
}

.admin-reschedule {
    padding-top: 20px;
    border-top: 1px solid #eee4e7;
}

.admin-reschedule h3 {
    margin: 0 0 6px;
}

.admin-reschedule > p {
    margin: 0 0 16px;
    color: #80666e;
    font-size: 0.9rem;
}

.admin-reschedule__fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}

.admin-reschedule__fields label {
    display: grid;
    gap: 7px;
    font-weight: 750;
    font-size: 0.88rem;
}

.admin-reschedule__fields input,
.admin-reschedule__fields select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 12px;
    background: #fff;
    color: #312428;
    font: inherit;
}

.admin-reschedule__message {
    margin: 13px 0 0;
    padding: 11px 12px;
    border-radius: 11px;
    background: #fff0f1;
    color: #a02f3d;
    font-size: 0.88rem;
}

.admin-reschedule__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 16px;
}

.admin-reschedule__save {
    border: 0;
    border-radius: 11px;
    padding: 11px 15px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-reschedule__save:disabled {
    opacity: 0.6;
    cursor: wait;
}

.admin-modal__whatsapp {
    display: inline-flex;
    margin-top: 16px;
    border-radius: 11px;
    padding: 11px 14px;
    background: #1f9d59;
    color: #fff;
    text-decoration: none;
    font-weight: 800;
}

@media (max-width: 560px) {
    .admin-modal__grid,
    .admin-reschedule__fields {
        grid-template-columns: 1fr;
    }

    .admin-modal__header,
    .admin-modal__body {
        padding-left: 17px;
        padding-right: 17px;
    }
}


.admin-block-manager {
    margin-bottom: 18px;
    padding: 18px;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 18px;
    background: #fff;
    box-shadow: 0 12px 35px rgba(83, 48, 58, 0.06);
}

.admin-block-manager__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    margin-bottom: 14px;
}

.admin-block-manager__header h2 {
    margin: 0;
    font-size: 1.08rem;
}

.admin-block-manager__header p {
    margin: 5px 0 0;
    color: #80666e;
    font-size: 0.88rem;
}

.admin-block-form {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1fr 1.6fr auto;
    gap: 10px;
    align-items: end;
}

.admin-block-form label {
    display: grid;
    gap: 7px;
    font-weight: 750;
    font-size: 0.84rem;
}

.admin-block-form input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}

.admin-block-form button {
    border: 0;
    border-radius: 11px;
    padding: 11px 14px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-block-form button:disabled {
    opacity: 0.6;
    cursor: wait;
}

.admin-block-list {
    display: grid;
    gap: 9px;
    margin-top: 14px;
}

.admin-block-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 12px 13px;
    border-radius: 12px;
    background: #f8f1f3;
}

.admin-block-item strong,
.admin-block-item span {
    display: block;
}

.admin-block-item span {
    margin-top: 3px;
    color: #80666e;
    font-size: 0.82rem;
}

.admin-block-item button {
    border: 0;
    border-radius: 9px;
    padding: 8px 10px;
    background: #a23f4d;
    color: #fff;
    font: inherit;
    font-size: 0.8rem;
    font-weight: 800;
    cursor: pointer;
}

.admin-agenda__block {
    position: absolute;
    left: 12px;
    right: 12px;
    z-index: 1;
    box-sizing: border-box;
    min-height: 46px;
    padding: 10px 12px;
    border: 1px dashed #95858a;
    border-left: 5px solid #6b6265;
    border-radius: 12px;
    background:
        repeating-linear-gradient(
            -45deg,
            #ece8e9,
            #ece8e9 9px,
            #f5f2f3 9px,
            #f5f2f3 18px
        );
    color: #51484b;
    overflow: hidden;
}

.admin-agenda__block strong {
    display: block;
    font-size: 0.9rem;
}

.admin-agenda__block span {
    display: block;
    margin-top: 4px;
    font-size: 0.78rem;
}

.admin-block-error {
    margin: 12px 0 0;
    padding: 11px 12px;
    border-radius: 11px;
    background: #fff0f1;
    color: #a02f3d;
    font-size: 0.88rem;
}

@media (max-width: 950px) {
    .admin-block-form {
        grid-template-columns: 1fr 1fr;
    }

    .admin-block-form button {
        grid-column: 1 / -1;
    }
}

@media (max-width: 560px) {
    .admin-block-form {
        grid-template-columns: 1fr;
    }

    .admin-block-item {
        align-items: flex-start;
        flex-direction: column;
    }
}


.admin-new-appointment {
    margin-bottom: 18px;
    padding: 18px;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 18px;
    background: #fff;
    box-shadow: 0 12px 35px rgba(83, 48, 58, 0.06);
}

.admin-new-appointment__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    margin-bottom: 14px;
}

.admin-new-appointment__header h2 {
    margin: 0;
    font-size: 1.08rem;
}

.admin-new-appointment__header p {
    margin: 5px 0 0;
    color: #80666e;
    font-size: 0.88rem;
}

.admin-new-appointment__toggle {
    border: 0;
    border-radius: 11px;
    padding: 10px 14px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-manual-form {
    display: grid;
    grid-template-columns: 1.2fr 1fr 1.3fr 1fr 1fr;
    gap: 11px;
    align-items: end;
}

.admin-manual-form label {
    display: grid;
    gap: 7px;
    font-weight: 750;
    font-size: 0.84rem;
}

.admin-manual-form input,
.admin-manual-form select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    background: #fff;
    color: #312428;
    font: inherit;
}


.admin-manual-form__actions {
    display: flex;
    gap: 10px;
    align-items: center;
}

.admin-manual-form__save {
    border: 0;
    border-radius: 11px;
    padding: 11px 15px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-manual-form__save:disabled {
    opacity: 0.6;
    cursor: wait;
}

.admin-manual-form__cancel {
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 10px 14px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}

.admin-manual-form__error,
.admin-manual-form__success {
    grid-column: 1 / -1;
    margin: 0;
    padding: 11px 12px;
    border-radius: 11px;
    font-size: 0.88rem;
}

.admin-manual-form__error {
    background: #fff0f1;
    color: #a02f3d;
}

.admin-manual-form__success {
    background: #eef9f2;
    color: #247145;
}

@media (max-width: 1050px) {
    .admin-manual-form {
        grid-template-columns: 1fr 1fr;
    }

    .admin-manual-form__actions {
        grid-column: 1 / -1;
    }
}

@media (max-width: 620px) {
    .admin-new-appointment__header {
        align-items: stretch;
        flex-direction: column;
    }

    .admin-manual-form {
        grid-template-columns: 1fr;
    }

    .admin-manual-form__actions {
        grid-column: auto;
        flex-direction: column;
        align-items: stretch;
    }
}


.admin-week {
    overflow-x: auto;
    padding-bottom: 8px;
}

.admin-week__grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(210px, 1fr));
    gap: 12px;
    min-width: 1510px;
}

.admin-week__day {
    min-height: 430px;
    border: 1px solid rgba(125, 78, 91, 0.14);
    border-radius: 18px;
    background: #fff;
    overflow: hidden;
    box-shadow: 0 10px 28px rgba(83, 48, 58, 0.05);
    transition: transform 0.18s ease, box-shadow 0.18s ease;
}

.admin-week__day:hover {
    transform: translateY(-2px);
    box-shadow: 0 14px 34px rgba(83, 48, 58, 0.08);
}

.admin-week__day.is-today {
    border-color: #6d3445;
    box-shadow: 0 0 0 2px rgba(109, 52, 69, 0.12);
}

.admin-week__day.is-today .admin-week__day-header {
    background: linear-gradient(135deg, #6d3445, #9a5368);
}

.admin-week__day.is-today .admin-week__day-header span,
.admin-week__day.is-today .admin-week__day-header strong {
    color: #fff;
}

.admin-week__day-header {
    padding: 14px;
    border-bottom: 1px solid #eee4e7;
    background: #faf6f7;
}

.admin-week__day-header span,
.admin-week__day-header strong {
    display: block;
}

.admin-week__day-header span {
    color: #80666e;
    font-size: 0.78rem;
    font-weight: 800;
    text-transform: uppercase;
}

.admin-week__day-header strong {
    margin-top: 4px;
    color: #312428;
    font-size: 1.05rem;
}

.admin-week__content {
    display: grid;
    gap: 9px;
    padding: 11px;
}

.admin-week__appointment,
.admin-week__block {
    padding: 11px;
    border-radius: 12px;
}

.admin-week__appointment {
    border-left: 4px solid #6d3445;
    background: #f8eef1;
}

.admin-week__appointment.is-cancelled {
    border-left-color: #a79a9e;
    background: #f2eff0;
    opacity: 0.72;
}

.admin-week__block {
    border-left: 4px solid #6b6265;
    background:
        repeating-linear-gradient(
            -45deg,
            #ece8e9,
            #ece8e9 8px,
            #f5f2f3 8px,
            #f5f2f3 16px
        );
}

.admin-week__appointment strong,
.admin-week__block strong {
    display: block;
    color: #312428;
    font-size: 0.88rem;
}

.admin-week__appointment span,
.admin-week__block span {
    display: block;
    margin-top: 4px;
    color: #6f5c62;
    font-size: 0.76rem;
    line-height: 1.35;
}

.admin-week__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 9px;
}

.admin-week__actions button,
.admin-week__actions a {
    border: 0;
    border-radius: 8px;
    padding: 7px 8px;
    font: inherit;
    font-size: 0.72rem;
    font-weight: 800;
    cursor: pointer;
    text-decoration: none;
}

.admin-week__actions button {
    background: #6d3445;
    color: #fff;
}

.admin-week__actions a {
    background: #1f9d59;
    color: #fff;
}

.admin-week__empty {
    padding: 22px 10px;
    color: #9a858c;
    text-align: center;
    font-size: 0.82rem;
}

@media (max-width: 720px) {
    .admin-view-controls,
    .admin-date-navigation {
        align-items: stretch;
    }

    .admin-view-controls {
        flex-direction: column;
    }

    .admin-view-switch {
        display: grid;
        grid-template-columns: 1fr 1fr;
    }

    .admin-date-navigation {
        display: grid;
        grid-template-columns: auto 1fr auto;
    }

    .admin-date-navigation .admin-today-button {
        grid-column: 1 / -1;
    }

    .admin-selected-date {
        min-width: 0;
        align-self: center;
    }

    .admin-agenda {
        grid-template-columns: 58px minmax(0, 1fr);
    }

    .admin-agenda__hour-label {
        padding-right: 7px;
    }

    .admin-agenda__appointment {
        left: 7px;
        right: 7px;
        padding: 9px;
    }
}

@media (max-width: 520px) {
    .admin-panel {
        width: min(100% - 20px, 1180px);
        padding-top: 16px;
    }

    .admin-header {
        align-items: flex-start;
    }

    .admin-login__card {
        padding: 25px 20px;
    }

    .admin-appointment__details {
        grid-template-columns: 1fr;
    }

    .admin-appointment__top {
        flex-direction: column;
    }
}
`;

function formatAdminDate(date: string) {
    return new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR", {
        weekday: "short",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    });
}

function normalizePhoneForWhatsApp(phone: string) {
    const digits = phone.replace(/\D/g, "");

    if (digits.startsWith("55")) {
        return digits;
    }

    return `55${digits}`;
}

function addDaysToInputDate(date: string, amount: number) {
    const value = new Date(`${date}T12:00:00`);
    value.setDate(value.getDate() + amount);
    return formatDateForInput(value);
}

function getMinutesFromTime(time: string) {
    const [hours, minutes] = String(time).slice(0, 5).split(":").map(Number);
    return hours * 60 + minutes;
}

function getAppointmentDateTime(appointment: AdminAppointment) {
    return new Date(
        `${appointment.appointment_date}T${String(appointment.start_time).slice(0, 5)}:00`,
    );
}

function getAppointmentEndDateTime(appointment: AdminAppointment) {
    const start = getAppointmentDateTime(appointment);

    return new Date(
        start.getTime() + appointment.duration_minutes * 60_000,
    );
}


type WhatsAppNotificationType = "attendance-confirmation" | "two-hour-reminder";


function getWhatsAppNotificationLabel(type: WhatsAppNotificationType) {
    if (type === "attendance-confirmation") return "Solicitar confirmação";
    return "Enviar lembrete";
}


const adminEnhancementStyles = `
.admin-bottom-menu { position: fixed; z-index: 900; left: max(20px, env(safe-area-inset-left)); bottom: max(18px, env(safe-area-inset-bottom)); display: flex; flex-direction: column-reverse; align-items: flex-start; gap: 10px; }
.admin-bottom-menu__trigger, .admin-bottom-menu__option { min-height: 48px; border: 1px solid #e5d2d8; border-radius: 999px; padding: 0 20px; background: #6d3445; color: #fff; font: inherit; font-weight: 800; cursor: pointer; box-shadow: 0 8px 26px rgba(54,30,39,.2); }
.admin-bottom-menu__options { display: grid; gap: 8px; width: min(310px, calc(100vw - 40px)); max-height: min(65dvh, 560px); overflow: auto; padding: 10px; border: 1px solid #e5d2d8; border-radius: 20px; background: #fff; box-shadow: 0 12px 36px rgba(54,30,39,.2); }
.admin-bottom-menu__option { width: 100%; border-radius: 14px; background: #fff8fa; color: #6d3445; text-align: left; box-shadow: none; }
.admin-bottom-menu__option:hover, .admin-bottom-menu__option.is-active { background: #6d3445; color: #fff; }
.admin-bottom-menu button:focus-visible { outline: 3px solid #d39aaa; outline-offset: 3px; }
.admin-page { padding-bottom: 90px; }
.admin-panel { padding-bottom: 22px; }
.admin-dashboard-cards { display: none; }
.admin-dashboard-card {
    border: 1px solid #e5d2d8;
    border-radius: 17px;
    padding: 18px;
    background: #fff;
    color: #6d3445;
    text-align: left;
    cursor: pointer;
    box-shadow: 0 9px 26px rgba(83, 48, 58, 0.06);
}
.admin-dashboard-card strong,
.admin-dashboard-card span {
    display: block;
}
.admin-dashboard-card strong {
    font-size: 1rem;
    margin-bottom: 5px;
}
.admin-dashboard-card span {
    color: #80666e;
    font-size: .82rem;
}
.admin-dashboard-card.is-active {
    color: #fff;
    border-color: transparent;
    background: linear-gradient(135deg, #6d3445, #a86175);
}
.admin-dashboard-card.is-active span { color: rgba(255,255,255,.82); }

.admin-content-section {
    display: grid;
    gap: 16px;
}

.admin-active-content-anchor {
    height: 1px;
    scroll-margin-top: 16px;
}

.admin-back-to-top {
    position: fixed;
    right: 14px;
    bottom: 18px;
    z-index: 120;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: 1px solid rgba(109, 52, 69, .20);
    border-radius: 50%;
    background: linear-gradient(135deg, #7c4356, #a95470);
    color: #fff;
    box-shadow: 0 8px 22px rgba(83, 48, 58, .22);
    font: inherit;
    font-size: 1.35rem;
    font-weight: 900;
    line-height: 1;
    cursor: pointer;
    transition:
        transform .16s ease,
        opacity .16s ease,
        box-shadow .16s ease;
}

.admin-back-to-top:hover {
    transform: translateY(-2px);
    box-shadow: 0 11px 26px rgba(83, 48, 58, .28);
}

.admin-back-to-top:focus-visible {
    outline: 3px solid rgba(154, 83, 104, .24);
    outline-offset: 3px;
}

@media (max-width: 560px) {
    .admin-back-to-top {
        right: 12px;
        bottom: 14px;
        width: 42px;
        height: 42px;
        font-size: 1.25rem;
    }
}
.admin-section-heading {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    align-items: flex-end;
    padding: 18px 20px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    background: #fff;
}
.admin-section-heading h2 { margin: 0 0 5px; }
.admin-section-heading p { margin: 0; color: #80666e; }
.admin-section-date-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
}
.admin-section-date-controls button {
    border: 1px solid #d7c0c7;
    border-radius: 10px;
    padding: 10px 13px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}
.admin-section-date-controls input {
    border: 1px solid #d7c0c7;
    border-radius: 10px;
    padding: 10px 12px;
    font: inherit;
}
.admin-section-date-controls--agenda {
    align-items: stretch;
}
.admin-agenda-date-picker {
    position: relative;
    flex: 1 1 260px;
    min-width: 220px;
}
.admin-agenda-date-picker__trigger {
    width: 100%;
    min-height: 58px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 12px 16px !important;
    text-align: left;
    border-radius: 16px !important;
}
.admin-agenda-date-picker__trigger.is-open {
    border-color: #b76f86;
    background: #fff8fa;
}
.admin-agenda-date-picker__trigger-text {
    display: grid;
    gap: 4px;
    min-width: 0;
}
.admin-agenda-date-picker__trigger-text small {
    color: #8e6b76;
    font-size: 0.7rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
}
.admin-agenda-date-picker__trigger-text strong {
    color: #5b3744;
    font-size: 0.98rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
}
.admin-agenda-date-picker__chevron {
    color: #8b5366;
    font-size: 1rem;
    line-height: 1;
}
.admin-agenda-date-picker__panel {
    position: absolute;
    top: calc(100% + 10px);
    left: 0;
    z-index: 40;
    width: min(620px, calc(100vw - 48px));
    max-width: 100%;
    display: grid;
    gap: 16px;
    padding: 18px;
    border: 1px solid #ead9de;
    border-radius: 24px;
    background: #fff;
    box-shadow: 0 18px 40px rgba(83, 48, 58, 0.14);
}
.admin-agenda-date-picker__panel-header {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: flex-start;
}
.admin-agenda-date-picker__month {
    display: flex;
    align-items: center;
    gap: 10px;
}
.admin-agenda-date-picker__month strong {
    color: #5b3944;
    font-size: 1rem;
    text-transform: capitalize;
}
.admin-agenda-date-picker__month button,
.admin-agenda-date-picker__panel-navs button {
    width: 44px;
    height: 44px;
    padding: 0 !important;
    border-radius: 14px !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.admin-agenda-date-picker__panel-navs {
    display: flex;
    gap: 8px;
}
.admin-agenda-date-picker__week-days {
    display: grid;
    gap: 10px;
}
.admin-agenda-date-picker__week-days .client-week-day {
    min-height: 78px;
}
@media (max-width: 640px) {
    .admin-agenda-date-picker {
        flex-basis: 100%;
        min-width: 0;
    }

    .admin-agenda-date-picker__panel {
        width: min(calc(100vw - 36px), 100%);
        padding: 16px;
    }

    .admin-agenda-date-picker__panel-header {
        flex-direction: column;
        align-items: stretch;
    }

    .admin-agenda-date-picker__month,
    .admin-agenda-date-picker__panel-navs {
        justify-content: space-between;
    }
}

/* Na tela Agendamentos o calendário faz parte do fluxo da página.
   Isso evita que ele fique por cima dos horários disponíveis. */
.admin-agenda-date-picker.is-inline {
    position: static;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    flex: 1 1 100%;
    box-sizing: border-box;
}

.admin-agenda-date-picker.is-inline .admin-agenda-date-picker__panel {
    position: static;
    top: auto;
    left: auto;
    z-index: auto;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
}


.admin-card-list {
    display: grid;
    gap: 13px;
}
.admin-day-group {
    display: grid;
    gap: 11px;
}
.admin-day-group__title {
    margin: 8px 0 0;
    padding: 11px 14px;
    border-radius: 12px;
    background: #efe3e7;
    color: #5e3542;
    text-transform: capitalize;
}
.admin-booking-card {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #e0c7cf;
    border-left: 6px solid #8b485d;
    border-radius: 17px;
    padding: 17px 18px;
    background: linear-gradient(135deg, #fff, #fbf4f6);
    box-shadow: 0 9px 26px rgba(83, 48, 58, 0.07);
    text-align: left;
    cursor: pointer;
}
.admin-booking-card:hover {
    transform: translateY(-1px);
    box-shadow: 0 13px 32px rgba(83, 48, 58, 0.1);
}
.admin-booking-card.is-cancelled {
    opacity: .68;
    border-left-color: #aaa0a4;
}
.admin-booking-card__top {
    display: grid;
    gap: 14px;
}
.admin-booking-card__top .admin-status {
    width: 100%;
}
.admin-booking-card__time {
    color: #8b485d;
    font-size: 1.08rem;
    font-weight: 900;
}
.admin-booking-card h3 {
    margin: 5px 0 0;
    color: #302126;
}
.admin-booking-card__details {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin-top: 14px;
}
.admin-booking-card__details div {
    padding: 10px 11px;
    border-radius: 11px;
    background: #f7ecef;
}
.admin-booking-card__details span,
.admin-booking-card__details strong {
    display: block;
}
.admin-booking-card__details span {
    color: #80666e;
    font-size: .7rem;
    font-weight: 800;
    text-transform: uppercase;
}
.admin-booking-card__details strong {
    margin-top: 4px;
    color: #4d363e;
    font-size: .84rem;
    overflow-wrap: anywhere;
}
.admin-booking-card__footer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 13px;
}
.admin-booking-card__footer a,
.admin-booking-card__footer button {
    border: 0;
    border-radius: 9px;
    padding: 9px 11px;
    color: #fff;
    font: inherit;
    font-size: .78rem;
    font-weight: 800;
    text-decoration: none;
    cursor: pointer;
}
.admin-booking-card__footer button { background: #6d3445; }
.admin-booking-card__footer a { background: #1f9d59; }


.admin-booking-card__footer a.is-due {
    background: #c56b2f;
}
.admin-booking-card__footer a.is-opened {
    background: #7f777a;
}

.admin-month-agenda {
    display: grid;
    gap: 18px;
    margin-top: 18px;
    padding: 22px;
    border: 1px solid rgba(154, 97, 115, .16);
    border-radius: 24px;
    background: rgba(255,255,255,.96);
    box-shadow: 0 16px 40px rgba(92,56,67,.07);
}
.admin-month-agenda__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
}
.admin-month-agenda__header > div:first-child {
    display: grid;
    gap: 4px;
}
.admin-month-agenda__header span {
    color: #9a5d70;
    font-size: .74rem;
    font-weight: 900;
    letter-spacing: .08em;
    text-transform: uppercase;
}
.admin-month-agenda__header strong {
    color: #402f35;
    font-size: 1.22rem;
    text-transform: capitalize;
}
.admin-month-agenda__nav {
    display: flex;
    align-items: center;
    gap: 8px;
}
.admin-month-agenda__nav button {
    min-width: 42px;
    height: 42px;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.admin-month-agenda__today {
    padding: 0 13px;
    width: auto !important;
}
.admin-month-agenda__days {
    display: grid;
    gap: 16px;
}
.admin-month-agenda__day {
    display: grid;
    gap: 9px;
}
.admin-month-agenda__day-header {
    display: flex;
    align-items: center;
    gap: 10px;
}
.admin-month-agenda__day-header strong {
    color: #5b3c47;
    font-size: .95rem;
}
.admin-month-agenda__day-header::after {
    content: "";
    flex: 1;
    height: 1px;
    background: #eadde1;
}
@media (max-width: 650px) {
    .admin-month-agenda {
        padding: 16px;
    }
    .admin-month-agenda__header {
        align-items: flex-start;
        flex-direction: column;
    }
    .admin-month-agenda__nav {
        width: 100%;
        justify-content: flex-end;
    }
}

.admin-message-center {
    display: grid;
    gap: 12px;
    margin-bottom: 18px;
    padding: 18px;
    border: 1px solid #e4cfd6;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.96);
    box-shadow: 0 10px 28px rgba(83, 48, 58, 0.06);
}
.admin-message-center__header {
    display: flex;
    justify-content: space-between;
    gap: 14px;
    align-items: center;
}
.admin-message-center__header h2 {
    margin: 0 0 5px;
    font-size: 1.05rem;
}
.admin-message-center__header p {
    margin: 0;
    color: #80666e;
    font-size: .86rem;
}
.admin-message-center__count {
    min-width: 64px;
    height: 46px;
    display: grid;
    place-items: center;
    border: 1px solid #d8bfc7;
    border-radius: 14px;
    padding: 0 14px;
    box-sizing: border-box;
    background: #fff7f9;
    color: #7a3f52;
    font-weight: 900;
    box-shadow: 0 6px 16px rgba(83, 48, 58, 0.06);
}
.admin-message-center__list {
    display: grid;
    gap: 9px;
}
.admin-message-item {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
    align-items: center;
    padding: 12px 13px;
    border-radius: 13px;
    background: #f8f1f3;
}
.admin-message-item strong,
.admin-message-item span {
    display: block;
}
.admin-message-item span {
    margin-top: 4px;
    color: #80666e;
    font-size: .8rem;
}
.admin-message-item a {
    border-radius: 10px;
    padding: 10px 12px;
    background: #1f9d59;
    color: #fff;
    font-size: .78rem;
    font-weight: 850;
    text-decoration: none;
    white-space: nowrap;
}
.admin-message-center__empty {
    margin: 0;
    color: #80666e;
    font-size: .88rem;
}

.admin-edit-form {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 13px;
}
.admin-edit-form label {
    display: grid;
    gap: 7px;
    font-size: .84rem;
    font-weight: 800;
}
.admin-edit-form input,
.admin-edit-form select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}
.admin-edit-form__full { grid-column: 1 / -1; }
.admin-edit-actions {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
    margin-top: 5px;
}
.admin-edit-actions button {
    border: 0;
    border-radius: 10px;
    padding: 11px 14px;
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}
.admin-edit-actions .save { background: #6d3445; }
.admin-edit-actions .cancel { background: #a23f4d; }
.admin-edit-actions .delete { background: #3e272d; }
.admin-edit-actions .close { background: #8a7078; }

.admin-client-card__actions .is-danger {
    background: #a23f4d;
    color: #fff;
}
.admin-client-card__metrics {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}

.admin-block-manager--bottom {
    margin-top: 22px;
    margin-bottom: 0;
}
.admin-block-date-row {
    display: grid;
    grid-template-columns: minmax(180px, 260px) minmax(220px, 1fr);
    gap: 13px;
    align-items: end;
}
.admin-block-date-row label {
    display: grid;
    gap: 7px;
    font-weight: 800;
    font-size: .84rem;
}
.admin-block-date-row input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}
.admin-block-times {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(86px, 1fr));
    gap: 9px;
    margin-top: 15px;
}
.admin-block-time {
    border: 1px solid #d9c1c8;
    border-radius: 11px;
    padding: 11px 8px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}
.admin-block-time.is-selected {
    background: #6d3445;
    color: #fff;
    border-color: #6d3445;
}
.admin-block-submit-row {
    display: grid;
    grid-template-columns: minmax(220px, 1fr) auto;
    gap: 10px;
    margin-top: 14px;
}
.admin-block-submit-row input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c7cc;
    border-radius: 11px;
    padding: 11px 12px;
    font: inherit;
}
.admin-block-submit-row button {
    border: 0;
    border-radius: 11px;
    padding: 11px 16px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-weight: 850;
    cursor: pointer;
}
.admin-block-submit-row button:disabled { opacity: .55; cursor: wait; }


.admin-top-agenda {
    display: grid;
    gap: 13px;
    margin-bottom: 18px;
}
.admin-top-agenda__header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    padding: 16px 18px;
    border: 1px solid rgba(154, 83, 104, 0.2);
    border-radius: 18px;
    background: #fff;
}
.admin-top-agenda__header span,
.admin-top-agenda__header strong { display: block; }
.admin-top-agenda__header span {
    margin-bottom: 5px;
    color: #8a7078;
    font-size: .78rem;
    font-weight: 800;
    text-transform: uppercase;
}
.admin-top-agenda__header strong {
    color: #4d3039;
    text-transform: capitalize;
}
.admin-top-agenda .admin-booking-card {
    border: 1px solid #e0c7cf;
    border-left: 6px solid #8b485d;
    background: #fffafb;
    color: #35272c;
    box-shadow: 0 9px 26px rgba(83, 48, 58, 0.07);
}
.admin-top-agenda .admin-booking-card:hover {
    box-shadow: 0 13px 32px rgba(83, 48, 58, 0.10);
}
.admin-top-agenda .admin-booking-card h3 {
    color: #302126;
}
.admin-top-agenda .admin-booking-card__time {
    color: #8b485d;
}
.admin-top-agenda .admin-booking-card__details strong {
    color: #50373f;
}
.admin-top-agenda .admin-booking-card__details div {
    background: #f8eef1;
}
.admin-top-agenda .admin-booking-card__details span {
    color: #80666e;
}
.admin-top-agenda .admin-booking-card.is-cancelled {
    border-left-color: #aaa0a4;
    background: #f7f4f5;
}
.admin-empty--top {
    border: 1px dashed #d9bec7;
    background: rgba(255,255,255,.9);
}

@media (max-width: 850px) {
    .admin-dashboard-cards { grid-template-columns: 1fr 1fr; }
    .admin-booking-card__details { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 620px) {
    .admin-dashboard-cards,
    .admin-booking-card__details,
    .admin-edit-form,
    .admin-block-date-row,
    .admin-block-submit-row {
        grid-template-columns: 1fr;
    }
    .admin-edit-form__full,
    .admin-edit-actions { grid-column: auto; }
    .admin-section-heading,
    .admin-top-agenda__header,
    .admin-booking-card__top { flex-direction: column; align-items: stretch; }

    .admin-message-center__header {
        align-items: stretch;
        flex-direction: column;
    }

    .admin-message-item {
        grid-template-columns: 1fr;
        align-items: stretch;
    }
}

/* Financeiro */
.admin-finance {
    display: grid;
    gap: 20px;
}

.admin-finance__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 20px;
    padding: 22px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 22px;
    background: rgba(255, 255, 255, 0.95);
    box-shadow: 0 14px 38px rgba(83, 48, 58, 0.07);
}

.admin-finance__eyebrow {
    display: block;
    margin-bottom: 6px;
    color: #9a5368;
    font-size: 0.72rem;
    font-weight: 900;
    letter-spacing: 0.12em;
    text-transform: uppercase;
}

.admin-finance__header h2,
.admin-finance__services h3 {
    margin: 0;
    color: #35272c;
}

.admin-finance__header p,
.admin-finance__services p {
    margin: 7px 0 0;
    color: #755961;
}

.admin-finance-month-picker {
    position: relative;
    width: min(100%, 430px);
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    overflow: visible;
}

.admin-finance-month-picker__quick {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) 52px;
    align-items: stretch;
    gap: 10px;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
}

.admin-finance-month-picker__quick > button {
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    border: 1px solid #d8c0c8;
    border-radius: 14px;
    background: #fff;
    color: #7b4053;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}

.admin-finance-month-picker__selected {
    display: grid !important;
    grid-template-columns: 42px minmax(0, 1fr) 30px !important;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    min-height: 58px;
    padding: 9px 12px !important;
    box-sizing: border-box;
    overflow: hidden;
    text-align: left;
    background:
        linear-gradient(135deg, #fffafb, #f7e9ee) !important;
    box-shadow: 0 8px 22px rgba(103, 57, 72, .07);
    transition: border-color .18s ease, box-shadow .18s ease;
}

.admin-finance-month-picker__selected.is-open {
    border-color: #b8798d !important;
    box-shadow: 0 10px 28px rgba(103, 57, 72, .12);
}

.admin-finance-month-picker__icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 12px;
    background: #efdce2;
    font-size: 1.05rem;
}

.admin-finance-month-picker__selected-text {
    min-width: 0;
    display: grid;
    gap: 2px;
    text-transform: capitalize;
}

.admin-finance-month-picker__selected-text small {
    color: #9b7d87;
    font-size: .62rem;
    font-weight: 850;
    text-transform: uppercase;
    letter-spacing: .07em;
}

.admin-finance-month-picker__selected-text strong {
    display: block;
    max-width: 100%;
    color: #623a48;
    font-size: .9rem;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.admin-finance-month-picker__chevron {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: #fff;
    color: #854d5f;
}

.admin-finance-month-panel {
    position: absolute;
    z-index: 30;
    top: calc(100% + 10px);
    left: 0;
    right: 0;
    display: grid;
    gap: 14px;
    padding: 16px;
    border: 1px solid #dfcbd1;
    border-radius: 20px;
    background: #fff;
    box-shadow: 0 20px 50px rgba(72, 39, 51, .16);
}

.admin-finance-month-panel__header {
    display: grid;
    grid-template-columns: 42px 1fr 42px;
    align-items: center;
    gap: 10px;
}

.admin-finance-month-panel__header strong {
    text-align: center;
    color: #543740;
    font-size: 1rem;
}

.admin-finance-month-panel__header button,
.admin-finance-month-panel__current {
    border: 1px solid #dfcbd1;
    border-radius: 11px;
    background: #fff8fa;
    color: #814b5d;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}

.admin-finance-month-panel__header button {
    height: 40px;
}

.admin-finance-month-panel__grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
}

.admin-finance-month-panel__grid button {
    min-height: 64px;
    display: grid;
    place-items: center;
    gap: 3px;
    border: 1px solid #ead9de;
    border-radius: 14px;
    padding: 8px;
    background: #fffafb;
    color: #70505a;
    font: inherit;
    cursor: pointer;
}

.admin-finance-month-panel__grid button span {
    color: #a4828c;
    font-size: .63rem;
    font-weight: 850;
    text-transform: uppercase;
}

.admin-finance-month-panel__grid button strong {
    font-size: .76rem;
}

.admin-finance-month-panel__grid button.is-selected {
    border-color: #9a5368;
    background: linear-gradient(135deg, #965168, #74384b);
    color: #fff;
    box-shadow: 0 7px 18px rgba(116, 56, 75, .18);
}

.admin-finance-month-panel__grid button.is-selected span {
    color: rgba(255,255,255,.78);
}

.admin-finance-month-panel__current {
    width: 100%;
    min-height: 42px;
}

/* Identidade única para controles acionáveis do Admin. Estados semânticos
   (status, indisponível, bloqueado, passado e pagamento) permanecem intactos. */
.admin-page .admin-primary-button,
.admin-page .admin-secondary-button,
.admin-page .admin-action,
.admin-page .admin-dashboard-card,
.admin-page .admin-section-date-controls button,
.admin-page .admin-agenda-date-picker__month button,
.admin-page .admin-agenda-date-picker__panel-navs button,
.admin-page .admin-manual-month-calendar__header button,
.admin-page .admin-manual-month-calendar__grid button:not(.is-past):not(.is-blocked),
.admin-page .admin-manual-week-day:not(.is-past):not(.is-blocked),
.admin-page .admin-manual-times-grid button:not(.is-past):not(.is-blocked),
.admin-page .admin-block-time,
.admin-page .admin-block-submit-row button,
.admin-page .admin-schedule-config-add-inline button,
.admin-page .admin-schedule-config-editor__actions button,
.admin-page .admin-edit-actions button,
.admin-page .admin-nail-form__actions .save,
.admin-page .admin-nail-record__new-button,
.admin-page .admin-nail-form__file-button,
.admin-page .admin-service-summary-card__actions button,
.admin-page .admin-finance-month-panel__grid button,
.admin-page .admin-booking-card__footer button,
.admin-page .admin-booking-card__footer a:not(.is-due):not(.is-opened),
.admin-page .admin-modal__actions button {
    background: var(--color-primary-action);
    background-image: none;
    border-color: var(--color-primary-action);
    color: #fff;
}

.admin-page .admin-dashboard-card.is-active,
.admin-page .admin-finance-month-panel__grid button.is-selected,
.admin-page .admin-block-time.is-selected {
    background: var(--color-primary-action);
    border-color: var(--color-primary-action);
    color: #fff;
}

.admin-page .admin-primary-button:hover,
.admin-page .admin-secondary-button:hover,
.admin-page .admin-action:hover,
.admin-page .admin-dashboard-card:hover,
.admin-page .admin-section-date-controls button:hover,
.admin-page .admin-agenda-date-picker__month button:hover,
.admin-page .admin-agenda-date-picker__panel-navs button:hover,
.admin-page .admin-manual-month-calendar__header button:hover,
.admin-page .admin-manual-month-calendar__grid button:not(:disabled):hover,
.admin-page .admin-manual-week-day:not(:disabled):hover,
.admin-page .admin-manual-times-grid button:not(:disabled):hover,
.admin-page .admin-block-time:hover,
.admin-page .admin-block-submit-row button:hover,
.admin-page .admin-schedule-config-add-inline button:hover,
.admin-page .admin-schedule-config-editor__actions button:hover,
.admin-page .admin-edit-actions button:hover,
.admin-page .admin-nail-form__actions button:hover,
.admin-page .admin-nail-record__new-button:hover,
.admin-page .admin-nail-form__file-button:hover,
.admin-page .admin-service-summary-card__actions button:hover,
.admin-page .admin-finance-month-panel__grid button:not(:disabled):hover,
.admin-page .admin-booking-card__footer button:hover,
.admin-page .admin-booking-card__footer a:not(.is-due):not(.is-opened):hover,
.admin-page .admin-modal__actions button:hover {
    background: var(--color-primary-action-hover);
    background-image: none;
    border-color: var(--color-primary-action-hover);
    color: #fff;
}

.admin-page .admin-primary-button:disabled,
.admin-page .admin-secondary-button:disabled,
.admin-page .admin-action:disabled,
.admin-page .admin-block-submit-row button:disabled,
.admin-page .admin-schedule-config-add-inline button:disabled,
.admin-page .admin-schedule-config-editor__actions button:disabled,
.admin-page .admin-edit-actions button:disabled,
.admin-page .admin-nail-form__actions button:disabled,
.admin-page .admin-service-summary-card__actions button:disabled {
    background: var(--color-primary-action);
    background-image: none;
    border-color: var(--color-primary-action);
    color: #fff;
    opacity: .72;
    cursor: not-allowed;
}

.admin-page .admin-nail-form__file-button input,
.admin-page .admin-nail-form__preview button {
    background: var(--color-primary-action);
    border-color: var(--color-primary-action);
}

.admin-page .admin-month-agenda__nav button,
.admin-page .admin-agenda-view-switcher button,
.admin-page .admin-message-item a,
.admin-page .admin-view-switch button,
.admin-page .admin-date-navigation button,
.admin-page .admin-agenda__appointment-actions button,
.admin-page .admin-details-button,
.admin-page .admin-block-form button,
.admin-page .admin-block-item button,
.admin-page .admin-week__actions button,
.admin-page .admin-finance-month-picker__quick > button,
.admin-page .admin-finance-month-panel__header button,
.admin-page .admin-schedule-config-add button,
.admin-page .admin-schedule-config-time button,
.admin-page .admin-client-picker__results button,
.admin-page .admin-selected-client button {
    background: var(--color-primary-action);
    background-image: none;
    border-color: var(--color-primary-action);
    color: #fff;
}

.admin-page .admin-agenda-view-switcher {
    display: flex;
    gap: 8px;
    margin: 16px 0;
    flex-wrap: wrap;
}

.admin-page .admin-agenda-view-switcher button[aria-pressed="false"] {
    background: #fff;
    background-image: none;
    border: 1px solid var(--color-primary-action);
    color: var(--color-primary-action);
}

.admin-page .admin-message-item a:hover,
.admin-page .admin-view-switch button:hover,
.admin-page .admin-date-navigation button:hover,
.admin-page .admin-agenda__appointment-actions button:hover,
.admin-page .admin-details-button:hover,
.admin-page .admin-block-form button:hover,
.admin-page .admin-block-item button:hover,
.admin-page .admin-week__actions button:hover,
.admin-page .admin-finance-month-picker__quick > button:hover,
.admin-page .admin-finance-month-panel__header button:hover,
.admin-page .admin-schedule-config-add button:hover,
.admin-page .admin-schedule-config-time button:hover,
.admin-page .admin-client-picker__results button:hover,
.admin-page .admin-selected-client button:hover {
    background: var(--color-primary-action-hover);
    background-image: none;
    border-color: var(--color-primary-action-hover);
    color: #fff;
}

.admin-page .admin-schedule-config-time button.is-secondary,
.admin-page .admin-schedule-config-time button.is-danger,
.admin-page .admin-client-card__actions button.is-secondary,
.admin-page .admin-client-card__actions button.is-nail-record,
.admin-page .admin-client-card__actions button.is-danger,
.admin-page .admin-edit-actions .cancel,
.admin-page .admin-edit-actions .delete,
.admin-page .admin-edit-actions .close {
    background: var(--color-primary-action);
    background-image: none;
    border-color: var(--color-primary-action);
    color: #fff;
}

.admin-page .admin-view-switch button.is-active,
.admin-page .admin-finance-month-panel__grid button.is-selected,
.admin-page .admin-schedule-config-times-grid button.is-selected,
.admin-page .admin-manual-times button.is-selected {
    background: var(--color-primary-action) !important;
    border-color: var(--color-primary-action) !important;
    color: #fff !important;
}

.admin-page .admin-schedule-config-card .admin-manual-week-day.is-selected {
    background: var(--color-primary-action) !important;
    border-color: var(--color-primary-action) !important;
    color: #fff !important;
    box-shadow: 0 7px 18px rgba(109, 52, 69, .16) !important;
}

.admin-finance__period {
    display: flex;
    gap: 7px;
    align-items: baseline;
    padding: 0 4px;
    color: #80666e;
    text-transform: capitalize;
}

.admin-finance__period strong {
    color: #4a343b;
    font-size: 1.06rem;
}

.admin-finance__cards {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
}

.admin-finance-card {
    min-height: 132px;
    padding: 20px;
    border: 1px solid rgba(125, 78, 91, 0.13);
    border-radius: 20px;
    background: #fff;
    box-shadow: 0 12px 32px rgba(83, 48, 58, 0.06);
}

.admin-finance-card span,
.admin-finance-card small {
    display: block;
}

.admin-finance-card span {
    color: #80666e;
    font-size: 0.8rem;
    font-weight: 850;
    text-transform: uppercase;
    letter-spacing: 0.04em;
}

.admin-finance-card strong {
    display: block;
    margin: 12px 0 8px;
    color: #4f303a;
    font-size: clamp(1.45rem, 3vw, 2rem);
}

.admin-finance-card small {
    color: #91747c;
    line-height: 1.35;
}

.admin-finance-card--completed {
    background: linear-gradient(145deg, #fff, #f0f8f2);
}

.admin-finance-card--forecast {
    background: linear-gradient(145deg, #fff, #f8edf1);
}

.admin-finance__services {
    padding: 22px;
    border: 1px solid rgba(125, 78, 91, 0.12);
    border-radius: 22px;
    background: rgba(255, 255, 255, 0.95);
    box-shadow: 0 14px 38px rgba(83, 48, 58, 0.07);
}

.admin-finance__services-header {
    margin-bottom: 18px;
}

.admin-finance-service-cards {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    display: grid;
    gap: 14px;
    box-sizing: border-box;
}

.admin-finance-service-card {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow: hidden;
    box-sizing: border-box;
    border: 1px solid #ead9de;
    border-radius: 18px;
    background: #fff;
    box-shadow: 0 8px 24px rgba(83, 48, 58, 0.05);
}

.admin-finance-service-card__row {
    min-width: 0;
    display: grid;
    gap: 5px;
    padding: 14px 16px;
    box-sizing: border-box;
    border-bottom: 1px solid #f0e4e8;
}

.admin-finance-service-card__row span {
    color: #8b7078;
    font-size: 0.69rem;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 0.045em;
}

.admin-finance-service-card__row strong {
    color: #5b3c46;
    font-size: 0.96rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
}

.admin-finance-service-card__row--service {
    background: linear-gradient(135deg, #fffafb, #f8edf1);
}

.admin-finance-service-card__row--service strong {
    color: #473239;
    font-size: 1rem;
}

.admin-finance-service-card__row--total {
    border-bottom: 0;
    background: #f7e9ee;
}

.admin-finance-service-card__row--total strong {
    color: #793e51;
    font-size: 1.05rem;
}

.admin-finance__empty {
    display: grid;
    gap: 6px;
    padding: 30px 18px;
    border-radius: 16px;
    background: #faf6f7;
    text-align: center;
    color: #80666e;
}

.admin-finance__empty strong {
    color: #4d363e;
}

.admin-finance__note {
    margin: 0;
    padding: 13px 16px;
    border-radius: 14px;
    background: #f7eef1;
    color: #755961;
    font-size: 0.83rem;
}

@media (max-width: 980px) {
    .admin-finance__cards {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .admin-finance__header {
        flex-direction: column;
    }
}

@media (max-width: 620px) {
    .admin-finance__cards {
        grid-template-columns: 1fr;
    }

    .admin-finance,
    .admin-finance__header,
    .admin-finance__cards,
    .admin-finance__services,
    .admin-finance-service-cards,
    .admin-finance-service-card {
        width: 100%;
        max-width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }

    .admin-finance__services {
        overflow: hidden;
    }

    .admin-finance-service-card__row {
        padding: 13px 14px;
    }

    .admin-finance-month-picker {
        width: 100%;
        max-width: 100%;
        min-width: 0;
        align-self: stretch;
    }

    .admin-finance-month-picker__quick {
        width: 100%;
        max-width: 100%;
        min-width: 0;
        grid-template-columns: 46px minmax(0, 1fr) 46px;
    }

    .admin-finance-month-picker__selected {
        min-width: 0;
        max-width: 100%;
        grid-template-columns: 40px minmax(0, 1fr) 28px !important;
        gap: 8px;
        padding: 8px 9px !important;
    }

    .admin-finance-month-picker__icon {
        width: 40px;
        height: 40px;
    }

    .admin-finance-month-picker__selected-text small {
        font-size: .56rem;
        letter-spacing: .055em;
    }

    .admin-finance-month-picker__selected-text strong {
        font-size: .83rem;
    }

    .admin-finance-month-panel {
        position: static;
        margin-top: 10px;
    }

    .admin-finance-month-panel__grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}


/* REGISTROS FOTOGRÁFICOS DAS UNHAS */

.admin-client-history {
    width: min(100%, 820px);
}

.admin-client-history__section {
    margin-top: 24px;
    padding-top: 22px;
    border-top: 1px solid #eee4e7;
}

.admin-client-history__section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
}

.admin-client-history__section-header h3 {
    margin: 0;
    color: #35272c;
    font-size: 1.05rem;
}

.admin-client-history__section-header p {
    margin: 5px 0 0;
    color: #80666e;
    font-size: 0.82rem;
    line-height: 1.5;
}

.admin-nail-record__new-button {
    flex: 0 0 auto;
    border: 0;
    border-radius: 11px;
    padding: 11px 14px;
    background: #6d3445;
    color: #fff;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-nail-form {
    display: grid;
    gap: 15px;
    margin-bottom: 18px;
    padding: 18px;
    border: 1px solid #e8d8dd;
    border-radius: 16px;
    background: #fcf8f9;
}

.admin-nail-form__camera-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.admin-nail-form__file-button {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 10px 14px;
    border: 1px solid #cfaab5;
    border-radius: 11px;
    background: #fff;
    color: #6d3445;
    font-size: 0.8rem;
    font-weight: 900;
    cursor: pointer;
    overflow: hidden;
}

.admin-nail-form__file-button.is-camera {
    background: var(--color-primary-action);
    border-color: transparent;
    color: #fff;
}

.admin-nail-form__file-button input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
}

.admin-nail-form textarea {
    width: 100%;
    min-height: 100px;
    resize: vertical;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}

.admin-nail-form textarea:focus {
    outline: 2px solid rgba(184, 120, 139, 0.26);
    border-color: #a96679;
}

.admin-nail-form__previews {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
}

.admin-nail-form__preview {
    position: relative;
    overflow: hidden;
    border-radius: 13px;
    aspect-ratio: 1;
    background: #efe3e7;
}

.admin-nail-form__preview img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
}

.admin-nail-form__preview button {
    position: absolute;
    top: 7px;
    right: 7px;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 50%;
    background: rgba(45, 25, 31, 0.84);
    color: #fff;
    font-size: 1rem;
    cursor: pointer;
}

.admin-nail-form__hint,
.admin-nail-form__message {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.5;
}

.admin-nail-form__hint {
    color: #80666e;
}

.admin-nail-form__message.is-error {
    color: #a02f3d;
}

.admin-nail-form__message.is-success {
    color: #287c4a;
}

.admin-nail-form__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.admin-nail-form__actions button {
    border: 0;
    border-radius: 11px;
    padding: 12px 15px;
    font: inherit;
    font-size: 0.8rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-nail-form__actions .save {
    background: #6d3445;
    color: #fff;
}

.admin-nail-form__actions .cancel {
    background: #eadde1;
    color: #6d3445;
}

.admin-nail-form__actions button:disabled {
    opacity: 0.55;
    cursor: wait;
}

.admin-nail-records {
    display: grid;
    gap: 13px;
}

.admin-nail-record {
    padding: 15px;
    border: 1px solid #eadde1;
    border-radius: 15px;
    background: #fff;
}

.admin-nail-record__top {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    align-items: flex-start;
}

.admin-nail-record__top strong {
    color: #4d363e;
}

.admin-nail-record__top span {
    color: #8a7078;
    font-size: 0.76rem;
    white-space: nowrap;
}

.admin-nail-record__top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
}

.admin-nail-record__delete {
    border: 1px solid #e6b8bf;
    border-radius: 9px;
    padding: 7px 10px;
    background: #fff1f3;
    color: #a23f4d;
    font: inherit;
    font-size: 0.75rem;
    font-weight: 900;
    cursor: pointer;
}

.admin-nail-record__delete:hover {
    background: #ffe5e9;
}

.admin-nail-record__delete:disabled {
    opacity: 0.55;
    cursor: wait;
}

.admin-nail-record__notes {
    margin: 10px 0 0;
    color: #654d55;
    font-size: 0.86rem;
    line-height: 1.55;
    white-space: pre-wrap;
}

.admin-nail-record__photos {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 9px;
    margin-top: 13px;
}

.admin-nail-record__photos a {
    overflow: hidden;
    border-radius: 12px;
    aspect-ratio: 1;
    background: #efe3e7;
}

.admin-nail-record__photos img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
}

.admin-nail-records__empty,
.admin-nail-records__loading {
    padding: 18px;
    border-radius: 13px;
    background: #faf5f7;
    color: #80666e;
    text-align: center;
    font-size: 0.84rem;
}

@media (max-width: 620px) {
    .admin-client-history {
        width: min(100%, 650px);
        padding: 19px;
    }

    .admin-client-history__section-header {
        flex-direction: column;
    }

    .admin-nail-record__new-button {
        width: 100%;
    }

    .admin-nail-form__camera-actions,
    .admin-nail-form__actions {
        flex-direction: column;
    }

    .admin-nail-form__file-button,
    .admin-nail-form__actions button {
        width: 100%;
        box-sizing: border-box;
    }

    .admin-nail-form__previews,
    .admin-nail-record__photos {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .admin-nail-record__top {
        flex-direction: column;
    }
}



.admin-manual-booking {
    display: grid;
    gap: 14px;
    margin-top: 18px;
}

.admin-manual-booking__section {
    display: grid;
    grid-template-columns: 42px minmax(0, 1fr);
    gap: 14px;
    padding: 18px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    background: #fff;
}

.admin-manual-booking__step {
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--color-primary-action);
    color: #fff;
    font-size: .78rem;
    font-weight: 900;
}

.admin-manual-booking__content { min-width: 0; }
.admin-manual-booking__content h3 { margin: 0; color: #4d363e; }
.admin-manual-booking__content > p { margin: 6px 0 14px; color: #80666e; font-size: .84rem; }

.admin-manual-booking__service,
.admin-client-picker > input {
    width: 100%; box-sizing: border-box; border: 1px solid #dbc5cc; border-radius: 13px;
    padding: 12px 13px; background: #fff; color: #35272c; font: inherit;
}

.admin-client-picker { position: relative; }
.admin-client-picker__results {
    position: absolute; z-index: 20; top: calc(100% + 7px); left: 0; right: 0; max-height: 300px;
    overflow: auto; border: 1px solid #dbc5cc; border-radius: 14px; padding: 6px; background: #fff;
    box-shadow: 0 16px 40px rgba(83,48,58,.14);
}
.admin-client-picker__results button {
    width: 100%; display: grid; grid-template-columns: 42px minmax(0, 1fr); gap: 10px; align-items: center;
    border: 0; border-radius: 11px; padding: 9px; background: transparent; color: #4d363e; text-align: left; cursor: pointer;
}
.admin-client-picker__results button:hover { background: #faf5f7; }
.admin-client-picker__results strong, .admin-client-picker__results small { display: block; }
.admin-client-picker__results small { margin-top: 3px; color: #8a7078; }
.admin-client-picker__avatar {
    width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%;
    background: #f1e2e7; color: #7a4052; font-size: .72rem; font-weight: 900;
}
.admin-client-picker__empty { padding: 14px; color: #80666e; text-align: center; }

.admin-selected-client {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px;
    padding: 13px 14px; border: 1px solid #e2ccd3; border-radius: 14px; background: #faf5f7;
}
.admin-selected-client span, .admin-selected-client strong, .admin-selected-client small { display: block; }
.admin-selected-client span { color: #9a6c79; font-size: .68rem; font-weight: 900; text-transform: uppercase; }
.admin-selected-client strong { margin-top: 4px; color: #4d363e; }
.admin-selected-client small { margin-top: 3px; color: #80666e; }
.admin-selected-client button {
    border: 1px solid #d7c0c7; border-radius: 10px; padding: 8px 11px; background: #fff; color: #6d3445;
    font: inherit; font-weight: 850; cursor: pointer;
}
.admin-selected-client button:disabled {
    opacity: .55;
    cursor: not-allowed;
}
.admin-appointment-search-client {
    margin-top: 10px;
}

.admin-manual-week-picker { display: grid; gap: 12px; }
.admin-manual-week-picker__top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.admin-manual-week-picker__month, .admin-manual-week-picker__navs { display: flex; align-items: center; gap: 8px; }
.admin-manual-week-picker__month strong { color: #4d363e; text-transform: capitalize; }
.admin-manual-week-picker__month button, .admin-manual-week-picker__navs button {
    width: 40px; height: 40px; border: 1px solid #dbc5cc; border-radius: 11px; background: #fff;
    color: #6d3445; font: inherit; font-weight: 900; cursor: pointer;
}

.admin-manual-week-days { display: grid; gap: 6px; }
.admin-manual-week-days__row { display: grid; gap: 6px; }
.admin-manual-week-days__row--four { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.admin-manual-week-days__row--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.admin-manual-week-day {
    min-width: 0; border: 1px solid #e0d0d5; border-radius: 12px; padding: 9px 5px; background: #fff;
    color: #5d464d; font: inherit; cursor: pointer;
}
.admin-manual-week-day span, .admin-manual-week-day strong { display: block; }
.admin-manual-week-day span { color: #8a7078; font-size: .66rem; font-weight: 850; text-transform: capitalize; }
.admin-manual-week-day strong { margin-top: 3px; font-size: .9rem; }
.admin-manual-week-day.is-selected {
    border-color: #9a5368; background: #f7e9ed; color: #6d3445; box-shadow: 0 0 0 2px rgba(154,83,104,.12);
}
.admin-manual-week-day.is-past { opacity: .38; cursor: not-allowed; }

.admin-manual-month-calendar { border: 1px solid #eadde1; border-radius: 16px; padding: 13px; background: #fff; }
.admin-manual-month-calendar__header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.admin-manual-month-calendar__header strong { color: #4d363e; text-transform: capitalize; }
.admin-manual-month-calendar__header button {
    width: 36px; height: 36px; border: 1px solid #dbc5cc; border-radius: 9px; background: #fff; color: #6d3445; cursor: pointer;
}
.admin-manual-month-calendar__weekdays, .admin-manual-month-calendar__grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; }
.admin-manual-month-calendar__weekdays span { padding: 4px 0; color: #9a7a84; font-size: .65rem; font-weight: 900; text-align: center; }
.admin-manual-month-calendar__grid button { aspect-ratio: 1; border: 0; border-radius: 9px; background: #faf5f7; color: #5d464d; cursor: pointer; }
.admin-manual-month-calendar__grid button.is-selected { background: var(--color-primary-action); color: #fff; font-weight: 900; }
.admin-manual-month-calendar__grid button.is-past { opacity: .3; cursor: not-allowed; }
.admin-manual-month-calendar__grid .is-empty { visibility: hidden; }

.admin-manual-times { display: grid; grid-template-columns: repeat(auto-fit, minmax(68px, 1fr)); gap: 7px; }
.admin-manual-times button {
    min-height: 38px; border: 1px solid #e0d0d5; border-radius: 10px; background: #fff; color: #5d464d;
    font: inherit; font-size: .82rem; font-weight: 850; cursor: pointer;
}
.admin-manual-times button.is-selected { border-color: #9a5368; background: var(--color-primary-action); color: #fff; }
.admin-manual-times__empty { padding: 14px; border-radius: 12px; background: #faf5f7; color: #80666e; text-align: center; }

.admin-manual-booking__summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.admin-manual-booking__summary div { min-width: 0; padding: 12px; border-radius: 12px; background: #faf5f7; }
.admin-manual-booking__summary span, .admin-manual-booking__summary strong { display: block; }
.admin-manual-booking__summary span { margin-bottom: 4px; color: #9a707c; font-size: .68rem; font-weight: 850; text-transform: uppercase; }
.admin-manual-booking__summary strong { overflow-wrap: anywhere; color: #4d363e; font-size: .82rem; }
.admin-manual-booking__actions { display: flex; gap: 10px; }

@media (max-width: 760px) {
    .admin-manual-booking__section { grid-template-columns: 1fr; }
    .admin-manual-booking__step { width: 32px; height: 32px; }
    .admin-manual-booking__summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 520px) {
    .admin-manual-week-picker__top { align-items: flex-start; flex-direction: column; }
    .admin-manual-week-picker__navs { width: 100%; justify-content: flex-end; }
    .admin-manual-booking__summary { grid-template-columns: 1fr; }
    .admin-manual-booking__actions { flex-direction: column; }
}
`;


const MIRIAN_ADMIN_EMAIL = "mirian201420@gmail.com";
const EXISTING_EMAIL_SIGNUP_MESSAGE =
    'Você já possui uma conta cadastrada com esse e-mail. Caso não lembre a senha, você pode recuperá-la na aba Entrar, digitando seu e-mail e clicando em "Esqueci a senha" logo abaixo.';

function isExistingEmailSignupError(error: unknown) {
    if (!error || typeof error !== "object") return false;

    const authError = error as {
        code?: unknown;
        status?: unknown;
        message?: unknown;
    };
    const code = typeof authError.code === "string"
        ? authError.code.trim().toLowerCase()
        : "";

    if (["user_already_exists", "email_exists", "user_already_registered"].includes(code)) {
        return true;
    }

    if (authError.status !== 422 || typeof authError.message !== "string") {
        return false;
    }

    return /already\s+(registered|exists)|email\s+(is\s+)?already\s+(registered|exists)/i.test(authError.message);
}

const MIRIAN_LAST_MODE_KEY = "mirian-last-access-mode";
type MirianAccessMode = "admin" | "client";

function getMirianLastAccessMode(): MirianAccessMode | null {
    try {
        const value = window.localStorage.getItem(MIRIAN_LAST_MODE_KEY);
        return value === "admin" || value === "client" ? value : null;
    } catch {
        return null;
    }
}

function setMirianLastAccessMode(mode: MirianAccessMode) {
    try {
        window.localStorage.setItem(MIRIAN_LAST_MODE_KEY, mode);
    } catch {
        // Navegadores em modo privado podem bloquear localStorage.
    }
}

function clearMirianLastAccessMode() {
    try {
        window.localStorage.removeItem(MIRIAN_LAST_MODE_KEY);
    } catch {
        // Navegadores em modo privado podem bloquear localStorage.
    }
}



type FriendlyTimePickerProps = {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
};

function FriendlyTimePicker({
                                value,
                                onChange,
                                disabled = false,
                            }: FriendlyTimePickerProps) {
    const [selectedHour = "", selectedMinute = ""] = value
        ? value.split(":")
        : ["", ""];

    function normalizePart(nextValue: string, max: number) {
        const digits = nextValue.replace(/\D/g, "").slice(0, 2);

        if (!digits) return "";

        const numericValue = Number(digits);

        if (Number.isNaN(numericValue)) return "";
        if (numericValue > max) return String(max).padStart(2, "0");

        return digits;
    }

    function changeHour(nextValue: string) {
        const nextHour = normalizePart(nextValue, 23);

        if (!nextHour && !selectedMinute) {
            onChange("");
            return;
        }

        onChange(`${nextHour}:${selectedMinute}`);
    }

    function changeMinute(nextValue: string) {
        const nextMinute = normalizePart(nextValue, 59);

        if (!selectedHour && !nextMinute) {
            onChange("");
            return;
        }

        onChange(`${selectedHour}:${nextMinute}`);
    }

    function finishHour() {
        if (!selectedHour) return;

        const normalizedHour = String(
            Math.min(23, Math.max(0, Number(selectedHour) || 0)),
        ).padStart(2, "0");

        onChange(`${normalizedHour}:${selectedMinute}`);
    }

    function finishMinute() {
        if (!selectedMinute) return;

        const normalizedMinute = String(
            Math.min(59, Math.max(0, Number(selectedMinute) || 0)),
        ).padStart(2, "0");

        onChange(`${selectedHour}:${normalizedMinute}`);
    }

    const displayValue =
        selectedHour && selectedMinute
            ? `${selectedHour.padStart(2, "0")}:${selectedMinute.padStart(2, "0")}`
            : selectedHour || selectedMinute
                ? `${selectedHour || "--"}:${selectedMinute || "--"}`
                : "--:--";

    return (
        <div className="admin-friendly-time-picker">
            <div className="admin-friendly-time-picker__display" aria-live="polite">
                <span>HORÁRIO ESCOLHIDO</span>
                <strong>{displayValue}</strong>
            </div>

            <div className="admin-friendly-time-picker__controls">
                <label>
                    <span>HORA</span>
                    <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={2}
                        placeholder="--"
                        value={selectedHour}
                        disabled={disabled}
                        onChange={(event) => changeHour(event.target.value)}
                        onBlur={finishHour}
                        aria-label="Digite a hora"
                    />
                </label>

                <span className="admin-friendly-time-picker__separator">:</span>

                <label>
                    <span>MINUTO</span>
                    <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={2}
                        placeholder="--"
                        value={selectedMinute}
                        disabled={disabled}
                        onChange={(event) => changeMinute(event.target.value)}
                        onBlur={finishMinute}
                        aria-label="Digite os minutos"
                    />
                </label>
            </div>

            <small className="admin-friendly-time-picker__hint">
                Toque em Hora ou Minuto e digite pelo teclado numérico do celular.
            </small>
        </div>
    );
}



const adminServiceManagerStyles = `
.admin-service-manager {
    display: grid;
    gap: 22px;
}

.admin-schedule-config-card {
    display: grid;
    gap: 20px;
}
.admin-schedule-config-panel {
    gap: 16px;
}
.admin-schedule-config-manual-section {
    align-items: flex-start;
}
.admin-schedule-config-add-inline {
    display: grid;
    grid-template-columns: minmax(0, 360px) auto;
    gap: 12px;
    align-items: end;
    margin-top: 8px;
}
.admin-schedule-config-add-inline label,
.admin-schedule-config-editor__actions label {
    display: grid;
    gap: 7px;
}
.admin-schedule-config-add-inline label > span,
.admin-schedule-config-current-date span,
.admin-schedule-config-editor__header span,
.admin-schedule-config-editor__actions label > span {
    color: #9a5d70;
    font-size: .72rem;
    font-weight: 900;
    letter-spacing: .06em;
}
.admin-schedule-config-add-inline input,
.admin-schedule-config-editor__actions input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 14px;
    padding: 13px 14px;
    background: #fff;
    color: #35272c;
    font: inherit;
}

.admin-friendly-time-picker {
    display: grid;
    gap: 12px;
    padding: 14px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    background: linear-gradient(180deg, #fff, #fff8fa);
    box-shadow: 0 8px 22px rgba(109, 52, 69, .07);
}
.admin-friendly-time-picker__display {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 13px;
    background: #f8eef1;
}
.admin-friendly-time-picker__display span,
.admin-friendly-time-picker__controls label > span {
    color: #9a5d70;
    font-size: .68rem;
    font-weight: 900;
    letter-spacing: .07em;
}
.admin-friendly-time-picker__display strong {
    color: #6d3445;
    font-size: 1.35rem;
    letter-spacing: .04em;
}
.admin-friendly-time-picker__controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    gap: 10px;
    align-items: end;
}
.admin-friendly-time-picker__controls label {
    display: grid;
    gap: 6px;
}
.admin-friendly-time-picker__controls input {
    width: 100%;
    min-height: 52px;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 14px;
    padding: 10px 13px;
    background: #fff;
    color: #4f353e;
    font: inherit;
    font-size: 1.1rem;
    font-weight: 900;
    text-align: center;
    letter-spacing: .08em;
    outline: none;
}
.admin-friendly-time-picker__controls input:focus {
    border-color: #dbc5cc;
    box-shadow: none;
    background: #fff;
}
.admin-friendly-time-picker__controls input:disabled {
    opacity: .58;
}
.admin-friendly-time-picker__hint {
    color: #927780;
    font-size: .72rem;
    font-weight: 700;
}
.admin-friendly-time-picker__separator {
    align-self: center;
    padding-top: 18px;
    color: #9a5368;
    font-size: 1.45rem;
    font-weight: 900;
}
.admin-schedule-config-add-inline button,
.admin-schedule-config-editor__actions button {
    border: 0;
    border-radius: 14px;
    padding: 13px 16px;
    background: linear-gradient(135deg, #7c4356, #b2607d);
    color: #fff;
    font: inherit;
    font-weight: 800;
    cursor: pointer;
}
.admin-schedule-config-add-inline button:disabled,
.admin-schedule-config-editor__actions button:disabled {
    opacity: .6;
    cursor: wait;
}
.admin-schedule-config-current-date {
    display: grid;
    gap: 4px;
    margin-top: 16px;
}
.admin-schedule-config-current-date strong {
    color: #4f353e;
}
.admin-schedule-config-times-grid {
    margin-top: 14px;
}

/* Configuração de horários: seleção sem alternar cores. */
.admin-schedule-config-card .admin-manual-week-day.is-selected {
    border-color: #e0d0d5 !important;
    background: #fff !important;
    color: #5d464d !important;
    box-shadow: none !important;
}
.admin-schedule-config-card .admin-manual-week-day.is-selected span {
    color: #8a7078 !important;
}
.admin-schedule-config-times-grid button.is-selected {
    border-color: #e0d0d5 !important;
    background: #fff !important;
    color: #5d464d !important;
    box-shadow: none !important;
}
.admin-friendly-time-picker__part.is-active {
    border-color: #dbc5cc;
    background: #fff;
    box-shadow: none;
}
.admin-schedule-config-editor {
    display: grid;
    gap: 12px;
    margin-top: 16px;
    padding: 16px;
    border: 1px solid #eadde1;
    border-radius: 20px;
    background: #fffafb;
}
.admin-schedule-config-editor__header {
    display: grid;
    gap: 4px;
}
.admin-schedule-config-editor__header strong {
    color: #4f353e;
    font-size: 1.1rem;
}
.admin-schedule-config-editor__actions {
    display: grid;
    grid-template-columns: minmax(0, 360px) repeat(3, auto);
    gap: 10px;
    align-items: end;
}
.admin-schedule-config-editor__actions .is-danger {
    background: #fff0f1;
    color: #a23f4d;
}
.admin-schedule-config-editor__actions .is-secondary {
    background: #eee4e7;
    color: #6d4853;
}
@media (max-width: 760px) {
    .admin-schedule-config-add-inline,
    .admin-schedule-config-editor__actions {
        grid-template-columns: 1fr;
    }
    .admin-friendly-time-picker {
        padding: 12px;
    }
    .admin-friendly-time-picker__display strong {
        font-size: 1.25rem;
    }
}
.admin-schedule-config-card .admin-service-form-card__heading p {
    max-width: 720px;
    margin: 6px 0 0;
    color: #8a7078;
    line-height: 1.5;
}
.admin-schedule-config-week {
    display: grid;
    gap: 12px;
    padding: 16px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    background: #fffafb;
}
.admin-schedule-config-week__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    color: #fff;
    text-transform: capitalize;
}
.admin-schedule-config-week__top > div {
    display: flex;
    gap: 7px;
}
.admin-schedule-config-week__top button {
    width: 40px;
    height: 40px;
    border: 1px solid #dbc5cc;
    border-radius: 11px;
    background: #fff;
    color: #6d3445;
    font: inherit;
    font-size: 1.15rem;
    font-weight: 900;
    cursor: pointer;
}
.admin-schedule-config-selected-date {
    display: grid;
    gap: 4px;
    padding: 14px 16px;
    border-radius: 15px;
    background: #f8eef1;
}
.admin-schedule-config-selected-date span,
.admin-schedule-config-add label > span,
.admin-schedule-config-times__heading span {
    color: #9a5d70;
    font-size: .72rem;
    font-weight: 900;
    letter-spacing: .06em;
}
.admin-schedule-config-selected-date strong {
    color: #4f353e;
    text-transform: capitalize;
}
.admin-schedule-config-add {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 10px;
    align-items: end;
}
.admin-schedule-config-add label {
    display: grid;
    gap: 7px;
}
.admin-schedule-config-add input,
.admin-schedule-config-time input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.admin-schedule-config-add button,
.admin-schedule-config-time button {
    border: 0;
    border-radius: 11px;
    padding: 11px 14px;
    background: #7b3f53;
    color: #fff;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.admin-schedule-config-add button:disabled,
.admin-schedule-config-time button:disabled {
    opacity: .55;
    cursor: wait;
}
.admin-schedule-config-times {
    display: grid;
    gap: 12px;
}
.admin-schedule-config-times__heading {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
}
.admin-schedule-config-times__heading > div {
    display: grid;
    gap: 4px;
}
.admin-schedule-config-times__heading strong {
    color: #4f353e;
}
.admin-schedule-config-times__heading small {
    color: #927780;
}
.admin-schedule-config-time-list {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 9px;
}
.admin-schedule-config-time {
    display: grid;
    grid-template-columns: minmax(62px, 1fr) auto auto;
    gap: 7px;
    align-items: center;
    padding: 10px;
    border: 1px solid #eadde1;
    border-radius: 13px;
    background: #fff;
}
.admin-schedule-config-time strong {
    color: #50373f;
    font-size: 1rem;
}
.admin-schedule-config-time button.is-secondary {
    background: #eee4e7;
    color: #6d4853;
}
.admin-schedule-config-time button.is-danger {
    background: #fff0f1;
    color: #a23f4d;
}
.admin-schedule-config-divider {
    display: flex;
    align-items: center;
    gap: 12px;
    color: #9a5d70;
    font-size: .76rem;
    font-weight: 900;
    letter-spacing: .08em;
    text-transform: uppercase;
}
.admin-schedule-config-divider::before,
.admin-schedule-config-divider::after {
    content: "";
    flex: 1;
    height: 1px;
    background: #ead9de;
}
@media (max-width: 700px) {
    .admin-schedule-config-add {
        grid-template-columns: 1fr;
    }
    .admin-schedule-config-times__heading {
        align-items: flex-start;
        flex-direction: column;
    }
    .admin-schedule-config-time-list {
        grid-template-columns: 1fr;
    }
    .admin-schedule-config-time {
        grid-template-columns: 1fr 1fr;
    }
    .admin-schedule-config-time strong,
    .admin-schedule-config-time input {
        grid-column: 1 / -1;
    }
}
.admin-service-form-card,
.admin-service-list-section {
    border: 1px solid rgba(154, 97, 115, .16);
    border-radius: 24px;
    background: rgba(255,255,255,.94);
    padding: 22px;
    box-shadow: 0 16px 40px rgba(92, 56, 67, .07);
}
.admin-service-form-card__heading,
.admin-service-list-section__heading {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
}
.admin-service-form-card__heading span,
.admin-service-list-section__heading span {
    display: block;
    margin-bottom: 5px;
    color: #a16074;
    font-size: .72rem;
    font-weight: 900;
    letter-spacing: .14em;
}
.admin-service-form-card__heading h3,
.admin-service-list-section__heading h3 {
    margin: 0;
    color: #3e2d33;
    font-size: 1.35rem;
}
.admin-service-form-card__cancel {
    border: 1px solid #dcc4cb;
    border-radius: 12px;
    padding: 9px 12px;
    background: #fff;
    color: #7d4457;
    font: inherit;
    font-size: .78rem;
    font-weight: 800;
    cursor: pointer;
}
.admin-service-form-fields {
    display: grid;
    gap: 16px;
}
.admin-service-form-fields label {
    display: grid;
    gap: 8px;
}
.admin-service-form-fields label > span {
    color: #5d444c;
    font-size: .78rem;
    font-weight: 900;
    letter-spacing: .045em;
}
.admin-service-form-fields input {
    width: 100%;
    min-height: 52px;
    box-sizing: border-box;
    border: 1px solid #decbd1;
    border-radius: 14px;
    padding: 0 15px;
    background: #fffdfd;
    color: #33272b;
    font: inherit;
    outline: none;
}
.admin-service-form-fields input:focus {
    border-color: #a86175;
    box-shadow: 0 0 0 3px rgba(168,97,117,.1);
}
.admin-service-price-field,
.admin-service-duration-field {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    border: 1px solid #decbd1;
    border-radius: 14px;
    overflow: hidden;
    background: #fffdfd;
}
.admin-service-price-field > span,
.admin-service-duration-field > span {
    padding: 0 14px;
    color: #8c6c76;
    font-size: .86rem;
    font-weight: 800;
}
.admin-service-price-field input,
.admin-service-duration-field input {
    border: 0;
    border-radius: 0;
    box-shadow: none !important;
}
.admin-service-duration-field {
    grid-template-columns: minmax(0, 1fr) auto;
}
.admin-service-form-card__save {
    width: 100%;
    margin-top: 20px;
    border: 0;
    border-radius: 14px;
    padding: 15px 18px;
    background: linear-gradient(135deg, #a86175, #713c4c);
    color: #fff;
    font: inherit;
    font-weight: 900;
    cursor: pointer;
}
.admin-service-form-card__save:disabled {
    opacity: .55;
    cursor: wait;
}
.admin-service-list-section__heading > strong {
    display: grid;
    place-items: center;
    min-width: 42px;
    height: 42px;
    border-radius: 50%;
    background: #f6e9ed;
    color: #8f5063;
}
.admin-service-cards {
    display: grid;
    gap: 12px;
}
.admin-service-summary-card {
    border: 1px solid #ead9de;
    border-radius: 18px;
    background: #fff;
    overflow: hidden;
    cursor: pointer;
    transition: transform .16s ease, border-color .16s ease, box-shadow .16s ease;
}
.admin-service-summary-card:hover,
.admin-service-summary-card.is-expanded {
    border-color: #c99daa;
    box-shadow: 0 10px 26px rgba(100, 57, 70, .08);
}
.admin-service-summary-card__main {
    display: grid;
    grid-template-columns: 44px minmax(0, 1fr) auto;
    align-items: center;
    gap: 13px;
    padding: 16px;
}
.admin-service-summary-card__icon {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 14px;
    background: #f8edf0;
    color: #9c5d70;
    font-size: 1.1rem;
}
.admin-service-summary-card__content > strong {
    display: block;
    margin-bottom: 9px;
    color: #382b30;
    font-size: 1rem;
}
.admin-service-summary-card__details {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
}
.admin-service-summary-card__details span {
    display: grid;
    gap: 1px;
}
.admin-service-summary-card__details small {
    color: #9b858c;
    font-size: .68rem;
}
.admin-service-summary-card__details b {
    color: #6f4854;
    font-size: .84rem;
}
.admin-service-summary-card__chevron {
    color: #9a6575;
    font-size: 1.25rem;
}
.admin-service-summary-card__actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    padding: 0 16px 16px;
}
.admin-service-summary-card__actions button {
    border-radius: 12px;
    padding: 11px 12px;
    font: inherit;
    font-size: .8rem;
    font-weight: 900;
    cursor: pointer;
}
.admin-service-summary-card__actions .edit {
    border: 1px solid #cfaab5;
    background: #fff8fa;
    color: #824e5e;
}
.admin-service-summary-card__actions .delete {
    border: 1px solid #e4b7ba;
    background: #fff5f5;
    color: #9d444a;
}
.admin-service-summary-card__actions button:disabled {
    opacity: .5;
    cursor: wait;
}
@media (max-width: 620px) {
    .admin-service-form-card,
    .admin-service-list-section {
        padding: 17px;
        border-radius: 20px;
    }
    .admin-service-form-card__heading {
        flex-direction: column;
    }
    .admin-service-summary-card__details {
        gap: 10px;
    }
    .admin-service-summary-card__actions {
        grid-template-columns: 1fr;
    }
}
`;



const adminClientScheduledMetricStyles = `
@media (max-width: 620px) {
    .admin-client-card__metrics {
        gap: 7px;
    }

    .admin-client-card__metrics div {
        padding: 9px 8px;
    }

    .admin-client-card__metrics span {
        font-size: .61rem;
        line-height: 1.2;
    }

    .admin-client-card__metrics strong {
        font-size: .9rem;
    }
}

/* Cards compactos expansíveis — Agenda do dia/semana/mês e Clientes */
.admin-booking-card--collapsible,
.admin-client-card--collapsible {
    position: relative;
    cursor: pointer;
}

.admin-payment-control {
    position: absolute;
    top: 13px;
    right: 14px;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 7px;
}

.admin-payment-control small {
    font-size: .68rem;
    font-weight: 900;
    line-height: 1;
    white-space: nowrap;
}

.admin-payment-control.is-unpaid small {
    color: #a43f4b;
}

.admin-payment-control.is-paid small {
    color: #24734a;
}

.admin-payment-control button {
    position: relative;
    width: 48px;
    height: 27px;
    flex: 0 0 48px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: #c84f5a;
    box-shadow: inset 0 0 0 1px rgba(91, 24, 34, .12);
    cursor: pointer;
    transition: background .18s ease, opacity .18s ease;
}

.admin-payment-control.is-paid button {
    background: #2e9a61;
}

.admin-payment-control button span {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 21px;
    height: 21px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 2px 7px rgba(52, 28, 35, .25);
    transition: transform .18s ease;
}

.admin-payment-control.is-paid button span {
    transform: translateX(21px);
}

.admin-payment-control button:focus-visible {
    outline: 3px solid rgba(109, 52, 69, .2);
    outline-offset: 2px;
}

.admin-payment-control button:disabled {
    opacity: .55;
    cursor: wait;
}

.admin-booking-card__top {
    padding-top: 34px;
}

.admin-booking-card--collapsible:focus-visible,
.admin-client-card--collapsible:focus-visible {
    outline: 3px solid rgba(154, 83, 104, .18);
    outline-offset: 2px;
}

.admin-booking-card__compact-date,
.admin-client-card__compact-date {
    margin-top: 12px;
    padding: 11px 13px;
    border-radius: 12px;
    background: #faf5f7;
}

.admin-booking-card__compact-date span,
.admin-client-card__compact-date span {
    display: block;
    color: #8a7078;
    font-size: .7rem;
    font-weight: 800;
    text-transform: uppercase;
}

.admin-booking-card__compact-date strong,
.admin-client-card__compact-date strong {
    display: block;
    margin-top: 4px;
    color: #4d363e;
    font-size: .88rem;
}

.admin-booking-card__details--expanded {
    margin-top: 12px;
}

.admin-client-card__compact-summary {
    display: grid;
    gap: 12px;
}

.admin-client-card__compact-main {
    min-width: 0;
}

.admin-client-card__compact-main h3 {
    margin: 4px 0 0;
    color: #35272c;
    font-size: 1rem;
    overflow-wrap: anywhere;
}

.admin-client-card__compact-time {
    display: block;
    color: #8f3f58;
    font-size: 1.05rem;
    font-weight: 900;
}

.admin-client-card--collapsible:not(.is-expanded) {
    padding: 14px 16px;
}

.admin-client-card--collapsible.is-expanded {
    cursor: default;
}

@media (max-width: 620px) {
    .admin-booking-card--collapsible:not(.is-expanded),
    .admin-client-card--collapsible:not(.is-expanded) {
        padding: 14px;
    }

    .admin-booking-card__top {
        align-items: flex-start;
        gap: 10px;
    }

    .admin-booking-card__compact-date,
    .admin-client-card__compact-date {
        margin-top: 10px;
        padding: 10px 12px;
    }

    .admin-client-card__compact-summary {
        gap: 10px;
    }

    .admin-payment-control {
        top: 11px;
        right: 11px;
    }
}

`;

const adminEditDateTimeStyles = `
.admin-edit-date-time {
    display: grid;
    gap: 9px;
}
.admin-edit-date-time__label {
    color: #513a42;
    font-size: .9rem;
    font-weight: 850;
}
.admin-edit-date-time__toggle {
    width: 100%;
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr) 38px;
    align-items: center;
    gap: 12px;
    border: 1px solid #dfcbd1;
    border-radius: 17px;
    padding: 13px 14px;
    background:
        linear-gradient(135deg, rgba(255,248,250,.98), rgba(250,238,242,.98));
    color: #513a42;
    text-align: left;
    font: inherit;
    cursor: pointer;
    box-shadow: 0 8px 22px rgba(112, 62, 79, .07);
    transition:
        border-color .18s ease,
        box-shadow .18s ease,
        transform .18s ease;
}
.admin-edit-date-time__toggle:hover,
.admin-edit-date-time__toggle.is-open {
    border-color: #bd8798;
    box-shadow: 0 10px 28px rgba(112, 62, 79, .11);
}
.admin-edit-date-time__toggle:active {
    transform: scale(.995);
}
.admin-edit-date-time__icon {
    display: grid;
    place-items: center;
    width: 46px;
    height: 46px;
    border-radius: 14px;
    background: #f2dfe5;
    color: #874b5f;
    font-size: 1.25rem;
}
.admin-edit-date-time__selected {
    min-width: 0;
    display: grid;
    gap: 4px;
}
.admin-edit-date-time__selected small {
    color: #9b7f88;
    font-size: .66rem;
    font-weight: 850;
    text-transform: uppercase;
    letter-spacing: .075em;
}
.admin-edit-date-time__selected strong {
    color: #463138;
    font-size: .92rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
}
.admin-edit-date-time__time {
    width: fit-content;
    margin-top: 2px;
    border-radius: 999px;
    padding: 5px 9px;
    background: #7d3f53;
    color: #fff;
    font-size: .78rem;
    font-weight: 900;
}
.admin-edit-date-time__chevron {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: #fff;
    color: #824b5d;
    font-size: 1rem;
    font-weight: 900;
    box-shadow: 0 4px 12px rgba(83, 47, 59, .08);
}
.admin-edit-date-time__picker {
    display: grid;
    gap: 18px;
    border: 1px solid #eadde1;
    border-radius: 18px;
    padding: 14px;
    background: #fffafb;
    box-shadow: 0 12px 30px rgba(86, 49, 62, .06);
}
.admin-edit-date-time__times {
    display: grid;
    gap: 10px;
}
.admin-edit-date-time__times-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    color: #563e47;
}
.admin-edit-date-time__times-heading span {
    color: #9b7a85;
    font-size: .75rem;
}
.admin-booking-card__music {
    grid-column: 1 / -1;
}
.admin-booking-card__music strong {
    white-space: normal;
    overflow-wrap: anywhere;
}
.admin-booking-card__discount-note {
    display: block;
    margin-top: 4px;
    color: #287044;
    font-size: .68rem;
    font-weight: 850;
}
.admin-edit-form textarea,
.admin-client-editor textarea {
    width: 100%;
    box-sizing: border-box;
    min-height: 92px;
    resize: vertical;
    border: 1px solid #dbc5cc;
    border-radius: 12px;
    padding: 12px 13px;
    background: #fff;
    color: #35272c;
    font: inherit;
    line-height: 1.45;
}
.admin-edit-form textarea:focus,
.admin-client-editor textarea:focus {
    outline: none;
    border-color: #a86175;
    box-shadow: 0 0 0 3px rgba(168,97,117,.1);
}
.admin-anamnesis-card {
    display: grid;
    gap: 16px;
    margin-top: 8px;
    padding: 18px;
    border: 1px solid #e6d3d9;
    border-radius: 20px;
    background: linear-gradient(135deg, #fffafb, #f8eef1);
    box-shadow: 0 10px 26px rgba(93, 53, 66, .06);
}
.admin-anamnesis-card__header span {
    display: block;
    margin-bottom: 4px;
    color: #a26a7c;
    font-size: .68rem;
    font-weight: 900;
    letter-spacing: .1em;
    text-transform: uppercase;
}
.admin-anamnesis-card__header h3 {
    margin: 0;
    color: #4c333b;
    font-size: 1.12rem;
}
.admin-anamnesis-card__questions {
    display: grid;
    gap: 14px;
}
.admin-anamnesis-card__questions label {
    display: grid;
    gap: 7px;
    padding: 13px;
    border: 1px solid #eadde1;
    border-radius: 15px;
    background: rgba(255,255,255,.9);
}
.admin-anamnesis-card__questions label > span {
    color: #5e424b;
    font-size: .82rem;
    font-weight: 850;
    line-height: 1.35;
}
.admin-anamnesis-card__questions input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid #dbc8ce;
    border-radius: 11px;
    padding: 11px 12px;
    background: #fff;
    color: #35272c;
    font: inherit;
}
.admin-anamnesis-card__questions input:focus {
    outline: none;
    border-color: #a86175;
    box-shadow: 0 0 0 3px rgba(168,97,117,.1);
}
.admin-anamnesis-card__loading {
    margin: 0;
    color: #80666e;
    font-size: .85rem;
}
@media (max-width: 620px) {
    .admin-edit-date-time__toggle {
        grid-template-columns: 42px minmax(0, 1fr) 34px;
        gap: 10px;
        padding: 12px;
        border-radius: 15px;
    }
    .admin-edit-date-time__icon {
        width: 42px;
        height: 42px;
        border-radius: 12px;
        font-size: 1.1rem;
    }
    .admin-edit-date-time__selected strong {
        font-size: .88rem;
    }
    .admin-edit-date-time__picker {
        padding: 11px;
    }
}
`;


function AdminPanel() {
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
    }, [isAuthenticated]);

    const [adminView, setAdminView] = useState<
        "overview" | "agenda" | "week" | "month" | "new" | "waiting" | "clients" | "finance" | "schedule" | "settings" | "blocks"
    >("overview");
    const [isAdminMenuOpen, setIsAdminMenuOpen] = useState(false);
    const adminMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
    const adminMenuContainerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!isAdminMenuOpen) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            setIsAdminMenuOpen(false);
            adminMenuTriggerRef.current?.focus();
        };
        const closeOnOutsidePointer = (event: PointerEvent) => {
            if (event.target instanceof Node && !adminMenuContainerRef.current?.contains(event.target)) {
                setIsAdminMenuOpen(false);
            }
        };
        document.addEventListener("keydown", closeOnEscape);
        document.addEventListener("pointerdown", closeOnOutsidePointer);
        return () => {
            document.removeEventListener("keydown", closeOnEscape);
            document.removeEventListener("pointerdown", closeOnOutsidePointer);
        };
    }, [isAdminMenuOpen]);
    const [agendaDate, setAgendaDate] = useState(formatDateForInput(new Date()));
    const [monthlyAgendaMonth, setMonthlyAgendaMonth] = useState(() =>
        formatDateForInput(new Date()).slice(0, 7),
    );
    const [selectedOverviewDate, setSelectedOverviewDate] = useState(() =>
        formatDateForInput(new Date()),
    );
    const [agendaWeekReferenceDate, setAgendaWeekReferenceDate] = useState(
        formatDateForInput(new Date()),
    );
    const [showAgendaDatePicker, setShowAgendaDatePicker] = useState(false);
    const [showAgendaMonthCalendar, setShowAgendaMonthCalendar] = useState(true);
    const [agendaCalendarMonth, setAgendaCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });
    const [financeMonth, setFinanceMonth] = useState(() => formatDateForInput(new Date()).slice(0, 7));
    const [showFinanceMonthPicker, setShowFinanceMonthPicker] = useState(false);
    const [financePickerYear, setFinancePickerYear] = useState(() => new Date().getFullYear());

    const [showManualForm, setShowManualForm] = useState(false);
    const [adminClientProfiles, setAdminClientProfiles] = useState<ClientProfile[]>([]);
    const [manualClientSearch, setManualClientSearch] = useState("");
    const [selectedManualClient, setSelectedManualClient] = useState<AdminBookingClient | null>(null);
    const [manualServiceName, setManualServiceName] = useState(fallbackServices[0].name);
    const [manualDate, setManualDate] = useState(formatDateForInput(new Date()));
    const [manualWeekReferenceDate, setManualWeekReferenceDate] = useState(formatDateForInput(new Date()));
    const [manualTime, setManualTime] = useState("");
    const [showManualMonthCalendar, setShowManualMonthCalendar] = useState(true);
    const [manualCalendarMonth, setManualCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });
    const [manualError, setManualError] = useState("");
    const [manualSuccess, setManualSuccess] = useState("");
    const [isSavingManualAppointment, setIsSavingManualAppointment] = useState(false);

    const [selectedAdminAppointment, setSelectedAdminAppointment] = useState<AdminAppointment | null>(null);
    const [expandedAppointmentCardId, setExpandedAppointmentCardId] = useState<string | null>(null);
    const [pendingAppointmentNavigationId, setPendingAppointmentNavigationId] = useState<string | null>(null);
    const [appointmentSearch, setAppointmentSearch] = useState("");
    const [expandedClientCardKey, setExpandedClientCardKey] = useState<string | null>(null);
    const [updatingPaymentAppointmentIds, setUpdatingPaymentAppointmentIds] = useState<string[]>([]);
    const [editAppointmentName, setEditAppointmentName] = useState("");
    const [editAppointmentPhone, setEditAppointmentPhone] = useState("");
    const [editAppointmentEmail, setEditAppointmentEmail] = useState("");
    const [editAppointmentMusicTaste, setEditAppointmentMusicTaste] = useState("");
    const [editAppointmentService, setEditAppointmentService] = useState("");
    const [editAppointmentDate, setEditAppointmentDate] = useState("");
    const [editAppointmentTime, setEditAppointmentTime] = useState("");
    const [showEditServicePicker, setShowEditServicePicker] = useState(false);
    const [showEditDateTimePicker, setShowEditDateTimePicker] = useState(false);
    const [editWeekReferenceDate, setEditWeekReferenceDate] = useState(formatDateForInput(new Date()));
    const [showEditMonthCalendar, setShowEditMonthCalendar] = useState(true);
    const [editCalendarMonth, setEditCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });
    const [appointmentEditError, setAppointmentEditError] = useState("");
    const [isSavingAppointment, setIsSavingAppointment] = useState(false);

    const [clientSearch, setClientSearch] = useState("");
    const [clientAppointmentFilter, setClientAppointmentFilter] = useState<ClientAppointmentFilter>("all");
    const [pendingClientNavigationKey, setPendingClientNavigationKey] = useState<string | null>(null);
    const [selectedClient, setSelectedClient] = useState<AdminClient | null>(null);
    const [editingClient, setEditingClient] = useState<AdminClient | null>(null);
    const [editClientName, setEditClientName] = useState("");
    const [editClientPhone, setEditClientPhone] = useState("");
    const [editClientEmail, setEditClientEmail] = useState("");
    const [editClientMusicTaste, setEditClientMusicTaste] = useState("");
    const [clientAnamnesis, setClientAnamnesis] =
        useState<ClientAnamnesisForm>(emptyClientAnamnesis);
    const [isLoadingClientAnamnesis, setIsLoadingClientAnamnesis] = useState(false);
    const [clientEditError, setClientEditError] = useState("");
    const [isSavingClient, setIsSavingClient] = useState(false);
    const [passwordResetClient, setPasswordResetClient] = useState<ClientProfile | null>(null);
    const [passwordResetPassword, setPasswordResetPassword] = useState("");
    const [passwordResetConfirmation, setPasswordResetConfirmation] = useState("");
    const [passwordResetVisible, setPasswordResetVisible] = useState(false);
    const [passwordResetAuthorized, setPasswordResetAuthorized] = useState(false);
    const [passwordResetError, setPasswordResetError] = useState("");
    const [passwordResetSuccess, setPasswordResetSuccess] = useState("");
    const [isSavingPasswordReset, setIsSavingPasswordReset] = useState(false);
    const [swapStep, setSwapStep] = useState<AdminSwapStep | null>(null);
    const [swapFirstClient, setSwapFirstClient] = useState<AdminClient | null>(null);
    const [swapSecondClient, setSwapSecondClient] = useState<AdminClient | null>(null);
    const [swapFirstAppointment, setSwapFirstAppointment] = useState<AdminAppointment | null>(null);
    const [swapSecondAppointment, setSwapSecondAppointment] = useState<AdminAppointment | null>(null);
    const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
    const [swapError, setSwapError] = useState("");
    const [isSwapping, setIsSwapping] = useState(false);
    const [deletingClientKey, setDeletingClientKey] = useState("");
    const [clearingCancelledAppointmentId, setClearingCancelledAppointmentId] =
        useState<string | null>(null);
    const [deletingConfirmedAppointmentId, setDeletingConfirmedAppointmentId] =
        useState<string | null>(null);
    const [appointmentToRestore, setAppointmentToRestore] =
        useState<AdminAppointment | null>(null);
    const [isRestoringAppointment, setIsRestoringAppointment] = useState(false);

    const [nailRecords, setNailRecords] = useState<NailRecord[]>([]);
    const [isLoadingNailRecords, setIsLoadingNailRecords] = useState(false);
    const nailRecordLoadVersionRef = useRef(0);
    const [showNailRecordForm, setShowNailRecordForm] = useState(false);
    const [nailRecordNotes, setNailRecordNotes] = useState("");
    const [nailRecordFiles, setNailRecordFiles] = useState<File[]>([]);
    const [nailRecordError, setNailRecordError] = useState("");
    const [nailRecordSuccess, setNailRecordSuccess] = useState("");
    const [isSavingNailRecord, setIsSavingNailRecord] = useState(false);
    const [deletingNailRecordId, setDeletingNailRecordId] = useState<string | null>(null);

    const nailRecordFilePreviews = useMemo(
        () => nailRecordFiles.map((file) => ({
            file,
            url: URL.createObjectURL(file),
        })),
        [nailRecordFiles],
    );

    useEffect(() => {
        return () => {
            nailRecordFilePreviews.forEach((preview) => URL.revokeObjectURL(preview.url));
        };
    }, [nailRecordFilePreviews]);

    const [adminTimeOverrides, setAdminTimeOverrides] = useState<ScheduleTimeOverride[]>([]);

    const [scheduleConfigDate, setScheduleConfigDate] = useState(formatDateForInput(new Date()));
    const [scheduleConfigWeekReferenceDate, setScheduleConfigWeekReferenceDate] = useState(formatDateForInput(new Date()));
    const [scheduleConfigCalendarMonth, setScheduleConfigCalendarMonth] = useState(() => {
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), 1);
    });
    const [scheduleConfigNewTime, setScheduleConfigNewTime] = useState("");
    const [scheduleConfigEditingTime, setScheduleConfigEditingTime] = useState<string | null>(null);
    const [scheduleConfigEditedTime, setScheduleConfigEditedTime] = useState("");
    const [scheduleConfigError, setScheduleConfigError] = useState("");
    const [scheduleConfigSuccess, setScheduleConfigSuccess] = useState("");
    const [isSavingScheduleConfig, setIsSavingScheduleConfig] = useState(false);
    const [showScheduleEditor, setShowScheduleEditor] = useState(false);

    const [blockDate, setBlockDate] = useState(() => formatEstablishmentDate(new Date()));
    const [blockWeekReferenceDate, setBlockWeekReferenceDate] = useState(() => formatEstablishmentDate(new Date()));
    const [blockCalendarMonth, setBlockCalendarMonth] = useState(() => {
        const selected = parseLocalDate(formatEstablishmentDate(new Date()));
        return new Date(selected.getFullYear(), selected.getMonth(), 1);
    });
    const [selectedBlockTimes, setSelectedBlockTimes] = useState<string[]>([]);
    const [blockReason, setBlockReason] = useState("");
    const [personalBlockStart, setPersonalBlockStart] = useState("");
    const [personalBlockEnd, setPersonalBlockEnd] = useState("");
    const [personalBlockReason, setPersonalBlockReason] = useState("");
    const [editingPersonalBlockId, setEditingPersonalBlockId] = useState<string | null>(null);
    const [isSavingPersonalBlock, setIsSavingPersonalBlock] = useState(false);
    const [blockError, setBlockError] = useState("");
    const [isSavingBlock, setIsSavingBlock] = useState(false);
    const [showBlockEditor, setShowBlockEditor] = useState(false);

    const [settingsError, setSettingsError] = useState("");
    const [settingsSuccess, setSettingsSuccess] = useState("");
    const [savingServiceId, setSavingServiceId] = useState<number | null>(null);
    const [serviceFormName, setServiceFormName] = useState("");
    const [serviceFormPrice, setServiceFormPrice] = useState("");
    const [serviceFormDuration, setServiceFormDuration] = useState("");
    const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
    const [showServiceForm, setShowServiceForm] = useState(false);
    const [expandedServiceId, setExpandedServiceId] = useState<number | null>(null);
    const [deletingServiceId, setDeletingServiceId] = useState<number | null>(null);

    useEffect(() => {
        const timer = window.setInterval(() => setNotificationClock(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => {
        const clock = window.setInterval(() => {
            setAdminNow(new Date());
        }, 30000);

        return () => window.clearInterval(clock);
    }, []);




    useEffect(() => {
        function updateBackToTopVisibility() {
            setShowAdminBackToTop(window.scrollY > 320);
        }

        updateBackToTopVisibility();

        window.addEventListener("scroll", updateBackToTopVisibility, {
            passive: true,
        });

        return () => {
            window.removeEventListener("scroll", updateBackToTopVisibility);
        };
    }, []);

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
    }, []);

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

        async function loadAdminData() {
            if (!hasLoadedAdminData) setIsLoading(true);
            setPanelError("");
            const [
                {data: appointmentData, error: appointmentError},
                {data: blockData, error: blockLoadError},
                {data: serviceData, error: serviceLoadError},
                {data: clientProfileData, error: clientProfileLoadError},
                {data: timeOverrideData, error: timeOverrideLoadError},
            ] = await Promise.all([
                supabase.from("appointments")
                    .select("id, client_id, client_name, client_phone, client_email, musical_taste, service_name, appointment_date, start_time, duration_minutes, price_cents, original_price_cents, referral_discount_percent, referral_reward_id, is_referred_first_appointment, is_paid, client_hidden, status, confirmation_sent_at, created_at")
                    .order("appointment_date", {ascending: true})
                    .order("start_time", {ascending: true}),
                supabase.rpc("admin_list_schedule_blocks", {p_block_date: null}),
                supabase.from("services")
                    .select("id, name, description, duration_minutes, price_cents, display_order")
                    .order("price_cents", {ascending: false})
                    .order("name", {ascending: true}),
                supabase.from("client_profiles")
                    .select("id, full_name, phone, email, musical_taste, phone_digits, user_id, profile_photo_path, created_at, updated_at")
                    .order("full_name", {ascending: true}),
                supabase.from("schedule_time_overrides")
                    .select("id, override_date, start_time, is_available, created_at, updated_at")
                    .order("override_date", {ascending: true})
                    .order("start_time", {ascending: true}),
            ]);

            if (timeOverrideLoadError) {
                console.warn("Exceções de horário ainda não disponíveis no ADM:", timeOverrideLoadError);
            }

            if (appointmentError || blockLoadError || serviceLoadError || clientProfileLoadError) {
                console.error("Erro ao carregar painel:", appointmentError || blockLoadError || serviceLoadError || clientProfileLoadError);
                setPanelError("Não foi possível carregar os dados do painel. Atualize a página.");
                setIsLoading(false);
                return;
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
            if (serviceData?.length) setManualServiceName(serviceData[0].name);
            hasLoadedAdminData = true;
            setIsLoading(false);
        }

        async function initializeAdminData() {
            await loadAdminData();
        }

        void initializeAdminData();
        const appointmentsChannel = supabase.channel("admin-appointments-updates")
            .on("postgres_changes", {event: "*", schema: "public", table: "appointments"}, () => void loadAdminData())
            .subscribe();
        const clientProfilesChannel = supabase.channel("admin-client-profiles-updates")
            .on(
                "postgres_changes",
                {event: "*", schema: "public", table: "client_profiles"},
                () => void loadAdminData(),
            )
            .subscribe();

        const timeOverridesChannel = supabase.channel("admin-schedule-time-overrides-updates")
            .on(
                "postgres_changes",
                {event: "*", schema: "public", table: "schedule_time_overrides"},
                () => void loadAdminData(),
            )
            .subscribe();
        const refresh = () => { if (document.visibilityState === "visible") void loadAdminData(); };
        const refreshTimer = window.setInterval(refresh, 30000);
        window.addEventListener("focus", refresh);

        return () => {
            isPushStateCurrent = false;
            void supabase.removeChannel(appointmentsChannel);
            void supabase.removeChannel(clientProfilesChannel);
            void supabase.removeChannel(timeOverridesChannel);
            window.clearInterval(refreshTimer);
            window.removeEventListener("focus", refresh);
        };
    }, [isAuthenticated]);

    async function toggleAdminPush() {
        if (isUpdatingAdminPush || adminPushState === "loading" || adminPushState === "unsupported" || adminPushState === "configuration-error" || adminPushState === "blocked") return;
        setIsUpdatingAdminPush(true);
        setAdminPushMessage("");

        try {
            if (adminPushState === "error") {
                setAdminPushState("loading");
                const state = await getAdminPushState();
                setAdminPushState(state);
                setAdminPushMessage(state === "enabled" ? "Notificações confirmadas neste aparelho." : "");
            } else if (adminPushState === "enabled") {
                setAdminPushState("loading");
                await disableAdminPush();
                const state = await getAdminPushState();
                if (state === "enabled") throw new Error("O backend ainda informa que este aparelho está inscrito no escopo ADM.");
                setAdminPushState(state);
                setAdminPushMessage("Notificações desativadas neste aparelho.");
            } else {
                setAdminPushState("loading");
                await enableAdminPush();
                const state = await getAdminPushState();
                if (state !== "enabled") throw new Error("O backend não confirmou a ativação neste aparelho.");
                setAdminPushState(state);
                setAdminPushMessage("Notificações ativadas neste aparelho.");
            }
        } catch (error) {
            console.error("Erro ao configurar notificações push:", error);
            const state = await getAdminPushState().catch((): AdminPushState => "error");
            setAdminPushState(state);
            setAdminPushMessage(state === "error"
                ? error instanceof Error ? error.message : "Não foi possível confirmar o estado no backend. Tente novamente."
                : error instanceof Error ? error.message : "Não foi possível configurar as notificações.");
        } finally {
            setIsUpdatingAdminPush(false);
        }
    }

    useEffect(() => {
        if (!showAdminNotifications) return;
        adminNotificationsCloseRef.current?.focus();
        function handleEscape(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
            setShowAdminNotifications(false);
            adminNotificationsTriggerRef.current?.focus();
        }
        window.addEventListener("keydown", handleEscape);
        return () => {
            window.removeEventListener("keydown", handleEscape);
        };
    }, [showAdminNotifications]);

    function closeAdminNotifications() {
        setShowAdminNotifications(false);
        adminNotificationsTriggerRef.current?.focus();
    }

    function openAdminNotifications() {
        setShowAdminNotifications(true);
        if (isAuthenticated) {
            void supabase.rpc("get_admin_referrals").then(({data, error}) => {
                if (error) {
                    setAdminReferralsError("Não foi possível carregar as indicações agora.");
                    return;
                }
                setAdminReferralsError("");
                setAdminReferrals((data ?? []) as AdminReferral[]);
            });
        }
        setAdminPushState("loading");
        setAdminPushMessage("");
        void getAdminPushState().then((state) => {
            setAdminPushState(state);
            setAdminPushMessage(state === "configuration-error"
                ? "Configuração Web Push indisponível."
                : state === "blocked" ? "Permissão de notificações bloqueada no navegador."
                    : state === "unsupported" ? "Este navegador não oferece suporte a Web Push."
                        : "");
        }).catch((error: unknown) => {
            setAdminPushState("error");
            setAdminPushMessage(error instanceof Error ? error.message : "Não foi possível confirmar o estado das notificações ADM.");
        });
    }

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
        window.scrollTo({
            top: 0,
            behavior: "smooth",
        });
    }

    function appointmentConflicts(
        appointmentId: string,
        date: string,
        time: string,
        durationMinutes: number,
    ) {
        const start = getMinutesFromTime(time);
        const end = start + durationMinutes;
        const conflictsAppointment = appointments.some((appointment) => {
            if (
                appointment.id === appointmentId ||
                appointment.status === "cancelled" ||
                appointment.status === "no-show" ||
                appointment.appointment_date !== date
            ) return false;
            const existingStart = getMinutesFromTime(appointment.start_time);
            return intervalsOverlap(start, end, existingStart, existingStart + appointment.duration_minutes);
        });
        const conflictsBlock = adminBlocks.some((block) =>
            block.block_date === date &&
            intervalsOverlap(start, end, getMinutesFromTime(block.start_time), getMinutesFromTime(block.end_time)),
        );
        return conflictsAppointment || conflictsBlock;
    }

    function manualAppointmentConflicts(
        date: string,
        time: string,
        selectedServiceDurationMinutes: number,
    ) {
        if (hasScheduleBlockConflict(adminBlocks, date, time, selectedServiceDurationMinutes)) return true;
        const candidateStart = getMinutesFromTime(time);
        const safeSelectedDuration =
            Math.max(1, Number(selectedServiceDurationMinutes) || 1);
        const candidateEnd =
            candidateStart + safeSelectedDuration;

        return appointments.some((appointment) => {
            if (
                appointment.appointment_date !== date ||
                appointment.status === "cancelled" ||
                appointment.status === "no-show"
            ) {
                return false;
            }

            const existingStart =
                getMinutesFromTime(appointment.start_time);

            const existingDuration =
                Math.max(
                    1,
                    Number(appointment.duration_minutes) ||
                    safeSelectedDuration,
                );

            const existingEnd =
                existingStart + existingDuration;

            return intervalsOverlap(
                candidateStart,
                candidateEnd,
                existingStart,
                existingEnd,
            );
        });
    }

    async function createManualAppointment(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (isSavingManualAppointment) return;
        setManualError("");
        setManualSuccess("");

        if (!selectedManualClient) {
            setManualError("Busque e selecione uma cliente cadastrada.");
            return;
        }

        if (!manualDate || !manualTime) {
            setManualError("Escolha a data e o horário.");
            return;
        }

        const now = new Date();
        const selectedDateTime = new Date(`${manualDate}T${manualTime}:00`);

        if (Number.isNaN(selectedDateTime.getTime()) || selectedDateTime.getTime() <= now.getTime()) {
            setManualError("Não é possível criar um agendamento em uma data ou horário que já passou.");
            return;
        }

        const service = adminServices.find((item) => item.name === manualServiceName);

        if (!service) {
            setManualError("Escolha um serviço válido.");
            return;
        }

        if (manualAppointmentConflicts(manualDate, manualTime, service.duration_minutes)) {
            setManualError("Este período entra em conflito com outro agendamento ou bloqueio de horário.");
            return;
        }

        setIsSavingManualAppointment(true);

        try {
            const {data: createdData, error: createError} = await supabase.rpc(
                "admin_create_client_appointment",
                {
                    p_client_profile_id: selectedManualClient.profileId,
                    p_client_name: selectedManualClient.name,
                    p_client_phone: selectedManualClient.phone,
                    p_client_email: selectedManualClient.email || null,
                    p_service_name: service.name,
                    p_appointment_date: manualDate,
                    p_start_time: manualTime,
                    p_duration_minutes: service.duration_minutes,
                    p_price_cents: service.price_cents,
                },
            );

            if (createError) {
                console.error("Erro detalhado ao criar agendamento administrativo:", createError);

                const details = [
                    createError.message,
                    createError.details,
                    createError.hint,
                    createError.code ? `Código ${createError.code}` : "",
                ].filter(Boolean).join(" • ");

                throw new Error(details || "O Supabase recusou a criação do agendamento.");
            }

            const createdRow = Array.isArray(createdData)
                ? createdData[0]
                : createdData;

            if (!createdRow?.id) {
                console.error("Retorno inesperado da função administrativa:", createdData);
                throw new Error("O agendamento não retornou os dados esperados.");
            }

            const createdAppointment = createdRow as AdminAppointment;

            setAppointments((current) => [
                ...current.filter((item) => item.id !== createdAppointment.id),
                createdAppointment,
            ]);

            if (createdRow.client_id) {
                setAdminClientProfiles((current) => {
                    if (current.some((profile) => profile.id === createdRow.client_id)) {
                        return current;
                    }

                    return [
                        ...current,
                        {
                            id: createdRow.client_id,
                            full_name: createdRow.client_name,
                            phone: createdRow.client_phone,
                            email: createdRow.client_email,
                        } as ClientProfile,
                    ].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));
                });
            }

            setManualSuccess(
                `Agendamento de ${createdRow.client_name} criado com sucesso e vinculado ao perfil da cliente.`,
            );
            setAgendaDate(manualDate);
            setManualTime("");

        } catch (error) {
            console.error("Erro ao criar agendamento:", error);

            const message =
                error instanceof Error
                    ? error.message
                    : "Erro desconhecido retornado pelo Supabase.";

            setManualError(`Não foi possível criar o agendamento: ${message}`);
        } finally {
            setIsSavingManualAppointment(false);
        }
    }

    function openAppointmentDetails(appointment: AdminAppointment) {
        setSelectedAdminAppointment(appointment);
        setEditAppointmentName(appointment.client_name);
        setEditAppointmentPhone(appointment.client_phone);
        setEditAppointmentEmail(appointment.client_email ?? "");
        setEditAppointmentMusicTaste(appointment.musical_taste ?? "");
        setEditAppointmentService(appointment.service_name);
        setEditAppointmentDate(appointment.appointment_date);
        setEditAppointmentTime(String(appointment.start_time).slice(0, 5));
        setEditWeekReferenceDate(appointment.appointment_date);

        const appointmentDate = new Date(`${appointment.appointment_date}T12:00:00`);
        setEditCalendarMonth(
            new Date(appointmentDate.getFullYear(), appointmentDate.getMonth(), 1),
        );

        setShowEditDateTimePicker(false);
        setShowEditServicePicker(false);
        setShowEditMonthCalendar(true);
        setAppointmentEditError("");
    }

    const editVisibleWeekDates = useMemo(
        () => getManualWeekDates(editWeekReferenceDate),
        [editWeekReferenceDate],
    );

    function selectEditAppointmentDate(date: string) {
        const today = formatDateForInput(new Date());

        if (date < today) return;

        setEditAppointmentDate(date);
        setEditWeekReferenceDate(date);
        setEditAppointmentTime("");
        setAppointmentEditError("");
        setShowEditMonthCalendar(true);
    }

    function moveEditAppointmentWeek(amount: number) {
        const currentWeek = getManualWeekDates(editWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);
        const nextWeek = getManualWeekDates(nextReference);
        const today = formatDateForInput(new Date());
        const firstSelectable = nextWeek.find((date) => date >= today);

        setEditWeekReferenceDate(nextReference);
        setEditAppointmentTime("");
        setAppointmentEditError("");

        if (firstSelectable) {
            setEditAppointmentDate(firstSelectable);
        }
    }

    function openEditAppointmentMonthCalendar() {
        const reference = new Date(
            `${editAppointmentDate || editWeekReferenceDate}T12:00:00`,
        );

        setEditCalendarMonth(
            new Date(reference.getFullYear(), reference.getMonth(), 1),
        );
        setShowEditMonthCalendar((current) => !current);
    }

    function getEditAppointmentMonthCells() {
        const year = editCalendarMonth.getFullYear();
        const month = editCalendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({length: leadingEmpty}, () => null),
            ...Array.from({length: daysInMonth}, (_, index) =>
                formatDateForInput(new Date(year, month, index + 1)),
            ),
        ];
    }

    const editSelectedService =
        adminServices.find((service) => service.name === editAppointmentService) ??
        (selectedAdminAppointment &&
        selectedAdminAppointment.service_name === editAppointmentService
            ? {
                id: -1,
                name: selectedAdminAppointment.service_name,
                description: "",
                duration_minutes: selectedAdminAppointment.duration_minutes,
                price_cents: selectedAdminAppointment.price_cents ?? 0,
                display_order: 0,
            } satisfies AdminServiceSetting
            : undefined);

    const editAppointmentAvailableTimes = useMemo(() => {
        if (
            !selectedAdminAppointment ||
            !editAppointmentDate ||
            !editSelectedService
        ) {
            return [] as string[];
        }

        const candidateStarts = getConfiguredAdminStartMinutes(editAppointmentDate, adminTimeOverrides);

        const occupied: TimeInterval[] = [
            ...appointments
                .filter(
                    (appointment) =>
                        appointment.id !== selectedAdminAppointment.id &&
                        appointment.appointment_date === editAppointmentDate &&
                        appointment.status !== "cancelled" &&
                        appointment.status !== "no-show",
                )
                .map((appointment) => {
                    const start = getMinutesFromTime(appointment.start_time);

                    return {
                        start,
                        end: start + appointment.duration_minutes,
                    };
                }),
            ...adminBlocks
                .filter((block) => block.block_date === editAppointmentDate)
                .map((block) => ({
                    start: getMinutesFromTime(block.start_time),
                    end: getMinutesFromTime(block.end_time),
                })),
        ];

        const merged = mergeIntervals(occupied);
        const now = new Date();
        const today = formatDateForInput(now);
        const currentMinutes = now.getHours() * 60 + now.getMinutes();

        return candidateStarts
            .filter((start) => {
                const end = start + editSelectedService.duration_minutes;
                const isPastToday =
                    editAppointmentDate === today &&
                    start <= currentMinutes;

                const hasConflict = merged.some((interval) =>
                    intervalsOverlap(
                        start,
                        end,
                        interval.start,
                        interval.end,
                    ),
                );

                return !isPastToday && !hasConflict;
            })
            .map(minutesToTime);
    }, [
        selectedAdminAppointment,
        editAppointmentDate,
        editSelectedService,
        appointments,
        adminBlocks,
        adminTimeOverrides,
    ]);

    async function saveAppointmentChanges() {
        if (!selectedAdminAppointment) return;
        const service = editSelectedService;
        if (!service) {
            setAppointmentEditError("Escolha um serviço válido.");
            return;
        }

        if (!editAppointmentDate || !editAppointmentTime) {
            setAppointmentEditError("Escolha a nova data e o horário.");
            return;
        }
        if (editAppointmentName.trim().length < 3 || editAppointmentPhone.replace(/\D/g, "").length < 10) {
            setAppointmentEditError("Informe nome completo e telefone válido.");
            return;
        }
        if (appointmentConflicts(selectedAdminAppointment.id, editAppointmentDate, editAppointmentTime, service.duration_minutes)) {
            setAppointmentEditError("O novo período entra em conflito com outro agendamento ou bloqueio.");
            return;
        }

        const scheduleChanged = selectedAdminAppointment.appointment_date !== editAppointmentDate
            || selectedAdminAppointment.start_time.slice(0, 5) !== editAppointmentTime.slice(0, 5);
        const reopening = scheduleChanged && ["completed", "cancelled", "no-show"].includes(selectedAdminAppointment.status);
        if (reopening && !window.confirm("Este atendimento está encerrado. Deseja reabri-lo como agendado na nova data? O estado anterior será preservado no histórico de auditoria.")) return;

        setIsSavingAppointment(true);

        try {
            const updates = {
                client_name: editAppointmentName.trim(),
                client_phone: formatBrazilianPhone(editAppointmentPhone),
                client_email: editAppointmentEmail.trim() || null,
                musical_taste: editAppointmentMusicTaste.trim() || null,
                service_name: service.name,
                appointment_date: editAppointmentDate,
                start_time: editAppointmentTime,
                duration_minutes: service.duration_minutes,
                ...(reopening ? {status: "confirmed" as const} : {}),
            };

            const {data, error} = await supabase.rpc("admin_reschedule_appointment", {
                p_appointment_id: selectedAdminAppointment.id,
                p_expected_status: selectedAdminAppointment.status,
                p_expected_date: selectedAdminAppointment.appointment_date,
                p_expected_time: selectedAdminAppointment.start_time,
                p_client_name: updates.client_name,
                p_client_phone: updates.client_phone,
                p_client_email: updates.client_email,
                p_musical_taste: updates.musical_taste,
                p_service_name: updates.service_name,
                p_new_date: updates.appointment_date,
                p_new_time: updates.start_time,
                p_new_duration_minutes: updates.duration_minutes,
                p_new_status: updates.status ?? null,
            });

            if (error) {
                const detail = `${error.message} ${error.details ?? ""}`.toLowerCase();
                const friendlyMessage = error.code === "PGRST116" || error.code === "40001"
                    ? "Este agendamento foi atualizado por outra rotina. Reabra o atendimento e confira o status antes de salvar."
                    : detail.includes("reabertura") || detail.includes("concluído")
                        ? error.message
                    : detail.includes("horário ocupado") || detail.includes("conflito")
                    ? "O horário escolhido está ocupado por outro atendimento."
                    : detail.includes("horário bloqueado") || detail.includes("compromisso administrativo bloqueado")
                        ? "O horário escolhido está bloqueado por um compromisso administrativo."
                        : detail.includes("já passou")
                            ? "Não é possível mover para um horário que já passou."
                            : "Não foi possível salvar as alterações. Tente novamente.";
                setAppointmentEditError(friendlyMessage + (error.code ? ` Código: ${error.code}` : ""));
                return;
            }

            // Use the persisted row, including any fields reset by the database.
            const updated = (Array.isArray(data) ? data[0] : data) as AdminAppointment | null;
            if (!updated) {
                setAppointmentEditError("O banco não retornou o atendimento atualizado.");
                return;
            }
            setAppointments((current) => current.map((item) => item.id === updated.id ? updated : item));
            setSelectedAdminAppointment(updated);
            setAgendaDate(editAppointmentDate);
            setAppointmentEditError("");
        } catch {
            setAppointmentEditError("Não foi possível salvar as alterações. Tente novamente.");
        } finally {
            setIsSavingAppointment(false);
        }
    }

    async function cancelAppointment(appointment: AdminAppointment) {
        if (!window.confirm(`Cancelar o agendamento de ${appointment.client_name}?`)) return;
        const {error} = await supabase.from("appointments").update({status: "cancelled"}).eq("id", appointment.id);
        if (error) {
            setPanelError("Não foi possível cancelar o agendamento.");
            return;
        }
        setAppointments((current) => current.map((item) => item.id === appointment.id ? {...item, status: "cancelled"} : item));
        setSelectedAdminAppointment(null);
    }

    async function permanentlyDeleteAppointment(appointmentId: string, expectedStatus: string) {
        const rpcResult = await supabase.rpc("admin_delete_appointment", {
            p_appointment_id: appointmentId,
            p_expected_status: expectedStatus,
        });
        const rpcDeleted = rpcResult.data === true ||
            (Array.isArray(rpcResult.data) && rpcResult.data[0] === true) ||
            (rpcResult.data && typeof rpcResult.data === "object" &&
                "admin_delete_appointment" in rpcResult.data &&
                (rpcResult.data as {admin_delete_appointment?: unknown}).admin_delete_appointment === true);
        if (!rpcResult.error && rpcDeleted) return;

        const directResult = await supabase.from("appointments").delete().eq("id", appointmentId).select("id");
        if (directResult.error) throw rpcResult.error ?? directResult.error;
        if (!directResult.data || directResult.data.length === 0) {
            throw rpcResult.error ?? new Error("O agendamento não foi removido do banco.");
        }
    }

    async function clearCancelledAppointmentFromHistory(
        appointment: AdminAppointment,
    ) {
        if (appointment.status !== "cancelled") return;

        const confirmed = window.confirm(
            `Limpar do histórico o agendamento cancelado de ${formatAdminDate(
                appointment.appointment_date,
            )} às ${String(appointment.start_time).slice(0, 5)}?`,
        );

        if (!confirmed) return;

        setClearingCancelledAppointmentId(appointment.id);
        setPanelError("");

        try {
            await permanentlyDeleteAppointment(appointment.id, "cancelled");

            setAppointments((current) =>
                current.filter((item) => item.id !== appointment.id),
            );

            setSelectedClient((current) =>
                current
                    ? {
                        ...current,
                        appointments: current.appointments.filter(
                            (item) => item.id !== appointment.id,
                        ),
                    }
                    : current,
            );
        } catch (error) {
            console.error(
                "Erro ao limpar agendamento cancelado do histórico:",
                error,
            );
            const detail = error instanceof Error
                ? error.message
                : (error && typeof error === "object"
                    ? String((error as {message?: unknown}).message ?? JSON.stringify(error))
                    : String(error ?? "Erro desconhecido"));
            setPanelError(
                `Não foi possível limpar o agendamento cancelado (ID: ${appointment.id}): ${detail}`,
            );
        } finally {
            setClearingCancelledAppointmentId(null);
        }
    }

    async function deleteConfirmedAppointmentFromHistory(
        appointment: AdminAppointment,
    ) {
        if (
            appointment.status !== "confirmed" &&
            appointment.status !== "pending"
        ) return;

        const confirmed = window.confirm(
            `Excluir definitivamente o agendamento confirmado de ${formatAdminDate(
                appointment.appointment_date,
            )} às ${String(appointment.start_time).slice(0, 5)}?\n\nEsse agendamento será removido e NÃO ficará no histórico como cancelado.`,
        );

        if (!confirmed) return;

        setDeletingConfirmedAppointmentId(appointment.id);
        setPanelError("");

        try {
            await permanentlyDeleteAppointment(appointment.id, appointment.status);

            setAppointments((current) =>
                current.filter((item) => item.id !== appointment.id),
            );

            setSelectedClient((current) =>
                current
                    ? {
                        ...current,
                        appointments: current.appointments.filter(
                            (item) => item.id !== appointment.id,
                        ),
                        nextAppointment:
                            current.nextAppointment?.id === appointment.id
                                ? null
                                : current.nextAppointment,
                    }
                    : current,
            );

            setSelectedAdminAppointment((current) =>
                current?.id === appointment.id ? null : current,
            );
        } catch (error) {
            console.error(
                "Erro ao excluir agendamento confirmado pelo ADM:",
                error,
            );
            const detail = error instanceof Error
                ? error.message
                : (error && typeof error === "object"
                    ? String((error as {message?: unknown}).message ?? JSON.stringify(error))
                    : String(error ?? "Erro desconhecido"));
            setPanelError(
                `Não foi possível excluir o agendamento confirmado (ID: ${appointment.id}): ${detail}`,
            );
        } finally {
            setDeletingConfirmedAppointmentId(null);
        }
    }

    function normalizeClientPhone(value: string) {
        return normalizeBrazilianPhoneDigits(value);
    }

    function resetNailRecordForm() {
        setShowNailRecordForm(false);
        setNailRecordNotes("");
        setNailRecordFiles([]);
        setNailRecordError("");
        setNailRecordSuccess("");
    }

    function openClientHistory(client: AdminClient) {
        resetNailRecordForm();
        clearNailRecordsForSelectionChange();
        setSelectedClient(client);
    }

    function openPasswordReset(client: AdminClient) {
        const profileId = client.key.startsWith("profile:") ? client.key.slice("profile:".length) : "";
        const profile = adminClientProfiles.find((item) => item.id === profileId);
        setPasswordResetError("");
        if (!profile?.user_id) {
            setPasswordResetError("Esta cliente não possui uma conta de acesso vinculada.");
            return;
        }
        setPasswordResetClient(profile);
        setPasswordResetPassword("");
        setPasswordResetConfirmation("");
        setPasswordResetVisible(false);
        setPasswordResetAuthorized(false);
    }

    async function saveClientPasswordReset(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setPasswordResetError("");
        if (!passwordResetClient?.user_id) return setPasswordResetError("Esta cliente não possui uma conta de acesso vinculada.");
        if (passwordResetPassword !== passwordResetConfirmation) return setPasswordResetError("As senhas não coincidem.");
        if (!passwordResetAuthorized || !window.confirm(`Confirma a redefinição da senha de ${passwordResetClient.full_name}? Confirme somente se a cliente solicitou ou autorizou esta alteração.`)) return;

        setIsSavingPasswordReset(true);
        const {data, error} = await supabase.functions.invoke("admin-reset-client-password", {
            body: {clientProfileId: passwordResetClient.id, password: passwordResetPassword, clientAuthorized: true},
        });
        setIsSavingPasswordReset(false);
        if (error || !data?.ok) {
            setPasswordResetError(data?.error || "Não foi possível redefinir a senha.");
            return;
        }
        setPasswordResetSuccess("Senha redefinida com sucesso! A cliente já pode acessar sua conta utilizando a nova senha.");
        setPasswordResetClient(null);
        setPasswordResetPassword("");
        setPasswordResetConfirmation("");
        window.setTimeout(() => setPasswordResetSuccess(""), 7000);
    }

    function openAppointmentFromClientHistory(appointment: AdminAppointment) {
        closeClientHistory();
        openAppointmentDetails(appointment);
    }

    function openNailRecordForClient(client: AdminClient) {
        resetNailRecordForm();
        clearNailRecordsForSelectionChange();
        setSelectedClient(client);
        setShowNailRecordForm(true);
    }

    function closeClientHistory() {
        resetNailRecordForm();
        clearNailRecordsForSelectionChange();
        setSelectedClient(null);
    }

    const adminOverlayKey = selectedAdminAppointment || selectedClient || editingClient || passwordResetClient
        ? "admin-overlay"
        : null;

    useCloseOverlayOnBrowserBack(adminOverlayKey, () => {
        if (passwordResetClient) {
            if (!isSavingPasswordReset) setPasswordResetClient(null);
            return;
        }
        if (editingClient) {
            setEditingClient(null);
            return;
        }

        if (selectedClient) {
            closeClientHistory();
            return;
        }

        if (selectedAdminAppointment) {
            setSelectedAdminAppointment(null);
        }
    });

    async function findClientProfile(client: AdminClient): Promise<ClientProfile | null> {
        const {data, error} = await supabase
            .from("client_profiles")
            .select("id, full_name, phone, email, musical_taste, created_at, updated_at");

        if (error) {
            throw error;
        }

        const clientPhoneDigits = normalizeClientPhone(client.phone);

        if (clientPhoneDigits) {
            const matchedByPhone =
                (data ?? []).find(
                    (profile) =>
                        normalizeClientPhone(profile.phone ?? "") === clientPhoneDigits,
                ) ?? null;

            if (matchedByPhone) {
                return matchedByPhone;
            }
        }

        return null;
    }

    async function ensureClientProfile(client: AdminClient): Promise<ClientProfile> {
        const existingProfile = await findClientProfile(client);

        if (existingProfile) {
            const updates = {
                full_name: client.name.trim(),
                phone: client.phone.trim(),
                email: client.email.trim() || null,
                musical_taste: client.musicalTaste.trim() || null,
                updated_at: new Date().toISOString(),
            };

            const {data: updatedProfile, error: updateError} = await supabase
                .from("client_profiles")
                .update(updates)
                .eq("id", existingProfile.id)
                .select("id, full_name, phone, email, musical_taste, created_at, updated_at")
                .single();

            if (updateError) {
                throw updateError;
            }

            return updatedProfile as ClientProfile;
        }

        const {data, error} = await supabase
            .from("client_profiles")
            .insert({
                full_name: client.name.trim(),
                phone: client.phone.trim(),
                email: client.email.trim() || null,
                musical_taste: client.musicalTaste.trim() || null,
            })
            .select("id, full_name, phone, email, musical_taste, created_at, updated_at")
            .single();

        if (error) {
            throw error;
        }

        return data as ClientProfile;
    }

    function clearNailRecordsForSelectionChange() {
        nailRecordLoadVersionRef.current += 1;
        setNailRecords([]);
        setIsLoadingNailRecords(false);
    }

    async function loadNailRecordsForClient(
        client: AdminClient,
        requestVersion = ++nailRecordLoadVersionRef.current,
    ) {
        const isCurrent = () => requestVersion === nailRecordLoadVersionRef.current;
        setIsLoadingNailRecords(true);
        setNailRecordError("");

        try {
            const profile = await findClientProfile(client);
            if (!isCurrent()) return;

            if (!profile) {
                setNailRecords([]);
                return;
            }

            const {data: recordData, error: recordError} = await supabase
                .from("nail_records")
                .select("id, client_id, notes, created_at")
                .eq("client_id", profile.id)
                .order("created_at", {ascending: false});
            if (!isCurrent()) return;

            if (recordError) {
                throw recordError;
            }

            const records = (recordData ?? []) as Omit<NailRecord, "photos">[];

            if (!records.length) {
                setNailRecords([]);
                return;
            }

            const recordIds = records.map((record) => record.id);

            const {data: photoData, error: photoError} = await supabase
                .from("nail_record_photos")
                .select("id, nail_record_id, photo_path, created_at")
                .in("nail_record_id", recordIds)
                .order("created_at", {ascending: true});
            if (!isCurrent()) return;

            if (photoError) {
                throw photoError;
            }

            const photosWithSignedUrls = await Promise.all(
                ((photoData ?? []) as NailRecordPhoto[]).map(async (photo) => {
                    const {data: signedData, error: signedError} = await supabase
                        .storage
                        .from("nail-records")
                        .createSignedUrl(photo.photo_path, 60 * 60);

                    if (signedError) {
                        console.error("Erro ao gerar URL temporária da foto:", signedError);
                        return photo;
                    }

                    return {
                        ...photo,
                        signedUrl: signedData.signedUrl,
                    };
                }),
            );
            if (!isCurrent()) return;

            setNailRecords(
                records.map((record) => ({
                    ...record,
                    photos: photosWithSignedUrls.filter(
                        (photo) => photo.nail_record_id === record.id,
                    ),
                })),
            );
        } catch (error) {
            if (!isCurrent()) return;
            console.error("Erro ao carregar registros das unhas:", error);
            setNailRecordError("Não foi possível carregar os registros das unhas.");
            setNailRecords([]);
        } finally {
            if (isCurrent()) setIsLoadingNailRecords(false);
        }
    }

    function handleNailCameraSelection(event: React.ChangeEvent<HTMLInputElement>) {
        const selectedFiles = Array.from(event.target.files ?? [])
            .filter((file) => file.type.startsWith("image/"));

        if (!selectedFiles.length) {
            event.currentTarget.value = "";
            return;
        }

        const oversizedFile = selectedFiles.find(
            (file) => file.size > 12 * 1024 * 1024,
        );

        if (oversizedFile) {
            setNailRecordError("Cada foto pode ter no máximo 12 MB.");
            event.currentTarget.value = "";
            return;
        }

        setNailRecordError("");
        setNailRecordSuccess("");
        setNailRecordFiles((current) => [...current, ...selectedFiles].slice(0, 6));
        event.currentTarget.value = "";
    }

    function removeNailRecordFile(index: number) {
        setNailRecordFiles((current) =>
            current.filter((_, currentIndex) => currentIndex !== index),
        );
    }

    async function saveNailRecord() {
        if (!selectedClient) {
            return;
        }

        setNailRecordError("");
        setNailRecordSuccess("");

        if (!nailRecordFiles.length) {
            setNailRecordError("Tire pelo menos uma foto da unha antes de salvar.");
            return;
        }

        setIsSavingNailRecord(true);

        let createdRecordId: string | null = null;
        const uploadedPaths: string[] = [];

        try {
            const profile = await ensureClientProfile(selectedClient);

            const {data: recordData, error: recordError} = await supabase
                .from("nail_records")
                .insert({
                    client_id: profile.id,
                    notes: nailRecordNotes.trim() || null,
                })
                .select("id, client_id, notes, created_at")
                .single();

            if (recordError || !recordData) {
                throw recordError ?? new Error("Não foi possível criar o registro.");
            }

            createdRecordId = recordData.id;

            const photoRows: Array<{
                nail_record_id: string;
                photo_path: string;
            }> = [];

            for (let index = 0; index < nailRecordFiles.length; index += 1) {
                const file = nailRecordFiles[index];
                const originalExtension = file.name.includes(".")
                    ? file.name.split(".").pop()?.toLowerCase()
                    : "";
                const safeExtension = originalExtension?.replace(/[^a-z0-9]/g, "") || "jpg";
                const uniqueId =
                    typeof crypto !== "undefined" && "randomUUID" in crypto
                        ? crypto.randomUUID()
                        : `${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`;

                const photoPath =
                    `${profile.id}/${recordData.id}/${uniqueId}.${safeExtension}`;

                const {error: uploadError} = await supabase
                    .storage
                    .from("nail-records")
                    .upload(photoPath, file, {
                        cacheControl: "3600",
                        upsert: false,
                        contentType: file.type || "image/jpeg",
                    });

                if (uploadError) {
                    throw uploadError;
                }

                uploadedPaths.push(photoPath);
                photoRows.push({
                    nail_record_id: recordData.id,
                    photo_path: photoPath,
                });
            }

            const {error: photoInsertError} = await supabase
                .from("nail_record_photos")
                .insert(photoRows);

            if (photoInsertError) {
                throw photoInsertError;
            }

            setNailRecordNotes("");
            setNailRecordFiles([]);
            setShowNailRecordForm(false);
            setNailRecordSuccess("Registro da unha salvo com sucesso.");

            await loadNailRecordsForClient(selectedClient);
        } catch (error) {
            console.error("Erro ao salvar registro da unha:", error);

            if (uploadedPaths.length) {
                await supabase.storage.from("nail-records").remove(uploadedPaths);
            }

            if (createdRecordId) {
                await supabase
                    .from("nail_records")
                    .delete()
                    .eq("id", createdRecordId);
            }

            setNailRecordError(
                "Não foi possível salvar o registro. Confira a conexão e tente novamente.",
            );
        } finally {
            setIsSavingNailRecord(false);
        }
    }

    async function deleteNailRecord(record: NailRecord) {
        if (!selectedClient || deletingNailRecordId) {
            return;
        }

        const confirmed = window.confirm(
            "Deseja realmente excluir este registro da unha? As fotos e observações deste registro serão apagadas permanentemente.",
        );

        if (!confirmed) {
            return;
        }

        setDeletingNailRecordId(record.id);
        setNailRecordError("");
        setNailRecordSuccess("");

        try {
            const photoPaths = record.photos
                .map((photo) => photo.photo_path)
                .filter(Boolean);

            if (photoPaths.length) {
                const {error: storageError} = await supabase
                    .storage
                    .from("nail-records")
                    .remove(photoPaths);

                if (storageError) {
                    throw storageError;
                }
            }

            const {error: photoDeleteError} = await supabase
                .from("nail_record_photos")
                .delete()
                .eq("nail_record_id", record.id);

            if (photoDeleteError) {
                throw photoDeleteError;
            }

            const {error: recordDeleteError} = await supabase
                .from("nail_records")
                .delete()
                .eq("id", record.id);

            if (recordDeleteError) {
                throw recordDeleteError;
            }

            setNailRecords((current) =>
                current.filter((item) => item.id !== record.id),
            );
            setNailRecordSuccess("Registro da unha excluído com sucesso.");
        } catch (error) {
            console.error("Erro ao excluir registro da unha:", error);
            setNailRecordError(
                "Não foi possível excluir o registro da unha. Tente novamente.",
            );
        } finally {
            setDeletingNailRecordId(null);
        }
    }

    const loadNailRecordsForClientRef = useRef(loadNailRecordsForClient);
    useEffect(() => {
        loadNailRecordsForClientRef.current = loadNailRecordsForClient;
    });

    useEffect(() => {
        if (!isAuthenticated || !selectedClient) return;

        const requestVersion = ++nailRecordLoadVersionRef.current;
        void loadNailRecordsForClientRef.current(selectedClient, requestVersion);

        return () => {
            if (nailRecordLoadVersionRef.current === requestVersion) {
                nailRecordLoadVersionRef.current += 1;
            }
        };
    }, [isAuthenticated, selectedClient]);

    const clients = useMemo<AdminClient[]>(() => {
        type ClientGroup = {
            key: string;
            profile: ClientProfile | null;
            appointments: AdminAppointment[];
        };

        const groups = new Map<string, ClientGroup>();
        const profileIdToKey = new Map<string, string>();
        const phoneToKey = new Map<string, string>();

        /*
         * client_profiles é a fonte principal da lista.
         * Assim, uma cliente aparece no painel imediatamente após criar a conta,
         * mesmo que ainda não tenha nenhum agendamento.
         */
        adminClientProfiles.forEach((profile) => {
            const digits = normalizeClientPhone(profile.phone ?? "");
            const key = `profile:${profile.id}`;

            groups.set(key, {
                key,
                profile,
                appointments: [],
            });

            profileIdToKey.set(profile.id, key);

            if (digits) {
                phoneToKey.set(digits, key);
            }
        });

        /*
         * Os agendamentos são anexados ao perfil existente pelo client_id.
         * Para registros antigos sem client_id, usamos o telefone como fallback.
         * Só criamos um grupo legado quando realmente não existe perfil correspondente.
         */
        appointments.forEach((appointment) => {
            const digits = normalizeClientPhone(appointment.client_phone);
            const profileKey = appointment.client_id
                ? profileIdToKey.get(appointment.client_id)
                : undefined;
            const phoneKey = digits ? phoneToKey.get(digits) : undefined;
            const key =
                profileKey ??
                phoneKey ??
                `legacy:${digits || appointment.id}`;

            const existing = groups.get(key);

            if (existing) {
                existing.appointments.push(appointment);
                return;
            }

            groups.set(key, {
                key,
                profile: null,
                appointments: [appointment],
            });

            if (digits) {
                phoneToKey.set(digits, key);
            }
        });

        return Array.from(groups.values())
            .map((group): AdminClient | null => {
                /*
                 * Preserva a função "Remover da lista":
                 * se a cliente possui agendamentos e todos foram marcados como ocultos,
                 * ela continua escondida. Perfil recém-cadastrado, sem agendamentos,
                 * aparece normalmente.
                 */
                const visibleAppointments = group.appointments.filter(
                    (appointment) => !appointment.client_hidden,
                );

                if (
                    group.appointments.length > 0 &&
                    visibleAppointments.length === 0
                ) {
                    return null;
                }

                const ordered = [...visibleAppointments].sort(
                    (a, b) =>
                        getAppointmentDateTime(b).getTime() -
                        getAppointmentDateTime(a).getTime(),
                );

                const reference = ordered[0] ?? null;

                const completed = ordered.filter(
                    (item) =>
                        item.status !== "cancelled" &&
                        item.status !== "no-show" &&
                        (
                            item.status === "completed" ||
                            getAppointmentEndDateTime(item).getTime() <=
                            adminNow.getTime()
                        ),
                );

                const upcoming = ordered
                    .filter(
                        (item) =>
                            item.status !== "cancelled" &&
                            item.status !== "no-show" &&
                            item.status !== "completed" &&
                            getAppointmentEndDateTime(item).getTime() >
                            adminNow.getTime(),
                    )
                    .sort(
                        (a, b) =>
                            getAppointmentDateTime(a).getTime() -
                            getAppointmentDateTime(b).getTime(),
                    );

                const profile = group.profile;

                return {
                    key: group.key,
                    name:
                        profile?.full_name ??
                        reference?.client_name ??
                        "Cliente",
                    phone:
                        profile?.phone ??
                        reference?.client_phone ??
                        "",
                    email:
                        profile?.email ??
                        reference?.client_email ??
                        "",
                    musicalTaste:
                        profile?.musical_taste ??
                        reference?.musical_taste ??
                        "",
                    appointments: ordered,
                    lastAppointment: completed[0] ?? null,
                    nextAppointment: upcoming[0] ?? null,
                };
            })
            .filter((client): client is AdminClient => client !== null)
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    }, [appointments, adminClientProfiles, adminNow]);

    const clientCategoryCount = useMemo(() =>
            filterAdminClients(clients, "", clientAppointmentFilter, adminNow).length,
        [clients, clientAppointmentFilter, adminNow]);

    const filteredClients = useMemo(() =>
            filterAdminClients(clients, clientSearch, clientAppointmentFilter, adminNow),
        [clients, clientSearch, clientAppointmentFilter, adminNow]);

    function getSwappableAppointments(client: AdminClient) {
        return client.appointments
            .filter((item) => (item.status === "pending" || item.status === "confirmed") && getAppointmentDateTime(item).getTime() > Date.now())
            .sort((a, b) => getAppointmentDateTime(a).getTime() - getAppointmentDateTime(b).getTime());
    }

    function beginAppointmentSwap(client: AdminClient) {
        setSwapError("");
        setSwapFirstClient(client);
        setSwapSecondClient(null);
        setSwapFirstAppointment(null);
        setSwapSecondAppointment(null);
        setSwapStep("first");
        setIsSwapModalOpen(true);
    }

    function chooseFirstSwapAppointment(appointment: AdminAppointment) {
        setSwapFirstAppointment(appointment);
        setSwapStep("second");
    }

    function openSwapClientAppointments(client: AdminClient) {
        if (!swapFirstAppointment || swapFirstClient?.key === client.key) return;
        setSwapSecondClient(client);
        setSwapSecondAppointment(null);
        setSwapStep("second");
        setIsSwapModalOpen(true);
    }

    function chooseSecondSwapAppointment(appointment: AdminAppointment, client: AdminClient) {
        setSwapSecondClient(client);
        setSwapSecondAppointment(appointment);
        setSwapStep("confirm");
    }

    function closeAppointmentSwap() {
        if (isSwapping) return;
        setSwapStep(null);
        setSwapFirstClient(null);
        setSwapSecondClient(null);
        setSwapFirstAppointment(null);
        setSwapSecondAppointment(null);
        setSwapError("");
        setIsSwapModalOpen(false);
    }

    function dismissSwapModal() {
        if (!isSwapping) setIsSwapModalOpen(false);
    }

    async function confirmAppointmentSwap() {
        if (!swapFirstAppointment || !swapSecondAppointment || isSwapping) return;
        setIsSwapping(true);
        setSwapError("");
        const {data, error} = await supabase.rpc("admin_swap_appointments", {
            p_first_appointment_id: swapFirstAppointment.id,
            p_second_appointment_id: swapSecondAppointment.id,
        });
        if (error) {
            setSwapError(error.message || "Não foi possível trocar os horários.");
            setIsSwapping(false);
            return;
        }
        const result = data as {first_new_date?: string; first_new_time?: string; second_new_date?: string; second_new_time?: string} | null;
        setAppointments((current) => current.map((item) => {
            if (item.id === swapFirstAppointment.id) return {...item, appointment_date: result?.first_new_date ?? swapSecondAppointment.appointment_date, start_time: result?.first_new_time ?? swapSecondAppointment.start_time};
            if (item.id === swapSecondAppointment.id) return {...item, appointment_date: result?.second_new_date ?? swapFirstAppointment.appointment_date, start_time: result?.second_new_time ?? swapFirstAppointment.start_time};
            return item;
        }));
        setPanelSuccess("Horários trocados com sucesso.");
        setIsSwapping(false);
        closeAppointmentSwap();
    }

    useEffect(() => {
        if (adminView !== "clients" || !pendingClientNavigationKey) return;

        const targetClient = filteredClients.find(
            (client) => client.key === pendingClientNavigationKey,
        );
        if (!targetClient) return;

        setExpandedClientCardKey(targetClient.key);
        const frame = window.requestAnimationFrame(() => {
            document
                .getElementById(`admin-client-card-${encodeURIComponent(targetClient.key)}`)
                ?.scrollIntoView({behavior: "smooth", block: "center"});
            setPendingClientNavigationKey(null);
        });

        return () => window.cancelAnimationFrame(frame);
    }, [adminView, filteredClients, pendingClientNavigationKey]);

    const manualBookingClients = useMemo<AdminBookingClient[]>(() => {
        const byPhone = new Map<string, AdminBookingClient>();

        adminClientProfiles.forEach((profile) => {
            const digits = normalizeClientPhone(profile.phone ?? "");
            const key = digits || `profile:${profile.id}`;
            byPhone.set(key, {
                key,
                profileId: profile.id,
                name: profile.full_name,
                phone: profile.phone,
                email: profile.email ?? "",
                userId: profile.user_id ?? null,
            });
        });

        clients.forEach((client) => {
            const digits = normalizeClientPhone(client.phone);
            const key = digits || `client:${client.key}`;
            if (!byPhone.has(key)) {
                byPhone.set(key, {
                    key,
                    profileId: null,
                    name: client.name,
                    phone: client.phone,
                    email: client.email,
                });
            }
        });

        return Array.from(byPhone.values()).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    }, [adminClientProfiles, clients]);

    const filteredManualBookingClients = useMemo(() => {
        const query = manualClientSearch
            .trim()
            .toLocaleLowerCase("pt-BR");
        const digits = manualClientSearch.replace(/\D/g, "");

        if (!query) return [] as AdminBookingClient[];

        return manualBookingClients
            .filter((client) => {
                const normalizedName = client.name
                    .trim()
                    .toLocaleLowerCase("pt-BR");

                const clientPhoneDigits = client.phone.replace(/\D/g, "");

                const matchesName = normalizedName.includes(query);
                const matchesPhone =
                    Boolean(digits) &&
                    clientPhoneDigits.includes(digits);

                return matchesName || matchesPhone;
            })
            .slice(0, 8);
    }, [manualBookingClients, manualClientSearch]);

    function getManualWeekDates(referenceDate: string) {
        const reference = new Date(`${referenceDate}T12:00:00`);
        const day = reference.getDay();
        const diffToMonday = day === 0 ? -6 : 1 - day;
        reference.setDate(reference.getDate() + diffToMonday);

        return Array.from({length: 7}, (_, index) => {
            const date = new Date(reference);
            date.setDate(reference.getDate() + index);
            return formatDateForInput(date);
        });
    }

    const manualVisibleWeekDates = useMemo(
        () => getManualWeekDates(manualWeekReferenceDate),
        [manualWeekReferenceDate],
    );

    function selectManualBookingDate(date: string) {
        const today = formatDateForInput(new Date());
        if (date < today) return;

        setManualDate(date);
        setManualWeekReferenceDate(date);
        setManualTime("");
        setManualError("");
        setShowManualMonthCalendar(true);
    }

    function moveManualBookingWeek(amount: number) {
        const currentWeek = getManualWeekDates(manualWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);
        const nextWeek = getManualWeekDates(nextReference);
        const today = formatDateForInput(new Date());
        const firstSelectable = nextWeek.find((date) => date >= today);

        setManualWeekReferenceDate(nextReference);
        setManualTime("");
        setManualError("");

        if (firstSelectable) {
            setManualDate(firstSelectable);
        }
    }

    function openManualMonthCalendar() {
        const reference = new Date(`${manualDate || manualWeekReferenceDate}T12:00:00`);
        setManualCalendarMonth(new Date(reference.getFullYear(), reference.getMonth(), 1));
        setShowManualMonthCalendar((current) => !current);
    }

    function getManualMonthCalendarCells() {
        const year = manualCalendarMonth.getFullYear();
        const month = manualCalendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({length: leadingEmpty}, () => null),
            ...Array.from({length: daysInMonth}, (_, index) =>
                formatDateForInput(new Date(year, month, index + 1)),
            ),
        ];
    }

    const manualSelectedService = adminServices.find((service) => service.name === manualServiceName);

    const manualAvailableTimes = useMemo(() => {
        if (!manualDate || !manualSelectedService) return [] as string[];

        const candidateStarts = Array.from(
            new Set([
                ...getConfiguredAdminStartMinutes(manualDate, adminTimeOverrides),
            ]),
        ).sort((first, second) => first - second);

        const selectedServiceDurationMinutes =
            Math.max(1, Number(manualSelectedService.duration_minutes) || 1);

        const appointmentsForDate: TimeInterval[] = appointments
            .filter((appointment) =>
                appointment.appointment_date === manualDate &&
                appointment.status !== "cancelled" &&
                appointment.status !== "no-show",
            )
            .map((appointment) => {
                const existingStart =
                    getMinutesFromTime(appointment.start_time);

                const existingDuration =
                    Math.max(
                        1,
                        Number(appointment.duration_minutes) ||
                        selectedServiceDurationMinutes,
                    );

                return {
                    start: existingStart,
                    end: existingStart + existingDuration,
                };
            });

        const now = new Date();
        const today = formatDateForInput(now);
        const currentMinutes = now.getHours() * 60 + now.getMinutes();

        return candidateStarts
            .filter((candidateStart) => {
                const candidateEnd =
                    candidateStart + selectedServiceDurationMinutes;

                const isPastToday =
                    manualDate === today &&
                    candidateStart <= currentMinutes;

                const conflictsWithAppointment =
                    appointmentsForDate.some((existingInterval) =>
                        intervalsOverlap(
                            candidateStart,
                            candidateEnd,
                            existingInterval.start,
                            existingInterval.end,
                        ),
                    );

                const conflictsWithBlock = hasScheduleBlockConflict(
                    adminBlocks, manualDate, minutesToTime(candidateStart), selectedServiceDurationMinutes,
                );
                return !isPastToday && !conflictsWithAppointment && !conflictsWithBlock;
            })
            .map(minutesToTime);
    }, [
        manualDate,
        manualSelectedService,
        appointments,
        adminTimeOverrides,
        adminBlocks,
    ]);


    const manualDisplayedTimes = useMemo(() => {
        // Preserva a seleção especial do Admin, mas nunca recoloca um horário bloqueado.
        if (manualTime && manualSelectedService && hasScheduleBlockConflict(
            adminBlocks, manualDate, manualTime, manualSelectedService.duration_minutes,
        )) return manualAvailableTimes;
        if (!manualTime || manualAvailableTimes.includes(manualTime)) {
            return manualAvailableTimes;
        }

        return [manualTime, ...manualAvailableTimes].sort(
            (first, second) =>
                getMinutesFromTime(first) - getMinutesFromTime(second),
        );
    }, [manualAvailableTimes, manualTime, adminBlocks, manualDate, manualSelectedService]);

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
        if (!window.confirm(`Remover ${client.name} da lista de clientes? O histórico financeiro e os agendamentos serão preservados.`)) return;

        const appointmentIds = client.appointments.map((appointment) => appointment.id);

        if (!appointmentIds.length) {
            clearNailRecordsForSelectionChange();
            setSelectedClient(null);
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
        } catch (error) {
            console.error("Erro ao remover cliente da lista:", error);
            setPanelError("Não foi possível remover a cliente da lista.");
        } finally {
            setDeletingClientKey("");
        }
    }

    const weekDates = useMemo(() => {
        const selected = new Date(`${agendaDate}T12:00:00`);
        const mondayOffset = selected.getDay() === 0 ? -6 : 1 - selected.getDay();
        const monday = addDaysToInputDate(agendaDate, mondayOffset);
        return Array.from({length: 7}, (_, index) => addDaysToInputDate(monday, index));
    }, [agendaDate]);

    const agendaVisibleWeekDates = useMemo(
        () => getManualWeekDates(agendaWeekReferenceDate),
        [agendaWeekReferenceDate],
    );

    function selectAgendaPickerDate(date: string) {
        // A agenda administrativa também funciona como histórico.
        // Por isso, datas anteriores a hoje podem ser selecionadas normalmente.
        setAgendaDate(date);
        setAgendaWeekReferenceDate(date);
        setShowAgendaMonthCalendar(true);
        setShowAgendaDatePicker(false);
    }

    function moveAgendaPickerWeek(amount: number) {
        const currentWeek = getManualWeekDates(agendaWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);

        setAgendaWeekReferenceDate(nextReference);
        setShowAgendaMonthCalendar(true);
    }

    function openAgendaMonthCalendar() {
        const reference = new Date(`${agendaDate || agendaWeekReferenceDate}T12:00:00`);
        setAgendaCalendarMonth(
            new Date(reference.getFullYear(), reference.getMonth(), 1),
        );
        setShowAgendaMonthCalendar((current) => !current);
    }

    function getAgendaMonthCalendarCells() {
        const year = agendaCalendarMonth.getFullYear();
        const month = agendaCalendarMonth.getMonth();
        const firstDay = new Date(year, month, 1);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const firstDayOfWeek = firstDay.getDay();
        const leadingEmpty = firstDayOfWeek;

        return [
            ...Array.from({ length: leadingEmpty }, () => null),
            ...Array.from({ length: daysInMonth }, (_, index) =>
                formatDateForInput(new Date(year, month, index + 1)),
            ),
        ];
    }

    const agendaPickerMonthLabel = useMemo(() => {
        const reference = new Date(`${agendaWeekReferenceDate}T12:00:00`);
        return reference.toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [agendaWeekReferenceDate]);

    function shouldShowAppointmentInAdminAgenda(appointment: AdminAppointment) {
        if (
            appointment.status === "cancelled" ||
            appointment.status === "completed" ||
            appointment.status === "no-show"
        ) {
            return false;
        }

        return getAppointmentDateTime(appointment).getTime() > adminNow.getTime();
    }

    function shouldShowAppointmentCardInAdminAgenda(appointment: AdminAppointment) {
        const today = formatDateForInput(new Date());

        // Datas passadas e o dia de hoje funcionam também como histórico:
        // mantém visíveis todos os cards que existiram naquele dia, incluindo
        // atendimentos realizados/concluídos e cancelados. Isso não altera a
        // disponibilidade dos horários nem transforma cancelados em ocupados.
        if (appointment.appointment_date <= today) {
            return true;
        }

        // Em datas futuras, cancelamentos também permanecem visíveis apenas
        // para controle da Mirian; o horário continua livre para novo agendamento.
        if (appointment.status === "cancelled") {
            return true;
        }

        return shouldShowAppointmentInAdminAgenda(appointment);
    }

    function compareAdminAgendaAppointments(
        first: AdminAppointment,
        second: AdminAppointment,
    ) {
        const firstIsFinished =
            first.status === "completed" || first.status === "cancelled";
        const secondIsFinished =
            second.status === "completed" || second.status === "cancelled";

        if (firstIsFinished !== secondIsFinished) {
            return firstIsFinished ? 1 : -1;
        }

        return getMinutesFromTime(first.start_time) -
            getMinutesFromTime(second.start_time);
    }

    const agendaAppointments = useMemo(() =>
            appointments
                .filter(
                    (item) =>
                        item.appointment_date === agendaDate &&
                        shouldShowAppointmentCardInAdminAgenda(item),
                )
                .sort(compareAdminAgendaAppointments),
        [appointments, agendaDate, adminNow]);

    const filteredAppointmentSearchClients = useMemo(() => {
        const query = appointmentSearch
            .trim()
            .toLocaleLowerCase("pt-BR");
        const digits = appointmentSearch.replace(/\D/g, "");

        if (!query) return [] as AdminClient[];

        return clients
            .filter((client) => {
                const normalizedName = client.name
                    .trim()
                    .toLocaleLowerCase("pt-BR");
                const clientPhoneDigits = client.phone.replace(/\D/g, "");

                return (
                    normalizedName.includes(query) ||
                    (Boolean(digits) && clientPhoneDigits.includes(digits))
                );
            })
            .slice(0, 8);
    }, [clients, appointmentSearch]);

    const filteredAgendaAppointments = useMemo(() => {
        if (!appointmentSearch.trim()) return agendaAppointments;

        const seenAppointmentIds = new Set<string>();

        return filteredAppointmentSearchClients
            .flatMap((client) => client.appointments)
            .filter(shouldShowAppointmentCardInAdminAgenda)
            .filter((appointment) => {
                if (seenAppointmentIds.has(appointment.id)) return false;
                seenAppointmentIds.add(appointment.id);
                return true;
            })
            .sort((first, second) =>
                `${first.appointment_date}${String(first.start_time).slice(0, 5)}`
                    .localeCompare(
                        `${second.appointment_date}${String(second.start_time).slice(0, 5)}`,
                    ),
            );
    }, [agendaAppointments, filteredAppointmentSearchClients, appointmentSearch, adminNow]);

    const dailyAgendaEntries = useMemo(
        () => mergeAdminAgendaItems(
            filteredAgendaAppointments,
            adminBlocks.filter((block) => block.block_date === agendaDate),
            !appointmentSearch.trim(),
        ),
        [filteredAgendaAppointments, adminBlocks, agendaDate, appointmentSearch],
    );

    const agendaAvailableTimes = useMemo(() => {
        if (!agendaDate) return [] as string[];

        const today = formatDateForInput(adminNow);

        // Datas passadas são somente para consulta do histórico.
        // Não oferecemos horários para criar novos agendamentos no passado.
        if (agendaDate < today) return [] as string[];

        const candidateStarts = getClientBookingStartContext(
            agendaDate,
            appointments.map((appointment) => ({
                id: appointment.id,
                clientName: appointment.client_name,
                clientPhone: appointment.client_phone,
                clientEmail: appointment.client_email ?? "",
                serviceName: appointment.service_name,
                date: appointment.appointment_date,
                startTime: String(appointment.start_time).slice(0, 5),
                durationMinutes: appointment.duration_minutes,
                status: appointment.status,
            })),
            adminTimeOverrides,
        ).allStarts;

        const occupiedIntervals: TimeInterval[] = appointments
            .filter(
                (appointment) =>
                    appointment.appointment_date === agendaDate &&
                    appointment.status !== "cancelled" &&
                    appointment.status !== "no-show",
            )
            .map((appointment) => {
                const start = getMinutesFromTime(appointment.start_time);
                const duration = getAgendaDurationMinutes(Math.max(1, Number(appointment.duration_minutes) || 1));

                return {
                    start,
                    end: start + duration,
                };
            });

        const now = adminNow;
        const currentMinutes = now.getHours() * 60 + now.getMinutes();

        return candidateStarts
            .filter((candidateStart) => {
                const isPastToday =
                    agendaDate === today &&
                    candidateStart <= currentMinutes;

                const isOccupied = occupiedIntervals.some(
                    (interval) =>
                        intervalsOverlap(candidateStart, candidateStart + 30, interval.start, interval.end),
                );

                const isBlocked = hasScheduleBlockConflict(
                    adminBlocks, agendaDate, minutesToTime(candidateStart), 30,
                );
                return !isPastToday && !isOccupied && !isBlocked;
            })
            .map(minutesToTime);
    }, [agendaDate, appointments, adminTimeOverrides, adminBlocks, adminNow]);

    const weeklyAppointments = useMemo(() =>
            appointments
                .filter(
                    (item) =>
                        weekDates.includes(item.appointment_date) &&
                        shouldShowAppointmentInAdminAgenda(item),
                )
                .sort((a, b) => `${a.appointment_date}${String(a.start_time).slice(0, 5)}`.localeCompare(`${b.appointment_date}${String(b.start_time).slice(0, 5)}`)),
        [appointments, weekDates, adminNow]);

    const weeklyAgendaEntries = useMemo(
        () => mergeAdminAgendaItems(
            weeklyAppointments,
            adminBlocks.filter((block) => block.is_personal_commitment && weekDates.includes(block.block_date)),
        ),
        [weeklyAppointments, adminBlocks, weekDates],
    );

    const monthlyPersonalBlocksByDate = useMemo(
        () => adminBlocks.filter((block) =>
            block.is_personal_commitment && block.block_date.startsWith(monthlyAgendaMonth),
        ),
        [adminBlocks, monthlyAgendaMonth],
    );

    useEffect(() => {
        if (adminView !== "agenda" || !pendingAppointmentNavigationId) return;
        const targetAppointment = filteredAgendaAppointments.find(
            (appointment) => appointment.id === pendingAppointmentNavigationId,
        );
        if (!targetAppointment) return;
        setExpandedAppointmentCardId(targetAppointment.id);
        const frame = window.requestAnimationFrame(() => {
            document.getElementById(`admin-appointment-card-${targetAppointment.id}`)
                ?.scrollIntoView({behavior: "smooth", block: "center"});
            setPendingAppointmentNavigationId(null);
        });
        return () => window.cancelAnimationFrame(frame);
    }, [adminView, filteredAgendaAppointments, pendingAppointmentNavigationId]);

    function addMonthsToAgendaMonth(monthValue: string, amount: number) {
        const [year, month] = monthValue.split("-").map(Number);
        const date = new Date(year, month - 1 + amount, 1, 12, 0, 0);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    }

    function changeMonthlyAgendaMonth(amount: number) {
        const nextMonth = addMonthsToAgendaMonth(monthlyAgendaMonth, amount);
        const [year, month] = nextMonth.split("-").map(Number);
        const selectedDay = Number(selectedOverviewDate.slice(-2));
        const lastDay = new Date(year, month, 0, 12).getDate();
        setMonthlyAgendaMonth(nextMonth);
        setSelectedOverviewDate(`${nextMonth}-${String(Math.min(selectedDay, lastDay)).padStart(2, "0")}`);
    }

    const monthlyAgendaMonthLabel = useMemo(() => {
        const [year, month] = monthlyAgendaMonth.split("-").map(Number);
        return new Date(year, month - 1, 1, 12, 0, 0).toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [monthlyAgendaMonth]);

    const monthlyAgendaAppointments = useMemo(
        () =>
            appointments
                .filter(
                    (item) =>
                        item.appointment_date.startsWith(monthlyAgendaMonth) &&
                        shouldShowAppointmentInAdminAgenda(item),
                )
                .sort((a, b) =>
                    `${a.appointment_date}${String(a.start_time).slice(0, 5)}`.localeCompare(
                        `${b.appointment_date}${String(b.start_time).slice(0, 5)}`,
                    ),
                ),
        [appointments, monthlyAgendaMonth, adminNow],
    );

    const selectedOverviewAppointments = useMemo(
        () => appointments
            .filter((item) => item.appointment_date === selectedOverviewDate && shouldShowAppointmentInAdminAgenda(item))
            .sort((first, second) => getAppointmentDateTime(first).getTime() - getAppointmentDateTime(second).getTime())
            .slice(0, 5),
        [appointments, selectedOverviewDate, adminNow],
    );

    const monthlyAgendaDates = useMemo(
        () =>
            Array.from(
                new Set(
                    [
                        ...monthlyAgendaAppointments.map((appointment) => appointment.appointment_date),
                        ...monthlyPersonalBlocksByDate.map((block) => block.block_date),
                    ],
                ),
            ).sort(),
        [monthlyAgendaAppointments, monthlyPersonalBlocksByDate],
    );

    function addMonthsToFinanceMonth(monthValue: string, amount: number) {
        const [year, month] = monthValue.split("-").map(Number);
        const date = new Date(year, month - 1 + amount, 1, 12, 0, 0);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    }

    const financeMonthLabel = useMemo(() => {
        const [year, month] = financeMonth.split("-").map(Number);
        return new Date(year, month - 1, 1, 12, 0, 0).toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [financeMonth]);

    const financeMonthOptions = [
        "Janeiro",
        "Fevereiro",
        "Março",
        "Abril",
        "Maio",
        "Junho",
        "Julho",
        "Agosto",
        "Setembro",
        "Outubro",
        "Novembro",
        "Dezembro",
    ];

    function selectFinanceMonth(monthIndex: number) {
        const month = String(monthIndex + 1).padStart(2, "0");
        setFinanceMonth(`${financePickerYear}-${month}`);
        setShowFinanceMonthPicker(false);
    }

    function openFinanceMonthPicker() {
        const [year] = financeMonth.split("-").map(Number);
        setFinancePickerYear(year);
        setShowFinanceMonthPicker((current) => !current);
    }

    function selectCurrentFinanceMonth() {
        const now = new Date();
        setFinanceMonth(
            `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
        );
        setFinancePickerYear(now.getFullYear());
        setShowFinanceMonthPicker(false);
    }

    const financeAppointments = useMemo(
        () => appointments.filter((appointment) => appointment.appointment_date.startsWith(financeMonth)),
        [appointments, financeMonth],
    );

    const completedFinanceAppointments = useMemo(
        () => financeAppointments.filter(
            (appointment) =>
                appointment.status !== "cancelled" &&
                appointment.status !== "no-show" &&
                (
                    appointment.status === "completed" ||
                    getAppointmentDateTime(appointment).getTime() <= adminNow.getTime()
                ),
        ),
        [financeAppointments, adminNow],
    );

    const scheduledFinanceAppointments = useMemo(
        () => financeAppointments.filter(
            (appointment) =>
                appointment.status !== "cancelled" &&
                appointment.status !== "no-show" &&
                appointment.status !== "completed" &&
                getAppointmentDateTime(appointment).getTime() > adminNow.getTime(),
        ),
        [financeAppointments, adminNow],
    );

    const financeServiceSummary = useMemo(() => {
        return summarizeFinanceServices(
            [...completedFinanceAppointments, ...scheduledFinanceAppointments].map((appointment) => ({
                serviceName: appointment.service_name,
                durationMinutes: appointment.duration_minutes,
                priceCents: appointment.price_cents,
                isCompleted:
                    appointment.status === "completed" ||
                    getAppointmentDateTime(appointment).getTime() <= adminNow.getTime(),
            })),
            adminServices.map((service) => ({
                name: service.name,
                durationMinutes: service.duration_minutes,
            })),
        );
    }, [completedFinanceAppointments, scheduledFinanceAppointments, adminNow, adminServices]);

    function getNotificationKey(appointmentId: string, type: WhatsAppNotificationType) {
        return `${appointmentId}:${type}`;
    }

    function getAdminAppointmentDisplayStatusLabel(appointment: AdminAppointment) {
        if (appointment.status === "cancelled") return "Cancelado";
        if (appointment.status === "completed") return "Realizado";
        if (appointment.status === "no-show") return "Não compareceu";
        return appointment.confirmation_sent_at ? "Confirmado" : "Agendado";
    }

    function isActiveReferralAppointment(appointment: AdminAppointment) {
        const isOpenAppointment =
            appointment.status === "pending" ||
            appointment.status === "confirmed";

        return isOpenAppointment && Boolean(
            appointment.referral_reward_id ||
            appointment.referral_discount_percent === 30,
        );
    }

    function getAdminAppointmentStatusClassName(
        appointment: AdminAppointment,
    ) {
        if (appointment.is_referred_first_appointment) {
            return "admin-status admin-status--referred-first";
        }

        if (isActiveReferralAppointment(appointment)) {
            return "admin-status admin-status--referral";
        }

        const displayStatus = getAdminAppointmentDisplayStatusLabel(appointment);

        if (displayStatus === "Agendado") {
            return "admin-status admin-status--scheduled";
        }

        if (displayStatus === "Realizado") {
            return "admin-status admin-status--completed";
        }

        return `admin-status admin-status--${appointment.status}`;
    }

    async function markConfirmationSent(appointment: AdminAppointment) {
        setPanelError("");
        const {data, error} = await supabase.rpc("mark_appointment_confirmation_sent", {p_appointment_id: appointment.id});
        if (error || typeof data !== "string") {
            setPanelError("Não foi possível registrar a confirmação. A mensagem continua pendente.");
            return false;
        }
        setAppointments((current) => current.map((item) => item.id === appointment.id
            ? {...item, confirmation_sent_at: data} : item));
        return true;
    }

    async function openWhatsAppNotification(
        event: MouseEvent<HTMLAnchorElement>, appointment: AdminAppointment, type: WhatsAppNotificationType,
    ) {
        event.preventDefault();
        if (!await markConfirmationSent(appointment)) return;
        window.open(getWhatsAppUrl(appointment, type), "_blank", "noopener,noreferrer");
    }

    function getWhatsAppUrl(
        appointment: AdminAppointment,
        type: WhatsAppNotificationType,
    ) {
        const phone = normalizePhoneForWhatsApp(appointment.client_phone);
        const message = buildWhatsAppMessage(appointment, type);
        return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    }

    const getDueNotificationTypes = useCallback((appointment: AdminAppointment) => {
        if (!["pending", "confirmed"].includes(appointment.status)) return [] as WhatsAppNotificationType[];

        const appointmentTime = getAppointmentDateTime(appointment).getTime();
        const difference = appointmentTime - notificationClock;
        const hour = 60 * 60 * 1000;
        const types: WhatsAppNotificationType[] = [];

        if (difference > 2 * hour && difference <= 40 * hour) {
            types.push("attendance-confirmation");
        }

        // A segunda mensagem automática, que aparecia quando faltavam
        // até 2 horas para o atendimento, foi desativada por enquanto.
        return types;
    }, [notificationClock]);

    const pendingWhatsAppNotifications = useMemo(() => {
        return appointments
            .flatMap((appointment) =>
                getDueNotificationTypes(appointment).map((type) => ({
                    appointment,
                    type,
                    key: getNotificationKey(appointment.id, type),
                })),
            )
            .filter((notification) => !notification.appointment.confirmation_sent_at)
            .sort(
                (first, second) =>
                    getAppointmentDateTime(first.appointment).getTime() -
                    getAppointmentDateTime(second.appointment).getTime(),
            );
    }, [appointments, getDueNotificationTypes]);

    const scheduleConfigVisibleWeekDates = useMemo(
        () => getManualWeekDates(scheduleConfigWeekReferenceDate),
        [scheduleConfigWeekReferenceDate],
    );

    const scheduleConfigTimes = useMemo(
        () =>
            getConfiguredClientStartMinutes(
                scheduleConfigDate,
                adminTimeOverrides,
            ).map(minutesToTime),
        [scheduleConfigDate, adminTimeOverrides],
    );

    function selectScheduleConfigDate(date: string) {
        const today = formatDateForInput(new Date());
        if (date < today) return;

        const selected = new Date(`${date}T12:00:00`);
        setScheduleConfigDate(date);
        setScheduleConfigWeekReferenceDate(date);
        setScheduleConfigCalendarMonth(
            new Date(selected.getFullYear(), selected.getMonth(), 1),
        );
        setScheduleConfigEditingTime(null);
        setScheduleConfigEditedTime("");
        setScheduleConfigNewTime("");
        setScheduleConfigError("");
        setScheduleConfigSuccess("");
    }

    function moveScheduleConfigWeek(amount: number) {
        const currentWeek = getManualWeekDates(scheduleConfigWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);
        const nextWeek = getManualWeekDates(nextReference);
        const today = formatDateForInput(new Date());
        const firstSelectable = nextWeek.find((date) => date >= today);

        setScheduleConfigWeekReferenceDate(nextReference);
        setScheduleConfigEditingTime(null);
        setScheduleConfigEditedTime("");
        setScheduleConfigError("");
        setScheduleConfigSuccess("");

        if (firstSelectable) {
            setScheduleConfigDate(firstSelectable);
        }
    }

    function normalizeScheduleConfigTime(value: string) {
        const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
        if (!match) return null;

        const hours = Number(match[1]);
        const minutes = Number(match[2]);

        if (
            !Number.isInteger(hours) ||
            !Number.isInteger(minutes) ||
            hours < 0 ||
            hours > 23 ||
            minutes < 0 ||
            minutes > 59
        ) {
            return null;
        }

        return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    }

    function mergeSavedTimeOverrides(rows: ScheduleTimeOverride[]) {
        setAdminTimeOverrides((current) => {
            const savedKeys = new Set(
                rows.map(
                    (item) =>
                        `${item.override_date}|${String(item.start_time).slice(0, 5)}`,
                ),
            );

            return [
                ...current.filter(
                    (item) =>
                        !savedKeys.has(
                            `${item.override_date}|${String(item.start_time).slice(0, 5)}`,
                        ),
                ),
                ...rows.map((item) => ({
                    ...item,
                    start_time: String(item.start_time).slice(0, 5),
                })),
            ];
        });
    }

    async function saveScheduleTimeOverride(
        time: string,
        isAvailable: boolean,
    ) {
        const normalizedTime = normalizeScheduleConfigTime(time);

        if (!normalizedTime) {
            throw new Error("Informe um horário válido.");
        }

        const {data, error} = await supabase
            .from("schedule_time_overrides")
            .upsert(
                {
                    override_date: scheduleConfigDate,
                    start_time: normalizedTime,
                    is_available: isAvailable,
                    updated_at: new Date().toISOString(),
                },
                {onConflict: "override_date,start_time"},
            )
            .select("id, override_date, start_time, is_available, created_at, updated_at");

        if (error) throw error;

        mergeSavedTimeOverrides((data ?? []) as ScheduleTimeOverride[]);
    }

    async function addScheduleTimeOverride(time: string) {
        // Criar ou reativar sempre grava explicitamente como disponível.
        await saveScheduleTimeOverride(time, true);
    }

    async function removeScheduleTimeOverride(time: string) {
        await saveScheduleTimeOverride(time, false);
    }

    async function addScheduleConfigTime() {
        setScheduleConfigError("");
        setScheduleConfigSuccess("");

        const normalizedTime = normalizeScheduleConfigTime(scheduleConfigNewTime);

        if (!normalizedTime) {
            setScheduleConfigError("Informe um horário válido.");
            return;
        }

        if (scheduleConfigTimes.includes(normalizedTime)) {
            setScheduleConfigError("Esse horário já está disponível nessa data.");
            return;
        }

        setIsSavingScheduleConfig(true);

        try {
            await addScheduleTimeOverride(normalizedTime);
            setScheduleConfigNewTime("");
            setScheduleConfigSuccess(
                `Horário ${normalizedTime} adicionado somente em ${new Date(`${scheduleConfigDate}T12:00:00`).toLocaleDateString("pt-BR")}.`,
            );
        } catch (error) {
            console.error("Erro ao adicionar exceção de horário:", error);
            setScheduleConfigError("Não foi possível adicionar esse horário.");
        } finally {
            setIsSavingScheduleConfig(false);
        }
    }

    async function removeScheduleConfigTime(time: string) {
        const confirmed = window.confirm(
            `Remover ${time} somente de ${new Date(`${scheduleConfigDate}T12:00:00`).toLocaleDateString("pt-BR")}?`,
        );

        if (!confirmed) return;

        setScheduleConfigError("");
        setScheduleConfigSuccess("");
        setIsSavingScheduleConfig(true);

        try {
            await removeScheduleTimeOverride(time);
            setScheduleConfigEditingTime(null);
            setScheduleConfigEditedTime("");
            setScheduleConfigSuccess(
                `Horário ${time} removido somente dessa data.`,
            );
        } catch (error) {
            console.error("Erro ao remover exceção de horário:", error);
            setScheduleConfigError("Não foi possível remover esse horário.");
        } finally {
            setIsSavingScheduleConfig(false);
        }
    }

    function beginEditScheduleConfigTime(time: string) {
        setScheduleConfigEditingTime(time);
        setScheduleConfigEditedTime(time);
        setScheduleConfigError("");
        setScheduleConfigSuccess("");
    }

    async function saveEditedScheduleConfigTime() {
        if (!scheduleConfigEditingTime) return;

        const normalizedNewTime = normalizeScheduleConfigTime(
            scheduleConfigEditedTime,
        );

        if (!normalizedNewTime) {
            setScheduleConfigError("Informe um novo horário válido.");
            return;
        }

        if (normalizedNewTime === scheduleConfigEditingTime) {
            setScheduleConfigEditingTime(null);
            setScheduleConfigEditedTime("");
            return;
        }

        if (scheduleConfigTimes.includes(normalizedNewTime)) {
            setScheduleConfigError("O novo horário já existe nessa data.");
            return;
        }

        setScheduleConfigError("");
        setScheduleConfigSuccess("");
        setIsSavingScheduleConfig(true);

        try {
            const {data, error} = await supabase
                .from("schedule_time_overrides")
                .upsert(
                    [
                        {
                            override_date: scheduleConfigDate,
                            start_time: scheduleConfigEditingTime,
                            is_available: false,
                            updated_at: new Date().toISOString(),
                        },
                        {
                            override_date: scheduleConfigDate,
                            start_time: normalizedNewTime,
                            is_available: true,
                            updated_at: new Date().toISOString(),
                        },
                    ],
                    {onConflict: "override_date,start_time"},
                )
                .select("id, override_date, start_time, is_available, created_at, updated_at");

            if (error) throw error;

            mergeSavedTimeOverrides((data ?? []) as ScheduleTimeOverride[]);
            setScheduleConfigEditingTime(null);
            setScheduleConfigEditedTime("");
            setScheduleConfigSuccess(
                `Horário alterado de ${scheduleConfigEditingTime} para ${normalizedNewTime} somente nessa data.`,
            );
        } catch (error) {
            console.error("Erro ao alterar exceção de horário:", error);
            setScheduleConfigError("Não foi possível alterar esse horário.");
        } finally {
            setIsSavingScheduleConfig(false);
        }
    }

    const blockVisibleWeekDates = useMemo(
        () => getManualWeekDates(blockWeekReferenceDate),
        [blockWeekReferenceDate],
    );

    function selectBlockDate(date: string) {
        const today = formatEstablishmentDate(new Date());
        if (date < today) return;

        const selected = new Date(`${date}T12:00:00`);
        setBlockDate(date);
        setBlockWeekReferenceDate(date);
        setBlockCalendarMonth(
            new Date(selected.getFullYear(), selected.getMonth(), 1),
        );
        setSelectedBlockTimes([]);
        setBlockError("");
        setEditingPersonalBlockId(null);
        setPersonalBlockStart("");
        setPersonalBlockEnd("");
        setPersonalBlockReason("");
    }

    function moveBlockWeek(amount: number) {
        const currentWeek = getManualWeekDates(blockWeekReferenceDate);
        const nextReference = addDaysToInputDate(currentWeek[0], amount * 7);
        const nextWeek = getManualWeekDates(nextReference);
        const today = formatEstablishmentDate(new Date());
        const firstSelectable = nextWeek.find((date) => date >= today);

        setBlockWeekReferenceDate(nextReference);
        setSelectedBlockTimes([]);
        setBlockError("");

        if (firstSelectable) {
            setBlockDate(firstSelectable);
        }
    }

    const blockWeekMonthLabel = useMemo(() => {
        const reference = new Date(`${blockDate}T12:00:00`);
        return reference.toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
        });
    }, [blockDate]);

    const blockAvailableTimes = useMemo(() => {
        const candidateStarts = getConfiguredClientStartMinutes(blockDate, adminTimeOverrides);

        const occupied = appointments
            .filter(
                (item) =>
                    item.appointment_date === blockDate &&
                    item.status !== "cancelled" && item.status !== "no-show",
            )
            .map((item) => {
                const start = getMinutesFromTime(item.start_time);
                return {start, end: start + getAgendaDurationMinutes(item.duration_minutes)};
            });

        return candidateStarts
            .filter((start) => {
                const end = getConfiguredClientBlockEndMinutes(start, candidateStarts);
                const isOccupied = occupied.some((item) =>
                    intervalsOverlap(start, end, item.start, item.end),
                );

                return !isOccupied && !hasScheduleBlockConflict(
                    adminBlocks, blockDate, minutesToTime(start), end - start,
                );
            })
            .map(minutesToTime);
    }, [appointments, adminBlocks, blockDate, adminTimeOverrides]);

    useEffect(() => {
        setSelectedBlockTimes((current) => current.filter((time) => blockAvailableTimes.includes(time)));
    }, [blockAvailableTimes]);

    async function saveSelectedBlocks() {
        if (!selectedBlockTimes.length || selectedBlockTimes.some((time) => !blockAvailableTimes.includes(time))) {
            setBlockError("Selecione pelo menos um horário.");
            return;
        }
        setIsSavingBlock(true);
        setBlockError("");
        const configuredStarts = getConfiguredClientStartMinutes(blockDate, adminTimeOverrides);
        const rows = selectedBlockTimes.map((time) => ({
            block_date: blockDate,
            start_time: time,
            end_time: minutesToTime(getConfiguredClientBlockEndMinutes(getMinutesFromTime(time), configuredStarts)),
            reason: blockReason.trim() || null,
        }));
        const {error} = await supabase.from("schedule_blocks").insert(rows);
        if (error) {
            console.error("Erro ao bloquear horários:", error);
            setBlockError("Não foi possível bloquear os horários selecionados.");
            setIsSavingBlock(false);
            return;
        }
        const {data: refreshedBlocks, error: refreshError} = await supabase.rpc(
            "admin_list_schedule_blocks",
            {p_block_date: blockDate},
        );
        if (refreshError) {
            setBlockError("Os bloqueios foram gravados, mas não foi possível atualizar a lista. Recarregue a agenda.");
            setIsSavingBlock(false);
            return;
        }
        setAdminBlocks((current) => [
            ...current.filter((item) => item.block_date !== blockDate),
            ...((refreshedBlocks ?? []) as AdminScheduleBlock[]),
        ]);
        setSelectedBlockTimes([]);
        setBlockReason("");
        setIsSavingBlock(false);
    }

    async function deleteScheduleBlock(blockId: string) {
        const block = adminBlocks.find((item) => item.id === blockId);
        const {error} = block?.is_personal_commitment
            ? await supabase.rpc("admin_delete_personal_schedule_block", {p_block_id: blockId})
            : await supabase.from("schedule_blocks").delete().eq("id", blockId);
        if (error) {
            setBlockError("Não foi possível remover o bloqueio.");
            return;
        }
        setAdminBlocks((current) => current.filter((item) => item.id !== blockId));
    }

    function openPersonalBlockEditor(block: AdminScheduleBlock) {
        setShowBlockEditor(true);
        if (!block.is_personal_commitment) return;
        setBlockDate(block.block_date);
        setBlockWeekReferenceDate(block.block_date);
        setBlockCalendarMonth(new Date(`${block.block_date}T12:00:00`));
        setEditingPersonalBlockId(block.id);
        setPersonalBlockStart(String(block.start_time).slice(0, 5));
        setPersonalBlockEnd(String(block.end_time).slice(0, 5));
        setPersonalBlockReason(block.reason ?? "");
        setBlockError("");
        setAdminView("blocks");
        window.setTimeout(() => document.getElementById("admin-personal-block-form")?.scrollIntoView({behavior: "smooth", block: "center"}), 40);
    }

    function cancelPersonalBlockEdit() {
        setEditingPersonalBlockId(null);
        setPersonalBlockStart("");
        setPersonalBlockEnd("");
        setPersonalBlockReason("");
        setBlockError("");
    }

    async function savePersonalScheduleBlock(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const reason = personalBlockReason.trim();
        if (!blockDate || !personalBlockStart || !personalBlockEnd || !reason) {
            setBlockError("Informe a data, os horários e a justificativa.");
            return;
        }
        const start = getMinutesFromTime(personalBlockStart);
        const end = getMinutesFromTime(personalBlockEnd);
        if (start >= end) {
            setBlockError("O horário final precisa ser posterior ao horário inicial no mesmo dia.");
            return;
        }

        const conflictingAppointment = appointments.find((appointment) => {
            if (appointment.appointment_date !== blockDate || ["cancelled", "no-show"].includes(appointment.status)) return false;
            const appointmentStart = getMinutesFromTime(appointment.start_time);
            const appointmentEnd = appointmentStart + getAgendaDurationMinutes(Math.max(1, Number(appointment.duration_minutes) || 1));
            return intervalsOverlap(start, end, appointmentStart, appointmentEnd);
        });
        if (conflictingAppointment) {
            const conflictStart = getMinutesFromTime(conflictingAppointment.start_time);
            const conflictEnd = conflictStart + getAgendaDurationMinutes(Math.max(1, Number(conflictingAppointment.duration_minutes) || 1));
            setBlockError(`O intervalo conflita com o atendimento de ${String(conflictingAppointment.client_name).trim()} (${minutesToTime(conflictStart)}–${minutesToTime(conflictEnd)}). Resolva o atendimento pelos controles administrativos; ele não foi alterado e o bloqueio não foi gravado.`);
            return;
        }

        setIsSavingPersonalBlock(true);
        setBlockError("");
        try {
            const {data, error} = await supabase.rpc(
                editingPersonalBlockId ? "admin_update_personal_schedule_block" : "admin_create_personal_schedule_block",
                editingPersonalBlockId
                    ? {
                        p_block_id: editingPersonalBlockId,
                        p_block_date: blockDate,
                        p_start_time: personalBlockStart,
                        p_end_time: personalBlockEnd,
                        p_reason: reason,
                    }
                    : {
                        p_block_date: blockDate,
                        p_start_time: personalBlockStart,
                        p_end_time: personalBlockEnd,
                        p_reason: reason,
                    },
            );
            if (error) throw error;
            const savedRow = (Array.isArray(data) ? data[0] : data) as AdminScheduleBlock | null;
            if (!savedRow) throw new Error("O servidor não retornou o bloqueio salvo.");
            const savedBlock: AdminScheduleBlock = {
                ...savedRow,
                start_time: String(savedRow.start_time).slice(0, 5),
                end_time: String(savedRow.end_time).slice(0, 5),
                is_personal_commitment: true,
            };
            setAdminBlocks((current) => editingPersonalBlockId
                ? current.map((block) => block.id === savedBlock.id ? savedBlock : block)
                : [...current, savedBlock],
            );
            cancelPersonalBlockEdit();
        } catch (error) {
            const message = error instanceof Error ? error.message : String((error as {message?: unknown})?.message ?? error);
            setBlockError(message.toLowerCase().includes("conflit") || message.toLowerCase().includes("agendamento")
                ? `${message} Nenhum atendimento foi alterado e o bloqueio não foi gravado.`
                : message);
        } finally {
            setIsSavingPersonalBlock(false);
        }
    }

    async function confirmAndDeleteScheduleBlock(block: AdminScheduleBlock) {
        const reason = block.reason?.trim() ? `\n\n${block.reason.trim()}` : "";
        if (!window.confirm(`Remover o bloqueio de ${String(block.start_time).slice(0, 5)} a ${String(block.end_time).slice(0, 5)} em ${formatAdminDate(block.block_date)}?${reason}`)) return;
        await deleteScheduleBlock(block.id);
    }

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
                .select("id, name, description, duration_minutes, price_cents, display_order")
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
            .select("id, name, description, duration_minutes, price_cents, display_order")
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

    async function deleteAdminService(service: AdminServiceSetting) {
        const confirmed = window.confirm(
            `Excluir o serviço “${service.name}”? Ele deixará de aparecer para as clientes.`,
        );

        if (!confirmed) return;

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
    }

    function getAppointmentStatusLabel(status: AdminAppointment["status"]) {
        if (status === "completed") return "Concluído";
        if (status === "cancelled") return "Cancelado";
        if (status === "no-show") return "Não compareceu";
        if (status === "pending") return "Pendente";
        return "Confirmado";
    }

    type AdminDashboardView =
        | "overview"
        | "agenda"
        | "week"
        | "month"
        | "new"
        | "waiting"
        | "clients"
        | "finance"
        | "schedule"
        | "settings"
        | "blocks";

    function openAdminDashboardView(view: AdminDashboardView) {
        if (isSavingManualAppointment) return;
        if (view === "waiting") {
            setShowManualForm(false);
            setSelectedManualClient(null);
            setManualClientSearch("");
            setManualTime("");
            setManualError("");
            setManualSuccess("");
        }
        setAdminView(view);

        if (view === "agenda") {
            const today = formatDateForInput(new Date());
            setAgendaDate(today);
            setAgendaWeekReferenceDate(today);
            setShowAgendaDatePicker(true);
            setShowAgendaMonthCalendar(true);
        }

        if (view === "new") {
            setShowManualForm(true);
            setManualError("");
            setManualSuccess("");
        }

        window.setTimeout(() => {
            document
                .getElementById("admin-active-content")
                ?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                });
        }, 40);
    }

    const adminScreenTitle = showAdminNotifications
        ? "Notificações"
        : ({
            overview: "Visão geral",
            agenda: "Agendamentos",
            week: "Agendamentos da semana",
            month: "Agendamentos",
            new: "Novo agendamento",
            waiting: "Lista de espera",
            clients: "Clientes",
            finance: "Financeiro",
            schedule: "Horários",
            settings: "Serviços",
            blocks: "Bloqueios",
        } satisfies Record<AdminDashboardView, string>)[adminView];

    const adminScreenDescription = adminView === "overview"
        ? "Resumo do painel administrativo para acompanhar sua rotina."
        : adminView === "month"
            ? "Consulte os agendamentos e compromissos do mês."
        : adminView === "agenda"
            ? "Consulte os atendimentos e gerencie a agenda do dia."
            : adminView === "week"
            ? "Acompanhe os atendimentos da semana."
            : adminView === "new"
                    ? "Agende um atendimento pelo painel administrativo."
                    : adminView === "waiting"
                        ? "Acompanhe as clientes aguardando uma vaga."
                        : adminView === "clients"
                            ? "Consulte e gerencie os cadastros de clientes."
                            : adminView === "finance"
                                ? "Acompanhe os valores dos atendimentos."
                                : adminView === "schedule"
                                    ? "Gerencie os horários disponíveis para agendamento."
                                    : adminView === "settings"
                                        ? "Gerencie os serviços oferecidos pelo estúdio."
                                        : "Gerencie horários bloqueados e compromissos.";

    async function restoreCancelledAppointment() {
        if (!appointmentToRestore || isRestoringAppointment) return;
        setIsRestoringAppointment(true);
        setPanelError("");
        setPanelSuccess("");
        const {data, error} = await supabase.rpc(
            "admin_restore_cancelled_appointment_as_completed",
            {p_appointment_id: appointmentToRestore.id},
        );
        if (error || data !== true) {
            setPanelError(error?.message || "Este atendimento não pode mais ser restaurado. Atualize a página.");
            setIsRestoringAppointment(false);
            return;
        }
        const updated = {...appointmentToRestore, status: "completed" as const};
        setAppointments((current) => current.map((item) => item.id === updated.id ? updated : item));
        setSelectedClient((current) => current
            ? {...current, appointments: current.appointments.map((item) => item.id === updated.id ? updated : item)}
            : current);
        setSelectedAdminAppointment((current) => current?.id === updated.id ? updated : current);
        setAppointmentToRestore(null);
        setIsRestoringAppointment(false);
        setPanelSuccess("Atendimento restaurado como realizado.");
    }

    function canRestoreCancelledAppointment(appointment: AdminAppointment) {
        return appointment.status === "cancelled" &&
            getAppointmentDateTime(appointment).getTime() < adminNow.getTime();
    }

    function goToClientFromAppointment(appointment: AdminAppointment) {
        const clientKey = findClientKeyForAppointment(appointment, clients);
        if (!clientKey) {
            setPanelError("Não foi possível localizar o cadastro desta cliente.");
            return;
        }

        setAppointmentSearch("");
        setClientSearch("");
        setClientAppointmentFilter("all");
        clearNailRecordsForSelectionChange();
        setSelectedClient(null);
        setEditingClient(null);
        setAdminView("clients");
        setPendingClientNavigationKey(clientKey);
    }

    function openNewAppointmentFromAvailableTime(time: string) {
        setManualDate(agendaDate);
        setManualWeekReferenceDate(agendaDate);
        setManualTime(time);

        const selectedDate = new Date(`${agendaDate}T12:00:00`);
        setManualCalendarMonth(
            new Date(
                selectedDate.getFullYear(),
                selectedDate.getMonth(),
                1,
            ),
        );

        setSelectedManualClient(null);
        setManualClientSearch("");
        setManualError("");
        setManualSuccess("");
        setShowManualMonthCalendar(true);
        setShowManualForm(true);
        setAdminView("new");

        window.setTimeout(() => {
            document
                .getElementById("admin-active-content")
                ?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                });
        }, 40);
    }

    function openNewAppointmentForClient(client: AdminClient) {
        const clientPhoneDigits = normalizeClientPhone(client.phone);
        const bookingClient = manualBookingClients.find((candidate) => {
            const candidatePhoneDigits = normalizeClientPhone(candidate.phone);

            if (clientPhoneDigits && candidatePhoneDigits) {
                return clientPhoneDigits === candidatePhoneDigits;
            }

            return (
                candidate.name.trim().toLocaleLowerCase("pt-BR") ===
                client.name.trim().toLocaleLowerCase("pt-BR") &&
                candidate.email.trim().toLocaleLowerCase("pt-BR") ===
                client.email.trim().toLocaleLowerCase("pt-BR")
            );
        }) ?? {
            key: client.key,
            profileId: client.key.startsWith("profile:")
                ? client.key.slice("profile:".length)
                : null,
            name: client.name,
            phone: client.phone,
            email: client.email,
        };

        setManualDate(agendaDate);
        setManualWeekReferenceDate(agendaDate);
        setManualTime("");

        const selectedDate = new Date(`${agendaDate}T12:00:00`);
        setManualCalendarMonth(
            new Date(
                selectedDate.getFullYear(),
                selectedDate.getMonth(),
                1,
            ),
        );

        setSelectedManualClient(bookingClient);
        setManualClientSearch(bookingClient.name);
        setManualError("");
        setManualSuccess("");
        setShowManualMonthCalendar(true);
        setShowManualForm(true);
        setAdminView("new");

        window.setTimeout(() => {
            document
                .getElementById("admin-active-content")
                ?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                });
        }, 40);
    }

    async function toggleAppointmentPayment(appointment: AdminAppointment) {
        if (updatingPaymentAppointmentIds.includes(appointment.id)) return;

        const nextPaymentStatus = !appointment.is_paid;

        setPanelError("");
        setUpdatingPaymentAppointmentIds((current) => [
            ...current,
            appointment.id,
        ]);

        try {
            const {data, error} = await supabase
                .from("appointments")
                .update({is_paid: nextPaymentStatus})
                .eq("id", appointment.id)
                .select("id, is_paid")
                .single();

            if (error || !data) {
                throw error ?? new Error("O agendamento não retornou o status do pagamento.");
            }

            const savedPaymentStatus = Boolean(data.is_paid);
            const updatePayment = (item: AdminAppointment) =>
                item.id === appointment.id
                    ? {...item, is_paid: savedPaymentStatus}
                    : item;

            setAppointments((current) => current.map(updatePayment));
            setSelectedAdminAppointment((current) =>
                current ? updatePayment(current) : current,
            );
            setSelectedClient((current) =>
                current
                    ? {
                        ...current,
                        appointments: current.appointments.map(updatePayment),
                        lastAppointment: current.lastAppointment
                            ? updatePayment(current.lastAppointment)
                            : null,
                        nextAppointment: current.nextAppointment
                            ? updatePayment(current.nextAppointment)
                            : null,
                    }
                    : current,
            );
        } catch (error) {
            console.error("Erro ao atualizar pagamento do agendamento:", error);
            setPanelError("Não foi possível atualizar o pagamento deste agendamento.");
        } finally {
            setUpdatingPaymentAppointmentIds((current) =>
                current.filter((id) => id !== appointment.id),
            );
        }
    }

    function renderPaymentToggle(appointment: AdminAppointment) {
        const today = formatDateForInput(new Date());
        const isActiveAppointment =
            appointment.appointment_date >= today &&
            appointment.status !== "completed" &&
            appointment.status !== "cancelled" &&
            appointment.status !== "no-show";

        if (!isActiveAppointment) return null;

        const isPaid = Boolean(appointment.is_paid);
        const isUpdating = updatingPaymentAppointmentIds.includes(appointment.id);

        return (
            <div
                className={`admin-payment-control${isPaid ? " is-paid" : " is-unpaid"}`}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => event.stopPropagation()}
            >
                <small>{isPaid ? "Pago" : "Não pago"}</small>
                <button
                    type="button"
                    role="switch"
                    aria-checked={isPaid}
                    aria-label={`${isPaid ? "Marcar como não pago" : "Marcar como pago"}: ${appointment.client_name}`}
                    title={isPaid ? "Pago — toque para alterar" : "Não pago — toque para alterar"}
                    disabled={isUpdating}
                    onClick={() => void toggleAppointmentPayment(appointment)}
                >
                    <span />
                </button>
            </div>
        );
    }

    const renderBlockCard = (block: AdminScheduleBlock) => {
        const reason = block.reason?.trim() ?? "";
        const isPersonalCommitment = Boolean(block.is_personal_commitment);

        return (
            <article
                key={`schedule-block-${block.id}`}
                className={`admin-booking-card admin-block-card${isPersonalCommitment ? " admin-block-card--personal" : ""}`}
                style={isPersonalCommitment ? {border: "2px solid rgba(150, 72, 92, .38)", background: "linear-gradient(135deg, rgba(255, 249, 250, .98), rgba(255, 255, 255, .96))"} : undefined}
                aria-label={`Bloqueado de ${String(block.start_time).slice(0, 5)} a ${String(block.end_time).slice(0, 5)}, ${formatAdminDate(block.block_date)}`}
            >
                <div className="admin-block-card__top">
                    <span className="admin-block-card__time">
                        {String(block.start_time).slice(0, 5)} – {String(block.end_time).slice(0, 5)}
                    </span>
                    <span className="admin-block-card__badge">{isPersonalCommitment ? "Compromisso pessoal" : "Horário bloqueado"}</span>
                </div>
                <h3>BLOQUEADO</h3>
                {reason && <p className="admin-block-card__reason" style={{whiteSpace: "pre-wrap", overflowWrap: "anywhere"}}>{reason}</p>}
                <div className="admin-booking-card__compact-date">
                    <span>Data:</span>
                    <strong>{formatAdminDate(block.block_date)}</strong>
                </div>
                {isPersonalCommitment && (
                    <div className="admin-booking-card__footer" style={{display: "flex", gap: 8, flexWrap: "wrap"}}>
                        <button type="button" onClick={() => openPersonalBlockEditor(block)}>Editar compromisso</button>
                        <button type="button" onClick={() => void confirmAndDeleteScheduleBlock(block)}>Remover bloqueio</button>
                    </div>
                )}
            </article>
        );
    };

    const renderAdminAgendaEntry = (
        entry: AdminAgendaEntry<AdminAppointment, AdminScheduleBlock>,
    ) => entry.kind === "block"
        ? renderBlockCard(entry.block)
        : renderAppointmentCard(entry.appointment);

    const renderAppointmentCard = (appointment: AdminAppointment) => {
        const dueTypes = getDueNotificationTypes(appointment).filter(() =>
            !appointment.confirmation_sent_at,
        );
        const isExpanded = expandedAppointmentCardId === appointment.id;
        const appointmentProfile = adminClientProfiles.find((profile) => profile.id === appointment.client_id);

        function toggleAppointmentCard() {
            setExpandedAppointmentCardId((current) =>
                current === appointment.id ? null : appointment.id,
            );
        }

        return (
            <article
                key={appointment.id}
                className={`admin-booking-card admin-booking-card--collapsible${isExpanded ? " is-expanded" : ""}${appointment.status === "cancelled" ? " is-cancelled" : ""}`}
                onClick={toggleAppointmentCard}
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleAppointmentCard();
                    }
                }}
            >
                {renderPaymentToggle(appointment)}

                <div className="admin-booking-card__top">
                    <div className="admin-booking-card__client-heading">
                        {appointmentProfile ? <ProfilePhoto profileId={appointmentProfile.id} name={appointment.client_name} path={appointmentProfile.profile_photo_path} size={38} /> : <ProfilePhoto profileId="unavailable" name={appointment.client_name} size={38} />}
                        <div>
                        <span className="admin-booking-card__time">
                            {String(appointment.start_time).slice(0, 5)}
                        </span>
                        <h3>{appointment.client_name}</h3>
                        </div>
                    </div>

                    <span className={getAdminAppointmentStatusClassName(appointment)}>
                        {getAdminAppointmentDisplayStatusLabel(appointment)}
                    </span>
                </div>

                <div className="admin-booking-card__compact-date">
                    <span>Data</span>
                    <strong>{formatAdminDate(appointment.appointment_date)}</strong>
                </div>

                {isExpanded && (
                    <>
                        <div className="admin-booking-card__details admin-booking-card__details--expanded">
                            <div>
                                <span>Serviço</span>
                                <strong>{appointment.service_name}</strong>
                            </div>
                            <div>
                                <span>Duração</span>
                                <strong>{appointment.duration_minutes} min</strong>
                            </div>
                            <div>
                                <span>Valor</span>
                                <strong>
                                    {appointment.price_cents !== null
                                        ? formatCurrency(appointment.price_cents)
                                        : "Não informado"}
                                </strong>
                                {appointment.referral_discount_percent === 30 && (
                                    <small className="admin-booking-card__discount-note">
                                        30% de desconto de indicação
                                    </small>
                                )}
                            </div>
                            <div>
                                <span>Telefone</span>
                                {(() => {
                                    const whatsappNumber = normalizeBrazilianWhatsAppNumber(appointment.client_phone);
                                    return whatsappNumber ? (
                                        <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noopener noreferrer">
                                            <strong>{appointment.client_phone}</strong>
                                        </a>
                                    ) : (
                                        <strong>{appointment.client_phone}</strong>
                                    );
                                })()}
                            </div>
                            <div className="admin-booking-card__music">
                                <span>Gosto musical</span>
                                <strong>{appointment.musical_taste?.trim() || "Não informado"}</strong>
                            </div>
                        </div>

                        <div
                            className="admin-booking-card__footer"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <button
                                type="button"
                                onClick={() => openAppointmentDetails(appointment)}
                            >
                                Editar agendamento
                            </button>

                            <button
                                type="button"
                                onClick={() => goToClientFromAppointment(appointment)}
                            >
                                Ir para cliente
                            </button>

                            {canRestoreCancelledAppointment(appointment) && (
                                <button
                                    type="button"
                                    className="admin-restore-completed-button"
                                    onClick={() => setAppointmentToRestore(appointment)}
                                >
                                    Restaurar como realizado
                                </button>
                            )}

                            {dueTypes.map((type) => {
                                return (
                                    <div key={type}><a
                                        className="is-due"
                                        href={getWhatsAppUrl(appointment, type)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(event) =>
                                            void openWhatsAppNotification(event, appointment, type)
                                        }
                                    >
                                        {getWhatsAppNotificationLabel(type)}
                                    </a></div>
                                );
                            })}
                        </div>
                    </>
                )}

            </article>
        );
    };

    if (isCheckingSession) {
        return <main className="admin-page"><style>{adminStyles + adminEnhancementStyles + adminServiceManagerStyles + adminSevenDaysOnlyStyles + adminAgendaMonthSameSizeStyles + adminMatchedCalendarAndWeekStyles + adminEditDateTimeStyles + adminClientScheduledMetricStyles}</style><style>{`.admin-manual-week-days, .admin-agenda-date-picker__week-days { display:none !important; } .admin-manual-month-calendar { display:block !important; } .admin-manual-week-picker__month button, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display:none !important; }`}</style><style>{prototypeRedesignStyles}</style><div className="admin-login"><div className="admin-loading">Verificando acesso...</div></div></main>;
    }

    if (!isAuthenticated) {
        return (
            <main className="admin-page">
                <style>{adminStyles + adminEnhancementStyles + adminServiceManagerStyles + adminSevenDaysOnlyStyles + adminAgendaMonthSameSizeStyles + adminMatchedCalendarAndWeekStyles + adminEditDateTimeStyles + adminClientScheduledMetricStyles}</style><style>{`.admin-manual-week-days, .admin-agenda-date-picker__week-days { display:none !important; } .admin-manual-month-calendar { display:block !important; } .admin-manual-week-picker__month button, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display:none !important; }`}</style>
                <style>{prototypeRedesignStyles}</style><div className="admin-login">
                    <form className="admin-login__card" onSubmit={handleLogin}>
                        <div className="admin-login__brand"><img className="admin-login__logo" src="/logo-mirian.png" alt="Logo Mirian Silva Nail Design"/><div><strong>Mirian Silva</strong><span>Painel administrativo</span></div></div>
                        <h1>Acesso da Mirian</h1>
                        <p>Entre com o e-mail e a senha cadastrados no Supabase.</p>
                        {loginError && <p className="admin-login__error">{loginError}</p>}
                        <div className="admin-field"><label htmlFor="admin-email">E-mail</label><input id="admin-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required/></div>
                        <div className="admin-field"><label htmlFor="admin-password">Senha</label><input id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required/></div>
                        <button className="admin-primary-button" type="submit" disabled={isLoggingIn}>{isLoggingIn ? "Entrando..." : "Entrar no painel"}</button>
                    </form>
                </div>
            </main>
        );
    }

    return (
        <main className="admin-page">
            <style>{adminStyles + adminEnhancementStyles + adminServiceManagerStyles + adminSevenDaysOnlyStyles + adminAgendaMonthSameSizeStyles + adminMatchedCalendarAndWeekStyles + adminEditDateTimeStyles + adminClientScheduledMetricStyles}</style><style>{`.admin-manual-week-days, .admin-agenda-date-picker__week-days { display:none !important; } .admin-manual-month-calendar { display:block !important; } .admin-manual-week-picker__month button, .admin-manual-week-picker__top > .admin-manual-week-picker__navs { display:none !important; }`}</style>
            <style>{prototypeRedesignStyles}</style>
            <section className="admin-panel">
                <header className="admin-header">
                    <div className="admin-brand"><span className="admin-brand__mark" aria-hidden="true">M</span><span><strong>Mirian Silva</strong><small>NAIL DESIGN</small></span></div>
                    <div className="admin-header__actions">
                        <div className="admin-push-control">
                            <button
                                ref={adminNotificationsTriggerRef}
                                className={`admin-secondary-button admin-push-button${adminPushState === "enabled" ? " is-push-enabled" : ""}`}
                                type="button"
                                onClick={openAdminNotifications}
                                aria-label="Abrir Central de Notificações"
                                title={adminPushState === "enabled" ? "Notificações ADM ativadas — abrir Central de Notificações" : "Abrir Central de Notificações"}
                                aria-busy={adminPushState === "loading" || isUpdatingAdminPush}
                                aria-haspopup="dialog"
                                aria-expanded={showAdminNotifications}
                            >
                                {adminPushState === "loading" ? "…" : adminPushState === "blocked" || adminPushState === "unsupported" || adminPushState === "configuration-error" ? "🔕" : "🔔"}
                            </button>
                        </div>
                        <button className="admin-secondary-button" type="button" onClick={handleLogout}>Sair</button>
                    </div>
                </header>

                <section className={`admin-screen-heading${adminView === "overview" ? " admin-screen-heading--overview" : ""}`} aria-live="polite">
                    <span className="admin-screen-eyebrow">PAINEL ADMINISTRATIVO</span>
                    <h1>{adminScreenTitle}</h1>
                    <p>{adminScreenDescription}</p>
                </section>


                <nav className="admin-desktop-sidebar" aria-label="Navegação administrativa">
                    <span className="redesign-sidebar-eyebrow">NAVEGAÇÃO</span>
                    {([['overview', '⌂', 'Visão geral'], ['month', '▦', 'Agendamentos'], ['new', '＋', 'Novo agendamento'], ['clients', '◉', 'Clientes'], ['finance', '▤', 'Financeiro'], ['settings', '✦', 'Serviços'], ['schedule', '◷', 'Horários'], ['blocks', '⊘', 'Bloqueios'], ['waiting', '◷', 'Lista de espera']] as const).map(([view, icon, label]) => <button type="button" key={view} className={adminView === view ? "is-active" : ""} aria-current={adminView === view ? "page" : undefined} onClick={() => openAdminDashboardView(view)}><span aria-hidden="true">{icon}</span>{label}</button>)}

                    <footer>Mirian Silva Nail Design<br/><small>Experiência feita para cuidar de você.</small></footer>
                </nav>
                {showAdminNotifications && <div className="client-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAdminNotifications(); }}>
                    <section className="client-modal client-notifications-modal admin-notifications-modal" role="dialog" aria-modal="true" aria-labelledby="admin-notifications-title">
                        <button ref={adminNotificationsCloseRef} className="client-modal__close" type="button" aria-label="Fechar Central de Notificações" onClick={closeAdminNotifications}>×</button>
                        <div className="client-notifications-modal__header">
                            <div><span className="client-modal__eyebrow">Central de notificações</span><h2 id="admin-notifications-title">Notificações</h2></div>
                        </div>
                        <div className="client-notification-push-control">
                            <div className="client-notification-push-control__copy">
                                <strong>Ativar notificações</strong>
                                <span>{adminPushState === "enabled" ? "Notificações ativadas" : adminPushState === "loading" ? "Verificando status..." : adminPushState === "blocked" ? "Permissão de notificações bloqueada no navegador" : adminPushState === "unsupported" ? "Este navegador não oferece suporte a Web Push" : adminPushState === "configuration-error" ? "Configuração Web Push indisponível" : adminPushState === "error" ? "Não foi possível confirmar o status" : "Notificações desativadas"}</span>
                            </div>
                            <button type="button" role="switch" aria-checked={adminPushState === "enabled"} aria-label={adminPushState === "enabled" ? "Desativar notificações ADM" : "Ativar notificações ADM"} className={`client-notification-push-toggle${adminPushState === "enabled" ? " is-active" : ""}`} disabled={isUpdatingAdminPush || adminPushState === "loading" || adminPushState === "unsupported" || adminPushState === "configuration-error" || adminPushState === "blocked"} onClick={() => void toggleAdminPush()} />
                        </div>
                        {adminPushMessage && <p className="admin-notifications-message" role="status">{adminPushMessage}</p>}
                        {adminPushState === "error" && <button className="admin-notifications-retry" type="button" disabled={isUpdatingAdminPush} onClick={() => void toggleAdminPush()}>Tentar verificar novamente</button>}
                        <section className="referral-state-card"><span className="client-modal__eyebrow">Indicações</span><h3>Acompanhe as indicações das clientes.</h3>{isLoadingAdminReferrals ? <p>Carregando indicações...</p> : adminReferralsError ? <p role="alert">{adminReferralsError}</p> : adminReferrals.length ? Object.values(adminReferrals.reduce<Record<string, {name: string; items: AdminReferral[]}>>((groups, referral) => { const group = groups[referral.referrer_id] ?? {name: referral.referrer_name, items: []}; group.items.push(referral); groups[referral.referrer_id] = group; return groups; }, {})).map((group) => <div key={group.name} className="referral-state-card__group"><strong>{group.name}</strong>{group.items.map((referral) => <article key={referral.referral_id} className="referral-state-card__item"><span>{referral.referred_name}</span><span className={`referral-state-badge referral-state-badge--${referral.referral_status.toLowerCase()}`}>{referral.referral_status}</span>{referral.referral_status === "REALIZADA" && (referral.reward_id ? <small>Desconto de {referral.discount_percent ?? 30}% {referral.reward_status === "reserved" ? "reservado" : "disponível"}</small> : <small>Atendimento concluído; benefício pendente de regularização.</small>)}</article>)}</div>) : <p>Nenhuma cliente possui indicação ativa no momento.</p>}</section>
                        <div className="client-notifications-list"><p className="client-account__empty">Nenhuma notificação por enquanto.</p></div>
                    </section>
                </div>}

                <div
                    className="admin-bottom-menu"
                    ref={adminMenuContainerRef}
                    onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsAdminMenuOpen(false);
                    }}
                >
                    <button
                        ref={adminMenuTriggerRef}
                        className="admin-bottom-menu__trigger"
                        type="button"
                        aria-expanded={isAdminMenuOpen}
                        aria-controls="admin-navigation-options"
                        onClick={() => setIsAdminMenuOpen((open) => !open)}
                    >Menu</button>
                    {isAdminMenuOpen && <nav id="admin-navigation-options" className="admin-bottom-menu__options" aria-label="Navegação administrativa">
                        <header className="redesign-menu-heading"><div><span>MIRIAN SILVA NAIL DESIGN</span><h2>Menu</h2><small>ADM</small></div><button className="redesign-menu-close" type="button" aria-label="Fechar menu" onClick={() => { setIsAdminMenuOpen(false); adminMenuTriggerRef.current?.focus(); }}>×</button></header>
                        {([
                            ["overview", "Visão geral"],
                            ["month", "Agendamentos"],
                            ["new", "Novo agendamento"],
                            ["clients", "Clientes"],
                            ["finance", "Financeiro"],
                            ["settings", "Serviços"],
                            ["schedule", "Horários"],
                            ["blocks", "Bloqueios"],
                            ["waiting", "Lista de espera"],
                        ] as const).map(([view, label]) => (
                            <button
                                key={view}
                                className={`admin-bottom-menu__option${adminView === view ? " is-active" : ""}`}
                                type="button"
                                aria-current={adminView === view ? "page" : undefined}
                                onClick={() => {
                                    openAdminDashboardView(view);
                                    setIsAdminMenuOpen(false);
                                    adminMenuTriggerRef.current?.focus();
                                }}
                            >{label}</button>
                        ))}

                    </nav>}
                </div>

                <div
                    id="admin-active-content"
                    className="admin-active-content-anchor"
                    aria-hidden="true"
                />

                {(adminView === "agenda" || adminView === "week") && (
                    <section className="admin-top-agenda">
                        <div className="admin-top-agenda__header">
                            <div>
                                <span>{adminView === "agenda" ? "Atendimentos do dia" : "Atendimentos da semana"}</span>
                                <strong>
                                    {adminView === "agenda"
                                        ? formatAdminDate(agendaDate)
                                        : `${formatAdminDate(weekDates[0])} até ${formatAdminDate(weekDates[6])}`}
                                </strong>
                            </div>
                            <div className="admin-section-date-controls admin-section-date-controls--agenda">
                                {adminView === "week" && (
                                    <button
                                        type="button"
                                        disabled={agendaDate <= formatDateForInput(new Date())}
                                        onClick={() => {
                                            const today = formatDateForInput(new Date());
                                            const previousDate = addDaysToInputDate(agendaDate, -7);
                                            const nextDate = previousDate < today ? today : previousDate;
                                            setAgendaDate(nextDate);
                                            setAgendaWeekReferenceDate(nextDate);
                                            setShowAgendaDatePicker(false);
                                            setShowAgendaMonthCalendar(true);
                                        }}
                                    >
                                        ←
                                    </button>
                                )}

                                <div
                                    className={`admin-agenda-date-picker${
                                        adminView === "agenda" ? " is-inline" : ""
                                    }`}
                                >
                                    {adminView === "week" && (
                                        <button
                                            type="button"
                                            className={`admin-agenda-date-picker__trigger${
                                                showAgendaDatePicker ? " is-open" : ""
                                            }`}
                                            onClick={() =>
                                                setShowAgendaDatePicker((current) => {
                                                    const nextValue = !current;

                                                    if (nextValue) {
                                                        setAgendaWeekReferenceDate(agendaDate);
                                                        setShowAgendaMonthCalendar(true);
                                                    }

                                                    return nextValue;
                                                })
                                            }
                                        >
                                            <span className="admin-agenda-date-picker__trigger-text">
                                                <small>Semana selecionada</small>
                                                <strong>
                                                    {`${formatAdminDate(
                                                        weekDates[0],
                                                    )} até ${formatAdminDate(
                                                        weekDates[6],
                                                    )}`}
                                                </strong>
                                            </span>

                                            <span className="admin-agenda-date-picker__chevron">
                                                {showAgendaDatePicker ? "⌃" : "⌄"}
                                            </span>
                                        </button>
                                    )}

                                    {(adminView === "agenda" || showAgendaDatePicker) && (
                                        <div className="admin-agenda-date-picker__panel">
                                            <div className="admin-manual-week-picker">
                                                <div className="admin-manual-week-picker__top">
                                                    <div className="admin-manual-week-picker__month">
                                                        <strong>{agendaPickerMonthLabel}</strong>
                                                        <button
                                                            type="button"
                                                            onClick={openAgendaMonthCalendar}
                                                            aria-label="Abrir calendário do mês"
                                                        >
                                                            📅
                                                        </button>
                                                    </div>

                                                    <div className="admin-manual-week-picker__navs">
                                                        <button
                                                            type="button"
                                                            onClick={() => moveAgendaPickerWeek(-1)}
                                                            aria-label="Semana anterior"
                                                        >
                                                            ‹
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => moveAgendaPickerWeek(1)}
                                                            aria-label="Próxima semana"
                                                        >
                                                            ›
                                                        </button>
                                                    </div>
                                                </div>

                                                {showAgendaMonthCalendar && (
                                                    <div className="admin-manual-month-calendar admin-month-calendar--same-size">
                                                        <div className="admin-manual-month-calendar__header">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setAgendaCalendarMonth(
                                                                        (current) =>
                                                                            new Date(
                                                                                current.getFullYear(),
                                                                                current.getMonth() - 1,
                                                                                1,
                                                                            ),
                                                                    )
                                                                }
                                                            >
                                                                ‹
                                                            </button>
                                                            <strong>
                                                                {agendaCalendarMonth.toLocaleDateString("pt-BR", {
                                                                    month: "long",
                                                                    year: "numeric",
                                                                })}
                                                            </strong>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setAgendaCalendarMonth(
                                                                        (current) =>
                                                                            new Date(
                                                                                current.getFullYear(),
                                                                                current.getMonth() + 1,
                                                                                1,
                                                                            ),
                                                                    )
                                                                }
                                                            >
                                                                ›
                                                            </button>
                                                        </div>

                                                        <div className="admin-manual-month-calendar__weekdays">
                                                            {["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map(
                                                                (day) => <span key={day}>{day}</span>,
                                                            )}
                                                        </div>

                                                        <div className="admin-manual-month-calendar__grid">
                                                            {getAgendaMonthCalendarCells().map((date, index) => {
                                                                if (!date) {
                                                                    return (
                                                                        <span
                                                                            className="is-empty"
                                                                            key={`agenda-empty-${index}`}
                                                                        />
                                                                    );
                                                                }

                                                                const isPast =
                                                                    date < formatDateForInput(new Date());

                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        key={date}
                                                                        className={`${agendaDate === date ? "is-selected" : ""}${isPast ? " is-history" : ""}`}
                                                                        onClick={() => selectAgendaPickerDate(date)}
                                                                    >
                                                                        {new Date(`${date}T12:00:00`).getDate()}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                )}<div className="admin-manual-week-days admin-manual-week-days--seven">
                                                {agendaVisibleWeekDates.map((date) => {
                                                    const parsed = new Date(`${date}T12:00:00`);
                                                    const isPast = date < formatDateForInput(new Date());

                                                    return (
                                                        <button
                                                            key={date}
                                                            type="button"
                                                            className={`admin-manual-week-day${agendaDate === date ? " is-selected" : ""}${isPast ? " is-history" : ""}`}
                                                            onClick={() => selectAgendaPickerDate(date)}
                                                        >
                                                            <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                            <strong>{String(parsed.getDate()).padStart(2, "0")}</strong>
                                                        </button>
                                                    );
                                                })}
                                            </div>


                                            </div>
                                        </div>
                                    )}
                                </div>

                                {adminView === "week" && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const nextDate = addDaysToInputDate(agendaDate, 7);
                                            setAgendaDate(nextDate);
                                            setAgendaWeekReferenceDate(nextDate);
                                            setShowAgendaDatePicker(false);
                                            setShowAgendaMonthCalendar(true);
                                        }}
                                    >
                                        →
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => {
                                        const now = new Date();
                                        const today = formatDateForInput(now);

                                        setAgendaDate(today);
                                        setAgendaWeekReferenceDate(today);
                                        setAgendaCalendarMonth(
                                            new Date(now.getFullYear(), now.getMonth(), 1),
                                        );
                                        setShowAgendaDatePicker(adminView === "agenda");
                                        setShowAgendaMonthCalendar(true);
                                    }}
                                >
                                    Hoje
                                </button>
                            </div>
                        </div>

                        {adminView === "agenda" && (
                            <div className="admin-top-agenda__header">
                                <div style={{width: "100%"}}>
                                    <span>Horários disponíveis</span>
                                    <strong>{formatAdminDate(agendaDate)}</strong>

                                    {agendaAvailableTimes.length ? (
                                        <div className="admin-manual-times">
                                            {agendaAvailableTimes.map((time) => (
                                                <button
                                                    key={time}
                                                    type="button"
                                                    aria-label={`Criar novo agendamento às ${time}`}
                                                    title={`Novo agendamento às ${time}`}
                                                    onClick={() =>
                                                        openNewAppointmentFromAvailableTime(time)
                                                    }
                                                >
                                                    {time}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="admin-empty admin-empty--top">
                                            Nenhum horário disponível nesta data.
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {adminView === "agenda" && (
                            <div className="admin-clients__search admin-appointments__search">
                                <label>
                                    Buscar cliente
                                    <input
                                        value={appointmentSearch}
                                        onChange={(event) =>
                                            setAppointmentSearch(event.target.value)
                                        }
                                        placeholder="Nome ou telefone"
                                    />
                                </label>

                                {appointmentSearch.trim() &&
                                    filteredAppointmentSearchClients
                                        .filter(
                                            (client) =>
                                                !client.appointments.some(
                                                    shouldShowAppointmentInAdminAgenda,
                                                ),
                                        )
                                        .map((client) => {
                                            const today = formatDateForInput(new Date());
                                            const canScheduleOnSelectedDate =
                                                agendaDate >= today &&
                                                agendaAvailableTimes.length > 0;

                                            return (
                                                <div
                                                    className="admin-selected-client admin-appointment-search-client"
                                                    key={`appointment-search-${client.key}`}
                                                >
                                                    <div>
                                                        <span>Cliente cadastrada</span>
                                                        <strong>{client.name}</strong>
                                                        <small>
                                                            {client.phone}
                                                            {client.email
                                                                ? ` • ${client.email}`
                                                                : ""}
                                                            {" • Sem agendamento ativo"}
                                                        </small>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        disabled={!canScheduleOnSelectedDate}
                                                        onClick={() =>
                                                            openNewAppointmentForClient(client)
                                                        }
                                                    >
                                                        {agendaDate < today
                                                            ? "Data passada"
                                                            : agendaAvailableTimes.length
                                                                ? "Agendar"
                                                                : "Sem horário"}
                                                    </button>
                                                </div>
                                            );
                                        })}
                            </div>
                        )}

                        {isLoading ? (
                            <div className="admin-loading">Carregando...</div>
                        ) : adminView === "agenda" ? (
                            <div className="admin-card-list">
                                {appointmentSearch.trim()
                                    ? filteredAgendaAppointments.length
                                        ? filteredAgendaAppointments.map(renderAppointmentCard)
                                        : filteredAppointmentSearchClients.length === 0
                                            ? (
                                                <div className="admin-empty admin-empty--top">
                                                    Nenhuma cliente cadastrada encontrada.
                                                </div>
                                            )
                                            : null
                                    : dailyAgendaEntries.length
                                        ? dailyAgendaEntries.map(renderAdminAgendaEntry)
                                        : (
                                            <div className="admin-empty admin-empty--top">
                                                Nenhum agendamento ou bloqueio nesta data.
                                            </div>
                                        )}
                            </div>
                        ) : (
                            <div className="admin-card-list">
                                {weeklyAgendaEntries.length
                                    ? weeklyAgendaEntries.map(renderAdminAgendaEntry)
                                    : <div className="admin-empty admin-empty--top">Nenhum agendamento ou compromisso bloqueado nesta semana.</div>}
                            </div>
                        )}
                    </section>
                )}

                {panelError && <p className="admin-panel__error">{panelError}</p>}
                {panelSuccess && <p className="admin-panel__success">{panelSuccess}</p>}

                {adminView === "overview" ? (
                    <section className="admin-prototype-overview" aria-label="Visão geral administrativa">
                        <section className="admin-prototype-overview__grid">
                            <article className="admin-prototype-card admin-prototype-calendar">
                                <header><div><span>CALENDÁRIO DO MÊS</span><h2>{monthlyAgendaMonthLabel}</h2></div><div className="admin-prototype-calendar__actions"><button type="button" aria-label="Mês anterior" onClick={() => changeMonthlyAgendaMonth(-1)}>‹</button><button type="button" aria-label="Próximo mês" onClick={() => changeMonthlyAgendaMonth(1)}>›</button><button type="button" className="admin-secondary-button" onClick={() => openAdminDashboardView("month")}>Ver agendamentos</button></div></header>
                                <div className="admin-prototype-calendar__weekdays" aria-hidden="true">{["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((day) => <span key={day}>{day}</span>)}</div>
                                <div className="admin-prototype-calendar__days">
                                    {Array.from({length: (new Date(Number(monthlyAgendaMonth.slice(0, 4)), Number(monthlyAgendaMonth.slice(5, 7)) - 1, 1, 12).getDay() + 6) % 7}, (_, index) => <span aria-hidden="true" key={`empty-${index}`} />)}
                                    {Array.from({length: new Date(Number(monthlyAgendaMonth.slice(0, 4)), Number(monthlyAgendaMonth.slice(5, 7)), 0, 12).getDate()}, (_, index) => {
                                        const day = index + 1;
                                        const date = `${monthlyAgendaMonth}-${String(day).padStart(2, "0")}`;
                                        const count = monthlyAgendaAppointments.filter((item) => item.appointment_date === date).length;
                                        const today = formatDateForInput(adminNow) === date;
                                        const selected = selectedOverviewDate === date;
                                        return <button key={date} type="button" className={`${count ? "has-appointments" : ""}${today ? " is-today" : ""}${selected ? " is-selected" : ""}`} aria-pressed={selected} aria-label={`${day} de ${monthlyAgendaMonthLabel}${count ? `, ${count} agendamentos` : ""}`} onClick={() => setSelectedOverviewDate(date)}><span>{day}</span>{count > 0 && <small>{count}</small>}</button>;
                                    })}
                                </div>
                                <p>Selecione um dia para ver os próximos horários.</p>
                            </article>
                            <article className="admin-prototype-card admin-prototype-upcoming">
                                <header><div><span>AGENDA</span><h2>Próximos horários</h2></div></header>
                                {isLoading ? <p className="admin-prototype-empty">Carregando agendamentos…</p> : selectedOverviewAppointments.map((appointment) => <button type="button" className="admin-prototype-upcoming__item" key={appointment.id} onClick={() => { openAdminDashboardView("agenda"); setAgendaDate(appointment.appointment_date); setPendingAppointmentNavigationId(appointment.id); }}><span>{formatAdminDate(appointment.appointment_date)} · {String(appointment.start_time).slice(0, 5)}</span><strong>{appointment.client_name}</strong><small>{appointment.service_name}</small></button>)}
                                {!isLoading && selectedOverviewAppointments.length === 0 && <p className="admin-prototype-empty">Nenhum próximo horário neste dia.</p>}
                            </article>
                        </section>
                        {adminView === "overview" && <section className="admin-message-center">
                            <div className="admin-message-center__header">
                                <div>
                                    <h2>Mensagens pendentes</h2>
                                    <p>Abra o WhatsApp com a mensagem pronta e toque em enviar.</p>
                                </div>
                                <span className="admin-message-center__count">{pendingWhatsAppNotifications.length}</span>
                            </div>

                            {pendingWhatsAppNotifications.length ? (
                                <div className="admin-message-center__list">
                                    {pendingWhatsAppNotifications.slice(0, 10).map(({appointment, type, key}) => (
                                        <article className="admin-message-item" key={key}>
                                            <div>
                                                <strong>{getWhatsAppNotificationLabel(type)} — {appointment.client_name}</strong>
                                                <span>{formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)} · {appointment.service_name}</span>
                                            </div>
                                            <a
                                                href={getWhatsAppUrl(appointment, type)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                onClick={(event) => void openWhatsAppNotification(event, appointment, type)}
                                            >
                                                Abrir WhatsApp
                                            </a>
                                        </article>
                                    ))}
                                </div>
                            ) : (
                                <p className="admin-message-center__empty">Nenhuma mensagem pendente neste momento.</p>
                            )}
                        </section>}
                    </section>
                ) : adminView === "month" ? (
                    <section className="admin-month-agenda">
                        <div className="admin-month-agenda__header">
                            <div>
                                <span>Agenda mensal</span>
                                <strong>{monthlyAgendaMonthLabel}</strong>
                            </div>

                            <div className="admin-month-agenda__nav">
                                <button
                                    type="button"
                                    aria-label="Mês anterior"
                                    onClick={() =>
                                        setMonthlyAgendaMonth((current) =>
                                            addMonthsToAgendaMonth(current, -1),
                                        )
                                    }
                                >
                                    ←
                                </button>

                                <button
                                    className="admin-month-agenda__today"
                                    type="button"
                                    onClick={() =>
                                        setMonthlyAgendaMonth(
                                            formatDateForInput(new Date()).slice(0, 7),
                                        )
                                    }
                                >
                                    Mês atual
                                </button>

                                <button
                                    type="button"
                                    aria-label="Próximo mês"
                                    onClick={() =>
                                        setMonthlyAgendaMonth((current) =>
                                            addMonthsToAgendaMonth(current, 1),
                                        )
                                    }
                                >
                                    →
                                </button>
                            </div>
                        </div>

                        {isLoading ? (
                            <div className="admin-loading">Carregando...</div>
                        ) : monthlyAgendaDates.length ? (
                            <div className="admin-month-agenda__days">
                                {monthlyAgendaDates.map((date) => (
                                    <section className="admin-month-agenda__day" key={date}>
                                        <div className="admin-month-agenda__day-header">
                                            <strong>{formatAdminDate(date)}</strong>
                                        </div>

                                        <div className="admin-card-list">
                                            {mergeAdminAgendaItems(
                                                monthlyAgendaAppointments.filter((appointment) => appointment.appointment_date === date),
                                                monthlyPersonalBlocksByDate.filter((block) => block.block_date === date),
                                            ).map(renderAdminAgendaEntry)}
                                        </div>
                                    </section>
                                ))}
                            </div>
                        ) : (
                            <div className="admin-empty">
                                Nenhum agendamento ou compromisso bloqueado neste mês.
                            </div>
                        )}
                    </section>
                ) : adminView === "finance" ? (
                    <section className="admin-finance">
                        <div className="admin-finance__header">
                            <div>
                                <span className="admin-finance__eyebrow">Controle financeiro</span>
                                <h2>Financeiro mensal</h2>
                                <p>Valores calculados automaticamente a partir dos agendamentos do mês.</p>
                            </div>

                            <div className="admin-finance-month-picker">
                                <div className="admin-finance-month-picker__quick">
                                    <button
                                        type="button"
                                        aria-label="Mês anterior"
                                        onClick={() =>
                                            setFinanceMonth((current) =>
                                                addMonthsToFinanceMonth(current, -1)
                                            )
                                        }
                                    >
                                        ←
                                    </button>

                                    <button
                                        type="button"
                                        className={`admin-finance-month-picker__selected${
                                            showFinanceMonthPicker ? " is-open" : ""
                                        }`}
                                        onClick={openFinanceMonthPicker}
                                    >
                                        <span className="admin-finance-month-picker__icon">📅</span>

                                        <span className="admin-finance-month-picker__selected-text">
                                            <small>Mês selecionado</small>
                                            <strong>{financeMonthLabel}</strong>
                                        </span>

                                        <span className="admin-finance-month-picker__chevron">
                                            {showFinanceMonthPicker ? "⌃" : "⌄"}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        aria-label="Próximo mês"
                                        onClick={() =>
                                            setFinanceMonth((current) =>
                                                addMonthsToFinanceMonth(current, 1)
                                            )
                                        }
                                    >
                                        →
                                    </button>
                                </div>

                                {showFinanceMonthPicker && (
                                    <div className="admin-finance-month-panel">
                                        <div className="admin-finance-month-panel__header">
                                            <button
                                                type="button"
                                                aria-label="Ano anterior"
                                                onClick={() =>
                                                    setFinancePickerYear((current) => current - 1)
                                                }
                                            >
                                                ‹
                                            </button>

                                            <strong>{financePickerYear}</strong>

                                            <button
                                                type="button"
                                                aria-label="Próximo ano"
                                                onClick={() =>
                                                    setFinancePickerYear((current) => current + 1)
                                                }
                                            >
                                                ›
                                            </button>
                                        </div>

                                        <div className="admin-finance-month-panel__grid">
                                            {financeMonthOptions.map((monthName, index) => {
                                                const monthValue =
                                                    `${financePickerYear}-${String(index + 1).padStart(2, "0")}`;

                                                const selected =
                                                    financeMonth === monthValue;

                                                return (
                                                    <button
                                                        key={monthName}
                                                        type="button"
                                                        className={selected ? "is-selected" : ""}
                                                        onClick={() => selectFinanceMonth(index)}
                                                    >
                                                        <span>{monthName.slice(0, 3)}</span>
                                                        <strong>{monthName}</strong>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        <button
                                            type="button"
                                            className="admin-finance-month-panel__current"
                                            onClick={selectCurrentFinanceMonth}
                                        >
                                            Ir para o mês atual
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="admin-finance__period">
                            <span>Resumo de</span>
                            <strong>{financeMonthLabel}</strong>
                        </div>

                        <section className="admin-finance-overview" aria-label="Resumo financeiro do mês">
                            {(() => {
                                const completedCents = financeServiceSummary.reduce((sum, item) => sum + item.completedCents, 0);
                                const scheduledCents = financeServiceSummary.reduce((sum, item) => sum + item.scheduledCents, 0);
                                const completedCount = financeServiceSummary.reduce((sum, item) => sum + item.completedCount, 0);
                                const scheduledCount = financeServiceSummary.reduce((sum, item) => sum + item.scheduledCount, 0);
                                return <>
                                    <article><span>Receita recebida</span><strong>{formatCurrency(completedCents)}</strong></article>
                                    <article><span>A receber</span><strong>{formatCurrency(scheduledCents)}</strong></article>
                                    <article><span>Atendimentos</span><strong>{completedCount + scheduledCount}</strong></article>
                                    <article><span>Ticket médio realizado</span><strong>{completedCount ? formatCurrency(Math.round(completedCents / completedCount)) : "—"}</strong></article>
                                </>;
                            })()}
                        </section>

                        <section className="admin-finance__services">
                            <div className="admin-finance__services-header">
                                <div>
                                    <h3>Resumo por serviço</h3>
                                    <p>Quantidade e valores de cada serviço no mês selecionado.</p>
                                </div>
                            </div>

                            {financeServiceSummary.length ? (
                                <div className="admin-finance-service-cards">
                                    {financeServiceSummary.map((service) => (
                                        <article
                                            className="admin-finance-service-card"
                                            key={service.serviceName}
                                        >
                                            <div className="admin-finance-service-card__row admin-finance-service-card__row--service">
                                                <span>Serviço</span>
                                                <strong>{service.serviceName}</strong>
                                            </div>

                                            <div className="admin-finance-service-card__row">
                                                <span>Atendimentos realizados</span>
                                                <strong>{service.completedCount}</strong>
                                            </div>

                                            <div className="admin-finance-service-card__row">
                                                <span>Valor realizado</span>
                                                <strong>
                                                    {formatCurrency(service.completedCents)}
                                                </strong>
                                            </div>

                                            <div className="admin-finance-service-card__row">
                                                <span>Atendimentos agendados</span>
                                                <strong>{service.scheduledCount}</strong>
                                            </div>

                                            <div className="admin-finance-service-card__row">
                                                <span>Valor agendado</span>
                                                <strong>
                                                    {formatCurrency(service.scheduledCents)}
                                                </strong>
                                            </div>

                                            <div className="admin-finance-service-card__row admin-finance-service-card__row--total">
                                                <span>Total previsto</span>
                                                <strong>
                                                    {formatCurrency(
                                                        service.completedCents +
                                                        service.scheduledCents,
                                                    )}
                                                </strong>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            ) : (
                                <div className="admin-finance__empty">
                                    <strong>Nenhum valor para este mês.</strong>
                                    <span>Os agendamentos confirmados e concluídos aparecerão aqui automaticamente.</span>
                                </div>
                            )}
                        </section>

                        <p className="admin-finance__note">
                            Ao chegar o horário, o agendamento é considerado realizado automaticamente. Cancelados e não comparecimentos não entram nos valores financeiros.
                        </p>
                    </section>
                ) : adminView === "schedule" ? (
                    <section className="admin-settings admin-service-manager">
                        <div className="admin-settings__intro">
                            <div>
                                <span className="admin-settings__eyebrow">Configurações do site</span>
                                <h2>Configuração de horários</h2>
                                <p>Consulte os horários configurados para uma data. Alterações continuam restritas ao dia escolhido.</p>
                            </div>
                            <button type="button" className="admin-primary-button" aria-expanded={showScheduleEditor} aria-controls="admin-schedule-editor" onClick={() => setShowScheduleEditor((current) => !current)}>{showScheduleEditor ? "Fechar edição" : "Editar horários"}</button>
                        </div>

                        <section className="admin-schedule-summary-card">
                            <div><span>DATA SELECIONADA</span><strong>{new Date(`${scheduleConfigDate}T12:00:00`).toLocaleDateString("pt-BR", {weekday:"long", day:"2-digit", month:"long", year:"numeric"})}</strong></div>
                            <div><span>HORÁRIOS CONFIGURADOS</span>{scheduleConfigTimes.length ? <div className="admin-schedule-summary-times">{scheduleConfigTimes.map((time) => <span key={time}>{time}</span>)}</div> : <strong>Nenhum horário disponível nesta data.</strong>}</div>
                        </section>

                        {showScheduleEditor && <section id="admin-schedule-editor" className="admin-service-form-card admin-schedule-config-card">
                            <div className="admin-service-form-card__heading">
                                <div>
                                    <span>CONFIGURAÇÃO DE HORÁRIOS</span>
                                    <h3>Horários de uma data específica</h3>
                                    <p>
                                        Selecione o dia abaixo. Depois adicione um novo horário ou toque em um horário disponível para alterar ou excluir somente nessa data.
                                    </p>
                                </div>
                            </div>

                            <div className="admin-manual-week-picker admin-schedule-config-panel">
                                <div className="admin-manual-week-picker__top">
                                    <div className="admin-manual-week-picker__month">
                                        <strong>
                                            {new Date(`${scheduleConfigDate}T12:00:00`).toLocaleDateString("pt-BR", {
                                                month: "long",
                                                year: "numeric",
                                            })}
                                        </strong>
                                    </div>

                                    <div className="admin-manual-week-picker__navs">
                                        <button
                                            type="button"
                                            aria-label="Semana anterior"
                                            onClick={() => moveScheduleConfigWeek(-1)}
                                        >
                                            ‹
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Próxima semana"
                                            onClick={() => moveScheduleConfigWeek(1)}
                                        >
                                            ›
                                        </button>
                                    </div>
                                </div>

                                <div className="admin-manual-month-calendar">
                                    <div className="admin-manual-month-calendar__header">
                                        <button type="button" onClick={() => setScheduleConfigCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
                                        <strong>{scheduleConfigCalendarMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                        <button type="button" onClick={() => setScheduleConfigCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
                                    </div>
                                    <div className="admin-manual-month-calendar__weekdays">{["DOM","SEG","TER","QUA","QUI","SEX","SÁB"].map((day) => <span key={day}>{day}</span>)}</div>
                                    <div className="admin-manual-month-calendar__grid">
                                        {getMonthCellsForDate(formatDateForInput(scheduleConfigCalendarMonth)).map((date, index) => date ? (() => { const isPast = date < formatDateForInput(new Date()); return <button key={date} type="button" disabled={isPast} className={`${scheduleConfigDate === date ? "is-selected" : ""}${isPast ? " is-past" : ""}`} onClick={() => selectScheduleConfigDate(date)}>{new Date(`${date}T12:00:00`).getDate()}</button>; })() : <span className="is-empty" key={`schedule-empty-${index}`} />)}
                                    </div>
                                </div>

                                <div className="admin-manual-week-days">
                                    <div className="admin-manual-week-days__row admin-manual-week-days__row--four">
                                        {scheduleConfigVisibleWeekDates.slice(0, 4).map((date) => {
                                            const parsed = new Date(`${date}T12:00:00`);
                                            const isPast = date < formatDateForInput(new Date());

                                            return (
                                                <button
                                                    key={date}
                                                    type="button"
                                                    disabled={isPast}
                                                    className={`admin-manual-week-day${date === scheduleConfigDate ? " is-selected" : ""}${isPast ? " is-past" : ""}`}
                                                    onClick={() => selectScheduleConfigDate(date)}
                                                >
                                                    <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                    <strong>{parsed.toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})}</strong>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="admin-manual-week-days__row admin-manual-week-days__row--three">
                                        {scheduleConfigVisibleWeekDates.slice(4).map((date) => {
                                            const parsed = new Date(`${date}T12:00:00`);
                                            const isPast = date < formatDateForInput(new Date());

                                            return (
                                                <button
                                                    key={date}
                                                    type="button"
                                                    disabled={isPast}
                                                    className={`admin-manual-week-day${date === scheduleConfigDate ? " is-selected" : ""}${isPast ? " is-past" : ""}`}
                                                    onClick={() => selectScheduleConfigDate(date)}
                                                >
                                                    <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                    <strong>{parsed.toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})}</strong>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            <section className="admin-manual-booking__section admin-schedule-config-manual-section">
                                <span className="admin-manual-booking__step">4</span>

                                <div className="admin-manual-booking__content">
                                    <h3>Horário disponível</h3>
                                    <p>
                                        Adicione um novo horário abaixo. Depois ele entra automaticamente na lista de horários disponíveis dessa data.
                                    </p>

                                    <div className="admin-schedule-config-add-inline">
                                        <label>
                                            <span>ADD NOVO HORÁRIO</span>
                                            <FriendlyTimePicker
                                                value={scheduleConfigNewTime}
                                                onChange={setScheduleConfigNewTime}
                                                disabled={isSavingScheduleConfig}
                                            />
                                        </label>

                                        <button
                                            type="button"
                                            disabled={isSavingScheduleConfig || !scheduleConfigNewTime}
                                            onClick={() => void addScheduleConfigTime()}
                                        >
                                            {isSavingScheduleConfig ? "Salvando..." : "Salvar horário"}
                                        </button>
                                    </div>

                                    {scheduleConfigError && (
                                        <p className="admin-settings__message admin-settings__message--error">
                                            {scheduleConfigError}
                                        </p>
                                    )}

                                    {scheduleConfigSuccess && (
                                        <p className="admin-settings__message admin-settings__message--success">
                                            {scheduleConfigSuccess}
                                        </p>
                                    )}

                                    <div className="admin-schedule-config-current-date">
                                        <span>DATA SELECIONADA</span>
                                        <strong>
                                            {new Date(`${scheduleConfigDate}T12:00:00`).toLocaleDateString("pt-BR", {
                                                weekday: "short",
                                                day: "2-digit",
                                                month: "2-digit",
                                                year: "numeric",
                                            })}
                                        </strong>
                                    </div>

                                    {scheduleConfigTimes.length ? (
                                        <div className="admin-manual-times admin-schedule-config-times-grid">
                                            {scheduleConfigTimes.map((time) => (
                                                <button
                                                    key={time}
                                                    type="button"
                                                    className={scheduleConfigEditingTime === time ? "is-selected" : ""}
                                                    onClick={() => beginEditScheduleConfigTime(time)}
                                                >
                                                    {time}
                                                </button>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="admin-manual-times__empty">
                                            Nenhum horário disponível nessa data.
                                        </div>
                                    )}

                                    {scheduleConfigEditingTime && (
                                        <div className="admin-schedule-config-editor">
                                            <div className="admin-schedule-config-editor__header">
                                                <span>HORÁRIO SELECIONADO</span>
                                                <strong>{scheduleConfigEditingTime}</strong>
                                            </div>

                                            <div className="admin-schedule-config-editor__actions">
                                                <label>
                                                    <span>NOVO HORÁRIO</span>
                                                    <FriendlyTimePicker
                                                        value={scheduleConfigEditedTime}
                                                        onChange={setScheduleConfigEditedTime}
                                                        disabled={isSavingScheduleConfig}
                                                    />
                                                </label>

                                                <button
                                                    type="button"
                                                    disabled={isSavingScheduleConfig}
                                                    onClick={() => void saveEditedScheduleConfigTime()}
                                                >
                                                    Salvar alteração
                                                </button>

                                                <button
                                                    type="button"
                                                    className="is-danger"
                                                    disabled={isSavingScheduleConfig}
                                                    onClick={() => void removeScheduleConfigTime(scheduleConfigEditingTime)}
                                                >
                                                    Excluir horário
                                                </button>

                                                <button
                                                    type="button"
                                                    className="is-secondary"
                                                    disabled={isSavingScheduleConfig}
                                                    onClick={() => {
                                                        setScheduleConfigEditingTime(null);
                                                        setScheduleConfigEditedTime("");
                                                        setScheduleConfigError("");
                                                    }}
                                                >
                                                    Cancelar
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </section>
                        </section>}
                    </section>
                ) : adminView === "settings" ? (
                    <section className="admin-settings admin-service-manager">
                        <div className="admin-settings__intro">
                            <div>
                                <span className="admin-settings__eyebrow">Configurações do site</span>
                                <h2>Configuração de serviços</h2>
                                <p>Cadastre, edite ou exclua os serviços. A lista é organizada do maior para o menor valor.</p>
                            </div>
                            <button type="button" className="admin-primary-button" onClick={() => { resetServiceForm(); setShowServiceForm(true); window.setTimeout(() => document.getElementById("admin-service-form")?.scrollIntoView({behavior: "smooth", block: "start"}), 50); }}>Novo serviço</button>
                        </div>

                        {settingsError && (
                            <p className="admin-settings__message admin-settings__message--error">
                                {settingsError}
                            </p>
                        )}

                        {settingsSuccess && (
                            <p className="admin-settings__message admin-settings__message--success">
                                {settingsSuccess}
                            </p>
                        )}


                        {(showServiceForm || editingServiceId !== null) && <section
                            id="admin-service-form"
                            className="admin-service-form-card"
                        >
                            <div className="admin-service-form-card__heading">
                                <div>
                                    <span>
                                        {editingServiceId !== null
                                            ? "EDITAR SERVIÇO"
                                            : "NOVO SERVIÇO"}
                                    </span>
                                    <h3>
                                        {editingServiceId !== null
                                            ? "Atualize as informações"
                                            : "Adicionar serviço"}
                                    </h3>
                                </div>

                                {editingServiceId !== null && (
                                    <button
                                        type="button"
                                        className="admin-service-form-card__cancel"
                                        onClick={resetServiceForm}
                                    >
                                        Cancelar edição
                                    </button>
                                )}
                            </div>

                            <div className="admin-service-form-fields">
                                <label>
                                    <span>NOME DO SERVIÇO</span>
                                    <input
                                        type="text"
                                        value={serviceFormName}
                                        onChange={(event) =>
                                            setServiceFormName(event.target.value)
                                        }
                                        placeholder="Ex.: Esmaltação em Gel"
                                    />
                                </label>

                                <label>
                                    <span>VALOR DO SERVIÇO</span>
                                    <div className="admin-service-price-field">
                                        <span>R$</span>
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={serviceFormPrice}
                                            onChange={(event) =>
                                                setServiceFormPrice(
                                                    event.target.value.replace(
                                                        /[^0-9,.]/g,
                                                        "",
                                                    ),
                                                )
                                            }
                                            placeholder="0,00"
                                        />
                                    </div>
                                </label>

                                <label>
                                    <span>DURAÇÃO DO SERVIÇO</span>
                                    <div className="admin-service-duration-field">
                                        <input
                                            type="number"
                                            min="1"
                                            step="1"
                                            value={serviceFormDuration}
                                            onChange={(event) =>
                                                setServiceFormDuration(event.target.value)
                                            }
                                            placeholder="90"
                                        />
                                        <span>minutos</span>
                                    </div>
                                </label>
                            </div>

                            <button
                                type="button"
                                className="admin-service-form-card__save"
                                disabled={savingServiceId !== null}
                                onClick={() => void saveServiceFromForm()}
                            >
                                {savingServiceId !== null
                                    ? "Salvando..."
                                    : editingServiceId !== null
                                        ? "Salvar alterações"
                                        : "Salvar serviço"}
                            </button>
                        </section>}

                        <section className="admin-service-list-section">
                            <div className="admin-service-list-section__heading">
                                <div>
                                    <span>SERVIÇOS CADASTRADOS</span>
                                    <h3>Serviços disponíveis</h3>
                                </div>
                                <strong>{adminServices.length}</strong>
                            </div>

                            <div className="admin-service-cards">
                                {adminServices.map((service) => {
                                    const isExpanded =
                                        expandedServiceId === service.id;

                                    return (
                                        <article
                                            className={`admin-service-summary-card${
                                                isExpanded ? " is-expanded" : ""
                                            }`}
                                            key={service.id}
                                            role="button"
                                            tabIndex={0}
                                            onClick={() =>
                                                setExpandedServiceId((current) =>
                                                    current === service.id
                                                        ? null
                                                        : service.id,
                                                )
                                            }
                                            onKeyDown={(event) => {
                                                if (
                                                    event.key === "Enter" ||
                                                    event.key === " "
                                                ) {
                                                    event.preventDefault();
                                                    setExpandedServiceId((current) =>
                                                        current === service.id
                                                            ? null
                                                            : service.id,
                                                    );
                                                }
                                            }}
                                        >
                                            <div className="admin-service-summary-card__main">
                                                <div className="admin-service-summary-card__icon">
                                                    ✦
                                                </div>

                                                <div className="admin-service-summary-card__content">
                                                    <strong>{service.name}</strong>

                                                    <div className="admin-service-summary-card__details">
                                                        <span>
                                                            <small>Valor</small>
                                                            <b>
                                                                {formatCurrency(
                                                                    service.price_cents,
                                                                )}
                                                            </b>
                                                        </span>

                                                        <span>
                                                            <small>Duração</small>
                                                            <b>
                                                                {formatDuration(
                                                                    service.duration_minutes,
                                                                )}
                                                            </b>
                                                        </span>
                                                    </div>
                                                </div>

                                                <span className="admin-service-summary-card__chevron">
                                                    {isExpanded ? "⌃" : "⌄"}
                                                </span>
                                            </div>

                                            {isExpanded && (
                                                <div
                                                    className="admin-service-summary-card__actions"
                                                    onClick={(event) =>
                                                        event.stopPropagation()
                                                    }
                                                >
                                                    <button
                                                        type="button"
                                                        className="edit"
                                                        onClick={() =>
                                                            openServiceEditor(service)
                                                        }
                                                    >
                                                        Editar serviço
                                                    </button>

                                                    <button
                                                        type="button"
                                                        className="delete"
                                                        disabled={
                                                            deletingServiceId === service.id
                                                        }
                                                        onClick={() =>
                                                            void deleteAdminService(service)
                                                        }
                                                    >
                                                        {deletingServiceId === service.id
                                                            ? "Excluindo..."
                                                            : "Excluir serviço"}
                                                    </button>
                                                </div>
                                            )}
                                        </article>
                                    );
                                })}
                            </div>
                        </section>
                    </section>
                ) : adminView === "clients" ? (
                    <section className="admin-clients">
                        <div className="admin-clients__header"><div><span className="admin-clients__eyebrow">Clientes</span><h2>Cadastros das clientes</h2><p>Consulte histórico, edite ou exclua um cadastro.</p></div><div className="admin-clients__count"><strong>{clientCategoryCount}</strong><span>{clientAppointmentFilter === "with" ? "clientes com agendamento" : clientAppointmentFilter === "without" ? "clientes sem agendamento" : "clientes cadastradas"}</span></div></div>
                        <div className="admin-client-filters" aria-label="Filtrar clientes por agendamento">
                            {([ ["with", "Clientes com agendamento"], ["without", "Clientes sem agendamento"] ] as const).map(([value, label]) =>
                                <button key={value} type="button" className={`admin-dashboard-card${clientAppointmentFilter === value ? " is-active" : ""}`} aria-pressed={clientAppointmentFilter === value} onClick={() => setClientAppointmentFilter((current) => current === value ? "all" : value)}>{label}</button>,
                            )}
                        </div>
                        {swapFirstAppointment && swapFirstClient && (
                            <div className="admin-panel-success admin-swap-active-card" role="status">
                                Trocando: {swapFirstClient.name} — {formatAdminDate(swapFirstAppointment.appointment_date)} às {String(swapFirstAppointment.start_time).slice(0, 5)}
                                <button type="button" className="is-secondary" onClick={closeAppointmentSwap}>Cancelar troca</button>
                            </div>
                        )}
                        <div className="admin-clients__search"><label>Buscar cliente<input value={clientSearch} onChange={(event) => setClientSearch(event.target.value)} placeholder="Nome ou telefone"/></label></div>
                        <div className="admin-clients__grid">
                            {filteredClients.map((client) => {
                                const realized = client.appointments.filter(
                                    (item) =>
                                        item.status !== "cancelled" &&
                                        item.status !== "no-show" &&
                                        (
                                            item.status === "completed" ||
                                            getAppointmentEndDateTime(item).getTime() <=
                                            adminNow.getTime()
                                        ),
                                ).length;

                                const scheduled = client.appointments.filter(
                                    (item) =>
                                        item.status !== "cancelled" &&
                                        item.status !== "no-show" &&
                                        item.status !== "completed" &&
                                        getAppointmentEndDateTime(item).getTime() >
                                        adminNow.getTime(),
                                ).length;

                                const cancelled = client.appointments.filter(
                                    (item) => item.status === "cancelled",
                                ).length;

                                const isExpandedClient =
                                    expandedClientCardKey === client.key;
                                const isWithoutAppointmentFilter =
                                    clientAppointmentFilter === "without";
                                const isInactiveClient =
                                    isWithoutAppointmentFilter && isClientInactive(client, adminNow);
                                const compactAppointment =
                                    isWithoutAppointmentFilter
                                        ? null
                                        : client.nextAppointment ?? client.lastAppointment;

                                return (
                                    <article
                                        className={`admin-client-card admin-client-card--collapsible${isExpandedClient ? " is-expanded" : ""}`}
                                        key={client.key}
                                        id={`admin-client-card-${encodeURIComponent(client.key)}`}
                                        role="button"
                                        tabIndex={0}
                                        aria-expanded={isExpandedClient}
                                        onClick={() =>
                                            setExpandedClientCardKey((current) =>
                                                current === client.key ? null : client.key,
                                            )
                                        }
                                        onKeyDown={(event) => {
                                            if (event.key === "Enter" || event.key === " ") {
                                                event.preventDefault();
                                                setExpandedClientCardKey((current) =>
                                                    current === client.key ? null : client.key,
                                                );
                                            }
                                        }}
                                    >
                                        {!isExpandedClient ? (
                                            <div className="admin-client-card__compact-summary">
                                                <div className="admin-client-card__compact-main">
                                                    {compactAppointment && (
                                                        <span className="admin-client-card__compact-time">
                                                            {String(compactAppointment.start_time).slice(0, 5)}
                                                        </span>
                                                    )}
                                                    <h3>{client.name}</h3>
                                                </div>

                                                {compactAppointment ? (
                                                    <>
                                                        <span
                                                            className={getAdminAppointmentStatusClassName(
                                                                compactAppointment,
                                                            )}
                                                        >
                                                            {getAdminAppointmentDisplayStatusLabel(
                                                                compactAppointment,
                                                            )}
                                                        </span>

                                                        <div className="admin-client-card__compact-date">
                                                            <span>Data</span>
                                                            <strong>
                                                                {formatAdminDate(
                                                                    compactAppointment.appointment_date,
                                                                )}
                                                            </strong>
                                                        </div>
                                                    </>
                                                ) : (
                                                    <>
                                                        <div className="admin-client-card__compact-date">
                                                            <span>Agenda</span>
                                                            <strong>Sem agendamento registrado</strong>
                                                        </div>
                                                        {isInactiveClient && (
                                                            <span className="admin-client-card__inactive-status">
                                                                Cliente inativa
                                                            </span>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        ) : (
                                            <>
                                                <div className="admin-client-card__top">
                                                    {(() => {const profile = adminClientProfiles.find((item) => normalizeClientPhone(item.phone ?? "") === normalizeClientPhone(client.phone)); return profile ? <ProfilePhoto profileId={profile.id} name={client.name} path={profile.profile_photo_path} editable onSaved={(path) => setAdminClientProfiles((current) => current.map((item) => item.id === profile.id ? {...item, profile_photo_path: path} : item))} size={46} /> : <ProfilePhoto profileId="unavailable" name={client.name} size={46} />;})()}

                                                    <div>
                                                        <h3>{client.name}</h3>
                                                        <a
                                                            href={`https://wa.me/${normalizePhoneForWhatsApp(client.phone)}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(event) => event.stopPropagation()}
                                                        >
                                                            {client.phone}
                                                        </a>
                                                        <span>
                                                            {client.email || "E-mail não informado"}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="admin-client-card__metrics">
                                                    <div>
                                                        <span>Atendimentos realizados</span>
                                                        <strong>{realized}</strong>
                                                    </div>
                                                    <div>
                                                        <span>Atendimentos agendados</span>
                                                        <strong>{scheduled}</strong>
                                                    </div>
                                                    <div>
                                                        <span>Atendimentos cancelados</span>
                                                        <strong>{cancelled}</strong>
                                                    </div>
                                                </div>

                                                {client.nextAppointment && (
                                                    <div
                                                        className="admin-client-card__next"
                                                        role="button"
                                                        tabIndex={0}
                                                        aria-label={`Abrir agendamento de ${client.name} em ${formatAdminDate(client.nextAppointment.appointment_date)} às ${String(client.nextAppointment.start_time).slice(0, 5)}`}
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            setAppointmentSearch("");
                                                            setAgendaDate(client.nextAppointment!.appointment_date);
                                                            setPendingAppointmentNavigationId(client.nextAppointment!.id);
                                                            setAdminView("agenda");
                                                        }}
                                                        onKeyDown={(event) => {
                                                            if (event.key !== "Enter" && event.key !== " ") return;
                                                            event.preventDefault();
                                                            event.stopPropagation();
                                                            setAppointmentSearch("");
                                                            setAgendaDate(client.nextAppointment!.appointment_date);
                                                            setPendingAppointmentNavigationId(client.nextAppointment!.id);
                                                            setAdminView("agenda");
                                                        }}
                                                    >
                                                        <span>Próximo</span>
                                                        <strong>
                                                            {formatAdminDate(
                                                                client.nextAppointment.appointment_date,
                                                            )}{" "}
                                                            às{" "}
                                                            {String(
                                                                client.nextAppointment.start_time,
                                                            ).slice(0, 5)}
                                                        </strong>
                                                    </div>
                                                )}

                                                <div
                                                    className="admin-client-card__actions"
                                                    onClick={(event) => event.stopPropagation()}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => openClientHistory(client)}
                                                    >
                                                        Ver histórico
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="is-nail-record"
                                                        onClick={() =>
                                                            openNailRecordForClient(client)
                                                        }
                                                    >
                                                        📷 Registrar estado da unha
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="is-secondary"
                                                        onClick={() => openClientEditor(client)}
                                                    >
                                                        Editar cadastro
                                                    </button>
                                                    <button type="button" onClick={() => openPasswordReset(client)}>Redefinir senha</button>
                                                    <button
                                                        type="button"
                                                        className="is-secondary"
                                                        disabled={swapFirstClient?.key === client.key}
                                                        onClick={() => swapFirstAppointment ? openSwapClientAppointments(client) : beginAppointmentSwap(client)}
                                                    >
                                                        {swapFirstAppointment ? (swapFirstClient?.key === client.key ? "Selecionada" : "Trocar") : "Trocar com"}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="is-danger"
                                                        disabled={
                                                            deletingClientKey === client.key
                                                        }
                                                        onClick={() => void deleteClient(client)}
                                                    >
                                                        {deletingClientKey === client.key
                                                            ? "Excluindo..."
                                                            : "Remover da lista"}
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </article>
                                );
                            })}
                        </div>
                    </section>
                ) : adminView === "new" || adminView === "waiting" ? (
                    <section className="admin-content-section">
                        <section className={`admin-new-appointment${adminView === "new" ? " admin-new-appointment--new" : ""}`}>
                            <div className="admin-new-appointment__header">
                                <div>
                                    <h2>{adminView === "waiting" ? "Lista de espera" : "Novo agendamento"}</h2>
                                    <p>{adminView === "waiting" ? "Clientes aguardando uma vaga, da mais antiga à mais recente." : "Busque a cliente cadastrada e escolha serviço, dia e horário pela agenda exclusiva do painel ADM."}</p>
                                </div>
                                <button
                                    className="admin-new-appointment__toggle"
                                    type="button"
                                    hidden={adminView === "waiting"}
                                    disabled={isSavingManualAppointment}
                                    onClick={() => {
                                        setShowManualForm((current) => !current);
                                        setManualError("");
                                        setManualSuccess("");
                                    }}
                                >
                                    {showManualForm ? "Fechar" : "+ Adicionar"}
                                </button>
                            </div>

                            {adminView === "waiting" && <>
                                <SharedWaitlist profiles={adminClientProfiles} services={adminServices} onBook={(profile, serviceName, date) => {
                                    setSelectedManualClient({key: `profile:${profile.id}`, profileId: profile.id, name: profile.full_name, phone: profile.phone, email: profile.email ?? "", userId: profile.user_id});
                                    setManualClientSearch(profile.full_name);
                                    setManualServiceName(serviceName);
                                    setManualDate(date);
                                    setManualWeekReferenceDate(date);
                                    setManualTime("");
                                    setShowManualForm(true);
                                    setManualError("");
                                    window.setTimeout(() => document.getElementById("admin-shared-booking")?.scrollIntoView({behavior: "smooth", block: "start"}), 40);
                                }}/>
                            </>}

                            {showManualForm && (adminView === "new" || (adminView === "waiting" && selectedManualClient)) && (
                                <form id="admin-shared-booking" className="admin-manual-booking" onSubmit={createManualAppointment}>
                                    <section className="admin-manual-booking__section">
                                        <span className="admin-manual-booking__step">1</span>
                                        <div className="admin-manual-booking__content">
                                            <h3>Buscar cliente</h3>
                                            <p>Digite o nome ou telefone e selecione uma cliente cadastrada.</p>

                                            <div className="admin-client-picker">
                                                <input
                                                    value={manualClientSearch}
                                                    onChange={(event) => {
                                                        setManualClientSearch(event.target.value);
                                                        setSelectedManualClient(null);
                                                        setManualError("");
                                                    }}
                                                    placeholder="Buscar por nome ou telefone"
                                                    autoComplete="off"
                                                />

                                                {manualClientSearch.trim() && !selectedManualClient && (
                                                    <div className="admin-client-picker__results">
                                                        {filteredManualBookingClients.length ? (
                                                            filteredManualBookingClients.map((client) => (
                                                                <button
                                                                    type="button"
                                                                    key={client.key}
                                                                    onClick={() => {
                                                                        setSelectedManualClient(client);
                                                                        setManualClientSearch(client.name);
                                                                        setManualError("");
                                                                    }}
                                                                >
                                                                    <span className="admin-client-picker__avatar">
                                                                        {client.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                                                                    </span>
                                                                    <span>
                                                                        <strong>{client.name}</strong>
                                                                        <small>{client.phone}{client.email ? ` • ${client.email}` : ""}</small>
                                                                    </span>
                                                                </button>
                                                            ))
                                                        ) : (
                                                            <div className="admin-client-picker__empty">Nenhuma cliente encontrada.</div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {selectedManualClient && (
                                                <SelectedClientCard name={selectedManualClient.name} phone={selectedManualClient.phone} email={selectedManualClient.email}
                                                                    onChange={() => {
                                                    setSelectedManualClient(null);
                                                    setManualClientSearch("");
                                                }}/>
                                            )}
                                        </div>
                                    </section>

                                    <section className="admin-manual-booking__section">
                                        <span className="admin-manual-booking__step">2</span>
                                        <div className="admin-manual-booking__content">
                                            <h3>Serviço</h3>
                                            <ServicePicker
                                                label="Serviço"
                                                services={adminServices.map((service) => ({id: Number(service.id), name: service.name}))}
                                                value={String(adminServices.find((service) => service.name === manualServiceName)?.id ?? "")}
                                                onChange={(serviceId) => {
                                                    const nextService = adminServices.find((service) => String(service.id) === serviceId);
                                                    const nextServiceName = nextService?.name ?? "";

                                                    setManualServiceName(
                                                        nextServiceName,
                                                    );
                                                    setManualError("");

                                                    if (
                                                        manualTime &&
                                                        nextService &&
                                                        manualAppointmentConflicts(
                                                            manualDate,
                                                            manualTime,
                                                            nextService.duration_minutes,
                                                        )
                                                    ) {
                                                        setManualTime("");
                                                        setManualError(
                                                            "Esse horário não comporta a duração do serviço escolhido. Selecione outro horário.",
                                                        );
                                                    }
                                                }}
                                            />
                                        </div>
                                    </section>

                                    <section className="admin-manual-booking__section">
                                        <span className="admin-manual-booking__step">3</span>
                                        <div className="admin-manual-booking__content">
                                            <h3>Dia</h3>

                                            <div className="admin-manual-week-picker">
                                                <div className="admin-manual-week-picker__top">
                                                    <div className="admin-manual-week-picker__month">
                                                        <strong>
                                                            {new Date(`${manualWeekReferenceDate}T12:00:00`).toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}
                                                        </strong>
                                                        <button type="button" onClick={openManualMonthCalendar}>📅</button>
                                                    </div>

                                                    <div className="admin-manual-week-picker__navs">
                                                        <button type="button" onClick={() => moveManualBookingWeek(-1)}>‹</button>
                                                        <button type="button" onClick={() => moveManualBookingWeek(1)}>›</button>
                                                    </div>
                                                </div>

                                                {showManualMonthCalendar && (
                                                    <div className="admin-manual-month-calendar admin-month-calendar--same-size">
                                                        <div className="admin-manual-month-calendar__header">
                                                            <button type="button" onClick={() => setManualCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
                                                            <strong>{manualCalendarMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                                            <button type="button" onClick={() => setManualCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
                                                        </div>

                                                        <div className="admin-manual-month-calendar__weekdays">
                                                            {['DOM','SEG','TER','QUA','QUI','SEX','SÁB'].map((day) => <span key={day}>{day}</span>)}
                                                        </div>

                                                        <div className="admin-manual-month-calendar__grid">
                                                            {getManualMonthCalendarCells().map((date, index) => {
                                                                if (!date) return <span className="is-empty" key={`empty-${index}`}/>;
                                                                const isPast = date < formatDateForInput(new Date());
                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        key={date}
                                                                        disabled={isPast}
                                                                        className={`${manualDate === date ? "is-selected" : ""}${isPast ? " is-past" : ""}`}
                                                                        onClick={() => selectManualBookingDate(date)}
                                                                    >
                                                                        {new Date(`${date}T12:00:00`).getDate()}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                )}<div className="admin-manual-week-days admin-manual-week-days--seven">
                                                {manualVisibleWeekDates.map((date) => {
                                                    const parsed = new Date(`${date}T12:00:00`);
                                                    const isPast = date < formatDateForInput(new Date());

                                                    return (
                                                        <button
                                                            key={date}
                                                            type="button"
                                                            disabled={isPast}
                                                            className={`admin-manual-week-day${manualDate === date ? " is-selected" : ""}${isPast ? " is-past" : ""}`}
                                                            onClick={() => selectManualBookingDate(date)}
                                                        >
                                                            <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                            <strong>{String(parsed.getDate()).padStart(2, "0")}</strong>
                                                        </button>
                                                    );
                                                })}
                                            </div>


                                            </div>
                                        </div>
                                    </section>

                                    <section className="admin-manual-booking__section">
                                        <span className="admin-manual-booking__step">4</span>
                                        <div className="admin-manual-booking__content">
                                            <h3>Horário disponível</h3>
                                            <p>{manualSelectedService ? `Duração do serviço: ${manualSelectedService.duration_minutes} min.` : ""}</p>

                                            <div className="admin-manual-times">
                                                {manualDisplayedTimes.map((time) => (
                                                    <button
                                                        key={time}
                                                        type="button"
                                                        className={manualTime === time ? "is-selected" : ""}
                                                        onClick={() => {
                                                            setManualTime(time);
                                                            setManualError("");
                                                        }}
                                                    >
                                                        {time}
                                                    </button>
                                                ))}
                                            </div>

                                            {!manualDisplayedTimes.length && (
                                                <div className="admin-manual-times__empty">Nenhum horário disponível para este serviço neste dia.</div>
                                            )}
                                        </div>
                                    </section>

                                    <div className="admin-manual-booking__summary">
                                        <div><span>Cliente</span><strong>{selectedManualClient?.name || "Selecione a cliente"}</strong></div>
                                        <div><span>Serviço</span><strong>{manualServiceName || "Selecione o serviço"}</strong></div>
                                        <div><span>Data</span><strong>{manualDate ? formatAdminDate(manualDate) : "Selecione o dia"}</strong></div>
                                        <div><span>Horário</span><strong>{manualTime || "Selecione o horário"}</strong></div>
                                    </div>

                                    <div className="admin-manual-booking__actions">
                                        <button
                                            className="admin-manual-form__save"
                                            type="submit"
                                            disabled={isSavingManualAppointment || !selectedManualClient || !manualTime}
                                        >
                                            {isSavingManualAppointment ? "Criando..." : "Salvar agendamento"}
                                        </button>
                                        <button
                                            className="admin-manual-form__cancel"
                                            type="button"
                                            disabled={isSavingManualAppointment}
                                            onClick={() => {
                                                setShowManualForm(false);
                                            }}
                                        >
                                            Cancelar
                                        </button>
                                    </div>

                                    {manualError && <p className="admin-manual-form__error">{manualError}</p>}
                                    {manualSuccess && <p className="admin-manual-form__success">{manualSuccess}</p>}
                                </form>
                            )}
                        </section>


                    </section>
                ) : adminView === "blocks" ? (
                    <section className="admin-content-section">
                        <section className="admin-blocks-overview">
                            <div className="admin-settings__intro">
                                <div><span className="admin-settings__eyebrow">Agenda</span><h2>Bloqueios personalizados</h2><p>Consulte e gerencie os bloqueios cadastrados.</p></div>
                                <button type="button" className="admin-primary-button" aria-expanded={showBlockEditor} onClick={() => setShowBlockEditor((current) => !current)}>{showBlockEditor ? "Fechar editor" : "Novo bloqueio"}</button>
                            </div>
                            <div className="admin-block-list">
                                {adminBlocks.length ? [...adminBlocks].sort((a,b) => `${a.block_date}${a.start_time}`.localeCompare(`${b.block_date}${b.start_time}`)).map((block) => <article className="admin-block-item" key={block.id}><div><strong>{formatAdminDate(block.block_date)} · {String(block.start_time).slice(0,5)}–{String(block.end_time).slice(0,5)}</strong><span>{block.reason || "Horário bloqueado"}{block.is_personal_commitment ? " • Compromisso pessoal" : ""}</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{block.is_personal_commitment && <button type="button" onClick={() => openPersonalBlockEditor(block)}>Editar</button>}<button type="button" onClick={() => void confirmAndDeleteScheduleBlock(block)}>Remover</button></div></article>) : <div className="admin-empty">Nenhum bloqueio cadastrado.</div>}
                            </div>
                        </section>
                        <section className="admin-block-manager admin-block-manager--bottom" hidden={!showBlockEditor}>
                            <div className="admin-block-manager__header">
                                <div>
                                    <h2>Bloquear horários</h2>
                                    <p>Escolha um dia da semana e marque vários horários livres de uma só vez.</p>
                                </div>
                            </div>

                            <div className="admin-manual-week-picker">
                                <div className="admin-manual-week-picker__top">
                                    <div className="admin-manual-week-picker__month">
                                        <strong style={{textTransform: "capitalize"}}>{blockWeekMonthLabel}</strong>
                                    </div>

                                    <div className="admin-manual-week-picker__navs">
                                        <button
                                            type="button"
                                            aria-label="Semana anterior"
                                            onClick={() => moveBlockWeek(-1)}
                                        >
                                            ‹
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Próxima semana"
                                            onClick={() => moveBlockWeek(1)}
                                        >
                                            ›
                                        </button>
                                    </div>
                                </div>

                                <div className="admin-manual-month-calendar">
                                    <div className="admin-manual-month-calendar__header">
                                        <button type="button" onClick={() => setBlockCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1))}>‹</button>
                                        <strong>{blockCalendarMonth.toLocaleDateString("pt-BR", {month: "long", year: "numeric"})}</strong>
                                        <button type="button" onClick={() => setBlockCalendarMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1))}>›</button>
                                    </div>
                                    <div className="admin-manual-month-calendar__weekdays">{["DOM","SEG","TER","QUA","QUI","SEX","SÁB"].map((day) => <span key={day}>{day}</span>)}</div>
                                    <div className="admin-manual-month-calendar__grid">
                                        {getMonthCellsForDate(formatDateForInput(blockCalendarMonth)).map((date, index) => date ? (() => { const isPast = date < formatEstablishmentDate(new Date()); return <button key={date} type="button" disabled={isPast} className={`${blockDate === date ? "is-selected" : ""}${isPast ? " is-past" : ""}`} onClick={() => selectBlockDate(date)}>{new Date(`${date}T12:00:00`).getDate()}</button>; })() : <span className="is-empty" key={`block-empty-${index}`} />)}
                                    </div>
                                </div>

                                <div className="admin-manual-week-days">
                                    <div className="admin-manual-week-days__row admin-manual-week-days__row--four">
                                        {blockVisibleWeekDates.slice(0, 4).map((date) => {
                                            const parsed = new Date(`${date}T12:00:00`);
                                            const isPast = date < formatEstablishmentDate(new Date());

                                            return (
                                                <button
                                                    key={date}
                                                    type="button"
                                                    disabled={isPast}
                                                    className={`admin-manual-week-day${date === blockDate ? " is-selected" : ""}${isPast ? " is-past" : ""}`}
                                                    onClick={() => selectBlockDate(date)}
                                                >
                                                    <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                    <strong>{parsed.toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})}</strong>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="admin-manual-week-days__row admin-manual-week-days__row--three">
                                        {blockVisibleWeekDates.slice(4).map((date) => {
                                            const parsed = new Date(`${date}T12:00:00`);
                                            const isPast = date < formatEstablishmentDate(new Date());

                                            return (
                                                <button
                                                    key={date}
                                                    type="button"
                                                    disabled={isPast}
                                                    className={`admin-manual-week-day${date === blockDate ? " is-selected" : ""}${isPast ? " is-past" : ""}`}
                                                    onClick={() => selectBlockDate(date)}
                                                >
                                                    <span>{parsed.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</span>
                                                    <strong>{parsed.toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})}</strong>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            <form
                                id="admin-personal-block-form"
                                className="admin-block-personal-form"
                                onSubmit={(event) => void savePersonalScheduleBlock(event)}
                            >
                                <h3>Bloqueio personalizado</h3>
                                <p className="admin-block-personal-form__date">{formatAdminDate(blockDate)}</p>
                                <div className="admin-block-personal-form__times">
                                    <PersonalBlockTimePicker label="Início" value={personalBlockStart} onChange={setPersonalBlockStart} disabled={isSavingPersonalBlock} />
                                    <PersonalBlockTimePicker label="Fim" value={personalBlockEnd} onChange={setPersonalBlockEnd} disabled={isSavingPersonalBlock} />
                                </div>
                                <label className="admin-block-personal-form__reason">
                                    <span>Justificativa</span>
                                    <textarea required minLength={1} maxLength={500} value={personalBlockReason} onChange={(event) => setPersonalBlockReason(event.target.value)} rows={3} disabled={isSavingPersonalBlock} />
                                </label>
                                <div className="admin-block-personal-form__actions">
                                    <button className="admin-block-personal-form__submit" type="submit" disabled={isSavingPersonalBlock}>{isSavingPersonalBlock ? "Salvando..." : editingPersonalBlockId ? "Salvar alterações" : "Confirmar bloqueio"}</button>
                                    {editingPersonalBlockId && <button className="admin-block-personal-form__cancel" type="button" disabled={isSavingPersonalBlock} onClick={cancelPersonalBlockEdit}>Cancelar edição</button>}
                                </div>
                            </form>

                            <div className="admin-block-date-row">
                                <div>
                                    <strong>
                                        Horários livres em {new Date(`${blockDate}T12:00:00`).toLocaleDateString("pt-BR")}
                                    </strong>
                                    <p>Toque nos horários que deseja bloquear. Cada card representa 30 minutos.</p>
                                </div>
                                <div>
                                    <strong>{selectedBlockTimes.length} horário(s) selecionado(s)</strong>
                                </div>
                            </div>

                            <div className="admin-block-times">
                                {blockAvailableTimes.map((time) => (
                                    <button
                                        key={time}
                                        className={`admin-block-time${selectedBlockTimes.includes(time) ? " is-selected" : ""}`}
                                        type="button"
                                        onClick={() =>
                                            setSelectedBlockTimes((current) =>
                                                current.includes(time)
                                                    ? current.filter((item) => item !== time)
                                                    : [...current, time],
                                            )
                                        }
                                    >
                                        {time}
                                    </button>
                                ))}
                            </div>

                            {!blockAvailableTimes.length && (
                                <div className="admin-empty">Não há horários livres nesta data.</div>
                            )}

                            <div className="admin-block-submit-row">
                                <input
                                    value={blockReason}
                                    onChange={(event) => setBlockReason(event.target.value)}
                                    placeholder="Motivo opcional"
                                />
                                <button
                                    type="button"
                                    disabled={isSavingBlock || !selectedBlockTimes.length}
                                    onClick={() => void saveSelectedBlocks()}
                                >
                                    {isSavingBlock ? "Bloqueando..." : "Bloquear selecionados"}
                                </button>
                            </div>

                            {blockError && <p className="admin-block-error">{blockError}</p>}

                            <div className="admin-block-list">
                                {adminBlocks
                                    .filter((item) => item.block_date === blockDate)
                                    .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))
                                    .map((block) => (
                                        <div className="admin-block-item" key={block.id}>
                                            <div>
                                                <strong>
                                                    {String(block.start_time).slice(0, 5)}–{String(block.end_time).slice(0, 5)}
                                                </strong>
                                                <span>{block.reason || "Horário bloqueado"}{block.is_personal_commitment ? " • Compromisso pessoal" : ""}</span>
                                            </div>
                                            <div style={{display: "flex", gap: 8, flexWrap: "wrap"}}>
                                                {block.is_personal_commitment && <button type="button" onClick={() => openPersonalBlockEditor(block)}>Editar</button>}
                                                <button type="button" onClick={() => void confirmAndDeleteScheduleBlock(block)}>Remover</button>
                                            </div>
                                        </div>
                                    ))}
                            </div>
                        </section>
                    </section>
                ) : null}

                {showAdminBackToTop && (
                    <button
                        className="admin-back-to-top"
                        type="button"
                        onClick={scrollAdminToTop}
                        aria-label="Voltar ao topo do painel"
                        title="Voltar ao topo"
                    >
                        ↑
                    </button>
                )}

                {selectedAdminAppointment && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => {if (event.target === event.currentTarget) setSelectedAdminAppointment(null);}}>
                        <section className="admin-modal admin-appointment-edit-modal">
                            <div className="admin-modal__header"><div><h2>Editar agendamento</h2><p>Altere os dados ou cancele o agendamento.</p></div><button className="admin-modal__close" type="button" onClick={() => setSelectedAdminAppointment(null)}>×</button></div>
                            <div className="admin-modal__body">
                                <div className="admin-edit-form">
                                    <label>Nome da cliente<input value={editAppointmentName} onChange={(event) => setEditAppointmentName(event.target.value)}/></label>
                                    <label>Telefone<input value={editAppointmentPhone} onChange={(event) => setEditAppointmentPhone(event.target.value)}/></label>

                                    <label className="admin-edit-form__full">
                                        Gosto musical
                                        <textarea
                                            value={editAppointmentMusicTaste}
                                            onChange={(event) => setEditAppointmentMusicTaste(event.target.value)}
                                            placeholder="Ex.: pagode, sertanejo, pop, anos 80..."
                                            rows={3}
                                            maxLength={500}
                                        />
                                    </label>

                                    <label className="admin-edit-form__full">E-mail<input type="email" value={editAppointmentEmail} onChange={(event) => setEditAppointmentEmail(event.target.value)}/></label>

                                    <div className="admin-edit-form__full admin-edit-service-picker">
                                        <span className="admin-edit-service-picker__label">Serviço</span>
                                        <button
                                            type="button"
                                            className={`admin-edit-service-picker__trigger${showEditServicePicker ? " is-open" : ""}`}
                                            aria-haspopup="listbox"
                                            aria-expanded={showEditServicePicker}
                                            onClick={() => setShowEditServicePicker((current) => !current)}
                                        >
                                            <span>{editAppointmentService}</span>
                                            <span aria-hidden="true">{showEditServicePicker ? "⌃" : "⌄"}</span>
                                        </button>
                                        {showEditServicePicker && (
                                            <div className="admin-edit-service-picker__options" role="listbox">
                                                {adminServices.map((service) => (
                                                    <button
                                                        key={service.id}
                                                        type="button"
                                                        role="option"
                                                        aria-selected={editAppointmentService === service.name}
                                                        className={editAppointmentService === service.name ? "is-selected" : ""}
                                                        onClick={() => {
                                                            setEditAppointmentService(service.name);
                                                            setEditAppointmentTime("");
                                                            setAppointmentEditError("");
                                                            setShowEditServicePicker(false);
                                                        }}
                                                    >
                                                        {service.name}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="admin-edit-date-time admin-edit-form__full">
                                        <span className="admin-edit-date-time__label">Data e hora</span>

                                        <button
                                            type="button"
                                            className={`admin-edit-date-time__toggle${
                                                showEditDateTimePicker ? " is-open" : ""
                                            }`}
                                            onClick={() => {
                                                setShowEditDateTimePicker((current) => !current);
                                                setAppointmentEditError("");
                                            }}
                                        >
                                            <span className="admin-edit-date-time__icon" aria-hidden="true">
                                                📅
                                            </span>

                                            <div className="admin-edit-date-time__selected">
                                                <small>Data selecionada</small>
                                                <strong>
                                                    {editAppointmentDate
                                                        ? formatAdminDate(editAppointmentDate)
                                                        : "Escolha uma data"}
                                                </strong>

                                                <span className="admin-edit-date-time__time">
                                                    {editAppointmentTime
                                                        ? editAppointmentTime
                                                        : "Escolha o horário"}
                                                </span>
                                            </div>

                                            <span
                                                className="admin-edit-date-time__chevron"
                                                aria-hidden="true"
                                            >
                                                {showEditDateTimePicker ? "⌃" : "⌄"}
                                            </span>
                                        </button>

                                        {showEditDateTimePicker && (
                                            <div className="admin-edit-date-time__picker">
                                                <div className="admin-manual-week-picker">
                                                    <div className="admin-manual-week-picker__top">
                                                        <div className="admin-manual-week-picker__month">
                                                            <button
                                                                type="button"
                                                                onClick={openEditAppointmentMonthCalendar}
                                                                aria-label="Abrir calendário mensal"
                                                            >
                                                                📅
                                                            </button>

                                                            <strong>
                                                                {new Date(
                                                                    `${editWeekReferenceDate}T12:00:00`,
                                                                ).toLocaleDateString(
                                                                    "pt-BR",
                                                                    {
                                                                        month: "long",
                                                                        year: "numeric",
                                                                    },
                                                                )}
                                                            </strong>
                                                        </div>

                                                        <div className="admin-manual-week-picker__navs">
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    moveEditAppointmentWeek(-1)
                                                                }
                                                                aria-label="Semana anterior"
                                                            >
                                                                ‹
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    moveEditAppointmentWeek(1)
                                                                }
                                                                aria-label="Próxima semana"
                                                            >
                                                                ›
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div className="admin-manual-week-days">
                                                        <div className="admin-manual-week-days__row admin-manual-week-days__row--four">
                                                            {editVisibleWeekDates
                                                                .slice(0, 4)
                                                                .map((date) => {
                                                                    const parsed =
                                                                        new Date(
                                                                            `${date}T12:00:00`,
                                                                        );
                                                                    const isPast =
                                                                        date <
                                                                        formatDateForInput(
                                                                            new Date(),
                                                                        );

                                                                    return (
                                                                        <button
                                                                            key={date}
                                                                            type="button"
                                                                            disabled={isPast}
                                                                            className={`admin-manual-week-day${
                                                                                editAppointmentDate ===
                                                                                date
                                                                                    ? " is-selected"
                                                                                    : ""
                                                                            }${
                                                                                isPast
                                                                                    ? " is-past"
                                                                                    : ""
                                                                            }`}
                                                                            onClick={() =>
                                                                                selectEditAppointmentDate(
                                                                                    date,
                                                                                )
                                                                            }
                                                                        >
                                                                            <span>
                                                                                {parsed
                                                                                    .toLocaleDateString(
                                                                                        "pt-BR",
                                                                                        {
                                                                                            weekday:
                                                                                                "short",
                                                                                        },
                                                                                    )
                                                                                    .replace(
                                                                                        ".",
                                                                                        "",
                                                                                    )}
                                                                            </span>
                                                                            <strong>
                                                                                {String(
                                                                                    parsed.getDate(),
                                                                                ).padStart(
                                                                                    2,
                                                                                    "0",
                                                                                )}
                                                                            </strong>
                                                                        </button>
                                                                    );
                                                                })}
                                                        </div>

                                                        <div className="admin-manual-week-days__row admin-manual-week-days__row--three">
                                                            {editVisibleWeekDates
                                                                .slice(4)
                                                                .map((date) => {
                                                                    const parsed =
                                                                        new Date(
                                                                            `${date}T12:00:00`,
                                                                        );
                                                                    const isPast =
                                                                        date <
                                                                        formatDateForInput(
                                                                            new Date(),
                                                                        );

                                                                    return (
                                                                        <button
                                                                            key={date}
                                                                            type="button"
                                                                            disabled={isPast}
                                                                            className={`admin-manual-week-day${
                                                                                editAppointmentDate ===
                                                                                date
                                                                                    ? " is-selected"
                                                                                    : ""
                                                                            }${
                                                                                isPast
                                                                                    ? " is-past"
                                                                                    : ""
                                                                            }`}
                                                                            onClick={() =>
                                                                                selectEditAppointmentDate(
                                                                                    date,
                                                                                )
                                                                            }
                                                                        >
                                                                            <span>
                                                                                {parsed
                                                                                    .toLocaleDateString(
                                                                                        "pt-BR",
                                                                                        {
                                                                                            weekday:
                                                                                                "short",
                                                                                        },
                                                                                    )
                                                                                    .replace(
                                                                                        ".",
                                                                                        "",
                                                                                    )}
                                                                            </span>
                                                                            <strong>
                                                                                {String(
                                                                                    parsed.getDate(),
                                                                                ).padStart(
                                                                                    2,
                                                                                    "0",
                                                                                )}
                                                                            </strong>
                                                                        </button>
                                                                    );
                                                                })}
                                                        </div>
                                                    </div>

                                                    {showEditMonthCalendar && (
                                                        <div className="admin-manual-month-calendar">
                                                            <div className="admin-manual-month-calendar__header">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setEditCalendarMonth(
                                                                            (current) =>
                                                                                new Date(
                                                                                    current.getFullYear(),
                                                                                    current.getMonth() -
                                                                                    1,
                                                                                    1,
                                                                                ),
                                                                        )
                                                                    }
                                                                >
                                                                    ‹
                                                                </button>

                                                                <strong>
                                                                    {editCalendarMonth.toLocaleDateString(
                                                                        "pt-BR",
                                                                        {
                                                                            month: "long",
                                                                            year: "numeric",
                                                                        },
                                                                    )}
                                                                </strong>

                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setEditCalendarMonth(
                                                                            (current) =>
                                                                                new Date(
                                                                                    current.getFullYear(),
                                                                                    current.getMonth() +
                                                                                    1,
                                                                                    1,
                                                                                ),
                                                                        )
                                                                    }
                                                                >
                                                                    ›
                                                                </button>
                                                            </div>

                                                            <div className="admin-manual-month-calendar__weekdays">
                                                                {[
                                                                    "DOM",
                                                                    "SEG",
                                                                    "TER",
                                                                    "QUA",
                                                                    "QUI",
                                                                    "SEX",
                                                                    "SÁB",
                                                                ].map((day) => (
                                                                    <span key={day}>
                                                                        {day}
                                                                    </span>
                                                                ))}
                                                            </div>

                                                            <div className="admin-manual-month-calendar__grid">
                                                                {getEditAppointmentMonthCells().map(
                                                                    (date, index) => {
                                                                        if (!date) {
                                                                            return (
                                                                                <span
                                                                                    className="is-empty"
                                                                                    key={`edit-empty-${index}`}
                                                                                />
                                                                            );
                                                                        }

                                                                        const isPast =
                                                                            date <
                                                                            formatDateForInput(
                                                                                new Date(),
                                                                            );

                                                                        return (
                                                                            <button
                                                                                type="button"
                                                                                key={date}
                                                                                disabled={isPast}
                                                                                className={`${
                                                                                    editAppointmentDate ===
                                                                                    date
                                                                                        ? "is-selected"
                                                                                        : ""
                                                                                }${
                                                                                    isPast
                                                                                        ? " is-past"
                                                                                        : ""
                                                                                }`}
                                                                                onClick={() =>
                                                                                    selectEditAppointmentDate(
                                                                                        date,
                                                                                    )
                                                                                }
                                                                            >
                                                                                {new Date(
                                                                                    `${date}T12:00:00`,
                                                                                ).getDate()}
                                                                            </button>
                                                                        );
                                                                    },
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="admin-edit-date-time__times">
                                                    <div className="admin-edit-date-time__times-heading">
                                                        <strong>Horários disponíveis</strong>
                                                        <span>
                                                            {editSelectedService
                                                                ? `${editSelectedService.duration_minutes} min`
                                                                : ""}
                                                        </span>
                                                    </div>

                                                    <div className="admin-manual-times">
                                                        {editAppointmentAvailableTimes.map(
                                                            (time) => (
                                                                <button
                                                                    key={time}
                                                                    type="button"
                                                                    className={
                                                                        editAppointmentTime ===
                                                                        time
                                                                            ? "is-selected"
                                                                            : ""
                                                                    }
                                                                    onClick={() => {
                                                                        setEditAppointmentTime(
                                                                            time,
                                                                        );
                                                                        setAppointmentEditError(
                                                                            "",
                                                                        );
                                                                    }}
                                                                >
                                                                    {time}
                                                                </button>
                                                            ),
                                                        )}
                                                    </div>

                                                    {!editAppointmentAvailableTimes.length && (
                                                        <div className="admin-manual-times__empty">
                                                            Nenhum horário disponível
                                                            para este serviço neste dia.
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    {appointmentEditError && <p className="admin-reschedule__message admin-edit-form__full">{appointmentEditError}</p>}
                                    <div className="admin-edit-actions">
                                        <button className="save" type="button" disabled={isSavingAppointment} onClick={() => void saveAppointmentChanges()}>{isSavingAppointment ? "Salvando..." : "Salvar alterações"}</button>
                                        <button className="cancel" type="button" onClick={() => void cancelAppointment(selectedAdminAppointment)}>Cancelar agendamento</button>
                                        {(selectedAdminAppointment.status === "confirmed" ||
                                            selectedAdminAppointment.status === "pending") && (
                                            <button
                                                className="cancel"
                                                type="button"
                                                disabled={deletingConfirmedAppointmentId === selectedAdminAppointment.id}
                                                onClick={() => void deleteConfirmedAppointmentFromHistory(selectedAdminAppointment)}
                                            >
                                                {deletingConfirmedAppointmentId === selectedAdminAppointment.id ? "Excluindo..." : "Excluir agendamento"}
                                            </button>
                                        )}
                                        <button className="close" type="button" onClick={() => setSelectedAdminAppointment(null)}>Fechar</button>
                                    </div>
                                </div>
                            </div>
                        </section>
                    </div>
                )}

                {passwordResetSuccess && <div className="admin-password-reset__toast" role="status">{passwordResetSuccess}</div>}
                {passwordResetError && !passwordResetClient && <div className="admin-password-reset__toast" role="alert">{passwordResetError}<button type="button" onClick={() => setPasswordResetError("")}>×</button></div>}
                {passwordResetClient && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => {if (event.target === event.currentTarget && !isSavingPasswordReset) setPasswordResetClient(null);}}>
                        <section className="admin-password-reset" role="dialog" aria-modal="true" aria-labelledby="admin-password-reset-title">
                            <div className="admin-modal__header"><div><h2 id="admin-password-reset-title">Redefinir senha</h2><p>Defina uma nova senha para a conta existente.</p></div><button className="admin-modal__close" type="button" disabled={isSavingPasswordReset} aria-label="Fechar" onClick={() => setPasswordResetClient(null)}>×</button></div>
                            <p><strong>Cliente:</strong> {passwordResetClient.full_name}</p>
                            <p><strong>E-mail:</strong> {passwordResetClient.email || "E-mail não informado"}</p>
                            <form onSubmit={(event) => void saveClientPasswordReset(event)}>
                                <label>Nova senha<input type={passwordResetVisible ? "text" : "password"} autoComplete="new-password" value={passwordResetPassword} onChange={(event) => setPasswordResetPassword(event.target.value)} required /></label>
                                <label>Confirmar nova senha<input type={passwordResetVisible ? "text" : "password"} autoComplete="new-password" value={passwordResetConfirmation} onChange={(event) => setPasswordResetConfirmation(event.target.value)} required /></label>
                                <button className="is-secondary" type="button" onClick={() => setPasswordResetVisible((visible) => !visible)}>{passwordResetVisible ? "Ocultar senha" : "Mostrar senha"}</button>
                                <label className="admin-password-reset__authorization"><input type="checkbox" checked={passwordResetAuthorized} onChange={(event) => setPasswordResetAuthorized(event.target.checked)} required /> Confirmo que a cliente solicitou ou autorizou esta redefinição.</label>
                                {passwordResetError && <p className="admin-password-reset__error" role="alert">{passwordResetError}</p>}
                                <div className="admin-password-reset__actions"><button type="submit" disabled={isSavingPasswordReset || !passwordResetAuthorized}>{isSavingPasswordReset ? "Salvando..." : "Salvar nova senha"}</button><button type="button" className="is-secondary" disabled={isSavingPasswordReset} onClick={() => setPasswordResetClient(null)}>Cancelar</button></div>
                            </form>
                        </section>
                    </div>
                )}

                {selectedClient && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => {if (event.target === event.currentTarget) closeClientHistory();}}>
                        <section className="admin-client-history">
                            <button className="admin-modal__close" type="button" onClick={closeClientHistory}>×</button>
                            <h2>Histórico de {selectedClient.name}</h2>
                            <p>{selectedClient.phone} • {selectedClient.email || "E-mail não informado"}</p>

                            <section className="admin-client-history__section">
                                <div className="admin-client-history__section-header">
                                    <div>
                                        <h3>Registros das unhas</h3>
                                        <p>Fotos e observações ficam vinculadas ao perfil da cliente com data e hora do registro.</p>
                                    </div>
                                    <button
                                        className="admin-nail-record__new-button"
                                        type="button"
                                        onClick={() => {
                                            setShowNailRecordForm((current) => !current);
                                            setNailRecordError("");
                                            setNailRecordSuccess("");
                                        }}
                                    >
                                        {showNailRecordForm ? "Fechar registro" : "Registrar estado da unha"}
                                    </button>
                                </div>

                                {showNailRecordForm && (
                                    <div className="admin-nail-form">
                                        <div className="admin-nail-form__camera-actions">
                                            <label className="admin-nail-form__file-button is-camera">
                                                📷 Abrir câmera
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    capture="environment"
                                                    onChange={handleNailCameraSelection}
                                                />
                                            </label>

                                            <label className="admin-nail-form__file-button">
                                                Escolher da galeria
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    onChange={handleNailCameraSelection}
                                                />
                                            </label>
                                        </div>

                                        <p className="admin-nail-form__hint">
                                            Você pode adicionar até 6 fotos por registro. No celular, “Abrir câmera” solicita a câmera traseira quando o navegador oferece suporte.
                                        </p>

                                        {nailRecordFilePreviews.length > 0 && (
                                            <div className="admin-nail-form__previews">
                                                {nailRecordFilePreviews.map((preview, index) => (
                                                    <div className="admin-nail-form__preview" key={`${preview.file.name}-${preview.file.lastModified}-${index}`}>
                                                        <img src={preview.url} alt={`Foto selecionada ${index + 1}`}/>
                                                        <button
                                                            type="button"
                                                            aria-label={`Remover foto ${index + 1}`}
                                                            onClick={() => removeNailRecordFile(index)}
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        <label>
                                            <strong>Observação sobre a unha</strong>
                                            <textarea
                                                value={nailRecordNotes}
                                                onChange={(event) => setNailRecordNotes(event.target.value)}
                                                placeholder="Ex.: pequena fissura no indicador direito, unha fragilizada, descolamento pré-existente..."
                                                maxLength={1500}
                                            />
                                        </label>

                                        {nailRecordError && (
                                            <p className="admin-nail-form__message is-error">{nailRecordError}</p>
                                        )}

                                        <div className="admin-nail-form__actions">
                                            <button
                                                className="save"
                                                type="button"
                                                disabled={isSavingNailRecord}
                                                onClick={() => void saveNailRecord()}
                                            >
                                                {isSavingNailRecord ? "Salvando registro..." : "Salvar registro"}
                                            </button>
                                            <button
                                                className="cancel"
                                                type="button"
                                                disabled={isSavingNailRecord}
                                                onClick={resetNailRecordForm}
                                            >
                                                Cancelar
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {nailRecordSuccess && (
                                    <p className="admin-nail-form__message is-success">{nailRecordSuccess}</p>
                                )}

                                {isLoadingNailRecords ? (
                                    <div className="admin-nail-records__loading">Carregando registros das unhas...</div>
                                ) : nailRecords.length ? (
                                    <div className="admin-nail-records">
                                        {nailRecords.map((record) => (
                                            <article className="admin-nail-record" key={record.id}>
                                                <div className="admin-nail-record__top">
                                                    <strong>Registro fotográfico</strong>
                                                    <div className="admin-nail-record__top-actions">
                                                        <span>
                                                            {new Date(record.created_at).toLocaleString("pt-BR", {
                                                                day: "2-digit",
                                                                month: "2-digit",
                                                                year: "numeric",
                                                                hour: "2-digit",
                                                                minute: "2-digit",
                                                            })}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="admin-nail-record__delete"
                                                            disabled={deletingNailRecordId === record.id}
                                                            onClick={() => void deleteNailRecord(record)}
                                                        >
                                                            {deletingNailRecordId === record.id ? "Excluindo..." : "Excluir"}
                                                        </button>
                                                    </div>
                                                </div>

                                                <p className="admin-nail-record__notes">
                                                    {record.notes || "Sem observação informada."}
                                                </p>

                                                {record.photos.length > 0 && (
                                                    <div className="admin-nail-record__photos">
                                                        {record.photos.map((photo, index) =>
                                                            photo.signedUrl ? (
                                                                <a
                                                                    key={photo.id}
                                                                    href={photo.signedUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    title="Abrir foto em tamanho maior"
                                                                >
                                                                    <img
                                                                        src={photo.signedUrl}
                                                                        alt={`Registro da unha ${index + 1}`}
                                                                    />
                                                                </a>
                                                            ) : null,
                                                        )}
                                                    </div>
                                                )}
                                            </article>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="admin-nail-records__empty">
                                        Nenhum registro da unha salvo para esta cliente.
                                    </div>
                                )}
                            </section>

                            <section className="admin-client-history__section">
                                <div className="admin-client-history__section-header">
                                    <div>
                                        <h3>Histórico de atendimentos</h3>
                                        <p>Agendamentos registrados para esta cliente.</p>
                                    </div>
                                </div>

                                <div className="admin-client-history__list">
                                    {selectedClient.appointments.map((appointment) => {
                                        const canClearCancelled =
                                            appointment.status === "cancelled";
                                        const canEditAppointment =
                                            appointment.status === "confirmed" ||
                                            appointment.status === "pending";
                                        const isScheduledStatus =
                                            appointment.status === "pending" ||
                                            appointment.status === "confirmed";
                                        const isCompletedStatus =
                                            appointment.status === "completed";

                                        const isClearing =
                                            clearingCancelledAppointmentId ===
                                            appointment.id;

                                        const isInteractive =
                                            canClearCancelled ||
                                            canEditAppointment;

                                        return (
                                            <article
                key={appointment.id}
                id={`admin-appointment-card-${appointment.id}`}
                                                className={[
                                                    canClearCancelled
                                                        ? "is-cancelled-cleanable"
                                                        : "",
                                                    canEditAppointment
                                                        ? "is-confirmed-deletable"
                                                        : "",
                                                    isScheduledStatus
                                                        ? "is-scheduled-status"
                                                        : "",
                                                    isCompletedStatus
                                                        ? "is-completed-status"
                                                        : "",
                                                    isClearing
                                                        ? "is-clearing"
                                                        : "",
                                                ]
                                                    .filter(Boolean)
                                                    .join(" ")}
                                                role={
                                                    isInteractive
                                                        ? "button"
                                                        : undefined
                                                }
                                                tabIndex={
                                                    isInteractive
                                                        ? 0
                                                        : undefined
                                                }
                                                onClick={() => {
                                                    if (canClearCancelled) {
                                                        void clearCancelledAppointmentFromHistory(
                                                            appointment,
                                                        );
                                                        return;
                                                    }

                                                    if (canEditAppointment) {
                                                        openAppointmentFromClientHistory(
                                                            appointment,
                                                        );
                                                    }
                                                }}
                                                onKeyDown={(event) => {
                                                    if (
                                                        !isInteractive ||
                                                        (event.key !== "Enter" &&
                                                            event.key !== " ")
                                                    ) {
                                                        return;
                                                    }

                                                    event.preventDefault();

                                                    if (canClearCancelled) {
                                                        void clearCancelledAppointmentFromHistory(
                                                            appointment,
                                                        );
                                                        return;
                                                    }

                                                    if (canEditAppointment) {
                                                        openAppointmentFromClientHistory(
                                                            appointment,
                                                        );
                                                    }
                                                }}
                                            >
                                                <div>
                                                    <strong>
                                                        {
                                                            appointment.service_name
                                                        }
                                                    </strong>
                                                    <span>
                                                        {formatAdminDate(
                                                            appointment.appointment_date,
                                                        )}{" "}
                                                        às{" "}
                                                        {String(
                                                            appointment.start_time,
                                                        ).slice(0, 5)}
                                                    </span>
                                                </div>

                                                {canClearCancelled ? (
                                                    <div className="admin-client-history__cancelled-action">
                                                        <strong>
                                                            {isClearing ? "Limpando..." : "Cancelado"}
                                                        </strong>
                                                        {canRestoreCancelledAppointment(appointment) && (
                                                            <button
                                                                type="button"
                                                                className="admin-restore-completed-button"
                                                                disabled={isClearing}
                                                                onClick={(event) => {
                                                                    event.stopPropagation();
                                                                    setAppointmentToRestore(appointment);
                                                                }}
                                                            >
                                                                Restaurar como realizado
                                                            </button>
                                                        )}
                                                        <small>
                                                            Toque para limpar
                                                        </small>
                                                    </div>
                                                ) : canEditAppointment ? (
                                                    <div className="admin-client-history__confirmed-action">
                                                        <strong>
                                                            {getAdminAppointmentDisplayStatusLabel(appointment)}
                                                        </strong>
                                                        <small>
                                                            Editar agendamento
                                                        </small>
                                                    </div>
                                                ) : (
                                                    <span>
                                                        {getAppointmentStatusLabel(
                                                            appointment.status,
                                                        )}
                                                    </span>
                                                )}
                                            </article>
                                        );
                                    })}
                                </div>
                            </section>
                        </section>
                    </div>
                )}

                {swapStep && swapFirstClient && isSwapModalOpen && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) dismissSwapModal(); }}>
                        <section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="swap-appointments-title">
                            <div className="admin-modal__header">
                                <div><h2 id="swap-appointments-title">Trocar horário</h2><p>{swapStep === "first" ? `Selecione o agendamento de ${swapFirstClient.name}.` : swapStep === "second" ? "Agora escolha a cliente e o agendamento que participará da troca." : "Confira os horários antes de confirmar."}</p></div>
                                <button className="admin-modal__close" type="button" disabled={isSwapping} onClick={dismissSwapModal}>×</button>
                            </div>
                            <div className="admin-modal__body">
                                {swapStep === "first" && getSwappableAppointments(swapFirstClient).map((appointment) => (
                                    <button key={appointment.id} type="button" className="admin-dashboard-card admin-swap-card" onClick={() => chooseFirstSwapAppointment(appointment)}>
                                        <strong>{formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)}</strong><span>{appointment.service_name} · {getAppointmentStatusLabel(appointment.status)}</span>
                                    </button>
                                ))}
                                {swapStep === "first" && getSwappableAppointments(swapFirstClient).length === 0 && <p>Essa cliente não possui agendamento futuro elegível para troca.</p>}
                                {swapStep === "second" && !swapSecondClient && <div className="admin-client-picker__results">{filteredClients.filter((client) => client.key !== swapFirstClient.key).map((client) => <button key={client.key} type="button" onClick={() => openSwapClientAppointments(client)}><strong>{client.name}</strong><small>{client.phone}</small></button>)}</div>}
                                {swapStep === "second" && swapSecondClient && <div className="admin-modal__body"><p>Agendamentos de {swapSecondClient.name}:</p>{getSwappableAppointments(swapSecondClient).map((appointment) => <button key={appointment.id} type="button" className="admin-dashboard-card admin-swap-card" onClick={() => chooseSecondSwapAppointment(appointment, swapSecondClient)}><strong>{formatAdminDate(appointment.appointment_date)} às {String(appointment.start_time).slice(0, 5)}</strong><span>{appointment.service_name}</span></button>)}</div>}
                                {swapStep === "confirm" && swapSecondClient && swapFirstAppointment && swapSecondAppointment && <>
                                    <div className="admin-swap-confirm-card"><strong>Antes</strong><p>{swapFirstClient.name}: {formatAdminDate(swapFirstAppointment.appointment_date)} às {String(swapFirstAppointment.start_time).slice(0, 5)} · {swapFirstAppointment.service_name}</p><p>{swapSecondClient.name}: {formatAdminDate(swapSecondAppointment.appointment_date)} às {String(swapSecondAppointment.start_time).slice(0, 5)} · {swapSecondAppointment.service_name}</p></div>
                                    <div className="admin-swap-confirm-card"><strong>Depois</strong><p>{swapFirstClient.name}: {formatAdminDate(swapSecondAppointment.appointment_date)} às {String(swapSecondAppointment.start_time).slice(0, 5)} · {swapFirstAppointment.service_name}</p><p>{swapSecondClient.name}: {formatAdminDate(swapFirstAppointment.appointment_date)} às {String(swapFirstAppointment.start_time).slice(0, 5)} · {swapSecondAppointment.service_name}</p></div>
                                    {swapError && <p className="admin-form-error">{swapError}</p>}
                                    <div className="admin-modal__actions"><button className="close admin-swap-cancel-button" type="button" onClick={closeAppointmentSwap}>Cancelar troca</button><button className="admin-primary-button" type="button" disabled={isSwapping} onClick={() => void confirmAppointmentSwap()}>{isSwapping ? "Trocando..." : "Confirmar troca"}</button></div>
                                </>}
                            </div>
                        </section>
                    </div>
                )}

                {appointmentToRestore && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !isRestoringAppointment) setAppointmentToRestore(null); }}>
                        <section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="restore-appointment-title">
                            <div className="admin-modal__header"><div><h2 id="restore-appointment-title">Restaurar atendimento?</h2><p>Este atendimento foi cancelado. Deseja restaurá-lo como realizado?</p></div><button className="admin-modal__close" type="button" disabled={isRestoringAppointment} onClick={() => setAppointmentToRestore(null)}>×</button></div>
                            <div className="admin-modal__body"><p>Ele voltará a contar no histórico, nos indicadores e no financeiro conforme as regras normais de um atendimento realizado.</p><div className="admin-modal__actions"><button className="close" type="button" disabled={isRestoringAppointment} onClick={() => setAppointmentToRestore(null)}>Cancelar</button><button className="admin-primary-button" type="button" disabled={isRestoringAppointment} onClick={() => void restoreCancelledAppointment()}>{isRestoringAppointment ? "Restaurando..." : "Restaurar como realizado"}</button></div></div>
                        </section>
                    </div>
                )}

                {editingClient && (
                    <div className="admin-modal-backdrop" onMouseDown={(event) => {if (event.target === event.currentTarget) setEditingClient(null);}}>
                        <section className="admin-client-editor">
                            <button className="admin-modal__close" type="button" onClick={() => setEditingClient(null)}>×</button>
                            <h2>Editar cadastro</h2>
                            <label>Nome<input value={editClientName} onChange={(event) => setEditClientName(event.target.value)}/></label>
                            <label>Telefone<input value={editClientPhone} onChange={(event) => setEditClientPhone(formatBrazilianPhone(event.target.value))} maxLength={15} inputMode="numeric"/></label>
                            <label>E-mail<input type="email" value={editClientEmail} onChange={(event) => setEditClientEmail(event.target.value)}/></label>
                            <label>
                                Gosto musical
                                <textarea
                                    value={editClientMusicTaste}
                                    onChange={(event) => setEditClientMusicTaste(event.target.value)}
                                    placeholder="Ex.: pagode, sertanejo, pop, anos 80..."
                                    rows={3}
                                    maxLength={500}
                                />
                            </label>

                            <section className="admin-anamnesis-card">
                                <div className="admin-anamnesis-card__header">
                                    <div>
                                        <span>Saúde e cuidados</span>
                                        <h3>Ficha de anamnese</h3>
                                    </div>
                                </div>

                                {isLoadingClientAnamnesis ? (
                                    <p className="admin-anamnesis-card__loading">
                                        Carregando ficha...
                                    </p>
                                ) : (
                                    <div className="admin-anamnesis-card__questions">
                                        <label>
                                            <span>1. Profissão</span>
                                            <input
                                                value={clientAnamnesis.profession}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "profession",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Digite a profissão"
                                            />
                                        </label>

                                        <label>
                                            <span>2. Horário de trabalho</span>
                                            <input
                                                value={clientAnamnesis.workSchedule}
                                                onChange={(event) => updateClientAnamnesisField("workSchedule", event.target.value)}
                                                placeholder="Ex.: 08:00 às 18:00"
                                                maxLength={120}
                                            />
                                        </label>

                                        <label>
                                            <span>3. Data de nascimento</span>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                value={clientAnamnesis.birthDate}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "birthDate",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Ex.: 15/08/1990"
                                                maxLength={10}
                                            />
                                        </label>

                                        <label>
                                            <span>3. Indicação</span>
                                            <input
                                                value={clientAnamnesis.referral}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "referral",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Digite a resposta"
                                            />
                                        </label>

                                        <label>
                                            <span>5. Tem diabetes?</span>
                                            <input
                                                value={clientAnamnesis.diabetes}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "diabetes",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Ex.: Sim / Não"
                                            />
                                        </label>

                                        <label>
                                            <span>6. É bariátrica?</span>
                                            <input
                                                value={clientAnamnesis.bariatric}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "bariatric",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Ex.: Sim / Não"
                                            />
                                        </label>

                                        <label>
                                            <span>7. Faz quimioterapia?</span>
                                            <input
                                                value={clientAnamnesis.chemotherapy}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "chemotherapy",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Ex.: Sim / Não"
                                            />
                                        </label>

                                        <label>
                                            <span>8. Tireoide</span>
                                            <input
                                                value={clientAnamnesis.thyroid}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "thyroid",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Digite a resposta"
                                            />
                                        </label>

                                        <label>
                                            <span>9. Tem o hábito de roer as unhas?</span>
                                            <input
                                                value={clientAnamnesis.nailBiting}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "nailBiting",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Ex.: Sim / Não"
                                            />
                                        </label>

                                        <label>
                                            <span>10. Tem alergias?</span>
                                            <input
                                                value={clientAnamnesis.allergies}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "allergies",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Informe quais, se houver"
                                            />
                                        </label>

                                        <label>
                                            <span>12. Usa medicamentos contínuos?</span>
                                            <input
                                                value={clientAnamnesis.continuousMedication}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "continuousMedication",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Informe quais, se houver"
                                            />
                                        </label>

                                        <label>
                                            <span>13. Usa materiais de limpeza?</span>
                                            <input
                                                value={clientAnamnesis.cleaningProducts}
                                                onChange={(event) =>
                                                    updateClientAnamnesisField(
                                                        "cleaningProducts",
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder="Ex.: Sim / Não"
                                            />
                                        </label>
                                    </div>
                                )}
                            </section>

                            {clientEditError && <p className="admin-reschedule__message">{clientEditError}</p>}
                            <button className="admin-primary-button" type="button" disabled={isSavingClient} onClick={() => void saveClientChanges()}>{isSavingClient ? "Salvando..." : "Salvar cadastro"}</button>
                        </section>
                    </div>
                )}
            </section>
        </main>
    );
}


function App() {
    const normalizedPath = window.location.pathname.replace(/\/+$/, "");

    if (normalizedPath === "/admin") {
        return <AdminPanel/>;
    }

    return <PublicSite/>;
}

export default App;
