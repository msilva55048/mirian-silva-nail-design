import assert from "node:assert/strict";
import {test} from "node:test";
import {appSource} from "./support/appSource.mjs";

test("no painel, a barra da data de nascimento entra sozinha", () => {
    assert.match(appSource, /updateClientAnamnesisField\(\s*"birthDate",\s*maskBirthDate\(event\.target\.value\)/);
});
