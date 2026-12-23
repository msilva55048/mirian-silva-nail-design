import {formatDateForInput} from "./domain";

export function formatEstablishmentDate(date: Date) {
    const parts = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit", month: "2-digit", year: "numeric",
    }).formatToParts(date);
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
    return `${part("year")}-${part("month")}-${part("day")}`;
}

export function parseLocalDate(date: string) {
    return new Date(`${date}T12:00:00`);
}

export function addDays(date: Date, amount: number) {
    const result = new Date(date);
    result.setDate(result.getDate() + amount);
    return result;
}

export function startOfCalendarWeek(date: Date) {
    const result = new Date(date);
    const day = result.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    result.setDate(result.getDate() + diffToMonday);
    return result;
}

export function getWeekDates(referenceDate: string) {
    const start = startOfCalendarWeek(parseLocalDate(referenceDate));
    return Array.from({length: 7}, (_, index) => formatDateForInput(addDays(start, index)));
}

export function getMonthCellsForDate(value: string) {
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
