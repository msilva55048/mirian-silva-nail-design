import {useMemo} from "react";
import {supabase} from "../../../lib/supabase";
import {formatDateForInput, minutesToTime, type ScheduleTimeOverride} from "../../../shared/domain";
import {getConfiguredClientStartMinutes} from "../scheduleConfig";
import {type AdminScheduleState} from "../state/useAdminScheduleState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AdminAppointment, type AdminBookingClient} from "../types";
import {type ManualBooking} from "./useManualBooking";

/** Abertura e fechamento de horários. */
export function useScheduleConfig(admin: AdminSessionState & AdminScheduleState & ManualBooking) {
    const {
        adminServices, adminTimeOverrides, manualAppointmentConflicts, manualBookingClients, scheduleConfigDate,
        scheduleEntryClient, scheduleEntryClientSearch, scheduleEntryServiceId, scheduleEntryTime,
        setAdminTimeOverrides, setAppointments, setIsSavingScheduleConfig, setScheduleConfigCalendarMonth,
        setScheduleConfigDate, setScheduleConfigError, setScheduleConfigSuccess, setScheduleEntryClient,
        setScheduleEntryClientSearch, setScheduleEntryServiceId, setScheduleEntryTime,
    } = admin;

    const scheduleConfigTimes = useMemo(
        () =>
            getConfiguredClientStartMinutes(
                scheduleConfigDate,
                adminTimeOverrides,
            ).map(minutesToTime),
        [scheduleConfigDate, adminTimeOverrides],
    );

    const filteredScheduleEntryClients = useMemo(() => {
        const query = scheduleEntryClientSearch.trim().toLocaleLowerCase("pt-BR");
        const digits = scheduleEntryClientSearch.replace(/\D/g, "");
        if (!query) return [] as AdminBookingClient[];
        return manualBookingClients.filter((client) =>
            client.name.toLocaleLowerCase("pt-BR").includes(query) ||
            (digits.length > 0 && client.phone.replace(/\D/g, "").includes(digits)),
        ).slice(0, 6);
    }, [manualBookingClients, scheduleEntryClientSearch]);

    async function createScheduleEntry() {
        setScheduleConfigError("");
        setScheduleConfigSuccess("");
        const time = normalizeScheduleConfigTime(scheduleEntryTime);
        const service = adminServices.find((item) => String(item.id) === scheduleEntryServiceId);
        if (!scheduleConfigDate || scheduleConfigDate < formatDateForInput(new Date())) {
            setScheduleConfigError("Escolha uma data futura ou de hoje.");
            return;
        }
        if (!time) {
            setScheduleConfigError("Informe um horário válido.");
            return;
        }
        const chosenDateTime = new Date(scheduleConfigDate + "T" + time + ":00");
        if (chosenDateTime <= new Date()) {
            setScheduleConfigError("Não é possível criar um horário que já passou.");
            return;
        }
        const isAlreadyAvailable = scheduleConfigTimes.includes(time);
        if (isAlreadyAvailable && !scheduleEntryClient) {
            setScheduleConfigError("Esse horário já está disponível nessa data.");
            return;
        }
        if (scheduleEntryClient && !service) {
            setScheduleConfigError("Selecione o serviço para vincular o agendamento.");
            return;
        }
        if (scheduleEntryClient && !scheduleEntryClient.profileId) {
            setScheduleConfigError("Esta cliente ainda não tem um perfil vinculado para receber agendamento.");
            return;
        }
        if (manualAppointmentConflicts(scheduleConfigDate, time, scheduleEntryClient && service ? service.duration_minutes : 30)) {
            setScheduleConfigError("Este horário entra em conflito com outro agendamento ou bloqueio.");
            return;
        }

        const needsDateOverride = !isAlreadyAvailable;
        setIsSavingScheduleConfig(true);
        try {
            if (needsDateOverride) await addScheduleTimeOverride(time);
            if (scheduleEntryClient && service) {
                const {data, error} = await supabase.rpc("admin_create_client_appointment", {
                    p_client_profile_id: scheduleEntryClient.profileId,
                    p_client_name: scheduleEntryClient.name,
                    p_client_phone: scheduleEntryClient.phone,
                    p_client_email: scheduleEntryClient.email || null,
                    p_service_name: service.name,
                    p_appointment_date: scheduleConfigDate,
                    p_start_time: time,
                    p_duration_minutes: service.duration_minutes,
                    p_price_cents: service.price_cents,
                });
                if (error) {
                    if (needsDateOverride) await removeScheduleTimeOverride(time).catch(() => undefined);
                    throw error;
                }
                const row = Array.isArray(data) ? data[0] : data;
                if (!row?.id) {
                    if (needsDateOverride) await removeScheduleTimeOverride(time).catch(() => undefined);
                    throw new Error("O agendamento não retornou os dados esperados.");
                }
                setAppointments((current) => [...current.filter((item) => item.id !== row.id), row as AdminAppointment]);
                setScheduleConfigSuccess(`Agendamento de ${scheduleEntryClient.name} criado para ${time}.`);
            } else {
                setScheduleConfigSuccess(`Horário aberto às ${time} criado para ${new Date(`${scheduleConfigDate}T12:00:00`).toLocaleDateString("pt-BR")}.`);
            }
            setScheduleEntryTime("");
            setScheduleEntryClientSearch("");
            setScheduleEntryClient(null);
            setScheduleEntryServiceId("");
        } catch (error) {
            console.error("Erro ao criar horário:", error);
            setScheduleConfigError(error instanceof Error ? error.message : "Não foi possível criar o horário.");
        } finally {
            setIsSavingScheduleConfig(false);
        }
    }

    function selectScheduleConfigDate(date: string) {
        const today = formatDateForInput(new Date());
        if (date < today) return;

        const selected = new Date(`${date}T12:00:00`);
        setScheduleConfigDate(date);
        setScheduleConfigCalendarMonth(
            new Date(selected.getFullYear(), selected.getMonth(), 1),
        );
        setScheduleConfigError("");
        setScheduleConfigSuccess("");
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

    return {
        createScheduleEntry, filteredScheduleEntryClients, selectScheduleConfigDate,
    };
}

export type ScheduleConfig = ReturnType<typeof useScheduleConfig>;
