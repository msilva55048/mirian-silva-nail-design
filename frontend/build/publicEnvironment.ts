// These values are embedded in the public bundle. Never accept redacted values
// returned by a hosting provider's environment export.
export function validatePublicEnvironment(env: Record<string, string>) {
    if (env.VITE_MAINTENANCE_MODE === "true") return;
    const invalid = (value: string | undefined) => !value?.trim() || /\[SENSITIVE\]|sua_chave|your[_-]/i.test(value);
    let validUrl = false;
    let hostname = "";
    try {
        const url = new URL(env.VITE_SUPABASE_URL);
        hostname = url.hostname;
        const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".localhost");
        validUrl = url.protocol === "https:" || (env.VITE_MIRIAN_AI_ENVIRONMENT === "isolated" && isLocal && url.protocol === "http:");
    } catch { /* Report the variable name without logging its contents. */ }
    if (env.VITE_MIRIAN_AI_ENVIRONMENT === "isolated" && !(hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost"))) {
        throw new Error("Build de homologação bloqueado: Supabase isolado local obrigatório.");
    }
    if (invalid(env.VITE_SUPABASE_URL) || !validUrl) {
        throw new Error("Build online bloqueado: VITE_SUPABASE_URL ausente ou inválida.");
    }
    if (invalid(env.VITE_SUPABASE_PUBLISHABLE_KEY)) {
        throw new Error("Build online bloqueado: VITE_SUPABASE_PUBLISHABLE_KEY ausente ou inválida.");
    }
    const vapid = env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY?.trim();
    if (invalid(vapid) || !/^[A-Za-z0-9_-]+$/.test(vapid ?? "")) {
        throw new Error("Build online bloqueado: VITE_WEB_PUSH_VAPID_PUBLIC_KEY ausente ou inválida.");
    }
    const bytes = Buffer.from(vapid!, "base64url");
    if (bytes.length !== 65 || bytes[0] !== 4) {
        throw new Error("Build online bloqueado: VITE_WEB_PUSH_VAPID_PUBLIC_KEY deve ser uma chave pública P-256.");
    }
}
