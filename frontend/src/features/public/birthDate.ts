import {supabase} from "../../lib/supabase";

/** Vai formatando dd/mm/aaaa enquanto a cliente digita só os números. */
export function maskBirthDate(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 8);
    return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
}

/** dd/mm/aaaa → aaaa-mm-dd; null quando a data não existe, é futura ou anterior a 1900. */
export function parseBirthDate(value: string, today = new Date()) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (!match) return null;
    const [, day, month, year] = match;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (date.getUTCDate() !== Number(day) || date.getUTCMonth() !== Number(month) - 1) return null;
    if (Number(year) < 1900 || date.getTime() >= today.getTime()) return null;
    return `${year}-${month}-${day}`;
}

export const formatBirthDate = (iso: string) => iso.split("-").reverse().join("/");

/** undefined = não foi possível consultar; null = ainda não preenchida. */
export async function fetchMyBirthDate(): Promise<string | null | undefined> {
    const {data, error} = await supabase.rpc("get_my_birth_date");
    return error ? undefined : (data as string | null);
}

/** Grava só na primeira vez; depois disso o banco não deixa a cliente mudar. */
export async function saveMyBirthDate(iso: string) {
    const {data, error} = await supabase.rpc("set_my_birth_date", {p_birth_date: iso});
    return !error && data === true;
}
