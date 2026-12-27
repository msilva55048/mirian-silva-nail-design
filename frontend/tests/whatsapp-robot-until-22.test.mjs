import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync, readdirSync} from "node:fs";

test("o robô verifica das 8h às 21h50 de Brasília (11h às 00h50 UTC)", () => {
    const folder = new URL("../supabase/migrations/", import.meta.url);
    const last = readdirSync(folder).sort().map((file) => readFileSync(new URL(file, folder), "utf8"))
        .filter((sql) => sql.includes("'whatsapp-robot-daily'")).at(-1);
    assert.match(last, /'\*\/10 0,11-23 \* \* \*'/);
});
