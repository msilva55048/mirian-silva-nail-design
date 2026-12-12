import assert from "node:assert/strict";
import {readdir, readFile} from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const functionsRoot = path.join(frontendRoot, "supabase/functions");
const commonMojibake = /(?:Ã[\u0080-\u00BF]|Â[\u0080-\u00BF]|â€[\u0080-\u00BF]|â€™|â€œ|â€“|â€”)/u;

function containsCommonMojibake(text) {
  return commonMojibake.test(text);
}

async function sourceFiles(directory) {
  const entries = await readdir(directory, {withFileTypes: true});
  const nested = await Promise.all(entries.map(async (entry) => {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.endsWith("_test") || entry.name === "tests") return [];
      return sourceFiles(filename);
    }
    return /\.(?:ts|tsx|js|mjs)$/.test(entry.name) ? [filename] : [];
  }));
  return nested.flat();
}

test("Mirian AI runtime source is valid UTF-8 without replacement or common mojibake", async () => {
  const files = await sourceFiles(functionsRoot);
  assert.ok(files.length > 0, "Expected runtime sources to scan.");
  for (const filename of files) {
    const bytes = await readFile(filename);
    const text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
    assert.equal(text.includes("\uFFFD"), false, `${filename} contains U+FFFD.`);
    assert.equal(containsCommonMojibake(text), false, `${filename} contains mojibake.`);
  }
});

test("UTF-8 source encoding distinguishes Portuguese accents from decoded mojibake", () => {
  assert.equal(containsCommonMojibake("NÃO CONFIÁVEL; informações, atenção e horários."), false);
  assert.equal(containsCommonMojibake("informaÃ§Ãµes"), true);
  assert.equal(containsCommonMojibake("preÃ§o â€” atualizado"), true);
});

test("documented schedule guidance preserves the Portuguese word horários", async () => {
  const knowledge = await readFile(path.join(functionsRoot, "_shared/knowledge.ts"), "utf8");
  assert.match(knowledge, /grade semanal, horários e expediente/);
});

test("next appointment answer uses only the requested name, service, date and time format", async () => {
  const formatter = await readFile(path.join(functionsRoot, "_shared/responseFormatter.ts"), "utf8");
  assert.match(formatter, /return `\$\{name\} — \$\{service\} — \$\{formatDate\(date\)\} às \$\{time\.slice\(0, 5\)\}`/);
});
