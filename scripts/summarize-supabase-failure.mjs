import {readFileSync} from "node:fs";

const path = process.argv[2];
if (!path) throw new Error("A private runner log path is required.");
const lines = readFileSync(path, "utf8").split(/\r?\n/);
const relevant = lines.filter((line) => /error|failed|fatal|panic|unhealthy|timed? out|denied|cannot|could not|unable/i.test(line));
const redact = (line) => line
  .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
  .replace(/\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\b/g, "[redacted-jwt]")
  .replace(/\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+\b/g, "[redacted-supabase-key]")
  .replace(/\b(password|token|secret|api[_-]?key)(\s*[:=]\s*)[^\s,;]+/gi, "$1$2[redacted]")
  .replace(/https?:\/\/[^\s"'<>]+/g, (value) => {
    try { const url = new URL(value); return `${url.protocol}//${url.host}${url.pathname}`; } catch { return "[redacted-url]"; }
  })
  .replace(/\b[A-Za-z0-9_-]{48,}\b/g, "[redacted-long-token]")
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
  .slice(0, 700);
const safe = relevant.slice(-20).map(redact);
if (safe.length) console.log(safe.join("\n"));
else console.log("No recognized safe diagnostic lines were found; raw log was withheld.");
