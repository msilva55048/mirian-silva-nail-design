import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {appSource} from "./support/appSource.mjs";

const source = appSource;

test("TOKEN_REFRESHED não reinicializa Cliente nem ADM", () => {
  assert.equal((source.match(/event === "TOKEN_REFRESHED"\) return;/g) ?? []).length, 2);
  assert.doesNotMatch(source, /controllerchange[\s\S]*location\.reload/);
});
