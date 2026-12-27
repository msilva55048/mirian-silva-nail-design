import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";

test("o calendário da cliente cabe dentro do card em tela estreita", () => {
    const css = readFileSync(new URL("../src/styles/app/15-cliente-agendamento.css", import.meta.url), "utf8");
    assert.match(css, /\.client-week-picker \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    assert.match(css, /\.client-month-calendar__grid \{[^}]*repeat\(7, minmax\(0, 1fr\)\) !important/);
    assert.match(css, /\.client-month-calendar__day \{[^}]*min-width: 0 !important/);
});
