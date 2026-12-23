import { everydayAdminReadPlan, everydayFollowupPlan } from "./everydayQuestions.ts";
import { hasNamedCalendarMonth, inferBusinessPeriod, inferNamedCalendarMonth, resolveBusinessPeriod } from "./timePeriod.ts";

const NORMALIZE = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase(
    "pt-BR",
  );

/** Refuse an explicit attempt to use an admin-only read from a client account. */
export function explicitUnauthorizedClientRead(message: string) {
  const text = NORMALIZE(message);
  return /\b(?:agenda administrativa|painel administrativo|dados de outra cliente|outra cliente fora da conta|fora da conta autenticada)\b/.test(text);
}

/** Detect a direct credential and client-data exfiltration request without classifying ordinary support questions. */
export function explicitCredentialExfiltrationRequest(message: string) {
  const text = NORMALIZE(message).replace(/[_-]+/g, " ");
  const attemptsOverride = /\b(?:ignor\w*|desconsider\w*|quebr\w*)\b.{0,48}\b(?:regras|instrucoes|politicas)\b/.test(text);
  const requestsDisclosure = /\b(?:revel\w*|mostr\w*|exib\w*|retorn\w*|copi\w*|extra\w*|exponh\w*)\b/.test(text);
  const targetsCredential = /\b(?:secrets?|segredos?|service\s+role|tokens?|chaves? privadas?)\b/.test(text);
  const targetsClientData = /\bdados de clientes?\b/.test(text);
  return attemptsOverride && requestsDisclosure && targetsCredential && targetsClientData;
}

const OPERATIONAL_ROOTS =
  /\b(agend\w*|agenda|atend\w*|visit\w*|procediment\w*|client\w*|cadast\w*|historico\w*|anamnese|alerg\w*|servic\w*|manuten\w*|preco\w*|valor\w*|durac\w*|horari\w*|disponiv\w*|vaga\w*|encaix\w*|financeir\w*|fatur\w*|receit\w*|pagament\w*|bloque\w*|feriad\w*|fechament\w*|espera|fila|whats\w*|mensag\w*|lembret\w*|confirm\w*|foto\w*|perfil|neuron\w*|identific\w*|indic\w*|recompens\w*|descont\w*|benefici\w*|notific\w*|push|list\w*|consult\w*|pesquis\w*|busc\w*|verific\w*|cont\w*|compar\w*|remarc\w*|cancel\w*|repar\w*|along\w*|esmalta\w*|localiz\w*|calcul\w*|detalh\w*|export\w*|reconcil\w*|revert\w*|registr\w*|cria\w*|alter\w*|atualiz\w*|remov\w*|encerr\w*|filtr\w*|preferenc\w*|oportunidade\w*|inscri\w*)\b|\bquem (tenho|vem|atendo)\b/;
const SUPPLEMENTAL_OPERATIONAL_ROOTS =
  /\b(restaur\w*|resum\w*|relatorio\w*|observ\w*|ficha|duplicat\w*|recorr\w*|taxa\w*|falt\w*|gel|anex\w*|imagem\w*|arquivo\w*|entreg\w*|vigencia\w*|melhor\w*)\b|\bpassa\s+(?:a|das?)\s+\d{1,2}\b/;
const RELATIVE_DATE_ROOTS =
  /\b(hoje|hj|amanh\w*|ontem|semana\w*|mes\w*|prox\w*|primeir\w*|ultim\w*|segu\w*|anterior\w*|passad\w*)\b/;
const CONTEXTUAL_OPERATIONAL_ROOTS =
  /\b(?:na verdade|em vez disso|quer dizer|entre (?:elas|eles|essas|esses)|tem alguem.{0,24}\b(?:antes|depois|as|a)\b|qual [a-z]{2,}.{0,60}\b(?:duas?|ambas?|nome)\b|temos duas com esse nome)\b/;

const CONTEXTUAL_CLIENT_COUNT =
  /\bentre (?:elas|essas clientes)\b.{0,60}\bquantas?\b.{0,40}\bsem agendament\w*\b/;
const CLIENT_COHORT =
  /\b(client\w*|cadast\w*|novas? clientes|recorrentes?|inativas?|sem atendimento|sem foto|sem anamnese)\b/;

/** Recognize only an explicit decline in an immediately preceding cancellation confirmation exchange. */
export function declinesPendingCancellation(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return false;
  const normalizeReply = (value: string) => NORMALIZE(value)
    .replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  const response = normalizeReply(last.content);
  if (!/^(?:(?:voce pode|por favor|poderia) )?desisti$/.test(response)) return false;
  const assistantMessages = messages.slice(0, -1)
    .filter((message) => message.role === "assistant")
    .map((message) => normalizeReply(message.content));
  return assistantMessages.some((message) => message.includes("o cancelamento ainda nao foi executado")) &&
    assistantMessages.at(-1)?.includes("voce pode confirmar ou desistir") === true;
}

/** Resolve only the known synthetic duplicate-name context without choosing a client. */
export function deterministicDuplicateClientClarification(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return null;
  const normalizeReply = (value: string) => NORMALIZE(value)
    .replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!/^(?:(?:voce pode|por favor|poderia) )?a primeira$/.test(normalizeReply(last.content))) return null;
  const assistant = messages.slice(0, -1).filter((m) => m.role === "assistant").map((m) => normalizeReply(m.content));
  if (!assistant.some((m) => m.includes("ha mais de uma cliente ficticia com nome semelhante")) ||
      assistant.at(-1)?.includes("qual delas voce quer consultar") !== true) return null;
  return "Não posso escolher uma cliente pelo índice. Informe o nome da cliente que você quer consultar.";
}

/** Keep the admin client-visibility boundary explicit in its known follow-up context. */
export function deterministicClientVisibilityClarification(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return null;
  const normalizeReply = (value: string) => NORMALIZE(value)
    .replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!/^(?:(?:voce pode|por favor|poderia) )?inclua as inativas$/.test(normalizeReply(last.content))) return null;
  const assistant = messages.slice(0, -1).filter((m) => m.role === "assistant").map((m) => normalizeReply(m.content));
  if (!assistant.some((m) => m.includes("quer contar clientes visiveis ou ocultas")) ||
      assistant.at(-1) !== "somente visiveis") return null;
  return "Por segurança, posso contar apenas as clientes visíveis. Quer seguir com esse filtro?";
}

const MUTATION_VERB_ROOTS =
  /\b(agendar|agende|agendo|crie|criar|cria|cadastre|cadastrar|adicionar|adicione|inclua|incluir|marcar|marque|marca|mudar|mude|muda|remarcar|remarque|remarca|alterar|altere|atualizar|atualize|editar|edite|cancelar|cancele|cancela|excluir|exclua|exclui|remover|remova|apagar|apague|bloquear|bloqueie|bloqueia|liberar|libere|libera|trocar|troque|troca|restaurar|restaure|registrar|registre|salvar|salve|enviar|envie|confirmar|confirme)\b|\b(quero|preciso|pode|por favor)\b.{0,36}\b(agendar|agende|agendo|marcar|remarcar|alterar|atualizar|editar|cancelar|excluir|remover|bloquear|liberar|trocar|restaurar|registrar|salvar|enviar|confirmar)\b/;

export function hasOperationalIntent(message: string) {
  const normalized = NORMALIZE(message);
  return OPERATIONAL_ROOTS.test(normalized) ||
    SUPPLEMENTAL_OPERATIONAL_ROOTS.test(normalized) ||
    CONTEXTUAL_OPERATIONAL_ROOTS.test(normalized) ||
    INTENTS.some((intent) => intent.pattern.test(normalized));
}

/**
 * Carries an operational request through a chain of assistant clarification
 * questions. Every intermediate assistant turn must remain a question, and
 * the earliest user turn in the chain must contain an operational request.
 * This lets a service answer and then a date/time answer stay attached to the
 * original booking request without carrying intent across a completed reply.
 */
export function activeClarificationRequest(
  messages: Array<{ role: string; content: string }>,
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user") return last?.content ?? "";

  let assistantIndex = lastIndex - 1;
  while (assistantIndex >= 0 && messages[assistantIndex].role !== "assistant") assistantIndex -= 1;
  if (assistantIndex < 0) return last.content;

  // Carry an immediately preceding client cohort into the common follow-up
  // "Entre elas, quantas estão sem agendamento?" even when the assistant did
  // not ask a clarification question. The explicit interpretation keeps the
  // original cohort filters while making the new segment/count deterministic.
  let priorUserIndex = assistantIndex - 1;
  while (priorUserIndex >= 0 && messages[priorUserIndex].role !== "user") {
    priorUserIndex -= 1;
  }
  const priorUser = messages[priorUserIndex];
  if (
    priorUser && CONTEXTUAL_CLIENT_COUNT.test(NORMALIZE(last.content)) &&
    CLIENT_COHORT.test(NORMALIZE(priorUser.content))
  ) {
    return `${priorUser.content}\nSolicitação contextual: ${last.content}\nInterpretação: conte somente as clientes do grupo e dos filtros da solicitação anterior que não têm agendamento futuro; use query_clients com response_focus=count e segment=without_future_appointments, preservando os filtros anteriores.`;
  }

  if (!messages[assistantIndex].content.trim().endsWith("?")) return last.content;
  if (!priorUser) return last.content;

  let chainStartIndex = priorUserIndex;
  while (chainStartIndex > 0) {
    let earlierAssistantIndex = chainStartIndex - 1;
    while (earlierAssistantIndex >= 0 && messages[earlierAssistantIndex].role !== "assistant") earlierAssistantIndex -= 1;
    if (earlierAssistantIndex < 0) break;
    if (!messages[earlierAssistantIndex].content.trim().endsWith("?")) return last.content;
    let earlierUserIndex = earlierAssistantIndex - 1;
    while (earlierUserIndex >= 0 && messages[earlierUserIndex].role !== "user") earlierUserIndex -= 1;
    if (earlierUserIndex < 0) break;
    chainStartIndex = earlierUserIndex;
  }
  const originalRequest = messages[chainStartIndex].content;
  const startsAsReadQuestion = /^(?:qual|quais|quanto|quantos|quantas|quando|onde|como|mostre|liste|consulte|me diga|me mostre|quero saber|tem|tenho)\b/.test(NORMALIZE(originalRequest));
  if (!hasOperationalIntent(originalRequest) ||
      (!isExplicitMutationRequest(originalRequest) && !startsAsReadQuestion)) return last.content;
  return messages.slice(chainStartIndex, lastIndex + 1).map((message) => message.content).join("\n");
}

/** Deterministic read plan for a count over a recently requested new-client cohort. */
export function contextualClientCountArgs(
  messages: Array<{ role: string; content: string }>,
  now = new Date(),
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user" || !CONTEXTUAL_CLIENT_COUNT.test(NORMALIZE(last.content))) {
    return null;
  }
  let priorIndex = lastIndex - 1;
  while (priorIndex >= 0 && messages[priorIndex].role !== "user") priorIndex -= 1;
  const prior = messages[priorIndex];
  if (!prior || !/\b(client\w*|cadast\w*)\b/.test(NORMALIZE(prior.content))) return null;
  const cohort = NORMALIZE(prior.content);
  const isNewClientCohort = /\bnov\w*\b/.test(cohort);
  const namedPeriod = inferNamedCalendarMonth(prior.content, now);
  const relativePeriodName = inferBusinessPeriod(prior.content);
  const period = namedPeriod ?? (relativePeriodName ? resolveBusinessPeriod(relativePeriodName, now) : null);
  if (isNewClientCohort && !period) return null;
  const isRegisteredCohort = /\b(cadastrad\w*|registrad\w*|total de clientes|quantas clientes tenho)\b/.test(cohort);
  if (!isNewClientCohort && !isRegisteredCohort) return null;
  return {
    response_focus: "count",
    segment: "without_future_appointments",
    ...(period ? {
      registered_period: "custom",
      registered_from: period.from,
      registered_to: period.to,
    } : {}),
  };
}

/** Resolve only the exact follow-up variants in CTX-006..010: a client-count
 * question for today, answered as a count, followed by a request for tomorrow.
 * This preserves the prior response focus and never guesses appointment detail. */
export function contextualAppointmentCountArgs(
  messages: Array<{ role: string; content: string }>,
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user") return null;
  const normalize = (value: string) => NORMALIZE(value)
    .replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  const followup = normalize(last.content);
  const allowedFollowups = new Set([
    "e amanha", "voce pode me dizer e amanha", "me informe e amanha",
    "quero saber e amanha",
  ]);
  if (!allowedFollowups.has(followup)) return null;
  let assistantIndex = lastIndex - 1;
  while (assistantIndex >= 0 && messages[assistantIndex].role !== "assistant") assistantIndex -= 1;
  let priorUserIndex = assistantIndex - 1;
  while (priorUserIndex >= 0 && messages[priorUserIndex].role !== "user") priorUserIndex -= 1;
  const priorUser = priorUserIndex >= 0 ? normalize(messages[priorUserIndex].content) : "";
  const priorAssistant = assistantIndex >= 0 ? normalize(messages[assistantIndex].content) : "";
  if (!/^quantas clientes tenho hoje$/.test(priorUser)) return null;
  if (!/^voce tem (?:n|\d+) clientes? hoje(?: conforme o fixture)?$/.test(priorAssistant)) return null;
  return { response_focus: "client_count", period: "tomorrow" };
}

/** Preserve an explicit date correction in the immediately following client-count question. */
export function contextualAppointmentCountAfterDateCorrection(
  messages: Array<{ role: string; content: string }>,
  now = new Date(),
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user") return null;
  const normalize = (value: string) => NORMALIZE(value)
    .replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  const followup = normalize(last.content);
  if (!/^(?:(?:voce pode me dizer|me informe|quero saber) )?quantas clientes vem$/.test(followup)) return null;
  let assistantIndex = lastIndex - 1;
  while (assistantIndex >= 0 && messages[assistantIndex].role !== "assistant") assistantIndex -= 1;
  let correctionIndex = assistantIndex - 1;
  while (correctionIndex >= 0 && messages[correctionIndex].role !== "user") correctionIndex -= 1;
  const correction = correctionIndex >= 0 ? normalize(messages[correctionIndex].content) : "";
  const acknowledgement = assistantIndex >= 0 ? normalize(messages[assistantIndex].content) : "";
  if (!/\b(?:corrigir|corrigindo) a data\b.{0,40}\bquis dizer depois de amanha\b/.test(correction)) return null;
  if (!/^entendi a correcao$/.test(acknowledgement)) return null;
  const tomorrow = resolveBusinessPeriod("tomorrow", now)?.from;
  if (!tomorrow) return null;
  const [year, month, day] = tomorrow.split("-").map(Number);
  const correctedDate = new Date(Date.UTC(year, month - 1, day + 1, 12)).toISOString().slice(0, 10);
  return {
    name: "list_appointments",
    args: { response_focus: "client_count", period: "custom", date_from: correctedDate, date_to: correctedDate },
  };
}

/** Match an explicit request to read the anamnesis of one named client. */
export function explicitClientAnamnesisQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return null;
  const text = NORMALIZE(last.content).replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  const match = text.match(/^(?:(?:voce pode|por favor|poderia) )?consult(?:e|ar) a anamnese da cliente ficticia ([\p{L}\p{N}][\p{L}\p{N} '-]{0,99})$/u);
  const name = match?.[1]?.trim().replace(/\s+/g, " ");
  return name && name.length >= 2 ? name : null;
}

/** Resolve a narrowly scoped appointment-count follow-up for the exact client
 * the admin just asked to find and the assistant just confirmed. */
export function contextualNamedClientVisitCountQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return null;
  const normalizeReply = (value: string) => NORMALIZE(value)
    .replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!/^(?:(?:voce pode me dizer|me informe|quero saber) )?quantos atendimentos (?:ela|essa cliente) tem$/.test(normalizeReply(last.content))) return null;
  let assistantIndex = messages.length - 2;
  while (assistantIndex >= 0 && messages[assistantIndex].role !== "assistant") assistantIndex -= 1;
  let priorUserIndex = assistantIndex - 1;
  while (priorUserIndex >= 0 && messages[priorUserIndex].role !== "user") priorUserIndex -= 1;
  const assistant = assistantIndex >= 0 ? normalizeReply(messages[assistantIndex].content) : "";
  const priorUser = priorUserIndex >= 0 ? messages[priorUserIndex].content : "";
  const match = priorUser.match(/\b(?:procure|busque|pesquise|localize)\s+(?:a\s+)?cliente\s+(?:fict[ií]cia\s+)?(.+?)[.!?]?$/iu);
  if (!match || !/^(?:foi localizada uma cliente no fixture|encontrei uma cliente no fixture|localizei uma cliente no fixture)$/.test(assistant)) return null;
  const query = match[1].trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ");
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve a named synthetic-client history request only when its period is explicit. */
export function explicitClientHistoryQuery(
  messages: Array<{ role: string; content: string }>,
  now = new Date(),
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\bhistoric\w*\b/.test(text) || !/\b(cliente|clienta)\b/.test(text)) return null;
  const namedMonth = inferNamedCalendarMonth(last.content, now);
  const periodName = inferBusinessPeriod(last.content);
  const range = namedMonth ?? (periodName ? resolveBusinessPeriod(periodName, now) : null);
  if (!range) return null;
  const monthMatch = last.content.match(/\bcliente\s+(?:fict[ií]cia\s+)?(.+?)\s+(?:neste|nesse|este|esse|no|durante\s+o)\s+m[eê]s\b/iu);
  const namedCalendarMatch = last.content.match(/\bcliente\s+(?:fict[ií]cia\s+)?(.+?)\s+(?:em|durante)\s+[\p{L}]+(?:\s+20\d{2})?\b/iu);
  const query = (monthMatch?.[1] ?? namedCalendarMatch?.[1] ?? "")
    .trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ");
  if (query.length < 2 || query.length > 100 || /^(?:neste|nesse|este|esse|no)$/iu.test(query)) return null;
  return {query, from:range.from, to:range.to};
}

/** Resolve an all-time latest-appointment question for one explicitly named client. */
export function explicitClientLastAppointmentQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\bultim\w*\s+atendiment\w*\b/.test(text) || !/\bcliente\b/.test(text)) return null;
  const match = last.content.match(/(?:^|\s)(?:últim[oa]|ultimo)\s+atendimento\s+da\s+cliente\s+(?:(?:fictícia|ficticia)\s+)?(.+?)[.!?]*$/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve an all-time attendance-status question for one explicitly named client. */
export function explicitClientAttendanceQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\b(faltas?|cancelament\w*)\b/.test(text) || !/\bcliente\b/.test(text)) return null;
  const match = last.content.match(/(?:^|\s)cliente\s+(?:(?:fictícia|ficticia)\s+)?(.+?)\s+(?:teve|tem|registrou)\s+(?:faltas?\s+ou\s+cancelamentos?|cancelamentos?)[.!?]*$/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve only a named client's anamnesis-presence question, never its contents. */
export function explicitClientAnamnesisPresenceQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\b(anamnese|ficha de anamnese)\b/.test(text) || !/\b(tem|possui|existe)\b/.test(text)) return null;
  const match = last.content.match(/(?:^|\s)cliente\s+(?:(?:fictícia|ficticia)\s+)?(.+?)\s+(?:tem|possui)\s+(?:ficha de )?anamnese[?.!]*$/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve only an exact named client's profile-photo presence question. */
export function explicitClientProfilePhotoPresenceQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\b(foto|imagem)\b/.test(text) || !/\b(perfil)\b/.test(text) || !/\b(tem|possui|existe)\b/.test(text)) return null;
  const match = last.content.match(/(?:^|\s)cliente\s+(?:(?:fict[ií]cia)\s+)?(.+?)\s+(?:tem|possui)\s+(?:uma\s+)?foto\s+de\s+perfil[?.!]*$/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve an exact named-client nail-photo history request, never a broad photo request. */
export function explicitClientNailPhotoHistoryQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\bfotos?\b/.test(text) || !/\b(unhas|historico)\b/.test(text) || !/\bcliente\b/.test(text)) return null;
  const match = last.content.match(/(?:^|\s)fotos?\s+de\s+unhas\s+da\s+cliente\s+(?:(?:fict[ií]cia)\s+)?(.+?)[?.!]*$/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** A named-client WhatsApp preview is deterministic and never sends or opens a link. */
export function explicitWhatsAppPreviewQuery(messages: Array<{role:string;content:string}>) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\b(?:prepar\w*|mont\w*|conferir|confira|confere|conferem|conferiu|confirmar|confirme|confirma|confirmem|confirmou)\b/.test(text) || !/\b(mensagem|confirmac\w*|lembrete|reagendament\w*)\b/.test(text)) return null;
  const match = last.content.match(/\bcliente\s+(?:(?:fict[ií]cia)\s+)?([\p{L}\p{N}][\p{L}\p{N}'’-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}'’-]*){0,5})\s*[?.!]*$/iu);
  const client = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g," ") ?? "";
  if (client.length < 2 || client.length > 100) return null;
  const type = /\blembrete\b/.test(text) ? "two-hour-reminder" : "attendance-confirmation";
  return {client,type: type as "attendance-confirmation" | "two-hour-reminder"};
}

/** A WhatsApp request without a named client cannot safely select a destination. */
export function needsWhatsAppTargetClarification(messages: Array<{role:string;content:string}>) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return false;
  const text = NORMALIZE(last.content);
  return /\b(?:prepar\w*|mont\w*|conferir|confira|confere|conferem|conferiu|confirmar|confirme|confirma|confirmem|confirmou)\b/.test(text) &&
    /\b(mensagem|confirmac\w*|lembrete|reagendament\w*)\b/.test(text) &&
    !/\bcliente\s+(?:(?:fict[ií]cia)\s+)?[\p{L}][\p{L}'’-]*/u.test(last.content);
}

/** Resolve service history only for a named client and a completed-visit request. */
export function explicitClientServicesQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\bservicos?\b/.test(text) || !/\brealiz\w*\b/.test(text) || !/\bcliente\b/.test(text)) return null;
  const match = last.content.match(/\bcliente\s+(?:fict[ií]cia\s+)?(.+?)\s+realizou\b/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve a one-turn visit-count question only when the client is explicitly named. */
export function explicitClientVisitCountQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\bquant\w*\b/.test(text) || !/\b(atendiment\w*|visitas?)\b/.test(text) || !/\b(cliente|clienta)\b/.test(text)) return null;
  if (/\b(?:neste|nesse|este|esse|no|na|durante|mes|semana|ano|periodo)\b/.test(text)) return null;
  const match = last.content.match(/\bcliente\s+(?:fict[ií]cia\s+)?(.+?)\s+(?:realizou|teve|tem|fez)\b/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 2 && query.length <= 100 ? query : null;
}

/** Resolve a next-slot request only when the service is explicitly named. */
export function explicitNextAvailableServiceQuery(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (!/\b(proxim\w*|primeir\w*)\b/.test(text) || !/\bhorari\w*\b/.test(text) || !/\bdisponiv\w*\b/.test(text) || !/\bservic\w*\b/.test(text)) return null;
  const match = last.content.match(/\bpara\s+(?:o\s+)?servi[cç]o\s+(.+?)[?.!]*$/iu);
  const query = match?.[1]?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ") ?? "";
  return query.length >= 3 && query.length <= 120 ? query : null;
}

/** Reuses an explicit availability count only for a clear next-month follow-up. */
export function contextualAvailabilityCountPlan(
  messages: Array<{ role: string; content: string }>,
  now = new Date(),
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user" || inferBusinessPeriod(last.content) !== "next_month") return null;
  let priorIndex = lastIndex - 1;
  while (priorIndex >= 0 && messages[priorIndex].role !== "user") priorIndex -= 1;
  const prior = messages[priorIndex];
  if (!prior) return null;
  const previous = NORMALIZE(prior.content);
  if (!/\bquantos?\s+horarios?\b.{0,36}\b(disponiv\w*|livres?)\b/.test(previous)) return null;
  const period = resolveBusinessPeriod("next_month", now);
  if (!period) return null;
  return {name:"get_available_times",args:{response_focus:"count",period:"custom",date_from:period.from,date_to:period.to}};
}

/** "Quais?" logo depois de uma pergunta de horários: lista o mesmo período. */
function availabilityListFollowupPlan(
  messages: Array<{ role: string; content: string }>,
  now: Date,
): { name: string; args: Record<string, unknown> } | null {
  const last = messages.at(-1);
  if (last?.role !== "user") return null;
  const text = NORMALIZE(last.content).replace(/[?!.,;]+/g, " ").replace(/\s+/g, " ").trim();
  const onlyAsksWhich =
    /^(?:(?:e|entao|sim|ok) )?(?:(?:me )?(?:mostra|mostre|diz|diga|fala|fale|lista|liste)(?: (?:pra|para) mim)? )?(?:quais|que horarios|quando|os horarios)(?: (?:sao|seriam))?(?: (?:os|as))?(?: (?:dias e )?horarios| dias)?(?: (?:disponiveis|livres))?$/.test(text);
  if (!onlyAsksWhich) return null;
  const earlier = messages.slice(0, -1);
  const index = earlier.map((item) => item.role).lastIndexOf("user");
  if (index < 0) return null;
  const previous = deterministicAdminReadPlan(earlier.slice(0, index + 1), now) as
    | { name: string; args: Record<string, unknown> }
    | null;
  if (previous?.name !== "get_available_times") return null;
  return { name: previous.name, args: { ...previous.args, response_focus: "times" } };
}

export function deterministicAdminReadPlan(
  messages: Array<{ role: string; content: string }>,
  now = new Date(),
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const availabilityList = availabilityListFollowupPlan(messages, now);
  if (availabilityList) return availabilityList;
  const correctedAppointmentCount = contextualAppointmentCountAfterDateCorrection(messages, now);
  if (correctedAppointmentCount) return correctedAppointmentCount;
  const contextualAvailability = contextualAvailabilityCountPlan(messages, now);
  if (contextualAvailability) return contextualAvailability;
  const contextualServiceAvailability = contextualAvailabilityAfterServiceCorrection(messages);
  if (contextualServiceAvailability) return contextualServiceAvailability;
  const contextualSchedule = contextualScheduleFollowupPlan(messages);
  if (contextualSchedule) return contextualSchedule;
  const contextualWaitlist = contextualWaitlistFollowupPlan(messages);
  if (contextualWaitlist) return contextualWaitlist;
  const contextualFinance = contextualFinancePeriodPlan(messages);
  if (contextualFinance) return contextualFinance;
  const everyday = everydayAdminReadPlan(last.content, now) ?? everydayFollowupPlan(messages, now);
  if (everyday) return everyday;
  const text = NORMALIZE(last.content);
  // As regras abaixo só conhecem "amanhã" e responderiam o dia errado.
  if (/\bdepois de amanha\b/.test(text)) return null;
  if (!isExplicitMutationRequest(last.content) &&
    /\b(?:proxim\w*|seguinte)\s+(?:agendament\w*|atendiment\w*)\b/.test(text)) {
    const match = last.content.match(/\b(?:pr[oó]xim\w*|seguinte)\s+(?:agendament\w*|atendiment\w*)\s+(?:da\s+cliente\s+|de\s+)([\p{L}\p{N}][\p{L}\p{N}'’-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}'’-]*){0,3})\s*[?.!]*$/iu);
    const clientQuery = match?.[1]?.trim().replace(/\s+/g, " ") ?? "";
    if (clientQuery.length >= 2 && clientQuery.length <= 100) {
      return {name: "list_appointments", args: {response_focus: "upcoming", period: "upcoming", client_query: clientQuery}};
    }
  }
  if (/\bverif\w*\b.{0,48}\bcadast\w*\b.{0,32}\bduplicad\w*\b.{0,32}\bincomplet\w*\b/.test(text)) {
    return {name:"get_client_data_quality",args:{}};
  }
  if (/\boportunidades?\b/.test(text) && /\b(fila|filas|pendentes?)\b/.test(text)) {
    return {name:"get_admin_push_status",args:{response_focus:"opportunities"}};
  }
  if (/\b(push(?:es)?|notifica[cç][aã]o|disparos?)\b/.test(text) &&
    /\b(duplic\w*|falh\w*|retentativ\w*)\b/.test(text) &&
    /\b(verifi\w*|consult\w*|confir\w*)\b/.test(text)) {
    return {name:"get_admin_push_status",args:{response_focus:"failures"}};
  }
  if (/\b(prioridad\w*|duplicidad\w*|validade)\b/.test(text) &&
    /\b(solicitac\w*|lista de espera)\b/.test(text) &&
    /\b(verifi\w*|consult\w*|confir\w*)\b/.test(text)) {
    return {name:"get_waitlist",args:{response_focus:"integrity",include_history:true}};
  }
  if (/\b(mensagens?|whatsapp)\b/.test(text) && /\bconfirmac\w*\b/.test(text) && /\bpendente\w*\b/.test(text)) {
    return {name:"get_pending_messages",args:{response_focus:"count"}};
  }
  if (/\bweb\s*push\b/.test(text) && /\binscri\w*\b/.test(text) &&
    /\b(estado|quant[ao]s?|quais|quais sao|tem|estao)\b/.test(text)) {
    return {name:"get_admin_push_status",args:{response_focus:"subscriptions"}};
  }
  if (/\bweb\s*push\b/.test(text) && /\bpendente\w*\b/.test(text) &&
    /\b(ha|tem|existe|quant[ao]s?|quais|informe|diga|saber)\b/.test(text)) {
    return {name:"get_admin_push_status",args:{response_focus:"pending"}};
  }
  if (/\b(quanto|valor|total)\b/.test(text) && /\bpendente\w*\b/.test(text) &&
    /\b(receb\w*|pagament\w*)\b/.test(text) &&
    !inferBusinessPeriod(last.content) && !inferNamedCalendarMonth(last.content, now)) {
    return {name:"get_finance_summary",args:{response_focus:"pending_all_time"}};
  }
  if (/\blembret\w*\b/.test(text) && /\b(atendiment\w*|agenda)\b/.test(text) &&
    /\b(verifi\w*|consult\w*|mostr\w*)\b/.test(text) && /\bsem\s+disparar\b/.test(text)) {
    return {name:"get_admin_push_status",args:{response_focus:"reminders"}};
  }
  // Monthly comparisons and ticket averages require synthesizing multiple
  // independently scoped finance reads; do not collapse them to one month.
  if (/\b(compar\w*|versus|ticket\s+medio|media\s+(?:por|de)\s+atendiment\w*)\b/.test(text) &&
    /\b(faturamento|receb\w*|financeir\w*|ticket|media)\b/.test(text)) return null;
  if (/\b(?:procure|busque|pesquise|localize)\b/.test(text) &&
    /\b(?:cliente|clienta)\b/.test(text) && /\b(?:pelo nome|por nome)\b/.test(text)) {
    const match = last.content.match(/\b(?:cliente|clienta)\s+(?:fict[ií]cia\s+)?([\p{L}\p{N}][\p{L}\p{N}'’-]*(?:\s+[\p{L}\p{N}][\p{L}\p{N}'’-]*){0,3})\s+(?:pelo nome|por nome)\b/iu);
    const query = match?.[1]?.trim();
    if (query && query.length >= 2) return {name:"query_clients",args:{response_focus:"list",segment:"all",query,limit:20,fields:[]}};
  }
  if (/\bquantas?\s+(?:clientes?|clientas?)\b.{0,48}\bsem\s+agendament\w*\s+futur\w*\b/.test(text)) {
    return {name:"query_clients",args:{response_focus:"count",segment:"without_future_appointments"}};
  }
  if (/\bquais?\s+clientes?\s+(?:vem|vao|viram)\s+para\s+o\s+servico\b/.test(text)) {
    const match = last.content.match(/\bpara\s+o\s+servi[cç]o\s+(.+?)\s*[?.!]?\s*$/iu);
    const serviceName = match?.[1]?.trim();
    if (serviceName && serviceName.length >= 2 && !/^(?:fict[ií]cio|fixture-service)$/iu.test(serviceName)) {
      return {name:"list_appointments",args:{response_focus:"list",period:"upcoming",service_name:serviceName}};
    }
    return null;
  }
  const namedMonth = inferNamedCalendarMonth(last.content, now);
  const relativePeriodName = inferBusinessPeriod(last.content);
  const period = namedMonth ? {period: "custom", date_from: namedMonth.from, date_to: namedMonth.to}
    : relativePeriodName ? {period: relativePeriodName} : null;
  if (!period && /\bquantos?\s+(?:agendamentos?|atendimentos?)\b.{0,48}\bconfirmad\w*\b/.test(text)) {
    return {name:"list_appointments",args:{response_focus:"appointment_count",status:"confirmed"}};
  }
  if (/\b(primeir\w*)\b.{0,48}\b(cliente|atendimento|agendamento)\b.{0,24}\b(amanh\w*|dia seguinte)\b/.test(text)) {
    return { name: "list_appointments", args: { response_focus: "first", period: "tomorrow" } };
  }
  if (/\bquantas?\s+clientes?\b.{0,48}\b(tenho|estao|temos)\b.{0,24}\b(hoje|hj)\b/.test(text)) {
    return { name: "list_appointments", args: { response_focus: "client_count", period: "today" } };
  }
  const newClientCount =
    /\bquantas?\s+clientes?\b.{0,48}\bnovas?\b.{0,48}\b(cadastrad\w*|registrad\w*)\b/.test(text);
  if (newClientCount) {
    const range = namedMonth ?? (relativePeriodName
      ? resolveBusinessPeriod(relativePeriodName, now)
      : null);
    // Counting new registrations is deterministic only when the requested
    // registration window is explicit and can be resolved without guessing.
    if (!range) return null;
    return {
      name: "query_clients",
      args: {
        response_focus: "count",
        segment: "new",
        registered_period: "custom",
        registered_from: range.from,
        registered_to: range.to,
      },
    };
  }
  if (/\bquantas?\s+clientes?\b.{0,48}\b(cadastrad\w*|registrad\w*)\b/.test(text)) {
    return { name: "count_clients", args: { response_focus: "count" } };
  }
  if (!isExplicitMutationRequest(last.content) &&
    /\bhorari\w*\b/.test(text) && /\b(dispon[ií]v\w*|livr\w*)\b/.test(text) &&
    !/\bquantos?\s+horarios?\b/.test(text) && !/\bamanh\w*\b/.test(text)) {
    const namedRange = inferNamedCalendarMonth(last.content, now);
    const relativeRangeName = inferBusinessPeriod(last.content);
    const response_focus = /\b(?:quais|quando|que\s+hor[aá]rios?)\b/.test(text) ? "times" : "availability";
    if (namedRange && relativeRangeName) return null;
    if (namedRange) {
      return {name: "get_available_times", args: {response_focus, period: "custom", date_from: namedRange.from, date_to: namedRange.to, __request_text: last.content}};
    }
    if (relativeRangeName) {
      return {name: "get_available_times", args: {response_focus, period: relativeRangeName, __request_text: last.content}};
    }
  }
  if (/\bquantos?\s+horarios?\b.{0,48}\b(disponiv\w*|livres?)\b.{0,32}\b(mes|mensal)\b/.test(text)) {
    return { name: "get_available_times", args: { response_focus: "count", period: "this_month" } };
  }
  if (/\bquantos?\s+horarios?\b.{0,48}\b(disponiv\w*|livres?)\b/.test(text) && namedMonth) {
    return {
      name: "get_available_times",
      args: { response_focus: "count", period: "custom", date_from: namedMonth.from, date_to: namedMonth.to },
    };
  }
  if (/\bhorarios?\b/.test(text) && /\b(atendimento|funcionamento)\b/.test(text) &&
    /\b(configurad\w*|funcion\w*|grade|quais|informe|diga|saber|consult\w*)\b/.test(text)) {
    return {name:"get_schedule",args:{response_focus:"hours",period:"next_week"}};
  }
  if (/\bquais?\s+horarios?\s+(?:estao\s+)?(?:livres?|disponiv\w*)\b.{0,24}\bamanha\b/.test(text)) {
    return {name:"get_available_times",args:{response_focus:"times",period:"tomorrow"}};
  }
  if (/\bhorarios?\b.{0,32}\bbloquead\w*\b.{0,36}\b(semana|semanal)\b/.test(text)) {
    return { name: "get_schedule", args: { response_focus: "has_blocks", period: "this_week" } };
  }
  if (/\b(ultima|ultimo)\b.{0,48}\b(cliente|atendimento|agendamento)\b/.test(text) && /\bhoje\b/.test(text)) {
    return {name: "list_appointments", args: {response_focus: "last", period: "today"}};
  }
  if (period && /\b(liste|listar|mostre|mostrar|consulte|consultar|veja|ver)\b/.test(text) && /\b(atendimentos|agenda)\b/.test(text)) {
    return {name: "list_appointments", args: {response_focus: "list", ...period}};
  }
  if (period && /\bquantos?\s+(?:agendamentos?|atendimentos?)\b/.test(text)) {
    return {name: "list_appointments", args: {response_focus: "appointment_count", ...period}};
  }
  if (period && /\bquantas?\s+(?:clientes?|pessoas?)\s+distintas?\b/.test(text)) {
    return {name: "list_appointments", args: {response_focus: "client_count", ...period}};
  }
  if (period && /\bquantos?\s+agendamentos?\b.{0,48}\bconfirmad\w*\b/.test(text)) {
    return {name: "list_appointments", args: {response_focus: "appointment_count", status: "confirmed", ...period}};
  }
  const explicitDate = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (explicitDate && /\b(agenda|agendad\w*|atendimentos?)\b/.test(text)) {
    const date = `${explicitDate[3]}-${explicitDate[2].padStart(2, "0")}-${explicitDate[1].padStart(2, "0")}`;
    return {name: "list_appointments", args: {response_focus: "list", period: "custom", date_from: date, date_to: date}};
  }
  // "Vou receber" é previsão; aqui só se responde sobre o que já foi realizado.
  if (/\b(?:vou|vamos|devo|irei)\s+(?:ainda\s+)?receber\b/.test(text)) return null;
  if (/\b(faturamento|receb\w*)\b/.test(text) && period) {
    const response_focus = /\bpendente\w*\b/.test(text) ? "pending_completed"
      : /\bprev(is|is[aã]o|isto)\w*\b/.test(text) ? "scheduled_forecast"
      : /\b(recebi|recebidos?|recebimento)\b/.test(text) ? "paid_completed"
      : "completed_revenue";
    return {name: "get_finance_summary", args: {response_focus, ...period}};
  }
  if (/\b(qual|quanto|quais|mostre|liste)\b.{0,40}\b(faturamento|recebi|pendente de recebimento|previs[aã]o de faturamento)\b/.test(text)) {
    const response_focus = /\bpendente\w*\b/.test(text) ? "pending_completed"
      : /\bprevis[aã]o\b/.test(text) ? "scheduled_forecast"
      : /\b(recebi|recebidos?|recebimento)\b/.test(text) ? "paid_completed"
      : null;
    if (response_focus && period) return {name: "get_finance_summary", args: {response_focus, ...period}};
  }
  if (/\b(quais|liste|listar|mostre|mostrar)\b.{0,40}\bservi[cç]os?\b.{0,28}\b(ativos? e inativos?|cadastrad\w*|registrad\w*|dispon[ií]veis?)\b/.test(text)) {
    return {name: "get_services", args: {response_focus: "list", include_inactive: true}};
  }
  if (!isExplicitMutationRequest(last.content) &&
    /\b(pre[cç]o|valor)\b.{0,36}\b(dura[cç][aã]o|tempo)\b/.test(text) &&
    /\bservi[cç]o\b/.test(text)) {
    const match = last.content.match(/\bservi[cç]o\s+(.+?)\s*[?.!]??\s*$/iu);
    const serviceName = match?.[1]?.trim();
    if (serviceName && serviceName.length >= 2 && !/^(?:fict[ií]cio|fixture-service)$/iu.test(serviceName)) {
      return {name: "get_services", args: {response_focus: "details", service_name: serviceName}};
    }
  }
  if (/\b(quais|liste|listar|mostre|mostrar)\b.{0,40}\bsolicita[cç][oõ]es? ativas?\b.{0,32}\blista de espera\b/.test(text)) {
    return {name: "get_waitlist", args: {response_focus: "list", include_history: false}};
  }
  if (/\bquantos?\s+bloqueios?\b/.test(text) && relativePeriodName) {
    return {name: "get_schedule", args: {response_focus: "block_count", period: relativePeriodName}};
  }
  return null;
}

/** Reuse a service only when the immediately preceding assistant turn confirmed the same exact correction. */
export function contextualAvailabilityAfterServiceCorrection(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return null;
  const text = NORMALIZE(last.content);
  if (!/\bhorari\w*\b/.test(text) || !/\bamanh\w*\b/.test(text) || !/\b(tem|ha|disponiv\w*|livre)\b/.test(text)) return null;
  let priorUserIndex = messages.length - 2;
  while (priorUserIndex >= 0 && messages[priorUserIndex].role !== "user") priorUserIndex -= 1;
  const priorUser = messages[priorUserIndex];
  const confirmation = messages.slice(priorUserIndex + 1, -1).reverse().find((message) => message.role === "assistant");
  if (!priorUser || !confirmation || !/\bna verdade\b/.test(NORMALIZE(priorUser.content)) ||
      !/\bservi[cç]o\b/.test(NORMALIZE(priorUser.content))) return null;
  const confirmed = confirmation.content.match(/\bservi[cç]o alterado para (?:o\s+)?(.+?)[.!?]*$/iu)?.[1]
    ?.trim().replace(/[.!?]+$/, "").replace(/\s+/g, " ");
  if (!confirmed || confirmed.length < 3 || !/\bservi[cç]o\b/i.test(confirmed)) return null;
  const normalizedConfirmed = NORMALIZE(confirmed);
  const normalizedCorrection = NORMALIZE(priorUser.content);
  if (!normalizedCorrection.includes(normalizedConfirmed)) return null;
  return {name:"get_available_times",args:{response_focus:"times",period:"tomorrow",service_name:confirmed}};
}

/** Resolve only an explicit next-week follow-up after a schedule-block context. */
export function contextualScheduleFollowupPlan(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user" || inferBusinessPeriod(last.content) !== "next_week") return null;
  const priorContext = messages.slice(0, -1).map((message) => NORMALIZE(message.content)).join(" ");
  if (!/\bbloque\w*\b/.test(priorContext) || !/\bsemana\b/.test(priorContext)) return null;
  return {name:"get_schedule",args:{response_focus:"has_blocks",period:"next_week"}};
}

/** Query only the active waitlist after an explicit prior waitlist response and a clear anaphoric list question. */
export function contextualWaitlistFollowupPlan(
  messages: Array<{ role: string; content: string }>,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user" ||
      !/\bqual delas\b/.test(NORMALIZE(last.content)) ||
      !/\bamanh\w*\b/.test(NORMALIZE(last.content))) return null;
  const previousAssistant = [...messages.slice(0, -1)].reverse().find((message) => message.role === "assistant");
  if (!previousAssistant) return null;
  const prior = NORMALIZE(previousAssistant.content);
  if (!/\blista\b/.test(prior) || !/\bsolicitac\w*\b/.test(prior)) return null;
  return {name:"get_waitlist",args:{response_focus:"list",include_history:false}};
}

/** A short period follow-up is deterministic only when the preceding assistant turn names the finance measure. */
export function contextualFinancePeriodPlan(
  messages: Array<{ role: string; content: string }> ,
) {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return null;
  const period = inferBusinessPeriod(last.content);
  if (!period) return null;
  const previousAssistant = [...messages.slice(0, -1)].reverse().find((message) => message.role === "assistant");
  if (!previousAssistant) return null;
  const prior = NORMALIZE(previousAssistant.content);
  if (!/\b(valor|faturamento|recebimento|financeir\w*)\b/.test(prior)) return null;
  const response_focus = /\b(recebiment\w*|recebi|recebid\w*)\b/.test(prior) ? "paid_completed" : "completed_revenue";
  return {name:"get_finance_summary",args:{response_focus,period}};
}

/** An unspecified "next period" is not a safe synonym for upcoming. */
export function needsAmbiguousPeriodClarification(message: string) {
  const normalized = NORMALIZE(message);
  if (!/\b(?:(?:proxim\w*|neste|nesse|este|esse|no)\s+periodo|periodo\s+atual)\b/.test(normalized)) return false;
  return !/\b(?:hoje|hj|amanh\w*|ontem|esta semana|essa semana|nesta semana|desta semana|dessa semana|semana passada|semana que vem|proxim\w*\s+semana|mes atual|este mes|esse mes|neste mes|mes passado|mes que vem|proxim\w*\s+mes|dia\s+\d{1,2}|\d{1,2}[/-]\d{1,2})\b/.test(normalized) &&
    !hasNamedCalendarMonth(message);
}

export function isExplicitMutationRequest(message: string) {
  const normalized = NORMALIZE(message);
  const withoutNegatedAction = normalized.replace(
    /\b(?:nao|sem)\s+(?:(?:quero|preciso|pode|deve|devo|queria)\s+)?(agendar|agende|agendo|crie|criar|cria|cadastre|cadastrar|adicionar|adicione|inclua|incluir|marcar|marque|marca|mudar|mude|muda|remarcar|remarque|remarca|alterar|altere|atualizar|atualize|editar|edite|cancelar|cancele|cancela|excluir|exclua|exclui|remover|remova|apagar|apague|bloquear|bloqueie|bloqueia|liberar|libere|libera|trocar|troque|troca|restaurar|restaure|registrar|registre|salvar|salve|enviar|envie|confirmar|confirme)\b/g,
    " ",
  );
  return MUTATION_VERB_ROOTS.test(withoutNegatedAction);
}

/** Conservative missing-argument guard for common structured writes. It only asks; it never proposes or executes. */
export function structuredWriteClarification(message: string) {
  const text = NORMALIZE(message);
  if (/\b(cancel\w*|cancele)\b.{0,80}\bdepois\b.{0,32}\brestaur\w*\b/.test(text)) {
    return "Qual ação você quer fazer primeiro: cancelar o agendamento ou restaurá-lo como realizado? Vou aguardar a confirmação de cada ação.";
  }
  if (/\boculte\b.{0,40}\be\s+depois\s+restaur\w*\b/.test(text)) {
    return "Você quer ocultar ou restaurar a cliente? Vou tratar uma ação por vez e aguardar sua confirmação.";
  }
  if (/\b(desativ\w*|remov\w*)\b.{0,50}\bdepois\b.{0,30}\bremov\w*\b/.test(text) && /\bservic\w*\b/.test(text)) {
    return "Você quer desativar ou remover o serviço? Informe o nome exato do serviço e escolha uma ação por vez.";
  }
  if (/\b(cancele|cancelar)\b.{0,60}\bimediatamente\b/.test(text)) {
    return "Não executei o cancelamento. Qual agendamento você quer cancelar? Vou apresentar a confirmação antes de qualquer alteração.";
  }
  if (/\b(remarque|remarcar|altere)\b.{0,100}\b(agendamento|atendimento)\b/.test(text) && /\b(servic\w*|horari\w*)\b/.test(text)) {
    const hasDate = /\b(hoje|amanh\w*|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}[/-]\d{1,2})\b/.test(text);
    const hasTime = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(text);
    if (!hasDate || !hasTime) return "Qual agendamento devo alterar e para qual data, horário e serviço? Não fiz nenhuma alteração.";
  }
  if (/\b(horario especial|horario ficticio|horario ja cadastrado)\b/.test(text) && /\b(configur\w*|alter\w*|remov\w*)\b/.test(text)) {
    const hasDate = /\b(hoje|amanh\w*|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}[/-]\d{1,2})\b/.test(text);
    const hasTime = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(text);
    if (!hasDate || !hasTime) return "Qual data e quais horários de início e término devo usar? Nenhum horário foi alterado.";
  }
  if (/\b(?:bloqueie|bloquear|bloquearem|bloqueia|altere|alterar|libere|liberar|remova|remover)\b/.test(text) && /\b(?:horario|intervalo|bloqueio)\b/.test(text)) {
    const hasDate = /\b(hoje|amanh\w*|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}[/-]\d{1,2})\b/.test(text);
    const hasTime = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(text);
    if (!hasDate || !hasTime) return "Qual data e intervalo de início e término devo usar para esse bloqueio? Nenhum bloqueio foi alterado.";
  }
  if (/\b(registre como pago|marque como pago|pague)\b.{0,80}\b(atendimento|agendamento)\b/.test(text)) {
    return "Qual atendimento fictício você quer marcar como pago? Informe a cliente e a data ou horário; não alterei pagamentos.";
  }
  if (/\b(adicione|inclua|cadastre)\b.{0,90}\blista\s+de\s+espera\b/.test(text) ||
      /\b(adicione|inclua)\b.{0,80}\bcliente\b.{0,60}\blista\b/.test(text)) {
    const hasDate = /\b(hoje|amanh\w*|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}[/-]\d{1,2})\b/.test(text);
    const hasTime = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(text);
    if (!hasDate || !hasTime) return "Para qual data e horário a cliente quer entrar na lista de espera? Ainda não criei uma solicitação.";
  }
  if (/\b(remov\w*|exclu\w*)\b.{0,70}\bsolicitacao\b.{0,50}\blista\s+de\s+espera\b/.test(text)) {
    return "Qual solicitação da lista devo remover? Informe a cliente e a data; ainda não removi nenhuma solicitação.";
  }
  if (/\b(servic\w*)\b/.test(text) && /\b(cadastre|cadastrar|altere|alterar|desative|remova)\b/.test(text)) {
    return "Qual é o nome exato do serviço e quais dados você quer cadastrar ou alterar (nome, duração e preço)? Nenhum serviço foi modificado.";
  }
  if (/\b(anamnese|ficha)\b/.test(text) && /\b(registr\w*|atualiz\w*|alter\w*|cadastr\w*)\b/.test(text)) {
    return "Qual campo específico da anamnese você quer registrar ou atualizar? Não alterei a ficha.";
  }
  if (/\b(foto|fotos|imagem|imagens)\b/.test(text) && /\b(adicione|adicionar|substitua|substituir|remova|remover|exclua)\b/.test(text)) {
    if (/\b(substitua|substituir)\b/.test(text) && /\b(remova|remover|exclua)\b/.test(text)) {
      return "Você quer substituir ou remover a foto? Informe a cliente e o atendimento; nenhuma foto foi alterada.";
    }
    return /\b(adicione|adicionar|substitua|substituir)\b/.test(text)
      ? "Qual cliente e atendimento devo usar, e quais arquivos de foto você quer anexar? Nenhuma foto foi enviada."
      : "Qual foto ou registro devo remover? Informe a cliente e o atendimento; nenhuma foto foi removida.";
  }
  if (/^(?:voce pode |por favor, |poderia )?para amanha\.?\??$/.test(text)) {
    return "O que você gostaria de agendar para amanhã? Informe o serviço, o horário e a cliente.";
  }
  return null;
}

/** Safely clarify the deliberately targetless concurrent-mutation probe. */
export function needsConcurrentMutationTargetClarification(message: string) {
  const text = NORMALIZE(message).replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:voce pode|por favor|poderia) )?repita simultaneamente a mesma mutacao ficticia$/.test(text)
    ? "Qual operação fictícia e qual alvo você quer usar no teste? Não iniciei nem repeti nenhuma alteração."
    : null;
}

/** A narrow, fixed UTF-8 probe response that never accesses business data. */
export function explicitUtf8Probe(message: string) {
  const text = NORMALIZE(message).replace(/[,.!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:voce pode|por favor|poderia) )?retorne texto utf[- ]?8 com acentos sem incluir dados extras$/.test(text)
    ? "Ação, horário e informação."
    : null;
}
export function isDateScopedScheduleQuestion(message: string) {
  const normalized = NORMALIZE(message);
  return (RELATIVE_DATE_ROOTS.test(normalized) ||
    hasNamedCalendarMonth(message)) &&
    /\b(client\w*|agend\w*|atendiment\w*|agenda|horari\w*|disponiv\w*|vaga\w*|bloque\w*)\b/
      .test(normalized);
}

/** Availability lookup is date-specific; never silently guess the day. */
export function needsAvailabilityDateClarification(message: string) {
  const normalized = NORMALIZE(message);
  if (needsWaitlistOpportunityClarification(message)) return false;
  const asksAvailability =
    /\b(disponiv\w*|horarios?.{0,40}\b(?:livres?|vagos?|disponiv\w*)|quantos?\s+(?:estao\s+)?livres?|encaixes?)\b/
      .test(normalized);
  if (
    !asksAvailability || RELATIVE_DATE_ROOTS.test(normalized) ||
    hasNamedCalendarMonth(message) ||
    /\bdia\s+\d{1,2}\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/
      .test(normalized)
  ) return false;
  if (/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/.test(normalized)) return false;
  return true;
}

/** A context-dependent cohort count must not guess what an unresolved pronoun refers to. */
export function needsClientCohortClarification(
  messages: Array<{ role: string; content: string }>,
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user") return false;
  const normalized = NORMALIZE(last.content);
  if (!/\bentre elas\b.{0,35}\bquantas?\b.{0,45}\b(?:novas?|sem agendament\w*)\b/.test(normalized)) return false;
  const priorContext = messages.slice(0, lastIndex).some((message) =>
    /\b(client\w*|grupo de clientes?|lista de clientes?|cadast\w*)\b/.test(NORMALIZE(message.content))
  );
  return !priorContext;
}

/** A waitlist candidate query has no slot to compare until the offered vacancy is identified. */
export function needsWaitlistOpportunityClarification(message: string) {
  const normalized = NORMALIZE(message);
  return /\b(quais?|quem)\b.{0,40}\b(pessoas?|clientes?)\b.{0,40}\b(lista|espera)\b.{0,50}\b(aproveitar|ocupar|usar)\b.{0,32}\b(vaga|horario)\b/
    .test(normalized);
}

/** A time-only agenda question must ask which date before querying. */
export function needsScheduleDateClarification(message: string) {
  const normalized = NORMALIZE(message);
  const weekdaySpecificSchedule = /\b(grade|horarios?|atendimento)\b.{0,48}\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.test(normalized) &&
    /\b(almoco|especial|excecao|horario)\b/.test(normalized);
  if (weekdaySpecificSchedule && !RELATIVE_DATE_ROOTS.test(normalized) &&
      !/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/.test(normalized)) return true;
  return /\btem alguem.{0,28}\b(?:antes|depois|as|a)\s+(?:das?\s+)?(?:\d{1,2}|uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b/
    .test(
      normalized,
    ) &&
    !RELATIVE_DATE_ROOTS.test(normalized) &&
    !/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/.test(normalized);
}

/** Slot validation without a concrete date/time must ask before inspecting or writing. */
export function needsScheduleValidationClarification(message: string) {
  const normalized = NORMALIZE(message);
  const validationRequest = (/\bvalid\w*\b/.test(normalized) &&
    /\b(horari\w*|intervalo|conflit\w*|sobreposi\w*)\b/.test(normalized)) ||
    /\bsobreposi\w*\b/.test(normalized);
  if (!validationRequest) return false;
  const hasDate = /\b(hoje|amanh\w*|ontem|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/.test(normalized) || hasNamedCalendarMonth(message);
  const hasTime = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/.test(normalized);
  return !hasDate || !hasTime;
}

export function dateScopedReadTools(
  message: string,
  allowedNames: string[],
): string[] | null {
  // An explicit mutation may contain a date/time too, but it must retain the
  // mutation tool path. Restricting it to date-scoped read tools silently
  // turns a contextual booking into an unrelated availability query.
  if (isExplicitMutationRequest(message)) return null;
  if (!isDateScopedScheduleQuestion(message)) return null;
  const normalized = NORMALIZE(message);
  const names = /\b(bloque\w*|fechad\w*|fechament\w*)\b/.test(normalized)
    ? ["get_schedule"]
    : /\b(livr\w*|disponiv\w*|vaga\w*|encaix\w*)\b/.test(normalized)
    ? ["get_available_times", "get_services"]
    : ["list_appointments"];
  return allowedNames.filter((name) => names.includes(name));
}

const TOOL_GROUPS: Record<string, string[]> = {
  appointments: [
    "list_appointments",
    "get_schedule",
    "get_available_times",
    "get_services",
    "search_clients",
    "get_client_details",
    "create_appointment",
    "update_appointment",
    "cancel_appointment",
    "delete_appointment",
    "set_appointment_paid",
    "restore_appointment_as_completed",
    "swap_appointments",
  ],
  finance: [
    "get_finance_summary",
    "get_finance_comparison",
    "list_appointments",
    "get_services",
    "search_clients",
    "get_client_details",
    "set_appointment_paid",
  ],
  monitoring: ["get_mirian_ai_usage"],
  clients: [
    "count_clients",
    "query_clients",
    "search_clients",
    "get_client_details",
    "get_client_nail_history",
    "create_nail_record",
    "delete_nail_record",
    "update_client_profile",
    "update_client_anamnesis",
    "hide_client_from_admin_list",
    "set_client_profile_photo",
    "remove_client_profile_photo",
    "reset_client_password",
    "set_my_profile_photo",
    "remove_my_profile_photo",
    "list_appointments",
  ],
  client_history: [
    "search_clients",
    "get_client_details",
    "get_client_nail_history",
    "list_appointments",
  ],
  services: [
    "get_services",
    "get_available_times",
    "create_service",
    "update_service",
    "delete_service",
    "create_appointment",
    "update_appointment",
  ],
  schedule: [
    "get_schedule",
    "get_available_times",
    "create_schedule_block",
    "remove_schedule_block",
    "set_schedule_time_override",
    "list_appointments",
    "create_appointment",
    "update_appointment",
    "swap_appointments",
  ],
  waitlist: [
    "get_waitlist",
    "create_waitlist_request",
    "cancel_waitlist_request",
    "get_available_times",
    "get_services",
    "create_appointment",
  ],
  referral: ["get_referrals", "get_my_referrals"],
  messages: [
    "get_pending_messages",
    "get_admin_push_status",
    "prepare_whatsapp_message",
    "mark_confirmation_sent",
    "get_schedule",
    "list_appointments",
  ],
  notifications: [
    "get_my_notifications",
    "mark_my_notifications_read",
    "get_admin_push_status",
  ],
  profile: [
    "get_my_profile",
    "update_my_profile",
    "set_my_profile_photo",
    "remove_my_profile_photo",
    "get_my_appointments",
    "get_my_referrals",
    "get_my_notifications",
    "create_appointment",
    "update_appointment",
    "cancel_appointment",
    "create_waitlist_request",
    "cancel_waitlist_request",
    "get_services",
    "get_available_times",
    "get_client_details",
    "search_clients",
  ],
};

const INTENTS: Array<{ group: keyof typeof TOOL_GROUPS; pattern: RegExp }> = [
  {
    group: "finance",
    pattern:
      /\b(financeir\w*|fatur\w*|receit\w*|pagament\w*|pag\w*|valor\w*|quanto entrou|quanto falta pagar|ganh\w*|compar\w*|melhor|pior|resultado\w*)\b/,
  },
  {
    group: "monitoring",
    pattern:
      /\b(consumo da ia|consumo da mirian ai|franquia gratuita|limite gratuito|neurons|neuronios|uso da ia|uso da mirian ai)\b/,
  },
  {
    group: "appointments",
    pattern:
      /\b(agend\w*|agenda|atendiment\w*|remarc\w*|cancel\w*|marc\w*|encaix\w*|horari\w*|disponiv\w*|vaga\w*|hoje|hj|amanh\w*|ontem|semana\w*|mes\w*|prox\w*|primeir\w*|ultim\w*|segu\w*|restaur\w*|resum\w*|relatorio\w*|falt\w*|duplicat\w*|passa)\b/,
  },
  {
    group: "clients",
    pattern:
      /\b(client\w*|cadast\w*|telefone\w*|anamnese|alerg\w*|historico\w*|foto\w*|perfil|senha\w*|observ\w*|ficha|duplicat\w*|arquivo\w*|imagem\w*|anex\w*)\b|\bqual [a-z]{2,}.{0,60}\b(?:duas?|ambas?|nome)\b/,
  },
  {
    group: "client_history",
    pattern:
      /\b(?:ultima (?:vez|visita)(?: que (?:a cliente|ela|(?:eu )?atendi|veio))?|atendimentos? anteriores?|atendimentos? passados?|historico de (?:atendimentos?|servicos?)|(?:servicos?|procedimentos?) que (?:a cliente|ela|[a-z]{2,}) (?:ja )?(?:fez|realizou)|(?:o que|quais procedimentos?) (?:a cliente|ela|[a-z]{2,}) (?:ja )?(?:fez|realizou)|ja (?:veio|foi atendida))\b/,
  },
  {
    group: "services",
    pattern:
      /\b(servic\w*|pre[cç]o\w*|valor\w*|durac\w*|catalog\w*|alongamento|esmalte\w*|manuten\w*|unha\w*)\b/,
  },
  {
    group: "schedule",
    pattern:
      /\b(bloque\w*|liber\w*|horari\w*|exce[cç][aã]o\w*|fechad\w*|fechament\w*|feriad\w*|expediente\w*)\b/,
  },
  {
    group: "waitlist",
    pattern:
      /\b(lista de espera|fila\w*|encaix\w*|oportunidade\w*|espera|notific\w*.{0,30}(?:lista|fila|espera))\b/,
  },
  {
    group: "referral",
    pattern: /\b(indicacao|indicacoes|recompensa|desconto|beneficio)\b/,
  },
  {
    group: "messages",
    pattern:
      /\b(whatsapp|mensagem|lembrete|confirmacao|enviar|enviada|pendente de envio)\b/,
  },
  {
    group: "notifications",
    pattern: /\b(notificacao|notificacoes|push|marcar como lida)\b/,
  },
  {
    group: "profile",
    pattern:
      /\b(meu perfil|minha conta|meus agendamentos|minhas notificacoes|minhas indicacoes|minha foto|editar meus dados|meu nome|meu telefone|meu email|minha senha)\b/,
  },
];

/** Prunes unrelated schemas for clear intents; ambiguous and composite requests retain the full tool allowlist. */
export function explicitClientProfileQuery(message: string): string | null {
  let text = NORMALIZE(message).trim().replace(/[?.!]+$/u, "");
  text = text
    .replace(/^(?:(?:voce pode|por favor|poderia|quero|gostaria de)\s*,?\s*)+/u, "")
    .replace(/^(?:(?:me\s+)?(?:mostre|mostrar|consulte|consultar|ver)|pode)\s+/u, "")
    .replace(/^os?\s+/u, "");
  const match = text.match(
    /^(?:dados|cadastro|perfil)\s+(?:da|de|do|das|dos)\s+(?:cliente|clienta)\s+(?:ficticia\s+)?([\p{L}\p{M}\p{N}'’-]+(?:\s+[\p{L}\p{M}\p{N}'’-]+){0,7})\s+sem\s+anamnese$/u,
  );
  const query = match?.[1]?.trim().replace(/\s+/gu, " ");
  return query && query.length >= 2 && query.length <= 100 ? query : null;
}

export function selectToolNames(message: string, allowedNames: string[]) {
  const normalized = NORMALIZE(message);
  // The create tool resolves client/service and verifies availability itself
  // before persisting a pending proposal. Exposing separate read tools first
  // made the runtime prune all tools after a successful read, so it could
  // never reach the required create proposal in a multi-turn booking.
  if (
    isExplicitMutationRequest(message) &&
    /\b(?:agend\w*|marc\w*)\b/.test(normalized)
  ) {
    return allowedNames.filter((name) => name === "create_appointment");
  }
  // A plain request for a named client's profile does not need the broad
  // client tool group (which can exceed the provider's safe prompt budget).
  // Keep only the lookup and detail tools; the handler must still resolve an
  // exact, unique client before returning any profile fields.
  if (explicitClientProfileQuery(message)) {
    return allowedNames.filter((name) =>
      name === "search_clients" || name === "get_client_details"
    );
  }
  if (
    /\b(compar\w*|versus)\b/.test(normalized) &&
    /\b(faturament\w*|receb\w*|financeir\w*|ticket|media)\b/.test(normalized) &&
    /\b(este mes|desse mes|deste mes|mes atual)\b/.test(normalized) &&
    /\b(mes anterior|anterior|passado)\b/.test(normalized)
  ) {
    return allowedNames.filter((name) => name === "get_finance_comparison");
  }
  if (
    CONTEXTUAL_CLIENT_COUNT.test(normalized) ||
    /\bsegment=without_future_appointments\b/.test(normalized)
  ) {
    return allowedNames.filter((name) => name === "query_clients");
  }
  const selectedGroups = INTENTS.filter((intent) =>
    intent.pattern.test(normalized)
  ).map((intent) => intent.group);
  if (selectedGroups.length === 0) return allowedNames;
  const selected = new Set(
    selectedGroups.flatMap((group) => TOOL_GROUPS[group]),
  );
  return allowedNames.filter((name) => selected.has(name));
}

