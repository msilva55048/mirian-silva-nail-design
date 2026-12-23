import {useEffect, useMemo} from "react";
import {filterAdminClients} from "../clientFilters";
import {findClientKeyForAppointment} from "../clientNavigation";
import {type AdminClientsState} from "../state/useAdminClientsState";
import {type AdminSessionState} from "../state/useAdminSessionState";
import {type AppointmentEditorState} from "../state/useAppointmentEditorState";
import {type AdminAppointment, type AdminClient, type ClientProfile} from "../types";
import {getAppointmentDateTime, getAppointmentEndDateTime} from "../utils";
import {type AdminSession} from "./useAdminSession";
import {type ClientLookup} from "./useClientLookup";

/** Lista de clientes e filtros. */
export function useClientList(admin: AdminSessionState & AppointmentEditorState & AdminClientsState & AdminSession & ClientLookup) {
    const {
        adminClientProfiles, adminNow, adminView, appointments, clearNailRecordsForSelectionChange,
        clientAppointmentFilter, clientSearch, normalizeClientPhone, pendingClientNavigationKey, setAdminView,
        setAppointmentSearch, setClientAppointmentFilter, setClientSearch, setEditingClient,
        setExpandedClientCardKey, setPanelError, setPendingClientNavigationKey, setSelectedClient,
    } = admin;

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
    }, [adminView, filteredClients, pendingClientNavigationKey, setExpandedClientCardKey, setPendingClientNavigationKey]);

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

    return {
        clientCategoryCount, clients, filteredClients, goToClientFromAppointment,
    };
}

export type ClientList = ReturnType<typeof useClientList>;
