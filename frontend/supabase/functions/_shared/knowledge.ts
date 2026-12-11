export const MIRIAN_AI_KNOWLEDGE_REVISION = "2026-11-29.1";
export const MIN_KNOWLEDGE_SIMILARITY = 0.45;
export const MAX_KNOWLEDGE_CONTEXT_SIMILARITY_GAP = 0.05;

export type KnowledgeSource = {
  audience: "public" | "client" | "admin";
  title: string;
  content: string;
};

/**
 * Documentation questions have no operational tool intent. Keep a narrow
 * syntactic allowlist so business-data reads and writes still require tools.
 */
export function isKnowledgeOnlyRequest(message: string): boolean {
  const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").trim();
  const explicitDocumentationRequest = /^(?:explique|explica|descreva|descreve|quais regras documentadas|quais informacoes documentadas|qual procedimento documentado|como cuidar|como funciona|o que dizem os documentos)\b/
    .test(normalized);
  const asksForBusinessData =
    /\b(?:quant[oa]s?|tenho|meus?|minhas?|consulte|liste|mostre|exiba)\b/.test(normalized) &&
    /\b(?:clientes?|agenda|agend\w*|atendiment\w*|horari\w*|vagas?|servic\w*|fatur\w*|pre[cç]o\w*|valor\w*)\b/.test(normalized);
  return explicitDocumentationRequest && !asksForBusinessData;
}

function safeRetrievalTopic(message: string): string {
  return message
    .replace(/\[DADO_PRIVADO_\d{4}\]/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
    .replace(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9\s*)?\d(?:[\s.-]*\d){7,10}/g, " ")
    .replace(/\b(?:telefone|celular|e-?mail)\s+[\p{L}\p{N}._%+-]+/giu, " ")
    .replace(/\bcliente(?:\s+(?:chamada?|nova|cadastrada))?\s+[\p{Lu}][\p{L}'-]*(?:\s+[\p{Lu}][\p{L}'-]*){0,2}/gu, " cliente ")
    .replace(/\bpara\s+[\p{Lu}][\p{L}'-]*(?:\s+[\p{Lu}][\p{L}'-]*){0,2}/gu, " para cliente ")
    .replace(/\b(?:cliente(?:\s+(?:chamada?|nova|cadastrada))?|clienta|agendamento|agenda|atendimento)\s+(?:de|da|do|para)\s+[\p{Lu}][\p{L}'-]*(?:\s+[\p{Lu}][\p{L}'-]*){0,2}/gu, " cliente ")
    .replace(/\s+/g, " ").trim().slice(0, 700);
}

/** Build a domain query enriched with the already privacy-masked user topic. */
export function knowledgeQueryForRequest(message: string): string | null {
  const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
  const asksForScheduleRule =
    /\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.test(normalized) &&
    /\b(horari\w*|expediente|abre|fech\w*|comec\w*|ainda|sete|oito|nove)\b/
      .test(normalized);
  const asksForDocumentedGuidance = asksForScheduleRule ||
    /\b(regra\w*|politic\w*|procediment\w*|base de conhecimento|document\w*|orientac\w*|funciona\w*|explique\w*|explica\w*|descreva\w*|criter\w*|como cuidar|como fazer|como devo|o que fazer|quando devo|quando fazer|qual criterio|quais criterios)\b/
      .test(normalized);
  if (!asksForDocumentedGuidance) return null;
  let query: string;
  if (/\b(manuten\w*|cuidad\w*|unha\w*)\b/.test(normalized)) {
    query = "informações documentadas sobre cuidados estéticos e manutenção das unhas";
  } else if (/\b(espera|fila|encaix\w*|oportunidade\w*)\b/.test(normalized)) {
    query = "regras documentadas de lista de espera e oportunidades de horário";
  } else if (/\b(indicacao|recompensa|desconto|beneficio)\b/.test(normalized)) {
    query = "regras documentadas de indicações e recompensas";
  } else if (
    /\b(whatsapp|mensag\w*|lembret\w*|push|confirm\w*|notific\w*)\b/.test(
      normalized,
    )
  ) {
    query = "regras documentadas de mensagens, WhatsApp e notificações";
  } else if (
    /\b(financeir\w*|fatur\w*|anamnese|cadast\w*|dado pessoal)\b/.test(
      normalized,
    )
  ) {
    query = "regras documentadas de financeiro, cadastros e privacidade";
  } else if (asksForScheduleRule) {
    query = "regras documentadas da grade semanal, horários e expediente";
  } else if (
    /\b(agenda|agend\w*|atendiment\w*|horari\w*|disponibil\w*|bloque\w*|feriad\w*|remarc\w*|conflit\w*)\b/
      .test(normalized)
  ) {
    query = "regras documentadas de agenda, horários, duração, conflitos, bloqueios, feriados, criação e remarcação";
  } else if (/\b(servic\w*|pre[cç]o\w*|valor\w*|durac\w*)\b/.test(normalized)) {
    query = "regras documentadas sobre serviços, preços e durações";
  } else {
    query = "informações e regras documentadas sobre o funcionamento do site Mirian Silva Nail Design";
  }
  const topic = safeRetrievalTopic(message);
  return topic ? `${query}\nTema específico solicitado: ${topic}` : query;
}

export function filterKnowledgeMatches<T extends { similarity: number }>(
  items: T[],
  minimumSimilarity = MIN_KNOWLEDGE_SIMILARITY,
) {
  const strongestMatch = items.reduce(
    (best, item) => Number.isFinite(item.similarity)
      ? Math.max(best, item.similarity)
      : best,
    Number.NEGATIVE_INFINITY,
  );
  if (!Number.isFinite(strongestMatch) || strongestMatch < minimumSimilarity) {
    return [];
  }
  const contextFloor = Math.max(
    minimumSimilarity,
    strongestMatch - MAX_KNOWLEDGE_CONTEXT_SIMILARITY_GAP,
  );
  return items.filter((item) =>
    Number.isFinite(item.similarity) &&
    item.similarity >= contextFloor
  );
}

// Keep this curated, non-customer-specific knowledge aligned with the UI and
// database migrations. The Edge Function hashes and re-embeds changed chunks.
export const MIRIAN_AI_KNOWLEDGE: KnowledgeSource[] = [
  {
    audience: "public",
    title: "Mirian Silva Nail Design: funcionamento do site",
    content:
      "O site público permite consultar serviços ativos e horários, criar conta, entrar e iniciar um agendamento. Informações pessoais e agendamentos só podem ser consultados após autenticação e pertencem à conta autenticada.",
  },
  {
    audience: "client",
    title: "Conta e agendamentos da cliente",
    content:
      "A cliente autenticada pode consultar seus próprios agendamentos, editar o perfil, gerenciar a foto de perfil, remarcar ou cancelar agendamentos que ainda permitem alteração. O backend valida novamente titularidade, status, prazo, disponibilidade e conflitos. Nunca consultar dados de outra cliente.",
  },
  {
    audience: "client",
    title: "Indicações e notificações da cliente",
    content:
      "As indicações e recompensas são calculadas pelo banco de dados a partir dos atendimentos qualificados. A cliente pode consultar somente suas próprias indicações e notificações. Não inferir que uma recompensa foi obtida ou utilizada sem consultar as RPCs atuais.",
  },
  {
    audience: "admin",
    title: "Regras públicas de disponibilidade e horários fixos",
    content:
      "Em dias úteis, os horários base são 07:00, 09:00, 11:00, 13:00, 17:00 e 19:00. Aos sábados, 07:00, 09:00, 11:00 e 13:00. Domingo fica fechado para agendamento público; a Mirian pode fazer agendamento manual pelo painel. O calendário do banco de dados é a fonte final da disponibilidade.",
  },
  {
    audience: "admin",
    title: "Regras especiais de duração e horários",
    content:
      "O serviço Reparo de Unha (Unitário) ocupa um bloco de agenda de 30 minutos, mesmo tendo duração cadastrada de 20 minutos. Às 13:00, são permitidos serviços de esmaltação elegíveis e alongamento, com término até 15:00; não gerar horários dinâmicos entre 13:00 e 17:00. Não oferecer 15:00 como horário público. Às terças a partir de janeiro de 2027, a grade especial começa às 08:30, 10:30, 13:30, 15:30, 17:30 e 19:30, com encerramento até 21:30. Overrides e bloqueios devem ser considerados.",
  },
  {
    audience: "admin",
    title: "Agenda e conflitos",
    content:
      "A disponibilidade depende do serviço ativo, data, duração real e de agenda, horários ocupados, status, bloqueios, overrides, feriados, fechamento do negócio e exceções. Revalidar no banco antes de criar ou remarcar. Para novas operações, reutilizar as RPCs e validações do painel; não criar uma fonte de horários concorrente.",
  },
  {
    audience: "admin",
    title: "Lista de espera e oportunidades",
    content:
      "A lista compartilhada é administrada pelo painel. A administradora consulta, adiciona, agenda e encerra solicitações. O banco pode criar oportunidades quando um horário é liberado e notificá-las automaticamente. Uma notificação ou oportunidade não equivale a agendamento confirmado; somente a operação de agendamento concluída cria o atendimento.",
  },
  {
    audience: "admin",
    title: "Financeiro, serviços e cadastros",
    content:
      "O financeiro é calculado a partir de appointments.price_cents, status e is_paid para o período escolhido; não estimar quando houver dados reais. Preços e durações atuais vêm da tabela services. A anamnese contém dados pessoais sensíveis e só deve ser consultada quando solicitada por uma administradora autorizada.",
  },
  {
    audience: "admin",
    title: "WhatsApp e Web Push",
    content:
      "As mensagens de confirmação e lembrete do painel usam os textos existentes e abrem wa.me para envio manual. Abrir a conversa não significa que a mensagem foi enviada. O registro de confirmação só pode ser marcado depois da confirmação da administradora. Web Push tem uma fila própria e status de dispatch; não confundir push com mensagem de WhatsApp.",
  },
  {
    audience: "admin",
    title: "Permissões, confirmação e segurança",
    content:
      "Cada operação deve usar a sessão autenticada do solicitante e respeitar RLS e RPCs. Nunca usar service_role para ler ou alterar dados de clientes, nunca aceitar SQL livre do modelo e nunca expor segredos no frontend. Antes de cancelar, remover, remarcar, alterar cadastro, serviço, preço, horário, bloqueio ou iniciar envio externo, apresentar os dados exatos e aguardar confirmação explícita.",
  },
];
