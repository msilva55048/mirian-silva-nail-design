const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

const STATUS_WORDS: Record<string, RegExp> = {
  pending: /\b(?:pendent|sem confirma|nao confirm|falta confirm|aguardando)/,
  confirmed: /\bconfirm/,
  completed: /\b(?:conclu|realizad|atendid|feit[oa]s?\b|finaliz)/,
  cancelled: /\b(?:cancel|desmarc)/,
  "no-show": /\b(?:falt(?:ou|aram|as?\b)|nao (?:veio|vieram|compareceu)|no-show)/,
};

function mentioned(value: string, conversation: string) {
  const words = normalize(value).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3);
  return words.length ? words.some((word) => conversation.includes(word)) : conversation.includes(normalize(value).trim());
}

/**
 * O modelo às vezes acrescenta um filtro que ninguém pediu, e a agenda volta
 * vazia como se não houvesse atendimento. Só ficam filtros citados na conversa.
 */
export function dropUngroundedAppointmentFilters(
  args: Record<string, unknown>,
  messages: Array<{ content: string }>,
) {
  const conversation = normalize(messages.map((message) => message.content).join("\n"));
  const dropped: string[] = [];
  for (const field of ["client_query", "service_name"]) {
    const value = args[field];
    if (typeof value === "string" && value.trim() && !mentioned(value, conversation)) {
      args[field] = null;
      dropped.push(field);
    }
  }
  const status = args.status;
  if (typeof status === "string" && status.trim() && !STATUS_WORDS[status]?.test(conversation)) {
    args.status = null;
    dropped.push("status");
  }
  return dropped;
}
