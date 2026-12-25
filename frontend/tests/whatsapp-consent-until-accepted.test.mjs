import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("o aviso aparece até a cliente aceitar o texto atual", async () => {
    const db = new PGlite();
    await db.exec(`
        create schema auth;
        create function auth.uid() returns uuid language sql as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
        create table public.client_profiles (user_id uuid, whatsapp_opt_in boolean, whatsapp_opt_in_version int, whatsapp_opt_out_at timestamptz);
    `);
    await db.exec(read("supabase/migrations/20261225120836_whatsapp_consent_until_accepted.sql"));
    const asks = async (optIn, version, optOut = null) => {
        const id = crypto.randomUUID();
        await db.query("insert into client_profiles values ($1, $2, $3, $4)", [id, optIn, version, optOut]);
        await db.query("select set_config('test.uid', $1, false)", [id]);
        return (await db.query("select public.should_ask_whatsapp_opt_in() as ask")).rows[0].ask;
    };
    assert.equal(await asks(false, null), true);
    assert.equal(await asks(true, 1), true);
    assert.equal(await asks(true, 3), false);
    assert.equal(await asks(false, null, "2026-12-01"), false);
    await db.close();
});

test("o aviso volta em toda entrada enquanto faltar o aceite ou o aniversário", () => {
    const modal = read("src/features/public/views/WhatsAppConsentModal.tsx");
    assert.doesNotMatch(modal, /localStorage|snooze/i);
    assert.match(modal, /const birthDate = birth === null;/);
    assert.match(modal, /if \(active && \(consent \|\| birthDate\)\) setPending/);
});
