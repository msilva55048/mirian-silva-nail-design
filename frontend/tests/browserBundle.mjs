// Build the real Vite entry and serve it through Playwright route.fulfill.
// This keeps browser rendering real while avoiding loopback sockets that this
// managed Chromium sandbox denies.
import {readdir, readFile, mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {build} from "vite";

const frontend = fileURLToPath(new URL("..", import.meta.url));
const publicKey = Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url");

async function readTree(root, relative = "") {
    const result = new Map();
    for (const entry of await readdir(path.join(root, relative), {withFileTypes: true})) {
        const child = path.join(relative, entry.name);
        if (entry.isDirectory()) {
            for (const [key, value] of await readTree(root, child)) result.set(key, value);
        } else {
            const key = `/${child.replaceAll("\\", "/")}`;
            result.set(key, {body: await readFile(path.join(root, child)), contentType: ({".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2"})[path.extname(child)] ?? "application/octet-stream"});
        }
    }
    return result;
}

export async function readBrowserBundleDirectory(outDir, entryPath = "/index.html") {
    const files = await readTree(outDir);
    const htmlPaths = [...files.keys()].filter((name) => name.endsWith(".html"));
    if (!htmlPaths.length) throw new Error("The browser test bundle has no HTML entry.");
    return {files, entryPath: files.has(entryPath) ? entryPath : htmlPaths[0]};
}

export async function buildBrowserBundle({entry, apiUrl = "http://mirian-ai-test.localhost:54321", publishableKey = "sb_publishable_synthetic_test_key"} = {}) {
    process.env.VITE_MIRIAN_AI_ENVIRONMENT = "isolated";
    process.env.VITE_MIRIAN_AI_WRITES_ENABLED = "true";
    process.env.VITE_MIRIAN_AI_FRONTEND_VERSION = "browser-mock";
    process.env.VITE_SUPABASE_URL = apiUrl;
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = publishableKey;
    process.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY = publicKey;
    process.env.VITE_MAINTENANCE_MODE = "false";
    const outDir = await mkdtemp(path.join(tmpdir(), "mirian-ai-browser-bundle-"));
    const rollupOptions = entry ? {input: {fixture: path.resolve(frontend, entry)}} : undefined;
    await build({
        root: frontend,
        configFile: path.join(frontend, "vite.config.ts"),
        mode: "production",
        build: {outDir, emptyOutDir: true, ...(rollupOptions ? {rollupOptions} : {})},
    });
    const result = await readBrowserBundleDirectory(outDir);
    const entryPath = entry ? [...result.files.keys()].find((name) => name.endsWith(path.basename(entry))) ?? result.entryPath : result.entryPath;
    return {...result, entryPath, apiUrl: process.env.VITE_SUPABASE_URL};
}

export async function fulfillBrowserBundle(route, origin, bundle) {
    const url = new URL(route.request().url());
    if (url.origin !== origin) throw new Error("Refusing to serve a non-local test URL as an application asset.");
    const file = bundle.files.get(decodeURIComponent(url.pathname)) ?? bundle.files.get(bundle.entryPath);
    if (!file) return route.fulfill({status: 404, body: "Not found"});
    return route.fulfill({status: 200, contentType: file.contentType, headers: {"Cache-Control": "no-store"}, body: file.body});
}
