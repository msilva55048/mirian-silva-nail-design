import { dropUngroundedAppointmentFilters } from "../_shared/groundedFilters.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`);
  }
}
const run = (args: Record<string, unknown>, ...texts: string[]) => {
  dropUngroundedAppointmentFilters(args, texts.map((content) => ({ content })));
  return args;
};

Deno.test("filtro inventado pelo modelo não esvazia a agenda", () => {
  equal(run({ status: "confirmed", service_name: "Gel", client_query: "Maria" }, "o que eu tenho amanhã?"),
    { status: null, service_name: null, client_query: null });
});

Deno.test("filtro pedido na conversa é mantido", () => {
  equal(run({ status: "cancelled" }, "quais foram canceladas essa semana?"), { status: "cancelled" });
  equal(run({ client_query: "Juliana Souza" }, "quando a juliana vem?"), { client_query: "Juliana Souza" });
  equal(run({ service_name: "Esmaltação em Gel com Blindagem" }, "quem tem esmaltação amanhã"),
    { service_name: "Esmaltação em Gel com Blindagem" });
  equal(run({ client_query: "Juliana" }, "quem é a próxima?", "Juliana — Gel", "e depois, quando ela volta?"),
    { client_query: "Juliana" });
});
