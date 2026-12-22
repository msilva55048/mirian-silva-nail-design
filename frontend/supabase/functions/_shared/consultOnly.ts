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
  /^(?:(?:oi|por favor|mirian ai|pode|consegue|da pra|quero|queria|preciso)\b[ ,]*)*(?:que (?:voce|vc|tu) )?(?!\w*(?:ad[oa]s?|mentos?|ios?|ac(?:ao|oes))\b)(?!agenda(?:$| (?:de|do|da|dos|das|hoje|amanha|completa|livre|toda)\b))(?:bot[ae]r?|coloc\w+|coloqu\w+|encaix\w+|po[er]|ponha|pass[ae]r?|jog[ae]r?|desmarc\w+|desmarqu\w+|desativ\w+|ocult\w+|tir[ae]r?|abr[ae]|fech[ae]r?|mand[ae]r?|avis[ae]r?|reserv\w+|agend\w+|marc\w+|marqu\w+|remarc\w+|remarqu\w+|cancel\w+|bloque\w+|desbloque\w+|confirm\w+)\b/;

/** Mesmo que escape daqui, as ferramentas de escrita não existem neste modo. */
export function asksForWrite(message: string) {
  const text = normalize(message);
  if (QUESTION.test(text)) return false;
  return isExplicitMutationRequest(message) || SPOKEN_WRITE.test(text) ||
    structuredWriteClarification(message) !== null;
}
