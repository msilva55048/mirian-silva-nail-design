import { writesEnabled } from "../_shared/consultOnly.ts";
import { UTF8_JSON } from "../_shared/responseEncoding.ts";
import {
  digestMirianAiSourceRows,
  runtimeVersionFromSource,
  sourceReadFailureCode,
} from "../_shared/sourceIdentity.ts";
import {
  MIRIAN_AI_SOURCE_FINGERPRINT_SHA256,
  MIRIAN_AI_SOURCE_MANIFEST,
} from "../sourceFingerprint.ts";

export const allowedOrigins = new Set([
  "https://agendamentosmiriansilva.com.br",
  "https://192.168.2.153:5173",
  "https://www.agendamentosmiriansilva.com.br",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5180",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:5180",
]);
export const corsHeaders = {
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-client-info, x-region, x-mirian-ai-local-rag-trace",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": UTF8_JSON,
};
export const READ_ONLY_REAL_DATA_TEST = Deno.env.get("MIRIAN_AI_READ_ONLY_REAL_DATA_TEST") === "true";
// Primeira versão em produção: só consulta. Gravar exige MIRIAN_AI_WRITES_ENABLED=true.
export const WRITES_ENABLED = writesEnabled(Deno.env.get("MIRIAN_AI_WRITES_ENABLED"));
// Gravar libera somente o que as regras entendem. O fluxo antigo (modelo e demais
// ferramentas) continua fechado, salvo liberação explícita em separado.
export const RULES_ONLY = Deno.env.get("MIRIAN_AI_FULL_PIPELINE") !== "true";
export const NOT_YET_REPLY = "Ainda não sei fazer isso. Nada foi alterado. Tire um print desta conversa e me envie, para eu aprender. Se precisar agora, use os botões do painel.";
export const RULE_ACTIONS = new Set([
  "create_client", "create_appointment", "update_appointment", "cancel_appointment", "delete_appointment",
  "set_appointment_paid", "swap_appointments", "create_waitlist_request", "cancel_waitlist_request",
  "create_schedule_block", "remove_schedule_block", "set_schedule_time_override", "create_service",
  "update_service", "delete_service", "update_client_profile", "hide_client_from_admin_list",
]);
const runtimeVersionMarker = Deno.env.get("MIRIAN_AI_FUNCTION_VERSION") ?? "";
export let localSupabaseRuntime = false;
try {
  const supabaseHost = new URL(Deno.env.get("SUPABASE_URL") ?? "").hostname;
  localSupabaseRuntime = [
    "127.0.0.1",
    "localhost",
    "kong",
    "supabase_kong",
    "host.docker.internal",
  ].includes(supabaseHost);
} catch {
  // Runtime source identity is optional outside the known local homologation runtime.
}
export let MIRIAN_AI_SOURCE_DIGEST: string | null = null;
export let MIRIAN_AI_SOURCE_IDENTITY_STATUS = "not-applicable";
if (
  READ_ONLY_REAL_DATA_TEST || localSupabaseRuntime ||
  runtimeVersionMarker.startsWith("a8fea356") ||
  runtimeVersionMarker.startsWith("worktree-a8fea356-")
) {
  try {
    // Edge Runtime does not support Deno.readDir for a mounted source tree.
    // Recompute the canonical worktree manifest digest in this running worker
    // using WebCrypto, and fail closed if it differs from the generated value.
    const runtimeManifestDigest = await digestMirianAiSourceRows(
      MIRIAN_AI_SOURCE_MANIFEST.split("\n"),
    );
    if (runtimeManifestDigest !== MIRIAN_AI_SOURCE_FINGERPRINT_SHA256) {
      throw new Error("source_manifest_digest_mismatch");
    }
    MIRIAN_AI_SOURCE_DIGEST = runtimeManifestDigest;
    MIRIAN_AI_SOURCE_IDENTITY_STATUS = "verified-manifest-runtime-computed";
  } catch (error) {
    // A local runtime must fail closed instead of presenting an expected
    // worktree manifest as proof when its loaded source tree is unreadable.
    MIRIAN_AI_SOURCE_DIGEST = null;
    MIRIAN_AI_SOURCE_IDENTITY_STATUS = `unverified-source-read-failed:${sourceReadFailureCode(error)}`;
  }
}
export const effectiveRuntimeVersion = runtimeVersionFromSource(
  runtimeVersionMarker,
  MIRIAN_AI_SOURCE_DIGEST,
  localSupabaseRuntime,
);

if (READ_ONLY_REAL_DATA_TEST) {
  const proxyValue = Deno.env.get("HTTPS_PROXY") ?? Deno.env.get("HTTP_PROXY") ?? "";
  let proxyHost: string | null = null;
  let proxyPort: string | null = null;
  try {
    const proxyUrl = new URL(proxyValue);
    proxyHost = proxyUrl.hostname;
    proxyPort = proxyUrl.port || null;
  } catch {
    // Log only whether a parseable proxy exists, never its credentials or URL.
  }
  console.log("MIRIAN_AI_READ_ONLY_NETWORK_PATH", JSON.stringify({
    proxyConfigured: Boolean(proxyHost),
    proxyHost,
    proxyPort,
    supabaseHost: Deno.env.get("SUPABASE_URL") ? new URL(Deno.env.get("SUPABASE_URL")!).hostname : null,
  }));
}
