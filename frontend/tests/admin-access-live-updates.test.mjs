import assert from "node:assert/strict";
import {readdirSync, readFileSync} from "node:fs";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("acesso de administradora vem só da lista, nunca do e-mail", async () => {
    const migration = readdirSync(new URL("../supabase/migrations", import.meta.url)).find((name) => name.endsWith("_admin_access_only_by_list.sql"));
    assert.ok(migration, "migration do acesso de administradora");
    const db = new PGlite();
    await db.exec(`
        create schema auth;
        create function auth.uid() returns uuid language sql as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
        create function auth.jwt() returns jsonb language sql as $f$ select jsonb_build_object('email', current_setting('test.email', true)) $f$;
        create table public.admin_users (user_id uuid primary key);
        create function public.is_admin() returns boolean language sql stable as $f$ select exists (select 1 from public.admin_users where user_id = auth.uid()) $f$;
        insert into public.admin_users values ('11111111-1111-4111-8111-111111111111');
    `);
    await db.exec(read(`supabase/migrations/${migration}`));
    const isAdmin = async (uid, email) => {
        await db.query("select set_config('test.uid', $1, false), set_config('test.email', $2, false)", [uid, email]);
        return (await db.query("select public.is_mirian_admin() as ok")).rows[0].ok;
    };
    assert.equal(await isAdmin("11111111-1111-4111-8111-111111111111", "qualquer@exemplo.com"), true);
    assert.equal(await isAdmin("22222222-2222-4222-8222-222222222222", "mirian201420@gmail.com"), false);
    await db.close();
});

test("lista de espera se atualiza sozinha sem depender de permissão de leitura na tabela", () => {
    for (const file of ["src/features/admin/SharedWaitlist.tsx", "src/features/public/hooks/useClientWaitlist.ts"]) {
        const source = read(file);
        assert.doesNotMatch(source, /table: "waiting_list_requests"/, file);
        assert.match(source, /window\.setInterval\([\s\S]*?30_?000\)/, file);
        assert.match(source, /window\.clearInterval\(/, file);
    }
    assert.doesNotMatch(read("src/features/admin/hooks/useAdminSession.ts"), /table: "schedule_blocks"/);
});
