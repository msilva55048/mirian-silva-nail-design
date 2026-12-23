import { type SupabaseClient } from "@supabase/supabase-js";
import { READ_ONLY_REAL_DATA_TEST } from "./runtime.ts";

function safeJwtClaims(token: string) {
  try {
    const segment = token.split(".")[1];
    if (!segment) return null;
    const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="))) as Record<string, unknown>;
    return {
      audience: typeof claims.aud === "string" ? claims.aud : null,
      role: typeof claims.role === "string" ? claims.role : null,
      issuedAt: typeof claims.iat === "number" ? claims.iat : null,
      expiresAt: typeof claims.exp === "number" ? claims.exp : null,
    };
  } catch {
    return null;
  }
}

export function authRequestDiagnostic(request: Request, token: string) {
  if (!READ_ONLY_REAL_DATA_TEST) return;
  const authorization = request.headers.get("authorization") ?? "";
  console.log("MIRIAN_AI_AUTH_REQUEST", JSON.stringify({
    method: request.method,
    origin: request.headers.get("origin"),
    authorizationPresent: Boolean(authorization),
    authorizationScheme: authorization.match(/^([^\s]+)/)?.[1]?.toLowerCase() ?? null,
    apiKeyPresent: Boolean(request.headers.get("apikey")),
    ...safeJwtClaims(token),
  }));
}

export async function checkRateLimit(client: SupabaseClient, userId: string) {
  if (READ_ONLY_REAL_DATA_TEST) return;
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count, error } = await client.from("mirian_ai_operation_logs").select(
    "id",
    { count: "exact", head: true },
  )
    .eq("actor_user_id", userId).eq("event_type", "chat").gte(
      "created_at",
      since,
    );
  if (error) throw error;
  if ((count ?? 0) >= 12) {
    throw new Error(
      "Você atingiu o limite temporário de comandos. Aguarde um minuto e tente novamente.",
    );
  }
}
