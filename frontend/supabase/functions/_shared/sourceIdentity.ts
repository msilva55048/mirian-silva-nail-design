const encoder = new TextEncoder();

/** Source identity uses LF bytes on every OS so Git checkout settings cannot change it. */
export function canonicalizeSourceBytes(bytes: Uint8Array): Uint8Array {
  const canonical: number[] = [];
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] === 0x0d && bytes[index + 1] === 0x0a) continue;
    canonical.push(bytes[index]);
  }
  return new Uint8Array(canonical);
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const ownedBytes = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  ownedBytes.set(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", ownedBytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function compareOrdinal(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function sourceDigestFromVersionMarker(marker: string): string | null {
  const match = /^worktree-a8fea356-([0-9a-f]{64})$/i.exec(marker);
  return match?.[1]?.toLowerCase() ?? null;
}

export function runtimeVersionFromSource(
  marker: string,
  sourceDigest: string | null,
  localRuntime: boolean,
): string {
  if (localRuntime && sourceDigest && /^[0-9a-f]{64}$/i.test(sourceDigest)) {
    return `worktree-a8fea356-${sourceDigest.toLowerCase()}`;
  }
  if (localRuntime) return "local-source-unverified";
  return marker || "local-source";
}

/** Returns only a stable error type/code pair; never includes a path or message. */
export function sourceReadFailureCode(error: unknown): string {
  const safePart = (value: unknown): string =>
    typeof value === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(value)
      ? value
      : "unknown";
  if (!error || typeof error !== "object") return "unknown:unknown";
  const candidate = error as { name?: unknown; code?: unknown };
  return `${safePart(candidate.name)}:${safePart(candidate.code)}`;
}

export function resolveSourceFunctionsRoot(
  configuredRoot: string | undefined,
  moduleUrl: string,
  workingDirectory?: string,
): URL {
  const root = configuredRoot?.trim();
  if (!root) {
    const cwd = workingDirectory?.trim();
    if (cwd?.startsWith("/")) {
      const cwdUrl = new URL(`file://${cwd.replace(/\\/g, "/").replace(/\/+$/, "")}/`);
      return new URL("supabase/functions/", cwdUrl);
    }
    return new URL("../", moduleUrl);
  }
  if (/^file:/i.test(root)) {
    const url = new URL(root);
    if (!url.pathname.endsWith("/")) url.pathname += "/";
    return url;
  }
  if (!root.startsWith("/")) {
    throw new Error("MIRIAN_AI_SOURCE_ROOT must be an absolute mounted path or file URL.");
  }
  return new URL(`file://${root.replace(/\\/g, "/").replace(/\/+$/, "")}/`);
}

export async function digestMirianAiSourceRows(rows: string[]): Promise<string> {
  if (rows.length === 0 || rows.some((row) => !/^.+\|[0-9a-f]{64}$/i.test(row))) {
    throw new Error("Mirian AI source fingerprint manifest is malformed.");
  }
  return await sha256(encoder.encode(rows.join("\n")));
}

async function collectFiles(
  directory: URL,
  prefix: string,
  rows: string[],
): Promise<void> {
  const entries: Deno.DirEntry[] = [];
  for await (const entry of Deno.readDir(directory)) entries.push(entry);
  entries.sort((left, right) => compareOrdinal(left.name, right.name));

  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const path = new URL(`${encodeURIComponent(entry.name)}${entry.isDirectory ? "/" : ""}`, directory);
    if (entry.isSymlink) {
      throw new Error("Mirian AI source identity refuses symbolic links.");
    }
    if (entry.isDirectory) {
      await collectFiles(path, relative, rows);
    } else if (entry.isFile) {
      rows.push(`${relative}|${await sha256(canonicalizeSourceBytes(await Deno.readFile(path)))}`);
    }
  }
}

/** Hashes the Edge function, shared code, and Deno dependency configuration in stable path order. */
export async function computeMirianAiSourceDigest(functionsRoot: URL): Promise<string> {
  const rows: string[] = [];
  for (const directoryName of ["mirian-ai", "_shared"]) {
    const directory = new URL(`${directoryName}/`, functionsRoot);
    await collectFiles(directory, directoryName, rows);
  }
  for (const fileName of ["deno.json", "deno.lock"]) {
    rows.push(`${fileName}|${await sha256(canonicalizeSourceBytes(await Deno.readFile(new URL(fileName, functionsRoot))))}`);
  }
  return await digestMirianAiSourceRows(rows);
}
