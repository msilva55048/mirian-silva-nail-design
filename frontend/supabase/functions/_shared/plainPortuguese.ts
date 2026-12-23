/** O que aparece no quadro de confirmação: sem status em inglês nem data no formato 2027-01-07. */
const STATUS: Record<string, string> = {
  pending: "sem confirmação", confirmed: "confirmado", cancelled: "cancelado", canceled: "cancelado",
  completed: "concluído", "no-show": "faltou",
};
export const plainPortuguese = (summary: string) =>
  summary.replace(/\((pending|confirmed|cancelled|canceled|completed|no-show)\)/g, (_all, status) => `(${STATUS[status]})`)
    .replace(/ \(status active\)/g, "").replace(/\(status [a-z_-]+\)/g, "")
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, "$3/$2/$1");
