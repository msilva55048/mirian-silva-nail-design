import {readFileSync, writeFileSync} from "node:fs";
import path from "node:path";

const [statusPath, outputPath] = process.argv.slice(2);
const runnerTemp = path.resolve(process.env.RUNNER_TEMP ?? "");
if (!statusPath || !outputPath || !runnerTemp || !path.resolve(outputPath).startsWith(runnerTemp + path.sep)) {
  throw new Error("Edge smoke environment must stay under RUNNER_TEMP.");
}
const vars = Object.fromEntries(readFileSync(statusPath, "utf8").split(/\r?\n/).filter(Boolean).map((line) => {
  const index = line.indexOf("=");
  return index < 0 ? ["", ""] : [line.slice(0, index).trim(), line.slice(index + 1).trim().replace(/^['"]|['"]$/g, "")];
}));
const values = {
  SUPABASE_URL: vars.API_URL ?? vars.SUPABASE_URL,
  SUPABASE_ANON_KEY: vars.ANON_KEY ?? vars.PUBLISHABLE_KEY ?? vars.SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: vars.SERVICE_ROLE_KEY ?? vars.SUPABASE_SERVICE_ROLE_KEY,
  MIRIAN_AI_FUNCTION_VERSION: process.env.GITHUB_SHA ?? "local-source",
};
// Só este ambiente descartável libera gravação, para testar a confirmação de propostas.
const flags = {MIRIAN_AI_WRITES_ENABLED: "true"};
if (Object.values(values).some((value) => !value)) throw new Error("Local Supabase auth settings are incomplete.");
writeFileSync(outputPath, Object.entries({...values, ...flags}).map(([key, value]) => `${key}=${value}`).join("\n") + "\n", {mode: 0o600, flag: "wx"});
for (const value of Object.values(values)) console.log(`::add-mask::${value}`);
console.log("Private Edge smoke environment prepared.");
