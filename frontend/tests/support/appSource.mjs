// Junta o código da tela (antes tudo ficava em App.tsx) para os testes que conferem o texto do código.
import {readFileSync, readdirSync} from "node:fs";

const root = new URL("../../src/", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const inFolder = (folder) => readdirSync(new URL(folder, root), {withFileTypes: true})
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => entry.isDirectory() ? inFolder(`${folder}${entry.name}/`) : [read(folder + entry.name)]);

function area(name, extra) {
    const folder = `features/${name}/`;
    return [...extra.map((file) => read(folder + file)), ...inFolder(`${folder}styles/`), ...inFolder(`${folder}state/`), ...inFolder(`${folder}hooks/`), ...inFolder(`${folder}views/`)];
}

export const appSource = [
    read("App.tsx"),
    ...["platform", "calendar", "accessMode", "signupErrors", "hooks/useCloseOverlayOnBrowserBack"].map((file) => read(`shared/${file}.ts`)),
    ...area("public", ["publicStartup.ts", "types.ts", "referralCode.ts", "PublicSite.tsx"]),
    ...area("admin", ["scheduleConfig.ts", "clientReactivation.ts", "AdminPanel.tsx"]),
].join("\n").replace(/^export (?=(?:async )?function |const |type )/gm, "");

export const appStyles = inFolder("styles/app/").join("\n");
