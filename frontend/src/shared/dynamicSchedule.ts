import {getConfiguredClientStartMinutes, timeToMinutes, type Appointment, type ScheduleTimeOverride} from './domain.ts';
import {usesTuesday2027Schedule} from './publicSchedule.ts';
const REPAIR_AGENDA_SLOT_MINUTES = 30;
const RESERVED_CLIENT_LUNCH_START_MINUTES = 12 * 60 + 30;
export function getAgendaDurationMinutes(durationMinutes: number) {
    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return 0;

    return durationMinutes <= REPAIR_AGENDA_SLOT_MINUTES
        ? REPAIR_AGENDA_SLOT_MINUTES
        : durationMinutes;
}


export type ClientBookingStartContext = {
    date: string;
    fixedStarts: number[];
    generatedStarts: number[];
    allStarts: number[];
};

export function getClientBookingStartContext(
    date: string,
    sourceAppointments: Appointment[],
    overrides: ScheduleTimeOverride[] = [],
    excludedAppointmentId?: string,
): ClientBookingStartContext {
    const fixedStarts = getConfiguredClientStartMinutes(date, overrides)
        .filter((start) => start !== RESERVED_CLIENT_LUNCH_START_MINUTES);
    const fixedStartSet = new Set(fixedStarts);

    const removedStarts = new Set(
        overrides
            .filter(
                (item) =>
                    item.override_date === date &&
                    !item.is_available,
            )
            .map((item) => timeToMinutes(String(item.start_time).slice(0, 5))),
    );

    const validAppointments = sourceAppointments.filter((appointment) =>
        appointment.date === date && appointment.id !== excludedAppointmentId &&
        !['cancelled', 'canceled', 'cancelado', 'no_show', 'no-show'].includes(appointment.status) &&
        Number.isFinite(appointment.durationMinutes) && appointment.durationMinutes > 0,
    );

    const reachableStarts = new Set(fixedStarts);
    const generatedStarts = new Set<number>();

    let generatedSomething = true;

    while (generatedSomething) {
        generatedSomething = false;

        for (const appointment of validAppointments) {
            const start = timeToMinutes(appointment.startTime);
            if (!reachableStarts.has(start)) continue;
            if (!usesTuesday2027Schedule(date) && start >= 13 * 60 && start < 17 * 60) continue;
            const candidate = start + getAgendaDurationMinutes(appointment.durationMinutes);

            if (candidate === RESERVED_CLIENT_LUNCH_START_MINUTES) continue;
            if (candidate === 15 * 60) continue;
            if (!usesTuesday2027Schedule(date) && candidate > 13 * 60 && candidate < 17 * 60) continue;
            if (removedStarts.has(candidate)) continue;

            const nextFixedStart = fixedStarts.find((fixedStart) => fixedStart > start);

            // Só um início dinâmico precisa caber antes da próxima âncora.
            if (nextFixedStart !== undefined) {
                if (!fixedStartSet.has(start) && candidate > nextFixedStart) continue;
            } else continue;

            if (fixedStartSet.has(candidate) || reachableStarts.has(candidate)) {
                continue;
            }

            generatedStarts.add(candidate);
            reachableStarts.add(candidate);
            generatedSomething = true;
        }
    }

    return {
        date,
        fixedStarts,
        generatedStarts: [...generatedStarts].sort((a, b) => a - b),
        allStarts: [...reachableStarts].sort((a, b) => a - b),
    };
}

export function canServiceUseClientStart(
    start: number,
    serviceDurationMinutes: number,
    context: ClientBookingStartContext,
    serviceName?: string,
) {
    if (!Number.isFinite(serviceDurationMinutes) || serviceDurationMinutes <= 0 || start === 15 * 60) return false;
    if (start === RESERVED_CLIENT_LUNCH_START_MINUTES) return false;
    const agendaDuration = getAgendaDurationMinutes(serviceDurationMinutes);
    if (!usesTuesday2027Schedule(context.date) && start >= 13 * 60 && start < 17 * 60 && start + agendaDuration > 15 * 60) return false;
    const protectedEnd = usesTuesday2027Schedule(context.date) && start >= 19 * 60 + 30 ? 21 * 60 + 30 : 21 * 60;
    if (start >= 19 * 60 && start + agendaDuration > protectedEnd) {
        return false;
    }
    const normalizedName = serviceName?.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // A partir de 2027, terça ao meio-dia não é oferecida à cliente.
    if (start === 12 * 60 && usesTuesday2027Schedule(context.date)) return false;
    if (start === 13 * 60 && normalizedName !== undefined) {
        if (!normalizedName.startsWith('esmaltacao') && !normalizedName.startsWith('alongamento')) return false;
    }
    if (context.fixedStarts.includes(start)) return true;

    if ((!usesTuesday2027Schedule(context.date) && start > 13 * 60 && start < 17 * 60) || !context.generatedStarts.includes(start)) {
        return false;
    }

    const nextFixedStart = context.fixedStarts.find((fixedStart) => fixedStart > start);

    if (nextFixedStart !== undefined) {
        return start + agendaDuration <= nextFixedStart;
    }

    return false;
}
