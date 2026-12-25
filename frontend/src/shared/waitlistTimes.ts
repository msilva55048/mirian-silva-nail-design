import {getBookingHoliday, getPublicBaseStartMinutes, usesTuesday2027Schedule} from "./publicSchedule.ts";

export type WaitlistTimeGroup = {label: string; times: string[]};

function toIso(date: Date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Semana de domingo a sábado, igual à do banco. */
export function getWaitlistWeekDates(date: string): string[] {
    if (!date) return [];
    const sunday = new Date(`${date}T12:00:00`);
    sunday.setDate(sunday.getDate() - sunday.getDay());
    return Array.from({length: 7}, (_, index) => {
        const day = new Date(sunday);
        day.setDate(sunday.getDate() + index);
        return toIso(day);
    });
}

/** Horários que existem na semana escolhida. A terça de 2027 tem grade própria e aparece separada. */
export function getWaitlistTimeGroups(date: string, today = ""): WaitlistTimeGroup[] {
    const regular = new Set<number>();
    const tuesday = new Set<number>();
    getWaitlistWeekDates(date)
        .filter((day) => day >= today && !getBookingHoliday(day))
        .forEach((day) => getPublicBaseStartMinutes(day).forEach((minutes) => (usesTuesday2027Schedule(day) ? tuesday : regular).add(minutes)));
    const format = (minutes: Set<number>) => [...minutes].sort((a, b) => a - b)
        .map((value) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`);
    return [
        {label: tuesday.size ? "Segunda, quarta, quinta, sexta e sábado" : "Segunda a sábado", times: format(regular)},
        {label: "Terça-feira", times: format(tuesday)},
    ].filter((group) => group.times.length);
}

/** Mantém só os horários que ainda existem quando a semana muda. */
export function keepWaitlistTimes(times: string[], date: string, today = "") {
    const offered = getWaitlistTimeGroups(date, today).flatMap((group) => group.times);
    return times.filter((time) => offered.includes(time));
}

export function formatWaitlistTimes(times: string[] | null | undefined) {
    return (times ?? []).map((time) => time.slice(0, 5)).sort().join(", ");
}
