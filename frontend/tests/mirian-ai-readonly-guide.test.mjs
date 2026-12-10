import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const guide = await readFile(new URL("../src/readOnlyGuide/main.tsx", import.meta.url), "utf8");
const edge = await readFile(new URL("../supabase/functions/mirian-ai/index.ts", import.meta.url), "utf8");

test("real-data guide pins production Auth and calls only loopback Edge", () => {
  assert.match(guide, /gnayogtvonxzbmtpabbc\.supabase\.co/);
  assert.match(guide, /http:\/\/127\.0\.0\.1:8000/);
  assert.match(guide, /persistSession:\s*false/);
  assert.match(guide, /signOut\(\{ scope: "local" \}\)/);
  assert.match(guide, /detectSessionInUrl:\s*false/);
  assert.doesNotMatch(guide, /localStorage|sessionStorage|\.from\s*\(/);
  assert.doesNotMatch(guide, /src\/main\.tsx|\/admin/);
  assert.match(guide, /mode:\s*"auth_probe"/);
  assert.match(guide, /mode:\s*"chat"/);
});

test("read-only Edge branch verifies admin then returns before ledger and regular tools", () => {
  const guard = edge.search(/if \(READ_ONLY_REAL_DATA_TEST\)\s*\{\s*if \(body\.mode === "auth_probe"\)/);
  const ledger = edge.indexOf("start_mirian_ai_command");
  assert.notEqual(guard, -1);
  assert.ok(ledger > guard);
  assert.match(edge.slice(guard, ledger), /isReadOnlyToolAllowed\(plan\.name,\s*plan\.args\)/);
  assert.match(edge.slice(guard, ledger), /auth_probe/);
});
