import {formatDateForInput} from "../../shared/domain.ts";

/** Primeiro dia que a agenda já traz na abertura: o mês inteiro de uma semana atrás. O anterior chega em seguida. */
export function historyCutoff(now: Date) {
    const weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    return formatDateForInput(new Date(weekAgo.getFullYear(), weekAgo.getMonth(), 1));
}

export function waitsForHistory(isLoadingHistory: boolean, date: string, cutoff: string) {
    return isLoadingHistory && date < cutoff;
}
