import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {appendFileSync, mkdirSync} from "node:fs";
import {readdirSync, readFileSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

function collectSourceFiles(directory, prefix, rows) {
    const entries = readdirSync(directory, {withFileTypes: true})
        .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
    for (const entry of entries) {
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        const file = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) throw new Error("Mirian AI source identity refuses symbolic links.");
        if (entry.isDirectory()) collectSourceFiles(file, relative, rows);
        else if (entry.isFile()) {
            const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
            rows.push(`${relative}|${hash}`);
        }
    }
}

function computeSourceDigest(functionsRoot) {
    const rows = [];
    for (const name of ["mirian-ai", "_shared"]) {
        collectSourceFiles(path.join(functionsRoot, name), name, rows);
    }
    for (const name of ["deno.json", "deno.lock"]) {
        const hash = createHash("sha256").update(readFileSync(path.join(functionsRoot, name))).digest("hex");
        rows.push(`${name}|${hash}`);
    }
    return createHash("sha256").update(rows.join("\n"), "utf8").digest("hex");
}

const functionsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../frontend/supabase/functions");
const expectedSourceDigest = computeSourceDigest(functionsRoot);

const {SUPABASE_URL, SUPABASE_DB_URL, SUPABASE_PUBLISHABLE_KEY,
    MIRIAN_AI_TEST_ADMIN_EMAIL, MIRIAN_AI_TEST_ADMIN_PASSWORD} = process.env;
assert.equal(new URL(SUPABASE_URL).origin, "http://127.0.0.1:54321");
assert.match(MIRIAN_AI_TEST_ADMIN_EMAIL ?? "", /@homolog\.invalid$/);
const database = new URL(SUPABASE_DB_URL);
assert.equal(database.protocol, "postgresql:");
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "54322");
const localDbContainer = process.env.MIRIAN_AI_LOCAL_DB_CONTAINER ?? "";
const dockerContext = process.env.MIRIAN_AI_DOCKER_CONTEXT ?? "";
if (localDbContainer || dockerContext) {
    assert.equal(localDbContainer, "supabase_db_mirian-ai-local-homolog",
        "Docker reference queries are restricted to the confirmed isolated local database container.");
    assert.equal(dockerContext, "desktop-linux",
        "Docker reference queries must use the approved local Linux context.");
}

const referenceSql = `
    with clock as (
        select now() as instant,
            (now() at time zone 'America/Sao_Paulo')::date as today
    ),
    profile_rows as (
        select p.id, p.admin_hidden_at, a.id as appointment_id,
            a.client_hidden, a.created_at as appointment_created_at,
            a.status, a.appointment_date, a.start_time, a.duration_minutes
        from public.client_profiles p
        left join public.appointments a on a.client_id = p.id or (
            a.client_id is null and
            regexp_replace(coalesce(a.client_phone, ''), '\\D', '', 'g') =
            regexp_replace(coalesce(p.phone_digits, p.phone, ''), '\\D', '', 'g')
        )
    ),
    profile_visibility as (
        select id, admin_hidden_at,
            count(appointment_id) > 0 as has_any_appointment,
            bool_or(appointment_id is not null and client_hidden is not true and
                appointment_created_at > coalesce(admin_hidden_at, '-infinity'::timestamptz)) as has_visible_appointment
        from profile_rows group by id, admin_hidden_at
    ),
    visible_profiles as (
        select id, admin_hidden_at from profile_visibility
        where (admin_hidden_at is not null and has_visible_appointment)
            or (admin_hidden_at is null and (not has_any_appointment or has_visible_appointment))
    ),
    tomorrow_first as (
        select client_name || ' — ' || service_name || ' — ' ||
            to_char(appointment_date, 'DD/MM/YYYY') || ' às ' || left(start_time::text, 5) as reply
        from public.appointments, clock
        where appointment_date = clock.today + 1
            and status not in ('cancelled', 'no-show')
        order by appointment_date, start_time, id limit 1
    ),
    today_clients as (
        select count(distinct case when client_id is not null then 'id:' || client_id::text
            else 'name:' || lower(btrim(coalesce(client_name, ''))) end) as count
        from public.appointments, clock
        where appointment_date = clock.today and status not in ('cancelled', 'no-show')
            and (client_id is not null or nullif(btrim(coalesce(client_name, '')), '') is not null)
    ),
    no_future_clients as (
        select count(*) as count from visible_profiles p, clock
        where not exists (
            select 1 from public.appointments a
            where (a.client_id = p.id or (a.client_id is null and
                regexp_replace(coalesce(a.client_phone, ''), '\\D', '', 'g') =
                regexp_replace(coalesce((select phone_digits from public.client_profiles where id = p.id), ''), '\\D', '', 'g')))
                and a.client_hidden is not true
                and a.created_at > coalesce(p.admin_hidden_at, '-infinity'::timestamptz)
                and a.status in ('pending', 'confirmed')
                and ((a.appointment_date::timestamp + a.start_time +
                    make_interval(mins => coalesce(a.duration_minutes, 0))) at time zone 'America/Sao_Paulo') > clock.instant
        )
    ),
    month_slots as (
        select distinct days.day::date as day, left(slot.start_time::text, 5) as start_time
        from clock
        cross join lateral generate_series(
            greatest(clock.today, date_trunc('month', clock.today::timestamp)::date)::timestamp,
            (date_trunc('month', clock.today::timestamp) + interval '1 month - 1 day')::date::timestamp,
            interval '1 day'
        ) as days(day)
        join public.services s on s.is_active
        cross join lateral public.list_client_available_starts(
            p_date => days.day::date,
            p_service_name => s.name,
            p_service_duration => s.duration_minutes,
            p_excluded_appointment_id => null
        ) slot
    ),
    month_available as (select count(*) as count from month_slots),
    week_bounds as (
        select date_trunc('week', clock.today::timestamp)::date as first_day,
            date_trunc('week', clock.today::timestamp)::date + 6 as last_day from clock
    ),
    week_blocks as (
        select exists(select 1 from public.schedule_blocks b, week_bounds w where b.block_date between w.first_day and w.last_day)
            or exists(select 1 from public.schedule_time_overrides o, week_bounds w where o.override_date between w.first_day and w.last_day and not o.is_available)
            or exists(select 1 from public.business_closures c, week_bounds w where c.start_date <= w.last_day and c.end_date >= w.first_day)
            or exists(select 1 from public.booking_holidays h, week_bounds w where h.holiday_date between w.first_day and w.last_day and (h.scope is null or h.scope <> 'client'))
            as blocked
    )
    select json_build_object(
        'server', current_setting('server_encoding'),
        'client', current_setting('client_encoding'),
        'sample', 'Cliente Fictícia Aurora — Esmaltação em gel',
        'next', (select client_name || ' — ' || service_name || ' — ' || to_char(appointment_date, 'DD/MM/YYYY') || ' às ' || left(start_time::text, 5)
            from public.appointments, clock where status in ('pending','confirmed')
                and appointment_date + start_time >= clock.instant at time zone 'America/Sao_Paulo'
            order by appointment_date, start_time, id limit 1),
        'firstTomorrow', (select reply from tomorrow_first),
        'todayClientCount', (select count from today_clients),
        'registeredClientCount', (select count(*) from visible_profiles),
        'withoutFutureCount', (select count from no_future_clients),
        'monthlyAvailableCount', (select count from month_available),
        'hasBlockedThisWeek', (select blocked from week_blocks),
        'monthStart', date_trunc('month', clock.today::timestamp)::date
    )::text from clock;
`;
const query = localDbContainer
    ? spawnSync("docker", ["--context", dockerContext, "exec", "-e", "PGCLIENTENCODING=UTF8", localDbContainer,
        "psql", "-U", "postgres", "-d", "postgres", "-XAt", "-v", "ON_ERROR_STOP=1", "-c", referenceSql], {
        encoding: "utf8",
        env: {...process.env, PGCLIENTENCODING: "UTF8"},
        timeout: 45_000,
    })
    : spawnSync("psql", [
        "-h", database.hostname, "-p", database.port, "-U", decodeURIComponent(database.username),
        "-d", database.pathname.slice(1), "-wXAt", "-v", "ON_ERROR_STOP=1", "-c", referenceSql,
    ], {
        encoding: "utf8",
        env: {...process.env, PGPASSWORD: decodeURIComponent(database.password), PGCLIENTENCODING: "UTF8"},
        timeout: 45_000,
    });
if (query.status !== 0) {
    const diagnostics = `${query.stderr ?? ""}\n${query.error?.code ?? ""}`;
    const queryFailureClass = /syntax error/i.test(diagnostics) ? "sql-syntax" :
        /does not exist/i.test(diagnostics) ? "missing-schema-object" :
        /permission denied|must be owner/i.test(diagnostics) ? "database-permission" :
        /password authentication|authentication failed/i.test(diagnostics) ? "database-authentication" :
        /connection refused|could not connect|timeout/i.test(diagnostics) ? "database-connection" :
        /encoding|invalid byte sequence/i.test(diagnostics) ? "database-encoding" :
        query.error?.code ? "process-start" : "database-query";
    const position = Number(diagnostics.match(/(?:POSITION:\s*|LINE\s+)(\d+)/i)?.[1] ?? 0);
    const sqlLine = position > 0 ? referenceSql.slice(0, position).split("\n").length : null;
    console.error(JSON.stringify({type:"mirian-ai-reference-query-failure", queryFailureClass, sqlLine, exitStatus:query.status, processErrorCode:query.error?.code ?? null}));
}
assert.equal(query.status, 0, "Falha ao consultar as referências independentes do PostgreSQL isolado.");
const expected = JSON.parse(query.stdout);
assert.equal(expected.server, "UTF8");
assert.equal(expected.client, "UTF8");
assert.equal(expected.sample, "Cliente Fictícia Aurora — Esmaltação em gel");
assert.equal(typeof expected.next, "string", "Fixture precisa de uma próxima cliente futura.");
assert.equal(typeof expected.firstTomorrow, "string", "Fixture precisa de um atendimento amanhã.");
for (const key of ["todayClientCount", "registeredClientCount", "withoutFutureCount", "monthlyAvailableCount"]) {
    assert.equal(Number.isInteger(Number(expected[key])), true, `Referência inválida: ${key}`);
}
assert.equal(typeof expected.hasBlockedThisWeek, "boolean");

const headers = {apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json; charset=utf-8"};
const auth = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST", headers, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({email: MIRIAN_AI_TEST_ADMIN_EMAIL, password: MIRIAN_AI_TEST_ADMIN_PASSWORD}),
});
assert.equal(auth.status, 200, "Falha no login da administradora fictícia.");
const {access_token: token} = await auth.json();
assert.equal(typeof token, "string");

const requests = [];
const chatWindowStartedAt = Date.now();
async function check(scenarioId, command, expectedReply, independentSource, messages = [{role: "user", content: command}], sequence = null) {
    const record = {
        scenarioId,
        sequence,
        command,
        expected: expectedReply,
        obtained: null,
        independentSource,
        httpStatus: null,
        contentType: null,
        latencyMs: null,
        functionVersion: null,
        sourceSha256: null,
        responseClass: null,
        comparison: "failed",
        transportError: null,
    };
    try {
        const startedAt = performance.now();
        const response = await fetch(`${SUPABASE_URL}/functions/v1/mirian-ai`, {
            method: "POST", headers: {...headers, Authorization: `Bearer ${token}`},
            signal: AbortSignal.timeout(10000),
            body: JSON.stringify({mode: "chat", messages}),
        });
        record.latencyMs = Math.round(performance.now() - startedAt);
        record.httpStatus = response.status;
        record.contentType = response.headers.get("content-type");
        const bytes = await response.arrayBuffer();
        const text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
        const body = JSON.parse(text);
        record.obtained = typeof body?.reply === "string" ? body.reply : null;
        const headerVersion = response.headers.get("x-mirian-ai-function-version");
        record.functionVersion = typeof body?.mirian_ai_version === "string"
            ? body.mirian_ai_version
            : headerVersion;
        const headerSourceDigest = response.headers.get("x-mirian-ai-source-sha256");
        record.sourceSha256 = typeof body?.mirian_ai_source_sha256 === "string"
            ? body.mirian_ai_source_sha256
            : headerSourceDigest;
        if (response.status >= 500) {
            const diagnostic = `${body?.code ?? ""} ${body?.error ?? ""} ${body?.message ?? ""}`.toLowerCase();
            record.responseClass = /boot_error|failed to boot/.test(diagnostic) ? "edge-boot-error"
                : /worker.*(?:crash|error)|runtime.*(?:crash|error)/.test(diagnostic) ? "edge-runtime-error"
                : /out of memory|memory limit/.test(diagnostic) ? "edge-memory-limit"
                : /timeout|timed out/.test(diagnostic) ? "edge-timeout"
                : /connect|network|upstream/.test(diagnostic) ? "edge-upstream-error"
                : response.status === 502 ? "gateway-502-unclassified" : "server-error-unclassified";
        }
        if (typeof body?.error === "string") {
            record.errorClass = /limite tempor.rio/i.test(body.error) ? "command-rate-limit" :
                /limite gratuito|limite preventivo/i.test(body.error) ? "usage-limit" :
                /n.o foi poss.vel concluir/i.test(body.error) ? "handler-failure" : "request-rejected";
        }
        const matches = record.httpStatus === 200 &&
            /^application\/json;\s*charset=utf-8$/i.test(record.contentType ?? "") &&
            record.obtained === expectedReply &&
            record.sourceSha256 === expectedSourceDigest &&
            headerSourceDigest === expectedSourceDigest;
        if (matches) {
            assert.deepEqual(Object.keys(body).sort(), ["links", "mirian_ai_source_sha256", "mirian_ai_version", "proposals", "reply"]);
            assert.equal(body.mirian_ai_version, `worktree-a8fea356-${expectedSourceDigest}`);
            assert.equal(headerVersion, body.mirian_ai_version);
            assert.deepEqual(body, {reply: expectedReply, proposals: [], links: [], mirian_ai_version: body.mirian_ai_version, mirian_ai_source_sha256: expectedSourceDigest});
        }
        record.comparison = matches ? "exact-match" : "mismatch";
    } catch (error) {
        record.transportError = error instanceof Error ? error.name : "UnknownError";
        record.comparison = "transport-error";
    }
    requests.push(record);
    console.log(JSON.stringify({type: "mirian-ai-e2e-request", ...record}));
    const evidencePath = process.env.MIRIAN_AI_EVIDENCE_PATH;
    if (evidencePath) {
        mkdirSync(path.dirname(evidencePath), {recursive: true});
        const testType = "isolated-functional-e2e-required";
        appendFileSync(evidencePath, `${JSON.stringify({
            scenarioId,
            testType,
            command,
            expected: expectedReply,
            obtained: record.obtained,
            httpStatus: record.httpStatus,
            comparison: record.comparison,
            functionVersion: record.functionVersion,
            sourceSha256: record.sourceSha256,
            responseClass: record.responseClass,
            evidence: `${process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_RUN_ID ? `GitHub Actions run ${process.env.GITHUB_RUN_ID}` : `Local isolated run ${process.env.GITHUB_RUN_ID ?? "local"}`}, request ${requests.length}`,
            independentReference: independentSource,
            correction: null,
        })}\n`, {encoding: "utf8", mode: 0o600});
    }
    return record;
}

const countReply = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}.`;
const tomorrowMessages = [{role: "user", content: "Qual minha primeira cliente de amanhã?"}];
await check("APPT-FIRST-TOMORROW", tomorrowMessages[0].content, expected.firstTomorrow,
    "PostgreSQL isolado: appointment_date=hoje em America/Sao_Paulo + 1, status não cancelado/falta, menor horário.");
for (const [scenarioId, command] of [
    ["APPT-002", "Você pode me dizer qual minha próxima cliente?"],
    ["APPT-003", "Me informe qual minha próxima cliente."],
    ["APPT-004", "Quero saber qual minha próxima cliente."],
]) {
    await check(scenarioId, command, expected.next,
        "PostgreSQL isolado: mesma consulta independente de agendamento futuro ativo no fuso America/Sao_Paulo.");
}
await check("APPT-CLIENT-COUNT-TODAY", "Quantas clientes tenho hoje?", `Você tem ${expected.todayClientCount} ${expected.todayClientCount === 1 ? "cliente" : "clientes"} hoje.`,
    "PostgreSQL isolado: COUNT DISTINCT de cliente_id ou nome em appointments ativos na data local de hoje.");
const registeredCount = await check("CLIENT-REGISTERED-COUNT", "Quantas clientes tenho cadastradas?", countReply(expected.registeredClientCount, "cliente cadastrada", "clientes cadastradas"),
    "PostgreSQL isolado: client_profiles reconciliados com appointments, visibilidade e restauração do painel.");
const contextualMessages = [
    {role: "user", content: "Quantas clientes tenho cadastradas?"},
    ...(registeredCount.comparison === "exact-match" ? [{role: "assistant", content: registeredCount.obtained}] : []),
    {role: "user", content: "Entre elas, quantas estão sem agendamento?"},
];
if (registeredCount.comparison === "exact-match") {
    await check("CTX-NO-FUTURE-CLIENTS", contextualMessages.at(-1).content,
        countReply(expected.withoutFutureCount, "cliente sem agendamento futuro", "clientes sem agendamentos futuros"),
        "PostgreSQL isolado: coorte visível de client_profiles sem appointments pending/confirmed cujo término local ainda é futuro.", contextualMessages);
} else {
    const blocked = {scenarioId:"CTX-NO-FUTURE-CLIENTS", sequence:null, command:contextualMessages.at(-1).content, expected:countReply(expected.withoutFutureCount, "cliente sem agendamento futuro", "clientes sem agendamentos futuros"), obtained:null, independentSource:"PostgreSQL isolado: coorte visível de client_profiles sem appointments pending/confirmed cujo término local ainda é futuro.", httpStatus:null, contentType:null, latencyMs:null, comparison:"blocked-prerequisite", transportError:"registered-client-count-did-not-pass"};
    requests.push(blocked);
    console.log(JSON.stringify({type:"mirian-ai-e2e-request", ...blocked}));
}
const monthCommand = "Quantos horários tenho disponíveis em dezembro?";
const monthName = new Intl.DateTimeFormat("pt-BR", {month: "long", timeZone: "America/Sao_Paulo"})
    .format(new Date(`${expected.monthStart}T12:00:00-03:00`));
await check("AVAILABILITY-NAMED-MONTH", monthCommand,
    `Você tem ${expected.monthlyAvailableCount} horários disponíveis em ${monthName}.`,
    "PostgreSQL isolado: contagem de horários distintos por dia retornados pela RPC oficial list_client_available_starts para serviços ativos no restante do mês.");
await check("BLOCKS-THIS-WEEK", "Tenho algum horário bloqueado esta semana?",
    expected.hasBlockedThisWeek ? "Sim, há horários bloqueados nesse período." : "Não há horários bloqueados nesse período.",
    "PostgreSQL isolado: existência de schedule_blocks, overrides indisponíveis, closures ou feriados administrativos entre segunda e domingo locais.");

const remainingWindowMs = Math.max(0, 61_000 - (Date.now() - chatWindowStartedAt));
if (remainingWindowMs > 0) {
    console.log(JSON.stringify({type:"mirian-ai-e2e-rate-window", waitMs:remainingWindowMs, reason:"Respect the existing 12-chat-commands-per-minute limit."}));
    await new Promise((resolve) => setTimeout(resolve, remainingWindowMs));
}

for (let sequence = 1; sequence <= 10; sequence += 1) {
    await check("APPT-NEXT-CONSECUTIVE", "Qual minha próxima cliente?", expected.next,
        "PostgreSQL isolado: consulta independente de agendamento futuro ativo no fuso America/Sao_Paulo.", undefined, sequence);
}
const failures = requests.filter((item) => item.comparison !== "exact-match");
const summary = {type: "mirian-ai-e2e-summary", total: requests.length, passed: requests.length - failures.length, failed: failures.length, inferenceAttempted: null, inferenceMeasuredBy: "isolated-ledger-query-required", productionWrites: false, requests};
console.log(JSON.stringify(summary));
assert.equal(failures.length, 0, `Falhas funcionais registradas sem retentativa: ${JSON.stringify(failures.map((item) => ({scenarioId: item.scenarioId, sequence: item.sequence, status: item.httpStatus, comparison: item.comparison, transportError: item.transportError})))}`);
