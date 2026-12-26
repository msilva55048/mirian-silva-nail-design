import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("menu da cliente marca a tela aberta e mantém o nome completo para leitor de tela", () => {
    const header = read("features/public/views/ClientHeader.tsx");
    for (const name of ["Meus agendamentos", "Meu perfil", "Lista de espera", "Indicar"]) assert.match(header, new RegExp(`fullName: "${name}"`));
    assert.match(header, /aria-current=\{isCurrent \? "page" : undefined\}/);
    assert.match(read("styles/app/38-cliente-rose.css"), /client-account-nav button\.is-active \{\s*background: var\(--rose\)/);
});

test("o tom rosé vale só para a área da cliente e é o último tema aplicado", () => {
    const css = read("styles/app/38-cliente-rose.css").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const selector of css.match(/^\s*#root[^{]*?(?=[,{])/gm)) assert.match(selector, /home--client-panel/);
    assert.match(read("App.css").trim().split("\n").at(-1), /38-cliente-rose\.css/);
});

test("no celular, os cartões do início se ajustam à altura da tela", () => {
    const css = read("styles/app/38-cliente-rose.css");
    assert.match(css, /\.services \.service-card \{\s*display: grid !important;/);
    assert.match(css, /font-size: clamp\(1rem, 2\.4dvh, 1\.35rem\)/);
});
