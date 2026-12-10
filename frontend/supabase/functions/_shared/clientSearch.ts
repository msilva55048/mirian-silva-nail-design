/** Build a PostgREST OR filter without turning an empty digit search into a wildcard. */
export function clientProfileSearchFilter(term: string): string {
  const safeTerm = term.replace(/[,()%_]/g, " ");
  const filters = [
    `full_name.ilike.%${safeTerm}%`,
    `phone.ilike.%${safeTerm}%`,
  ];
  const digits = term.replace(/\D/g, "");
  if (digits.length >= 2) filters.push(`phone_digits.ilike.%${digits}%`);
  return filters.join(",");
}
