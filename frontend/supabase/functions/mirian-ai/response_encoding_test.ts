import {
  aiJsonResponse,
  cleanReplyText,
  readUtf8Json,
  UTF8_JSON,
} from "../_shared/responseEncoding.ts";

const responses = [
  ["agenda", "Cliente Fictícia Aurora — Esmaltação em gel — 08/12/2026 às 10:00"],
  ["disponibilidade", "Há horários disponíveis amanhã."],
  ["cadastros", "Cliente Fictícia Aurora"],
  ["contagem", "3 clientes cadastradas até março."],
  ["histórico", "Último atendimento de Cliente Fictícia Aurora em março."],
  ["financeiro", "R$ 1.759,00 em serviços concluídos."],
  ["bloqueios", "Manutenção das 13:00 às 15:00."],
  ["serviços", "Esmaltação em gel com proteção."],
  ["lista de espera", "Cliente Fictícia Bela entrou na lista de espera para março."],
  ["mensagens", "Confirmação pendente para Cliente Fictícia Aurora."],
  ["Web Push", "Uma inscrição inválida."],
  ["anamnese", "Alergia à solução de limpeza."],
  ["foto de perfil", "Foto de Cliente Fictícia Aurora atualizada."],
  ["fotos das unhas", "Última foto da manutenção."],
  ["perfil", "O telefone de Cliente Fictícia Aurora foi atualizado."],
  ["indicações", "Indicação com desconto de 30%."],
  ["consumo", "Consumo diário dentro da franquia."],
  ["conhecimento", "A confirmação está documentada na seção de agendamentos."],
  ["esclarecimento", "Para qual serviço você quer consultar os horários?"],
] as const;

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Esperado ${JSON.stringify(expected)}, recebido ${
        JSON.stringify(actual)
      }`,
    );
  }
}

for (const [category, expected] of responses) {
  Deno.test(`JSON UTF-8 preserva acentos e pontuação em ${category}`, async () => {
    const escaped = expected.replace(
      /[^\p{ASCII}]/gu,
      (character) =>
        `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
    const corrupted = Array.from(
      new TextEncoder().encode(expected),
      (byte) => String.fromCharCode(byte),
    ).join("");
    for (
      const reply of [expected, expected.normalize("NFD"), escaped, corrupted]
    ) {
      const response = aiJsonResponse({ reply: `✨ ${reply} ✅` }, 200, {});
      equal(response.headers.get("Content-Type"), UTF8_JSON);
      equal(await readUtf8Json(response), { reply: expected });
    }
  });
}

Deno.test("repara Windows-1252, mantém quebras e pontuação e protege valores estruturados", async () => {
  const expectedReply = "Cliente Fictícia Aurora — Esmaltação\nàs 10:00";
  const corruptReply = Array.from(
    new TextEncoder().encode(expectedReply.replace("\n", "\\n")),
    (byte) => String.fromCharCode(byte),
  ).join("");
  const response = aiJsonResponse(
    {
      reply: corruptReply,
      proposals: [{ id: "xyz", summary: "✓ Opera\\u00e7\\u00e3o concluída." }],
      links: [{
        label: "Confirmação ✓",
        url: "https://example.invalid/?q=a%20b",
      }],
    },
    200,
    {},
  );
  equal(await readUtf8Json(response), {
    reply: expectedReply,
    proposals: [{ id: "xyz", summary: "Operação concluída." }],
    links: [{ label: "Confirmação", url: "https://example.invalid/?q=a%20b" }],
  });
});

Deno.test("bytes UTF-8 inválidos e caracteres irrecuperáveis não viram texto corrompido", async () => {
  equal(
    cleanReplyText("A cliente se chama Gon\uFFFDalves."),
    "Não foi possível exibir o texto corretamente.",
  );
  const invalid = new Response(Uint8Array.of(0x22, 0xe3, 0x22));
  try {
    await readUtf8Json(invalid);
  } catch (error) {
    equal(error instanceof TypeError, true);
    return;
  }
  throw new Error("Os bytes inválidos não foram rejeitados.");
});
