import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {isReadOnlyDoorRequestAllowed} from "../src/lib/readOnlyDoor.ts";

const base = "https://projeto.supabase.co";
const allowed = (method, path) => isReadOnlyDoorRequestAllowed(method, base + path);

test("a porta de teste lê dados e permite entrar", () => {
    assert.equal(allowed("GET", "/rest/v1/appointments?select=id"), true);
    assert.equal(allowed("POST", "/auth/v1/token?grant_type=password"), true);
    assert.equal(allowed("POST", "/rest/v1/rpc/admin_list_schedule_blocks"), true);
    assert.equal(allowed("POST", "/auth/v1/logout?scope=local"), true);
});

test("a porta de teste recusa toda gravação", () => {
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
        assert.equal(allowed(method, "/rest/v1/appointments"), false, method);
        assert.equal(allowed(method, "/rest/v1/schedule_blocks"), false, method);
    }
    for (const path of [
        "/rest/v1/rpc/admin_reschedule_appointment", "/rest/v1/rpc/admin_delete_appointment",
        "/rest/v1/rpc/admin_transfer_appointment_to_client", "/rest/v1/rpc/mark_appointment_confirmation_sent",
        "/functions/v1/admin-web-push", "/functions/v1/admin-reset-client-password", "/functions/v1/mirian-ai",
        "/auth/v1/logout?scope=global", "/auth/v1/logout", "/auth/v1/signup", "/auth/v1/recover",
        "/storage/v1/object/client-profile-photos/a.jpg",
    ]) assert.equal(allowed("POST", path), false, path);
    assert.equal(allowed("PUT", "/auth/v1/user"), false);
});

test("a porta só liga no servidor de desenvolvimento", async () => {
    const source = await readFile(new URL("../src/lib/supabase.ts", import.meta.url), "utf8");
    assert.match(source, /readOnlyDoor = import\.meta\.env\.DEV && isMirianAiProductionTarget && /);
    assert.match(source, /readOnlyDoor \? \{global: \{fetch: readOnlyDoorFetch\}\}/);
});
