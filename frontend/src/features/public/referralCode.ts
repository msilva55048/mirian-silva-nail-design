export const MIRIAN_SITE_URL = "https://agendamentosmiriansilva.com.br/";

export const REFERRAL_QUERY_PARAMETER = "indicacao";

export const REFERRAL_STORAGE_KEY = "mirian-pending-referral-code";

export function normalizeReferralCode(value: string | null | undefined) {
    const normalized = (value ?? "")
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");

    return normalized.length >= 6 && normalized.length <= 32
        ? normalized
        : "";
}

export function captureReferralCodeFromCurrentUrl() {
    if (typeof window === "undefined") return null;

    try {
        const url = new URL(window.location.href);
        const codeFromUrl = normalizeReferralCode(
            url.searchParams.get(REFERRAL_QUERY_PARAMETER),
        );

        if (codeFromUrl) {
            window.localStorage.setItem(REFERRAL_STORAGE_KEY, codeFromUrl);
            url.searchParams.delete(REFERRAL_QUERY_PARAMETER);
            window.history.replaceState(
                {},
                document.title,
                `${url.pathname}${url.search}${url.hash}`,
            );
            return codeFromUrl;
        }

        return normalizeReferralCode(
            window.localStorage.getItem(REFERRAL_STORAGE_KEY),
        ) || null;
    } catch (error) {
        console.warn("Não foi possível guardar o código de indicação:", error);
        return null;
    }
}
