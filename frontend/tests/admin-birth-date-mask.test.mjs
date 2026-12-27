import assert from "node:assert/strict";
import {test} from "node:test";
import {appSource} from "./support/appSource.mjs";
import {maskBirthDate} from "../src/features/public/birthDate.ts";

test("no painel, a barra da data de nascimento entra sozinha", () => {
    assert.equal(maskBirthDate("22091967"), "22/09/1967");
    assert.match(appSource, /updateClientAnamnesisField\(\s*"birthDate",\s*maskBirthDate\(event\.target\.value\)/);
});
