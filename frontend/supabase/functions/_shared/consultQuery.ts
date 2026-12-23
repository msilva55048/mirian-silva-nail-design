// Transforma a pergunta da administradora em uma consulta estruturada, sem modelo de IA.
// Devolve null quando não há certeza: aí a pergunta segue para o fluxo anterior.

import { normalizeQuestion, type Period, takePeriod } from "./consultPeriod.ts";

export type Intent =
  | "agenda" | "count_appointments" | "count_clients" | "next" | "first" | "last"
  | "free" | "free_next" | "blocked"
  | "money_received" | "money_pending" | "money_forecast" | "money_total" | "money_average" | "debtors"
  | "cancelled" | "no_show" | "unconfirmed" | "confirmed" | "waitlist"
  | "client_next" | "client_last" | "client_visits" | "client_history" | "client_phone" | "client_paid" | "client_service"
  | "service_list" | "service_price" | "service_duration" | "service_top"
  | "fixed_times" | "clients_with_future"
  | "holidays" | "closures" | "money_compare" | "best_month" | "service_revenue" | "by_service" | "workdays" | "work_hours"
  | "client_spent" | "client_since" | "top_spenders"
  | "summary" | "remaining" | "after_client" | "before_client" | "client_today" | "client_price" | "client_habit"
  | "paid_list" | "quietest_day" | "clients_once" | "service_extreme" | "daily_average" | "weekday_rank"
  | "clients_new" | "clients_without_future" | "clients_inactive" | "clients_frequent" | "busiest_day";

export type Query = {
  intent: Intent;
  period: Period | null;
  /** Palavras que não são do vocabulário: nome de cliente ou de serviço. */
  entity: string[];
  partOfDay: "morning" | "afternoon" | "evening" | null;
  time: string | null;
  count: boolean;
  days: boolean;
  inactiveDays: number | null;
};

// Palavras da própria pergunta; o que sobrar é tratado como nome.
const VOCABULARY = new Set(`
a o as os um uma uns umas de da do das dos em no na nos nas ao aos pra para pro por com sem sobre ate e ou mas que quem qual quais quando quanto quanta quantos quantas como onde
eu me meu minha meus minhas mim voce vc ela ele elas eles nos se ja ainda so tambem entao ai la aqui agora dai ne ta to tava
oi ola bom boa dia dias tarde noite manha favor obrigada obrigado ai ia confira confere conferir encontre encontra encontrar procure procura procurar busque busca buscar verifique verifica verificar diz diga dizer fala fale falar informa informe informar mostra mostre mostrar lista liste listar ver veja olha olhe consulta consulte consultar saber sabe quero queria gostaria preciso pode poderia passa passe traz traga
e eh ser sera sao foi foram era vai vou vao vem vim veio vieram vir tem tenho temos ter tinha tive teve terei tera havera ha houve existe existem esta estao estou estava estarei fica ficou ficam ficaram
atendo atendi atendeu atender atendida atendidas atendido atendidos atendimento atendimentos agenda agendas agendado agendada agendados agendadas agendamento agendamentos agendou agendar marcado marcada marcados marcadas marcou marcacao marcacoes compromisso compromissos visita visitas vez vezes
cliente clientes clienta clientas pessoa pessoas gente mulher mulheres alguem algum alguma alguns algumas nenhum nenhuma ninguem nada tudo todo toda todos todas
horario horarios hora horas h vaga vagas livre livres vago vagos vaga disponivel disponiveis disponibilidade encaixe encaixar brecha espaco folga folgas aberto abertos aberta
primeiro primeira ultimo ultima proximo proxima proximos proximas seguinte depois antes passado passada retrasada futuro futura futuros futuras
comeco comecar comeca inicio iniciar termino terminar termina acabo acabar encerro
quantidade numero total soma resumo relatorio media mais menos maior menor pouco muito
receber recebi recebido recebidos recebida recebimento recebimentos faturar faturei faturamento faturado fature ganhar ganhei ganho ganhos dinheiro valor valores caixa receita previsao previsto previstos prevista ticket real reais rendeu rende entrou entrar
pagar pago paga pagos pagas pagou pagaram pagamento pagamentos deve devem devendo devedora devedoras pendente pendentes atrasado atrasada atrasados
cancelar cancelou cancelaram cancelado cancelada cancelados canceladas cancelamento cancelamentos desmarcou desmarcaram desmarcado desmarcada
faltar faltou faltaram falta faltas faltando compareceu compareceram apareceu apareceram show
confirmar confirmou confirmaram confirmado confirmada confirmados confirmadas confirmacao confirmacoes aguardando
espera esperando fila
telefone celular contato whatsapp whats zap numero
servico servicos catalogo ofereco oferece faco faz fazer fez fiz fizemos feito feita pedido procurado realizado vendido preco precos custa custam custo sai dura duram duracao demora demoram tempo leva
bloqueio bloqueios bloqueado bloqueados bloqueada bloqueadas fechado fechada
novo nova novos novas cadastrado cadastrada cadastrados cadastradas cadastro cadastros registrada registradas
historico frequente frequentes fiel fieis melhores top sumida sumidas sumiu sumiram inativa inativas volta voltou voltaram voltar retorno retornou
semana mes ano fim final periodo data ate entre
fixo fixos fixa fixas funcionamento trabalho trabalho trabalhar padrao base grade possui possuem
sobrou sobraram sobra cheio lotado lotada movimentado sistema chegar coisa cobro cobra cobrar tabela deu tirei cadastros
medio passaram passou furou furaram deu bolo gastou gasta gastam gastaram desde feriado feriados ferias salao estar estara estarao comparado comparar compare melhor cada separa separar separado rende renderam faturou dar
faltam faltando algo buraco vazio entraram aparece deveria chamar chama barato caro longo rapido demorado cobrar aberto resumo cheia cheio puxado corrido tranquilo saio sair chega chegar costuma domingo trabalho ja
comigo este esta neste nesta esse essa nesse nessa desse dessa deste desta pagam
nao sim pela pelo pelas pelos como cadastrou cadastraram marcaram agendaram registrou registraram
`.split(/\s+/).filter(Boolean));

const WRITE = /^(?:(?:por favor|oi|mirian|mirian ia|mirian ai|bom dia|boa tarde|boa noite|pode|consegue|voce pode|quero|queria|preciso|da pra|ja) )*(?:marca|marque|marcar|agende|agendar|cancela|cancele|cancelar|desmarca|desmarque|remarca|remarque|apaga|apague|exclui|exclua|remove|remova|bloqueia|bloqueie|desbloqueia|cria|crie|criar|cadastra|cadastre|altera|altere|muda|mude|troca|troque|encaixa|bota|coloca|reserva|envia|envie|manda|mande|confirma|confirme|registra|registre|adiciona|adicione)\b/;

const PAST = /\b(atendi|atendeu|atendidas?|atendidos?|veio|vieram|fiz|fez|faturei|recebi|ganhei|tive|teve|foi|foram|faltou|faltaram|compareceu|apareceu|rendeu|entrou|passad[ao])\b/;

function classify(text: string, hasPeriod: boolean, entity: string[], normalized: string): Intent | null {
  const has = (pattern: RegExp) => pattern.test(text);
  const count = has(/\bquant[ao]s?\b|\bnumero de\b|\btotal de\b/);
  const named = entity.length > 0;

  if (!/\bagenda\b/.test(normalized) && (has(/\bresumo\b|\bcomo (?:ta|esta|foi|vai ser|anda)\b.*\bdia\b|\b(?:to|estou) (?:muito )?cheia\b|\b(?:ta|esta) (?:puxado|corrido|tranquilo)\b/) || /\bcomo (?:foi|vai ser|ta|esta) (?:a|o|meu|minha)\b.*\b(?:semana|mes|dia|ano)\b(?!.*\bagenda\b)|\bresumo\b/.test(normalized))) return "summary";
  if (has(/\b(?:falta\w*) atender\b|\bainda (?:vou|tenho que|preciso) atender\b/)) return "remaining";
  if (named && has(/\bdepois d[ae]\b/)) return "after_client";
  if (named && has(/\bantes d[ae]\b/)) return "before_client";
  if (named && has(/\bja (?:veio|chegou|foi atendida)\b/)) return "client_today";
  if (named && has(/\bquanto\b.*\bvai pagar\b/)) return "client_price";
  if (named && has(/\bcostuma\b|\bsempre vem\b/)) return "client_habit";
  if (named && has(/\bo que\b.*\bvai fazer\b|\bque horas\b.*\bcheg\w*/)) return "client_next";
  if (has(/\bque horas (?:eu )?(?:saio|vou sair|largo)\b/)) return "last";
  if (has(/\bquem (?:ja )?pagou\b/)) return "paid_list";
  if (has(/\bpreciso cobrar\b|\btenho que cobrar\b|\bdevo cobrar\b|\bem aberto\b/)) return has(/\bquanto\b/) ? "money_pending" : "debtors";
  if (has(/\bquanto\b.*\b(?:pra entrar|vai entrar|vou fazer)\b/)) return "money_forecast";
  if (has(/\bdia\b.*\b(?:mais (?:vazio|tranquilo|fraco|parado)|menos (?:clientes|atendimentos|movimentado))\b/)) return "quietest_day";
  if (/\bdia da semana\b.*\bmais\b/.test(normalized)) return "weekday_rank";
  if (has(/\bpor dia\b.*\bmedia\b|\bmedia\b.*\bpor dia\b/)) return "daily_average";
  if (!named && has(/\b(?:so|apenas) (?:uma|1) vez\b/)) return "clients_once";
  if (has(/\bservico\b.*\b(?:mais )?(?:barato|caro|longo|rapido|demorado)\b|\b(?:demora|dura) o mais\b|\bo mais (?:barato|caro|longo|demorado|rapido)\b/)) return "service_extreme";
  if (has(/\bburaco\b|\batender mais (?:alguem|uma)\b|\bcabe mais\b/)) return "free";
  if (/^domingo\b|\bdomingo (?:eu )?(?:trabalho|atendo)\b|\b(?:trabalho|atendo) (?:de |no |aos )?domingos?\b/.test(normalized)) return "fixed_times";
  if (!named && has(/\b(?:nao aparece|faz tempo|chamar (?:pra|para) voltar)\b|\bchamar\b.*\bvoltar\b/)) return "clients_inactive";
  if (has(/\bferiados?\b/)) return "holidays";
  if (has(/\bferias\b|\b(?:salao|studio|estudio)\b.*\bfechad\w*|\bfechad\w*\b.*\b(?:salao|studio|estudio)\b|\brecesso\b/)) return "closures";
  if (/\bcompar\w*\b|\b(?:mais|menos)\b.*\bmes\b.*\bou\b/.test(normalized)) return "money_compare";
  if (/\b(?:qual|que)\b.*\bmes\b.*\b(?:mais|melhor)\b|\bmelhor mes\b|\bmes que (?:eu )?mais\b/.test(normalized)) return "best_month";
  if (has(/\bservico\w*\b.*\b(?:mais (?:dinheiro|faturou|rendeu|rende)|deu mais)\b|\b(?:mais dinheiro|mais faturou|mais rende)\b.*\bservico\w*/)) return "service_revenue";
  if (has(/\b(?:de|por) cada servico\b|\bpor servico\b|\bsepar\w+\b.*\bservico\w*/)) return "by_service";
  if (has(/\b(?:quantos|quais|que) dias\b.*\b(?:trabalh\w*|atend\w*|client\w*)\b/) && !has(/\b(?:livres?|vagas?|fechad\w*|bloque\w*)\b/)) return "workdays";
  if (has(/\bquantas horas\b.*\b(?:atend\w*|trabalh\w*|marcad\w*|agenda\w*)\b/)) return "work_hours";
  if (!named && has(/\b(?:gast(?:a|am|ou|aram) mais|mais (?:me )?(?:gast\w*|pag(?:a|am|ou|aram)))\b/)) return "top_spenders";
  if (named && has(/\bquanto\b.*\b(?:ja )?(?:pagou|gastou|gasta)\b/)) return "client_spent";
  if (named && has(/\bse cadastr\w*|\bdesde quando\b|\bcliente desde\b/)) return "client_since";
  if (has(/\bpessoas? (?:que )?(?:passaram|passou|vieram)\b|\bquantas? (?:pessoas?|clientes?)\b.*\bpassaram\b/)) return "count_clients";
  if (has(/\b(?:furou|furaram|deu (?:o )?bolo|deram bolo)\b/)) return "no_show";
  if (has(/\bhorarios? (?:fix[ao]s?|padrao|base|de (?:atendimento|funcionamento|trabalho))\b|\b(?:grade|agenda) (?:fixa|de horarios)\b|\bhorarios? (?:que )?(?:eu )?(?:atendo|trabalho)\b|\bque horas (?:eu )?(?:atendo|trabalho)\b/) && !named) return "fixed_times";
  if (has(/\b(?:lista|fila) de espera\b|\b(?:na|em) espera\b|\besperando (?:vaga|horario)\b/)) return "waitlist";
  if (has(/\b(telefone|celular|contato|whatsapp|whats|zap)\b|\bnumero d[ae]\b/) && named) return "client_phone";
  if (has(/\b(quanto tempo|duracao|dura|duram|demora|demoram)\b/) && !has(/\bquanto tempo (?:que )?(?:nao|sem)\b/) && !has(/\bnao (vem|veio|volta|voltou)\b/)) return "service_duration";
  if (has(/\bservico\w*\b.*\bmais\b|\bmais (?:feito|pedido|procurado|realizado|vendido)\b|\bque mais (?:faco|fiz|vendo)\b/)) return "service_top";
  if (has(/\bdia\b.*\b(?:mais (?:cheio|movimentado|lotado|atendimentos|clientes))\b|\bqual (?:o )?dia .*mais\b/)) return "busiest_day";
  if (has(/\btabela de precos?\b|\bquais (?:sao )?(?:os )?(?:meus )?precos\b|\bofereco\b.*\bservicos?\b/) && !named) return "service_list";
  if (named && has(/\bquanto (?:ta|esta|eu cobro|cobro)\b/) && !has(/\b(?:receb|fatur|ganh|dev)\w*/)) return "service_price";
  if (has(/\b(precos?|quanto custa|quanto custam|quanto sai)\b|\bvalor d[aoe]s? \b|\bquanto (?:e|fica) [ao] /) && !has(/\b(receb|fatur|ganh|dev)\w*/)) return "service_price";
  if (has(/\b(?:quais|que|lista|meus|mostra)\b.*\bservicos\b|\bservicos (?:que )?(?:eu )?(?:faco|ofereco|tenho|disponiveis|cadastrados)\b|^(?:os )?servicos$/)) return "service_list";

  if (has(/\bfalta(?:m|ndo)?\b.*\bconfirmar\b/)) return "unconfirmed";
  if (has(/\bnao (?:me )?(?:pagou|pagaram|foi pago|foram pagos)\b|\bficou de (?:me )?pagar\b|\bficaram de (?:me )?pagar\b|\b(devendo|deve|devem|devedoras?)\b|\bsem pagar\b|\bfalta(?:m)? pagar\b|\bpagamentos? (?:pendentes?|atrasados?|em aberto)\b/)) {
    if (has(/\bquanto\b/) && !named) return "money_pending";
    return "debtors";
  }
  if (has(/\ba receber\b|\b(?:valor|dinheiro) pendente\b|\bpendente de pagamento\b/)) return "money_pending";
  if (named && has(/\b(pagou|pagaram|pago|paga)\b/)) return "client_paid";
  if (has(/\bticket medio\b|\bmedia\b.*\b(atendimento|cliente|valor)\b|\bvalor medio\b/)) return "money_average";
  if (has(/\b(previsao|previsto|prevista)\b|\b(?:vou|irei|devo|vamos) (?:receber|ganhar|faturar)\b/)) return "money_forecast";
  if (has(/\b(recebi|recebido|recebidos|recebimentos?|entrou|pagaram|foi pago)\b|\bem caixa\b|\bjá recebi\b/) && !has(/\bquem\b/)) return "money_received";
  if (has(/\b(faturei|faturamento|faturado|faturar|ganhei|ganhos?|receita|rendeu|dinheiro)\b/)) return "money_total";
  if (has(/\bquanto (?:eu )?(?:deu|tirei)\b|\bde dinheiro\b/)) return "money_total";

  if (has(/\b(cancel\w*|desmarc\w*)\b/)) return "cancelled";
  if (has(/\bfalt(?:ou|aram|as?)\b|\bno show\b|\bnao (?:veio|vieram|compareceu|compareceram|apareceu|apareceram)\b/) && !has(/\b(faz|ha) (?:quanto|muito) tempo\b|\bdias\b|\bsumid/)) return "no_show";
  if (has(/\bnao confirm\w*\b|\bsem confirm\w*\b|\bfalta(?:m|ndo)? confirmar\b|\b(?:aguardando|pendentes? de) confirma\w*\b|\b(?:agendamentos?|atendimentos?|horarios?) pendentes?\b/)) return "unconfirmed";
  if (has(/\bconfirmad[ao]s?\b|\bconfirmou\b|\bconfirmaram\b/)) return "confirmed";

  if (has(/\bsumid\w*\b|\bsumiu\b|\bsumiram\b|\binativ\w*\b|\b(?:nao|sem) (?:vem|vir|veio|vieram|aparece|apareceu|apareceram|volta|voltar|voltou|voltaram|retorna|retornou|retornaram)\b/) && !named) return "clients_inactive";
  // "Das cadastradas, quantas têm / não têm agendamento?"
  const aboutPeople = has(/\b(client\w*|quem|cadastrad\w*)\b/) || has(/\bquantas\b(?! (?:vezes|horas|vagas))/);
  const booking = has(/\b(agendamentos?|horarios?|agendad\w*|marcad\w*|agendaram|marcaram|agendou|marcou)\b/);
  if (!named && aboutPeople && booking && has(/\b(?:nao|sem|nenhum)\b/) && !has(/\b(?:confirm|pag|cancel|compareceu|livres?|vag)\w*/)) return "clients_without_future";
  if (!named && aboutPeople && booking && !hasPeriod && !has(/\bproxim|\bmais\b|\b(?:confirm|pag|cancel|novas?|livres?|vag)\w*/) &&
      has(/\b(client\w*|cadastrad\w*|quantas)\b/)) return "clients_with_future";
  if (has(/\bsem (?:agendamento|horario)s?\b|\bnao (?:tem|marcou|marcaram|agendou|agendaram)\b.*\b(agendamento|horario|marcad\w*|nada|proxim\w*)\b/) && has(/\b(client\w*|quem)\b/)) return "clients_without_future";
  if (has(/\b(?:mais (?:vem|frequentes?|fiel|fieis|atendi|vezes|aparece)|melhores clientes)\b|\bclient\w* mais\b/)) return "clients_frequent";
  if (has(/\bnov[ao]s? client\w*\b|\bclient\w* nov[ao]s?\b|\bclient\w* (?:se )?(?:cadastr\w*|registr\w*)\b|\b(?:cadastr\w*|registr\w*)\b.*\bclient\w*\b/) && (hasPeriod || has(/\bnov[ao]s?\b/))) return "clients_new";

  if (has(/\bbloque\w*\b|\bfolgas?\b|\bfechad[ao]\b/)) return "blocked";
  const free = has(/\bsobr(?:ou|a|aram)\b.*\bhorarios?\b/) || has(/\b(livres?|vagos?|vagas?|disponive(?:l|is)|disponibilidade|encaix\w*|brecha)\b|\bhorarios? (?:em )?abert[ao]s?\b/);
  // "Tem horário em janeiro?" pergunta por vaga, não pela agenda.
  if (!named && has(/\btem (?:algum )?horarios?\b/) && !has(/\b(?:quem|quant\w*|client\w*|marcad\w*|agendad\w*)\b/)) return "free";
  if (free) return has(/\bproxim[ao]\b/) ? "free_next" : "free";

  if (named) {
    if (has(/\bquantas? vezes\b/)) return "client_visits";
    if (has(/\bhistorico\b|\btodas as (?:vezes|visitas)\b|\btodos os atendimentos\b|\btodos os agendamentos\b.*\b(?:ja|fez|feitos|realizados|finalizados|concluidos|cancelados|passados|antigos)\b/)) return "client_history";
    if (has(/\b(?:que|qual) servico\b|\bo que (?:ela )?(?:fez|faz)\b/)) return "client_service";
    if (has(/\b(?:faz|ha) quanto tempo\b|\bultim[ao]\b|\b(?:veio|atendi)\b/) && !hasPeriod) return "client_last";
    if (!hasPeriod && has(/\b(quando|proxim[ao]|vem|marcad[ao]s?|agendad[ao]s?|marcou|agendou|horarios?|agendamentos?|atendimentos?|datas?|que horas)\b/)) return "client_next";
  }

  if (has(/\bproxim[ao] (?:cliente|clienta|atendimento|agendamento|pessoa|horario)\b|\bquem (?:e|vem|vai ser) (?:a )?(?:proxima|seguinte)\b|\bquem vem depois\b|^(?:(?:e|qual|quem) )?(?:e )?(?:a |o )?proxim[ao]$/)) return "next";
  if (has(/\bprimeir[ao]\b|\b(?:que horas|quando) (?:eu )?(?:comeco|inicio)\b/)) return "first";
  if (has(/\bultim[ao]\b|\b(?:que horas|quando) (?:eu )?(?:termino|acabo|encerro)\b/)) return "last";

  if (count) {
    if (has(/\b(client\w*|pessoas|mulheres|cadastradas|cadastros)\b/) || has(/\bquantas\b/) && booking) return "count_clients";
    if (has(/\b(atendimentos?|agendamentos?|horarios?|marcad\w*|compromissos?|tenho|atend\w*)\b/)) return "count_appointments";
    return null;
  }
  if (has(/\b(agenda|agendament\w*|atendiment\w*|agendad\w*|marcad\w*|atendo|atendi|client\w*|compromiss\w*)\b|\bquem\b|\b(?:tenho|tem) (?:algo|alguem|alguma|algum|hoje)\b/)) return "agenda";
  if (hasPeriod && has(/\b(vem|vai|tem|tenho)\b/)) return "agenda";
  return null;
}

/** Só a frase atual, sem olhar o histórico. */
export function parseQuestion(message: string, now = new Date()): Query | null {
  let text = normalizeQuestion(message);
  if (!text || text.length > 200 || WRITE.test(text)) return null;
  // Cumprimentos não fazem parte da pergunta.
  // "Mirian" sozinho só é a assistente quando chama; fora disso é nome de cliente.
  const call = text.match(/^(?:(?:oi|ola)[ ,]+)?miria[mn]\b[ ,]*/);
  // Chamando a assistente: "Mirian, ...", "oi Mirian" ou seguida de uma palavra de pergunta.
  if (call && (/,|^o/.test(call[0]) || !text.slice(call[0].length) || VOCABULARY.has(text.slice(call[0].length).split(/[\s,?]/)[0]))) text = text.slice(call[0].length);
  text = text.replace(/\b(?:bom dia|boa tarde|boa noite|por favor|mirian ai|miriam ai|mirian ia|miriam ia)\b/g, " ").replace(/\s+/g, " ").trim();

  let partOfDay: Query["partOfDay"] = null;
  const part = text.match(/\b(?:(?:de|da|na|pela|a) )(manha|tarde|noite|cedo)\b/);
  if (part) {
    partOfDay = part[1] === "tarde" ? "afternoon" : part[1] === "noite" ? "evening" : "morning";
    text = text.replace(part[0], " ").replace(/\s+/g, " ").trim();
  }
  let time: string | null = null;
  const clock = text.match(/\b(?:as |a partir das )?(\d{1,2})(?::(\d{2})| horas? e (\d{2})|h(\d{2})?| horas?)(?![\w/])/) ??
    text.match(/\bas (\d{1,2})(?![\w/:])/);
  if (clock && Number(clock[1]) < 24) {
    let hour = Number(clock[1]);
    if (partOfDay === "afternoon" && hour < 12) hour += 12;
    time = `${String(hour).padStart(2, "0")}:${clock[2] ?? clock[3] ?? clock[4] ?? "00"}`;
    partOfDay = null;
    text = text.replace(clock[0], " ").replace(/\s+/g, " ").trim();
  }

  let inactiveDays: number | null = null;
  const inactive = text.match(/\b(?:ha|faz|a)(?: mais de)? (\d{1,3}|um|dois|tres|quatro|cinco|seis) (dias?|semanas?|mes(?:es)?)\b|\b(?:ha |faz )?mais de (\d{1,3}|um|dois|tres|quatro|cinco|seis) (dias?|semanas?|mes(?:es)?)\b/);
  if (inactive) {
    const words: Record<string, number> = { um: 1, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 };
    const amount = words[inactive[1] ?? inactive[3]] ?? Number(inactive[1] ?? inactive[3]);
    const unit = inactive[2] ?? inactive[4];
    inactiveDays = amount * (unit.startsWith("dia") ? 1 : unit.startsWith("semana") ? 7 : 30);
    text = text.replace(inactive[0], " ").replace(/\s+/g, " ").trim();
  }

  // "Quem vem agora" é a próxima, não a agenda do dia.
  if (/\b(?:quem (?:vem|e) agora|proxim[ao] a chegar)\b/.test(text)) {
    return { intent: "next", period: null, entity: [], partOfDay: null, time: null, count: false, days: false, inactiveDays: null };
  }

  const found = takePeriod(text, now, PAST.test(text));
  const rest = found?.rest ?? text;
  const entity = rest.split(/[\s-]+/).filter((word) => word && !VOCABULARY.has(word) && !/^\d+$/.test(word));
  if (entity.length > 5) return null;
  if (entity.length && /^agenda\b(?! (?:de|da|do)\b)/.test(text)) return null;
  const intent = classify(rest, Boolean(found), entity, text);
  if (!intent) return null;
  return {
    intent,
    period: found?.period ?? null,
    entity,
    partOfDay,
    time,
    count: /\bquant[ao]s?\b/.test(rest),
    days: /\b(?:que|quais|quantos) dias\b/.test(rest),
    inactiveDays,
  };
}

const WHICH = /^(?:(?:e|entao|sim|ok) )?(?:(?:me )?(?:mostra|diz|diga|fala|lista)(?: (?:pra|para) mim)? )?(?:quais|quem|que horarios|que horas|quando|os nomes|os horarios|qual)(?: (?:sao|seriam|e))?(?: (?:os|as|elas|eles))?(?: (?:dias e )?horarios| dias| nomes| clientes)?(?: (?:disponiveis|livres))?$/;

/** A pergunta atual, completando "e amanhã?", "quais?" ou "e a Ana?" com a anterior. */
export function parseConversation(messages: Array<{ role: string; content: string }>, now = new Date()): Query | null {
  const last = messages.at(-1);
  if (last?.role !== "user") return null;
  const earlier = messages.slice(0, -1);
  const index = earlier.map((item) => item.role).lastIndexOf("user");
  const previous = () => index < 0 ? null : parseConversation(earlier.slice(0, index + 1), now);
  const text = normalizeQuestion(last.content);

  // Depois de "Qual delas? Diga o nome completo.", a resposta é só o nome.
  const asked = [...earlier].reverse().find((item) => item.role === "assistant")?.content ?? "";
  if (/Qual delas\? Diga o nome completo/.test(asked)) {
    const before = previous();
    const names = text.replace(/^(?:e|a|o|e a|e o|da|do) /, "").split(/\s+/).filter((word) => word && !VOCABULARY.has(word) && !/^(?:de|da|do|dos|das|a|o|e)$/.test(word));
    if (before && names.length && names.length <= 5 && !text.includes("?")) return { ...before, entity: names };
  }

  if (WHICH.test(text)) {
    const before = previous();
    if (before) {
      const list: Partial<Record<Intent, Intent>> = {
        count_appointments: "agenda", count_clients: "agenda", money_pending: "debtors",
      };
      return { ...before, intent: list[before.intent] ?? before.intent, count: false, days: /\bdias\b/.test(text) };
    }
  }

  // "e amanhã?", "e na sexta de tarde?", "e a Ana?"
  // "E o telefone dela?" continua falando da cliente da pergunta anterior.
  if (/\b(?:dela|ela)\b/.test(text)) {
    const before = previous();
    if (before && (before.entity.length || before.intent === "next")) {
      const own = parseQuestion(text.replace(/^e /, "").replace(/\bdela\b/, "da zzcliente").replace(/\bela\b/, "a zzcliente"), now);
      if (own) return { ...own, entity: before.entity.length ? before.entity : ["__proxima__"] };
    }
  }

  const fragment = text.match(/^(?:e|mas e|e ai|agora) (.+)$/)?.[1] ??
    (takePeriod(text, now)?.rest === "" ? text : null);
  if (fragment) {
    const before = previous();
    if (before) {
      const found = takePeriod(fragment, now, /^money|^cancelled|^no_show|^last/.test(before.intent));
      const rest = (found?.rest ?? fragment).split(/\s+/).filter(Boolean);
      const part = fragment.match(/\b(manha|tarde|noite)$/)?.[1];
      const names = rest.filter((word) => !VOCABULARY.has(word));
      const filler = rest.filter((word) => !names.includes(word) && !["a", "o", "de", "da", "do", "na", "no", "pela", "manha", "tarde", "noite"].includes(word));
      if (!filler.length && (found || part || names.length)) {
        return {
          ...before,
          period: found?.period ?? before.period,
          entity: names.length ? names : before.entity,
          partOfDay: part === "manha" ? "morning" : part === "tarde" ? "afternoon" : part === "noite" ? "evening" : found ? null : before.partOfDay,
          time: found || part ? null : before.time,
        };
      }
    }
  }
  return parseQuestion(last.content, now);
}
