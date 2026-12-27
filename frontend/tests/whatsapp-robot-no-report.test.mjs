import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync, readdirSync} from "node:fs";

test("o robô não manda mais o relatório da agenda", () => {
    const folder = new URL("../supabase/functions/whatsapp-robot/", import.meta.url);
    const code = readdirSync(folder).filter((file) => file.endsWith(".ts")).map((file) => readFileSync(new URL(file, folder), "utf8")).join("\n");
    assert.doesNotMatch(code, /runReport|reportMessage|relatorio_agenda|whatsapp_robot_report|"report"|"report-test"/);
});
