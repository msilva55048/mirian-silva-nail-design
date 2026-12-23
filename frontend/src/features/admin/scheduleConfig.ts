import {getFixedClientStartMinutes, type ScheduleTimeOverride, timeToMinutes} from "../../shared/domain";
import {isClientBookingDateBlocked} from "../public/bookingDateRules";

export function getConfiguredClientStartMinutes(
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
