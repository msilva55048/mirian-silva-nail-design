/** Perguntas sobre indicação: quem indicou uma cliente e quem ela indicou. Somente leitura. */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { bestMatches, tokens } from "./writeCommand.ts";

type Referral = { referrer_id: string; referrer_name: string; referral_id: string; referred_name: string };
type Person = { id: string; full_name: string; admin_hidden_at: string | null };

const plain = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
export const asksReferral = (message: string) => /\bindic(?:ou|aram|ada|ado|adas|ados|acao|acoes)\b/.test(plain(message));
const NOISE = /^(?:quem|indic\w*|foi|por|se|cadastr\w*|sozinh[oa]|usando|alguem|ou|a|o|as|os|de|da|do|pra|para|quero|que|voce|encontr\w*|procur\w*|verifi\w*|mostr\w*|diga|me|fala|ai|ela|ele|dela|dele|cliente|quant[oa]s?|pessoas?|ja|pela|pelo|com|uma|um|e|no|na|site|sistema)$/;
const words = (message: string) => new Set(tokens(message).filter((word) => !NOISE.test(word)));

export async function answerReferral(messages: Array<{ role: string; content: string }>, client: SupabaseClient) {
  const turns = messages.filter((message) => message.role === "user").map((message) => message.content);
  const latest = turns.at(-1);
  if (!latest || !asksReferral(latest)) return null;

  const { data: peopleData, error: peopleError } = await client.from("client_profiles")
    .select("id,full_name,admin_hidden_at").limit(1000);
  if (peopleError) throw peopleError;
  const people = ((peopleData ?? []) as Person[]).filter((person) => !person.admin_hidden_at && person.full_name);
  let spoken = words(latest);
  // "Quem indicou ela?": a cliente de que se falava antes.
  if (!spoken.size) {
    for (const turn of turns.slice(0, -1).reverse().slice(0, 4)) {
      spoken = words(turn);
      if (bestMatches(people, (person) => person.full_name, spoken).length) break;
    }
  }
  const matches = bestMatches(people, (person) => person.full_name, spoken);
  if (!matches.length) return "De qual cliente? Diga o nome como está no cadastro, como: quem indicou a Maria Souza?";
  if (matches.length > 1) {
    return `Encontrei mais de uma cliente:\n${matches.slice(0, 8).map((person) => person.full_name).join("\n")}\nDe qual delas? Pergunte com o nome completo, como: quem indicou ${matches[0].full_name}?`;
  }
  const person = matches[0];

  const { data, error } = await client.rpc("get_admin_referrals");
  if (error) throw error;
  const rows = [...new Map(((data ?? []) as Referral[]).map((row) => [row.referral_id, row])).values()];
  const key = tokens(person.full_name).join(" ");

  // "Quem a Ana indicou?" pergunta o contrário de "quem indicou a Ana?".
  const text = plain(latest);
  if (/\bquem (?:que )?(?!indic)(?:\w+ ){1,5}indicou\b|\b(?:indicou quem|quant[oa]s\b.*\bindicou|indicad[oa]s (?:da|do|pela|pelo))\b/.test(text)) {
    const referred = rows.filter((row) => row.referrer_id === person.id).map((row) => row.referred_name);
    return referred.length
      ? `${person.full_name} indicou ${referred.length}:\n${referred.join("\n")}`
      : `${person.full_name} ainda não indicou ninguém pelo sistema.`;
  }
  const source = rows.find((row) => tokens(row.referred_name).join(" ") === key);
  return source
    ? `${person.full_name} foi indicada por ${source.referrer_name}.`
    : `${person.full_name} não recebeu indicação: se cadastrou sozinha.`;
}
