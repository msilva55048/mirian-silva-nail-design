const SHA256 = /^[0-9a-f]{64}$/i;

export function classifyMirianAiEdgeReadiness({status, body, sourceDigestHeader, versionHeader}) {
  const bodyDigest = typeof body?.mirian_ai_source_sha256 === "string" ? body.mirian_ai_source_sha256 : null;
  const hasSourceIdentity = Boolean(bodyDigest || sourceDigestHeader);
  if (status === 502 && !hasSourceIdentity) return "retry-cold-gateway";
  if (status !== 200) return "http-error";
  if (!body || typeof body !== "object" || Array.isArray(body)) return "invalid-response";
  if (typeof body.reply !== "string" || !body.reply.trim() || !Array.isArray(body.proposals) || !Array.isArray(body.links)) return "invalid-response";
  if (!SHA256.test(bodyDigest ?? "") || bodyDigest !== sourceDigestHeader) return "source-identity-mismatch";
  if (typeof body.mirian_ai_version !== "string" || !body.mirian_ai_version || body.mirian_ai_version !== versionHeader) return "version-identity-mismatch";
  return "ready";
}
