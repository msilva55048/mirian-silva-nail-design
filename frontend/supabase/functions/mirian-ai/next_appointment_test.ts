import { createClient } from "@supabase/supabase-js";
import {
  asksNextAppointment,
  queryNextAppointment,
} from "../_shared/nextAppointment.ts";
import { formatNextAppointment } from "../_shared/responseFormatter.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Esperado ${JSON.stringify(expected)}, recebido ${
        JSON.stringify(actual)
      }`,
    );
  }
}

const row = {
  client_name: "Cliente Fictícia Aurora",
  service_name: "Esmaltação em gel",
  appointment_date: "2026-12-08",
  start_time: "10:00:00",
};

function mockDatabase(response: () => Response) {
  const requests: URLSearchParams[] = [];
  const client = createClient("https://example.invalid", "test-only", {
    auth: { persistSession: false },
    global: {
      fetch: (input) => {
        const url = new URL(String(input));
        equal(url.pathname, "/rest/v1/appointments");
        requests.push(url.searchParams);
        return Promise.resolve(response());
      },
    },
  });
  return { client, requests };
}

Deno.test("pergunta direta de próxima cliente tem rota própria sem capturar períodos ou operações", () => {
  for (
    const text of [
      "Qual minha próxima cliente?",
      "Você pode me dizer qual minha próxima cliente?",
      "Me informe qual minha próxima cliente.",
      "Quero saber qual minha próxima cliente.",
      "Quem é a próxima cliente?",
      "qual meu proximo atendimento",
      "Próximo agendamento, por favor.",
    ]
  ) {
    equal(asksNextAppointment(text), true);
  }
  for (
    const text of [
      "Qual minha próxima cliente amanhã?",
      "Qual minha próxima cliente de pé?",
      "Cancele minha próxima cliente.",
      "Qual minha próxima cliente e qual o serviço mais caro?",
    ]
  ) {
    equal(asksNextAppointment(text), false);
  }
});

Deno.test("consulta usa o relógio de São Paulo, status ativos, ordenação e nenhum limite de data implícito", async () => {
  const { client, requests } = mockDatabase(() => Response.json([row]));
  const result = await queryNextAppointment(
    client,
    {},
    new Date("2026-12-08T01:30:19.123Z"),
  );
  const query = requests[0];
  equal(query.get("status"), "in.(pending,confirmed)");
  equal(
    query.get("or"),
    "(appointment_date.gt.2026-12-07,and(appointment_date.eq.2026-12-07,start_time.gte.22:30:19.123))",
  );
  equal(query.get("order"), "appointment_date.asc,start_time.asc,id.asc");
  equal(query.get("limit"), "1");
  equal(query.get("appointment_date"), null);
  equal(
    formatNextAppointment(result),
    "Cliente Fictícia Aurora — Esmaltação em gel — 08/12/2026 às 10:00",
  );
});

Deno.test("período explícito e filtros de cliente, serviço e status valem para hoje e dias posteriores", async () => {
  const { client, requests } = mockDatabase(() => Response.json([]));
  const now = new Date("2026-12-08T03:00:00.000Z");
  const result = await queryNextAppointment(client, {
    period: { from: "2026-12-08", to: "2026-12-09" },
    clientQuery: "Cliente Fictícia",
    service: "Esmaltação",
    status: "confirmed",
  }, now);
  const query = requests[0];
  equal(query.getAll("appointment_date"), ["gte.2026-12-08", "lte.2026-12-09"]);
  equal(query.getAll("status"), ["in.(pending,confirmed)", "eq.confirmed"]);
  equal(query.getAll("or"), [
    "(client_name.ilike.%Cliente Fictícia%,client_phone.ilike.%Cliente Fictícia%)",
    "(appointment_date.gt.2026-12-08,and(appointment_date.eq.2026-12-08,start_time.gte.00:00:00.000))",
  ]);
  equal(query.get("service_name"), "ilike.%Esmaltação%");
  equal(formatNextAppointment(result), "Não há próximas clientes.");
  equal(
    await queryNextAppointment(client, {
      period: { from: "2026-12-01", to: "2026-12-07" },
    }, now),
    null,
  );
  equal(requests.length, 1);
});

Deno.test("falha da agenda é propagada e não vira um resultado vazio", async () => {
  const { client } = mockDatabase(() =>
    Response.json({ code: "XX000" }, { status: 500 })
  );
  try {
    await queryNextAppointment(client, {});
  } catch (error) {
    equal((error as { code: string }).code, "XX000");
    return;
  }
  throw new Error("A falha da consulta foi ignorada.");
});
