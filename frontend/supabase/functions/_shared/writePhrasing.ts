/**
 * Reescreve a fala do dia a dia para a forma de comando que as regras entendem.
 * Recebe o texto já normalizado (sem acentos e pontuação). Perguntas não passam por aqui.
 */
const ASKING = /^(?:e )?(?:quem|quant[oa]s?|qual|quais|quando|que horas|tem|como|onde|o que|sera|ja )\b/;

const RULES: Array<[RegExp, string]> = [
  // Saudações e enchimentos.
  [/^(?:(?:oi|ola|bom dia|boa tarde|boa noite|tudo bem|mirian ia|mirian|entao|olha|ei) )+/, ""],
  [/\b(?:pra mim|para mim|por favor|por gentileza)\b/g, " "],
  [/(?<= )ai$|(?<=\b(?:marca|marque|agenda|cancela|bloqueia)) ai\b/g, ""],
  [/^(?:eu )?(?:preciso|quero|gostaria) que (?:voce|vc) /, ""],
  [/\bpro\b/g, "para o"], [/\bpra\b/g, "para"],
  // Verbo dito no fim: "amanha das 14 as 16 bloqueia", "... marca".
  [/^(.+?) (marca|marque|cancela|desmarca|bloqueia)$/, "$2 $1"],
  // "Eu quero que tu retire..." é o mesmo que "retire...".
  [/^(?:eu )(?=(?:quero|queria|preciso|vou|gostaria)\b)/, ""],
  [/^(?:quero|queria|preciso|gostaria) que (?:voce|vc|tu) /, ""],
  // Lista de espera.
  [/\b(retira|retirar|retire|tira|tirar|tire|remove|remover|remova|exclui|excluir|exclua)( .+?)? da lista$/, "$1$2 da lista de espera"],
  [/^(.+?) da (?:lista de )?espera (?:tira|retira|remove|exclui|pode tirar)$/, "tira $1 da lista de espera"],
  [/^(?:deixa|bota|poe) (.+?) na (?:lista de )?espera\b/, "coloca $1 na lista de espera"],
  [/^(.+?) (?:quer|vai) (?:entrar|ficar) na (?:lista de )?espera\b/, "coloca $1 na lista de espera"],
  // Cliente nova.
  [/^(?:tenho (?:uma )?|chegou (?:uma )?)?(?:cliente nov[ao]|nov[ao] cliente)\b/, "cadastrar cliente"],
  [/^(?:salva|salvar|salve|guarda|anota) (?:o )?(?:contato|numero|telefone) d[aoe] (?:cliente|nova cliente)\b/, "cadastrar cliente"],
  // Pagamento.
  [/^(.+?) (?:ja )?(?:me )?pagou\b.*$/, "marca $1 como pago"],
  [/^(?:da|dar|de) baixa no pagamento d[aoe] /, "marca como pago "],
  // Cancelar.
  [/^(.+?) (?:desmarcou|cancelou|nao vai (?:poder )?(?:vir|ir)|nao vem mais)\b(?: cancela| desmarca)?/, "cancela $1"],
  [/^(?:cancela|desmarca) (.+?) nao vai (?:poder )?(?:vir|ir)\b/, "cancela $1"],
  [/^(?:tira|tirar|remove|retira) (.+?) da agenda\b/, "cancela $1"],
  // Remarcar.
  [/^(?:joga|jogar|empurra|adia) /, "remarca "],
  [/^(.+?) (?:quer|precisa|vai) (?:mudar|remarcar|trocar) /, "remarca $1 "],
  [/^(?:troca|trocar) o (?:dia|horario) d([ao]) (.+?) para /, "remarca $1 $2 para "],
  // Bloquear.
  [/^(?:eu )?nao (?:vou|posso) (?:atender|trabalhar)\b/, "bloqueia"],
  [/^(?:reserva|reservar) (?=.*\bdas \d)/, "bloqueia "],
  // Marcar.
  [/^(?:faz|fazer|faca|cria|criar)? ?(?:um )?(?:novo )?agendamento(?: nov[ao])? (?:para |de )?/, "marca "],
  [/^(?:coloca|bota|poe) (?!.*\b(?:espera|como pag|horario)\b)(?=.*\b(?:as \d|\d ?h|\d horas|da manha|da tarde)\b)/, "marca "],
  [/^(.+?) vai fazer (.+?) marca$/, "marca $1 $2"],
  [/\bna agenda\b/g, " "],
  // "9 da manha" sem o "as".
  [/(?<!\b(?:as|das|de|ate) )\b(\d{1,2}) da (manha|tarde|noite)\b/g, "as $1 da $2"],
];

export function asCommand(text: string): string {
  if (ASKING.test(text)) return text;
  return RULES.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement).replace(/\s+/g, " ").trim(), text);
}
