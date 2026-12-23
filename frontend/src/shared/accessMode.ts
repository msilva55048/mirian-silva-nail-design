export const MIRIAN_LAST_MODE_KEY = "mirian-last-access-mode";

export type MirianAccessMode = "admin" | "client";

export function getMirianLastAccessMode(): MirianAccessMode | null {
    try {
        const value = window.localStorage.getItem(MIRIAN_LAST_MODE_KEY);
        return value === "admin" || value === "client" ? value : null;
    } catch {
        return null;
    }
}

export function setMirianLastAccessMode(mode: MirianAccessMode) {
    try {
        window.localStorage.setItem(MIRIAN_LAST_MODE_KEY, mode);
    } catch {
        // Navegadores em modo privado podem bloquear localStorage.
    }
}

export function clearMirianLastAccessMode() {
    try {
        window.localStorage.removeItem(MIRIAN_LAST_MODE_KEY);
    } catch {
        // Navegadores em modo privado podem bloquear localStorage.
    }
}
