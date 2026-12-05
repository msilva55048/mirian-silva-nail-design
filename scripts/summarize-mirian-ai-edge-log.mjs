import {readFile} from "node:fs/promises";

const file = process.argv[2];
let raw = "";
try { raw = await readFile(file, "utf8"); } catch {
  console.log(JSON.stringify({edgeLogPresent: false}));
  process.exit(0);
}
const text = raw.toLowerCase();
const lines = text.split(/\\r?\\n/);
const errorLines = lines.filter((line) => /error|exception|failed|failure|panic/.test(line));
const recent = errorLines.slice(-80).join("\\n");
const classify = {
  denoException: /uncaught|exception|panic|worker boot error/.test(recent),
  functionLoadFailure: /failed to load|module.*(error|not found)|compile.*(error|failed)/.test(recent),
  providerUnauthorized: /workers ai.*(401|403)|invalid.*(api )?token|unauthorized|forbidden/.test(recent),
  providerModelUnavailable: /model.*(not found|unavailable|unsupported)/.test(recent),
  providerRateLimited: /429|rate limit|too many requests/.test(recent),
  providerUpstreamFailure: /workers ai.*(5[0-9][0-9])|upstream|fetch failed|connection reset/.test(recent),
  providerNetworkFailure: /enotfound|dns|name resolution|network is unreachable/.test(recent),
  databaseFailure: /postgrest|database|postgres|connection refused/.test(recent),
  jwtFailure: /jwt|invalid.*session|auth.*failed/.test(recent),
};
console.log(JSON.stringify({edgeLogPresent: true, errorLineCount: errorLines.length, signals: classify}));
