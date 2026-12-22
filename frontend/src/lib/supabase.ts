import { createClient } from "@supabase/supabase-js";
import { readOnlyDoorFetch } from "./readOnlyDoor";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const supabaseHostname = (() => { try { return new URL(supabaseUrl).hostname; } catch { return ""; } })();
export const isMirianAiProductionTarget = supabaseHostname === "gnayogtvonxzbmtpabbc.supabase.co";
export const mirianAiFrontendVersion = import.meta.env.VITE_MIRIAN_AI_FRONTEND_VERSION || "local-uncommitted";
export const mirianAiIsolatedMode = import.meta.env.VITE_MIRIAN_AI_ENVIRONMENT === "isolated";
// Porta de teste: só no servidor de desenvolvimento e só contra o projeto real, sem gravação.
export const readOnlyDoor = import.meta.env.DEV && isMirianAiProductionTarget && import.meta.env.VITE_MIRIAN_AI_ENVIRONMENT === "porta-consulta";
const configuredFunctionUrl = import.meta.env.VITE_MIRIAN_AI_FUNCTION_URL?.trim() || null;
export const mirianAiFunctionUrl = readOnlyDoor ? "/mirian-ai-local" : configuredFunctionUrl;

if (import.meta.env.VITE_MIRIAN_AI_ENVIRONMENT !== "production" && !mirianAiIsolatedMode && !readOnlyDoor) {
    throw new Error("Defina explicitamente o ambiente isolado antes de executar esta branch.");
}

if (mirianAiIsolatedMode && !(supabaseHostname === "localhost" || supabaseHostname === "127.0.0.1" || supabaseHostname.endsWith(".localhost"))) {
    throw new Error("A homologação exige Supabase local isolado. A inicialização foi bloqueada para impedir acesso à produção.");
}

if (import.meta.env.VITE_MIRIAN_AI_ENVIRONMENT === "production" && !isMirianAiProductionTarget) {
    throw new Error("O ambiente de produção exige a URL do projeto de produção configurado.");
}

if (configuredFunctionUrl) {
    let functionHost = "";
    try { functionHost = new URL(configuredFunctionUrl).hostname; } catch { /* reject below */ }
    if (import.meta.env.VITE_MIRIAN_AI_ENVIRONMENT !== "production" ||
        !(functionHost === "localhost" || functionHost === "127.0.0.1" || functionHost.endsWith(".localhost"))) {
        throw new Error("A URL local da Mirian AI só pode ser usada no modo de teste local e em loopback.");
    }
}

if (!supabaseUrl || !supabaseKey) {
    throw new Error(
        "As variáveis do Supabase não foram configuradas no arquivo .env.",
    );
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
    ...(readOnlyDoor ? {global: {fetch: readOnlyDoorFetch}} : {}),
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
    },
});
