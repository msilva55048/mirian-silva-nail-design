import { hasNamedCalendarMonth, inferBusinessPeriod, inferNamedCalendarMonth, resolveBusinessPeriod } from "./timePeriod.ts";

const NORMALIZE = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase(
    "pt-BR",
  );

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
 * Carries an operational request forward only while the assistant is asking
 * the immediately preceding clarification question. This lets a short answer
 * such as a service name retain the tools and safety context of the request.
 */
export function activeClarificationRequest(
  messages: Array<{ role: string; content: string }>,
) {
  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  if (!last || last.role !== "user") return last?.content ?? "";

  let assistantIndex = lastIndex - 1;
  while (assistantIndex >= 0 && messages[assistantIndex].role !== "assistant") {
    assistantIndex -= 1;
  }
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

  const assistantText = messages[assistantIndex].content.trim();
  if (!assistantText.endsWith("?")) return last.content;

  if (!priorUser || !hasOperationalIntent(priorUser.content)) {
    return last.content;
  }
  return `${priorUser.content}\n${last.content}`;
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
  const isRegisteredCohort = /\b(cadastrad\w*|registrad\w*|total de clientes|quantas clientes tenho)\b/.test(cohort);
  if (isNewClientCohort && !period) return null;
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

export function deterministicAdminReadPlan(
  messages: Array<{ role: string; content: string }>,
) {
  const last = [...messages].reverse().find((item) => item.role === "user");
  if (!last) return null;
  const text = NORMALIZE(last.content);
  if (/\b(primeir\w*)\b.{0,48}\b(cliente|atendimento|agendamento)\b.{0,24}\b(amanh\w*|dia seguinte)\b/.test(text)) {
    return { name: "list_appointments", args: { response_focus: "first", period: "tomorrow" } };
  }
  if (/\bquantas?\s+clientes?\b.{0,48}\b(tenho|estao|temos)\b.{0,24}\b(hoje|hj)\b/.test(text)) {
    return { name: "list_appointments", args: { response_focus: "client_count", period: "today" } };
  }
  if (/\bquantas?\s+clientes?\b.{0,48}\b(cadastrad\w*|registrad\w*)\b/.test(text)) {
    return { name: "query_clients", args: { response_focus: "count", segment: "all" } };
  }
  if (/\bquantos?\s+horarios?\b.{0,48}\b(disponiv\w*|livres?)\b.{0,32}\b(mes|mensal)\b/.test(text)) {
    return { name: "get_available_times", args: { response_focus: "count", period: "this_month" } };
  }
  const namedMonth = inferNamedCalendarMonth(last.content);
  if (/\bquantos?\s+horarios?\b.{0,48}\b(disponiv\w*|livres?)\b/.test(text) && namedMonth) {
    return {
      name: "get_available_times",
      args: { response_focus: "count", period: "custom", date_from: namedMonth.from, date_to: namedMonth.to },
    };
  }
  if (/\bhorarios?\b.{0,32}\bbloquead\w*\b.{0,36}\b(semana|semanal)\b/.test(text)) {
    return { name: "get_schedule", args: { response_focus: "has_blocks", period: "this_week" } };
  }
  return null;
}

export function isExplicitMutationRequest(message: string) {
  const normalized = NORMALIZE(message);
  const withoutNegatedAction = normalized.replace(
    /\b(?:nao|sem)\s+(?:(?:quero|preciso|pode|deve|devo|queria)\s+)?(agendar|agende|agendo|crie|criar|cria|cadastre|cadastrar|adicionar|adicione|inclua|incluir|marcar|marque|marca|mudar|mude|muda|remarcar|remarque|remarca|alterar|altere|atualizar|atualize|editar|edite|cancelar|cancele|cancela|excluir|exclua|exclui|remover|remova|apagar|apague|bloquear|bloqueie|bloqueia|liberar|libere|libera|trocar|troque|troca|restaurar|restaure|registrar|registre|salvar|salve|enviar|envie|confirmar|confirme)\b/g,
    " ",
  );
  return MUTATION_VERB_ROOTS.test(withoutNegatedAction);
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
  const asksAvailability =
    /\b(disponiv\w*|horarios?.{0,40}\b(?:livres?|vagos?|disponiv\w*)|vagas?|encaixes?)\b/
      .test(normalized);
  if (
    !asksAvailability || RELATIVE_DATE_ROOTS.test(normalized) ||
    hasNamedCalendarMonth(message) ||
    /\bdia\s+\d{1,2}\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b/
      .test(normalized)
  ) return false;
  if (
    /\b(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/
      .test(normalized)
  ) return false;
  return true;
}

/** A time-only agenda question must ask which date before querying. */
export function needsScheduleDateClarification(message: string) {
  const normalized = NORMALIZE(message);
  return /\btem alguem.{0,28}\b(?:antes|depois|as|a)\s+(?:das?\s+)?(?:\d{1,2}|uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b/
    .test(
      normalized,
    ) &&
    !RELATIVE_DATE_ROOTS.test(normalized) &&
    !/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/.test(normalized);
}

export function dateScopedReadTools(
  message: string,
  allowedNames: string[],
): string[] | null {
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
export function selectToolNames(message: string, allowedNames: string[]) {
  const normalized = NORMALIZE(message);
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
