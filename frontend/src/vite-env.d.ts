/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_MAINTENANCE_MODE?: string;
    readonly VITE_WEB_PUSH_VAPID_PUBLIC_KEY?: string;
    readonly VITE_SUPABASE_URL: string;
    readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
    readonly VITE_MIRIAN_AI_FUNCTION_URL?: string;
    readonly VITE_MIRIAN_AI_EXPECTED_SHA256?: string;
    readonly VITE_MIRIAN_AI_EXPECTED_VERSION?: string;
    readonly VITE_MIRIAN_AI_FRONTEND_VERSION?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
