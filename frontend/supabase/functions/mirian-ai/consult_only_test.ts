import { asksForWrite, writesEnabled } from "../_shared/consultOnly.ts";

const expect = (actual: unknown, expected: unknown, label: string) => {
  if (actual !== expected) throw new Error(`${label}: esperado ${expected}, recebido ${actual}`);
};

Deno.test("gravação só liga com liberação explícita", () => {
  for (const value of [undefined, "", "false", "1", "TRUE", "sim"]) expect(writesEnabled(value), false, String(value));
  expect(writesEnabled("true"), true, "true");
});

Deno.test("pedido de alteração é reconhecido no modo só consulta", () => {
  for (const text of [
    "Cancele o agendamento de amanhã", "agenda a Maria amanhã às 9", "bota a Juliana na sexta às 10h",
    "encaixa a Ana amanhã", "bloqueia terça de tarde", "desmarca a Carla", "pode remarcar a Bia pra quinta?",
    "coloca a Paula na lista de espera", "quero cancelar a cliente das 15h", "manda mensagem pra Joana",
  ]) expect(asksForWrite(text), true, text);
});

Deno.test("consulta não é confundida com alteração", () => {
  for (const text of [
    "Quem falta confirmar amanhã?", "quais clientes cancelaram esse mês", "tem horário bloqueado amanhã?",
    "agenda de hoje", "minha agenda de amanhã", "quem vem na sexta", "e amanhã?", "próxima cliente",
    "quantos agendamentos confirmados eu tenho", "quanto vou receber hoje", "qual o telefone da Marcela",
    "lista de espera", "horários livres na quinta",
    "confirmados de amanhã", "bloqueios desta semana", "cancelamentos do mês", "agenda da Maria",
  ]) expect(asksForWrite(text), false, text);
});
