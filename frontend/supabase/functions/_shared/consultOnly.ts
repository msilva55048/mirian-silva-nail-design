import { isExplicitMutationRequest, structuredWriteClarification } from "./toolSelection.ts";

export const CONSULT_ONLY_REPLY =
  "Por enquanto eu só consulto. Para fazer essa alteração, use os botões do painel. Nada foi alterado.";

/** Gravar exige liberação explícita; ausente, vazio ou qualquer outro valor mantém só consulta. */
export function writesEnabled(value: string | undefined) {
  return value === "true";
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();

const QUESTION =
  /^(?:e |oi |me (?:diz|diga|fala|fale) )?(?:quem|qual|quais|quant[oa]s?|quando|que horas?|que dia|onde|como|tem|tenho|ha|falta[mn]?|existe[m]?)\b/;
const SPOKEN_WRITE =
  /^(?:(?:oi|por favor|mirian ia|mirian ai|pode|consegue|da pra|quero|queria|preciso)\b[ ,]*)*(?:que (?:voce|vc|tu) )?(?!\w*(?:ad[oa]s?|mentos?|ios?|ac(?:ao|oes))\b)(?!agenda(?:$| (?:de|do|da|dos|das|hoje|amanha|ontem|anteontem|depois|semana|mes|ano|na|no|em|nos|nas|essa|esta|esse|este|neste|nesse|nesta|nessa|dia|proxim[ao]|domingo|segunda|terca|quarta|quinta|sexta|sabado|completa|livre|toda)\b))(?:bot[ae]r?|coloc\w+|coloqu\w+|encaix\w+|po[er]|ponha|pass[ae]r?|jog[ae]r?|desmarc\w+|desmarqu\w+|desativ\w+|ocult\w+|tir[ae]r?|abr[ae]|fech[ae]r?|mand[ae]r?|avis[ae]r?|reserv\w+|agend\w+|marc\w+|marqu\w+|remarc\w+|remarqu\w+|cancel\w+|bloque\w+|desbloque\w+|confirm\w+)\b/;

/** Mesmo que escape daqui, as ferramentas de escrita não existem neste modo. */
export function asksForWrite(message: string) {
  const text = normalize(message);
  // Cumprimento ou "por favor" na frente não transforma pergunta em pedido de gravação.
  const bare = text.replace(/^(?:(?:por favor|bom dia|boa tarde|boa noite|oi|mirian ia|mirian ai|mirian)\b[ ,]*)+/, "");
  // "Dá pra encaixar alguém?" sem dizer quem é pergunta sobre vaga.
  // "Realizar um agendamento", "faz um bloqueio", "lança um atendimento", "inclui a Ana".
  if (/^(?:(?:pode|consegue|quero|queria|preciso|da pra|voce pode)\s+)?(?:(?:realiz|cri|lanc|inclu|anot|agend)\w*|fazer|faz|faca)\s+(?:um |uma |o |a )?(?:novo |nova )?(?:agendamento|atendimento|horario|marcacao|bloqueio)\b/.test(bare) ||
    /^(?:inclui|inclua|incluir|lanca|lance|lancar|anota|anote|anotar)\b/.test(bare)) return true;
  if (QUESTION.test(bare) || /^(?:da pra|tem como|consigo|posso) (?:encaixar|atender) (?:mais )?(?:alguem|uma cliente|mais uma)\b/.test(bare)) return false;
  return isExplicitMutationRequest(bare) || SPOKEN_WRITE.test(bare) || /^(?:apag|exclu|remov|envi)\w+\b/.test(bare) ||
    structuredWriteClarification(message) !== null;
}
