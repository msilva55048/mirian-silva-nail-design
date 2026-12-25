import {useMemo} from "react";
import {supabase} from "../../../lib/supabase";
import {
    formatDateForInput,
    getConfiguredAdminStartMinutes,
    intervalsOverlap,
    minutesToTime,
    type TimeInterval,
} from "../../../shared/domain";
import {hasScheduleBlockConflict} from "../scheduleBlockConflicts";
import {type AdminAgendaState} from "../state/useAdminAgendaState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type ManualBookingState} from "../state/useManualBookingState";
import {type AdminAppointment, type AdminBookingClient, type ClientProfile} from "../types";
import {addDaysToInputDate, getMinutesFromTime} from "../utils";
import {type AppointmentEditor} from "./useAppointmentEditor";
import {type ClientList} from "./useClientList";
import {type ClientLookup} from "./useClientLookup";

/** Novo agendamento e convite da lista de espera. */
export function useManualBooking(admin: AdminSessionState & AdminAgendaState & ManualBookingState & ClientLookup & AppointmentEditor & ClientList) {
    const {
        adminBlocks, adminClientProfiles, adminServices, adminTimeOverrides, agendaDate, appointments, clients,
        getManualWeekDates, isSavingManualAppointment, manualCalendarMonth, manualClientSearch, manualDate,
        manualServiceName, manualTime, manualWeekReferenceDate, normalizeClientPhone, selectedManualClient,
        setAdminClientProfiles, setAdminView, setAgendaDate, setAppointments, setIsSavingManualAppointment,
        setManualCalendarMonth, setManualClientSearch, setManualDate, setManualError, setManualSuccess,
        setManualTime, setManualWeekReferenceDate, setSelectedManualClient, setShowManualForm,
        setShowManualMonthCalendar,
    } = admin;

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

    async function getWaitlistAvailableTimes(_profile: ClientProfile, serviceName: string, date: string): Promise<string[]> {
        const service = adminServices.find((item) => item.name === serviceName);
        if (!service) return [];
        return getConfiguredAdminStartMinutes(date, adminTimeOverrides)
            .map(minutesToTime)
            .filter((time) => {
                const slot = new Date(`${date}T${time}:00`);
                return slot > new Date() && !manualAppointmentConflicts(date, time, service.duration_minutes);
            });
    }

    async function inviteWaitlistClient(profile: ClientProfile, serviceName: string, date: string, startTime: string): Promise<string | void> {
        const service = adminServices.find((item) => item.name === serviceName);
        if (!service) return "O serviço desta solicitação não está mais disponível.";
        if (manualAppointmentConflicts(date, startTime, service.duration_minutes)) return "Esse horário acabou de ficar indisponível. Escolha outro horário.";

        const {data, error} = await supabase.rpc("admin_create_client_appointment", {
            p_client_profile_id: profile.id,
            p_client_name: profile.full_name,
            p_client_phone: profile.phone,
            p_client_email: profile.email || null,
            p_service_name: service.name,
            p_appointment_date: date,
            p_start_time: startTime,
            p_duration_minutes: service.duration_minutes,
            p_price_cents: service.price_cents,
        });
        if (error) return error.message || "Não foi possível criar o agendamento.";

        const row = Array.isArray(data) ? data[0] : data;
        if (!row?.id) return "O agendamento não retornou os dados esperados.";
        setAppointments((current) => [...current.filter((item) => item.id !== row.id), row as AdminAppointment]);
        setAgendaDate(date);
    }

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

    function openNewAppointmentFromAvailableTime(time: string, date = agendaDate) {
        setManualDate(date);
        setManualWeekReferenceDate(date);
        setManualTime(time);

        const selectedDate = new Date(`${date}T12:00:00`);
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

    return {
        createManualAppointment, filteredManualBookingClients, getManualMonthCalendarCells,
        getWaitlistAvailableTimes, inviteWaitlistClient, manualAppointmentConflicts, manualBookingClients,
        manualDisplayedTimes, manualSelectedService, manualVisibleWeekDates, moveManualBookingWeek,
        openManualMonthCalendar, openNewAppointmentFromAvailableTime, selectManualBookingDate,
    };
}

export type ManualBooking = ReturnType<typeof useManualBooking>;
