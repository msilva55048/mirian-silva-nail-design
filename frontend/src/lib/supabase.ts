import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
    throw new Error(
        "As variáveis do Supabase não foram configuradas no arquivo .env.",
    );
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
    },
});

// Mirian IA publicada somente para consulta.
export const mirianAiFrontendVersion = "producao-consulta";
export const mirianAiIsolatedMode = false as boolean;
export const readOnlyDoor = false as boolean;
export const mirianAiFunctionUrl = null as string | null;
