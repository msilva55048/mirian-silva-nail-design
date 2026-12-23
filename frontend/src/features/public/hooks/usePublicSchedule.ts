import {useEffect} from "react";
import {supabase} from "../../../lib/supabase";
import {
    type Appointment,
    formatCurrency,
    formatDateForInput,
    formatDuration,
    type ScheduleBlock,
    type ScheduleTimeOverride,
} from "../../../shared/domain";
import {fetchAllRows} from "../../../shared/fetchAllRows";
import {type BookingState} from "../state/useBookingState";
import {type ClientWaitlistState} from "../state/useClientWaitlistState";

/** Serviços e agenda pública. */
export function usePublicSchedule(site: ClientWaitlistState & BookingState) {
    const {
        selectedDate, setAppointments, setBookingError, setClientWaitlistServices, setIsLoadingAppointments,
        setScheduleBlocks, setScheduleTimeOverrides, setServices,
    } = site;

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
    }, [setClientWaitlistServices, setServices]);

    useEffect(() => {
        let hasLoadedPublicSchedule = false;

        async function loadAppointments() {
            if (!hasLoadedPublicSchedule) setIsLoadingAppointments(true);
            // A cliente só agenda de hoje em diante; o passado não precisa ser baixado.
            const firstDate = formatDateForInput(new Date());

            const [
                {data: appointmentData, error: appointmentError},
                {data: blockData, error: blockError},
                {data: overrideData, error: overrideError},
            ] = await Promise.all([
                fetchAllRows((from, to) => supabase
                    .from("occupied_appointments")
                    .select(
                        "id, appointment_date, start_time, duration_minutes, status",
                    )
                    .gte("appointment_date", firstDate)
                    .neq("status", "cancelled").order("id").range(from, to)),
                fetchAllRows((from, to) => supabase
                    .from("client_schedule_blocks")
                    .select("id, block_date, start_time, end_time").gte("block_date", firstDate).order("id").range(from, to)),
                fetchAllRows((from, to) => supabase
                    .from("schedule_time_overrides")
                    .select("id, override_date, start_time, is_available, created_at, updated_at").gte("override_date", firstDate).order("id").range(from, to)),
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
        const scheduleRefreshTimer = window.setInterval(refreshPublicSchedule, 60000);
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
    }, [setAppointments, setBookingError, setIsLoadingAppointments, setScheduleBlocks, setScheduleTimeOverrides]);

    const todayDate = new Date();

    const today = formatDateForInput(todayDate);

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
    }, [selectedDate, setAppointments, setScheduleBlocks, setScheduleTimeOverrides]);

    return {
        today,
    };
}

export type PublicSchedule = ReturnType<typeof usePublicSchedule>;
