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
    assert.match(modal, /if \(consent \|\| birthDate\) setPending/);
});

test("sem a data de nascimento não há aceite", async () => {
    const db = new PGlite();
    await db.exec(`
        create role anon; create role authenticated;
        create schema auth;
        create function auth.uid() returns uuid language sql as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
        create table public.client_profiles (id uuid primary key, user_id uuid, whatsapp_opt_in boolean default false, whatsapp_opt_in_at timestamptz, whatsapp_opt_in_source text, whatsapp_opt_in_version int, whatsapp_opt_out_at timestamptz);
        create table public.client_anamnesis (client_id uuid unique, birth_date date, updated_at timestamptz);
    `);
    await db.exec(read("supabase/migrations/20261225233920_whatsapp_consent_requires_birth_date.sql"));
    const id = crypto.randomUUID();
    await db.query("insert into client_profiles (id, user_id) values ($1, $1)", [id]);
    await db.query("select set_config('test.uid', $1, false)", [id]);
    const accept = async () => (await db.query("select public.accept_whatsapp_reminders() as ok")).rows[0].ok;
    assert.equal(await accept(), false);
    await db.query("insert into client_anamnesis (client_id) values ($1)", [id]);
    assert.equal(await accept(), false);
    await db.query("update client_anamnesis set birth_date = '1970-03-05'");
    assert.equal(await accept(), true);
    await db.close();
});

test("a janela exige a data antes de aceitar", () => {
    const modal = read("src/features/public/views/WhatsAppConsentModal.tsx");
    assert.match(modal, /if \(birthDate && !iso\) \{/);
    assert.match(modal, /if \(!active \|\| birth === undefined\) return;/);
});

test("a janela não tem como recusar nem fechar", () => {
    const modal = read("src/features/public/views/WhatsAppConsentModal.tsx");
    assert.doesNotMatch(modal, /Agora não|Fechar aviso|postpone/);
    assert.match(modal, /disabled=\{saving \|\| \(birthDate && !parseBirthDate\(birthDraft\)\)\}/);
});

test("a janela trava o site inteiro, em qualquer tela da cliente", () => {
    const site = read("src/features/public/PublicSite.tsx");
    assert.match(site, /\n {20}<WhatsAppConsentModal userId=\{clientUserId\}\/>/);
    assert.doesNotMatch(site, /&& \(\s*<WhatsAppConsentModal/);
    assert.match(read("src/features/public/views/WhatsAppConsentModal.tsx"), /className="client-reminder-overlay" style=\{\{zIndex: 30000\}\}/);
});
