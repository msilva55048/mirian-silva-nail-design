import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {answer} from "../supabase/functions/whatsapp-robot/flow.ts";
import {runDaily, runReport} from "../supabase/functions/whatsapp-robot/daily.ts";

function daily(options = {}) {
    const sent = [], claims = new Set(), finished = [];
    return {sent, finished, ownerPhone: "5548900000000",
        confirmationQueue: async () => [{id: "a", clientName: "Ana Exemplo", serviceName: "Gel", date: "2027-01-04", time: "09:00:00", phone: "5548911112222"}],
        birthdays: async () => [{clientId: "c", name: "Bia Exemplo", phone: "5548933334444"}],
        report: async () => options.empty ? [] : [{name: "Ana", outcome: "waiting"}],
        birthdayFields: async () => options.fields === undefined ? 1 : options.fields,
        claim: async (...key) => claims.has(key.join()) ? null : (claims.add(key.join()), claims.size),
        finish: async (_, result) => finished.push(result.ok),
        send: async (phone, message) => { if (options.broken) throw new Error("rede"); sent.push([phone, message.template.name]); return {ok: true, wamid: "w"}; }};
}

test("envia confirmação e aniversário uma única vez", async () => {
    const s = daily();
    await runDaily(s, "2027");
    await runDaily(s, "2027");
    assert.deepEqual(s.sent, [["5548911112222", "confirmacao_agendamento"], ["5548933334444", "feliz_aniversario"]]);
});
test("aniversário espera a aprovação da Meta", async () => {
    const s = daily({fields: null});
    await runDaily(s, "2027");
    assert.deepEqual(s.sent.map(([, name]) => name), ["confirmacao_agendamento"]);
});
test("falha no envio fica registrada como falha", async () => {
    const s = daily({broken: true});
    assert.equal((await runDaily(s, "2027")).falhas, 2);
    assert.deepEqual(s.finished, [false, false]);
});
test("relatório vai para a Mirian uma vez, e não sai vazio", async () => {
    const s = daily();
    assert.equal((await runReport(s, "2027-01-04")).enviado, true);
    assert.equal((await runReport(s, "2027-01-04")).enviado, false);
    assert.deepEqual(s.sent, [["5548900000000", "relatorio_agenda"]]);
    assert.equal((await runReport(daily({empty: true}), "2027-01-04")).enviado, false);
});
test("no ar, escrever teste não reenvia agendamentos", async () => {
    const replies = await answer({id: "w", from: "5548911112222", reply: null, text: "teste"},
        {testing: false, ownerPhone: "5548900000000", claimGuide: async () => false, testBookings: async () => assert.fail("não pode consultar")});
    assert.deepEqual(replies, []);
});

test("banco: só quem aceitou entra, e a mensagem manual some só para ela", async () => {
    const db = new PGlite();
    await db.exec(`
        create role anon; create role authenticated; create role service_role;
        create function public.is_admin() returns boolean language sql as 'select true';
        create function public.list_client_available_starts(date, text, integer, uuid) returns table (start_time time) language sql as 'select null::time where false';
        create table public.client_profiles (id uuid primary key, user_id uuid, full_name text, phone text, whatsapp_opt_in boolean not null default false, whatsapp_opt_in_version int default 3, whatsapp_opt_out_at timestamptz);
        create table public.client_anamnesis (client_id uuid primary key, birth_date date);
        create table public.appointments (id uuid primary key, client_id uuid, client_name text, service_name text, duration_minutes int, appointment_date date, start_time time, status text, confirmation_sent_at timestamptz);
    `);
    const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
    await db.exec(migration("20261223185825_whatsapp_robot_test_mode.sql").split("-- Próximos horários")[0]);
    await db.exec("create function public.whatsapp_robot_free_slots(text, integer) returns int language sql as 'select 1'");
    await db.exec(migration("20261223191330_whatsapp_robot_real_test_bookings.sql"));
    await db.exec(migration("20261225120000_whatsapp_robot_production.sql"));
    const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
    for (const [n, name, optIn] of [[1, "Aceitou", true], [2, "Sem aceite", false]]) {
        await db.query("insert into client_profiles (id, user_id, full_name, phone, whatsapp_opt_in) values ($1, $1, $2, $3, $4)", [id(n), name, `(48) 99999-000${n}`, optIn]);
        await db.query("insert into client_anamnesis values ($1, (timezone('America/Sao_Paulo', now())::date - interval '28 years')::date)", [id(n)]);
        await db.query("insert into appointments values ($1, $1, $2, 'Gel', 120, timezone('America/Sao_Paulo', now())::date + 1, '09:00', 'pending', null)", [id(n), name]);
    }
    const names = async (sql) => (await db.query(sql)).rows.map((row) => row.client_name);
    const hidden = async () => (await db.query("select * from admin_whatsapp_robot_appointments() as t(id)")).rows.map((row) => row.id);
    assert.deepEqual(await names("select client_name from whatsapp_robot_confirmation_queue()"), []);
    assert.deepEqual(await hidden(), []);
    await db.exec("update whatsapp_robot_settings set mode = 'on'");
    assert.deepEqual(await names("select client_name from whatsapp_robot_confirmation_queue()"), ["Aceitou"]);
    assert.deepEqual(await names("select client_name from whatsapp_robot_birthdays()"), ["Aceitou"]);
    await db.query("insert into whatsapp_robot_sends (kind, ref, target, wamid, ok) select 'confirmation', id::text, appointment_date::text || ' ' || start_time::text, 'w1', true from appointments where id = $1", [id(1)]);
    assert.deepEqual(await hidden(), [id(1)]);
    assert.deepEqual((await db.query("select * from whatsapp_robot_report(timezone('America/Sao_Paulo', now())::date + 1)")).rows, [{name: "Aceitou", outcome: "waiting"}]);
    await db.exec("insert into whatsapp_robot_messages (direction, wamid, phone, kind, status) values ('out', 'w1', 'x', 'template', 'failed')");
    assert.deepEqual(await hidden(), []);
    await db.exec("update client_profiles set whatsapp_opt_in_version = 1");
    assert.deepEqual(await names("select client_name from whatsapp_robot_birthdays()"), []);
    await db.exec("update client_profiles set whatsapp_opt_in = true");
    assert.deepEqual(await names("select client_name from whatsapp_robot_confirmation_queue()"), ["Sem aceite"]);
    await db.close();
});
