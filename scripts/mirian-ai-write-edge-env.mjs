import {readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
const [statusPath, outputPath] = process.argv.slice(2);
if (!statusPath || !outputPath || !path.resolve(outputPath).startsWith(path.resolve(process.env.RUNNER_TEMP ?? "") + path.sep)) throw new Error("Edge environment must stay under RUNNER_TEMP.");
const vars = Object.fromEntries(readFileSync(statusPath, "utf8").split(/\r?\n/).filter(Boolean).map((line) => { const i = line.indexOf("="); return i < 0 ? ["", ""] : [line.slice(0, i).trim(), line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "")]; }));
const values = {SUPABASE_URL: vars.API_URL ?? vars.SUPABASE_URL, SUPABASE_ANON_KEY: vars.ANON_KEY ?? vars.PUBLISHABLE_KEY ?? vars.SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY: vars.SERVICE_ROLE_KEY ?? vars.SUPABASE_SERVICE_ROLE_KEY,
  MIRIAN_AI_FUNCTION_VERSION: process.env.GITHUB_SHA ?? "local-source", CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN, MIRIAN_AI_PROVIDER: "cloudflare-workers-ai", MIRIAN_AI_MODEL: "@cf/zai-org/glm-4.7-flash", MIRIAN_AI_EMBEDDING_MODEL: "@cf/baai/bge-m3"};
if (Object.values(values).some((value) => !value)) throw new Error("Required isolated Edge Function environment is incomplete.");
const content = Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n") + "\n";
writeFileSync(outputPath, content, {mode: 0o600, flag: "wx"});
for (const value of Object.values(values)) console.log(`::add-mask::${value}`);
console.log("Private Edge Function environment file prepared.");
