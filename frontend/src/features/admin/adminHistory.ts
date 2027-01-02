import {formatDateForInput} from "../../shared/domain.ts";

export type DateRange = {first: string; last: string};

/** Semana (segunda a domingo) que a agenda traz na abertura; o restante chega em seguida. */
export function initialWeek(now: Date): DateRange {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
    return {
        first: formatDateForInput(monday),
        last: formatDateForInput(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)),
    };
}

/** Enquanto o restante não chega, datas fora da semana não podem parecer vazias ou livres. */
export function waitsForHistory(isLoadingHistory: boolean, date: string, week: DateRange = initialWeek(new Date())) {
    return isLoadingHistory && (date < week.first || date > week.last);
}
