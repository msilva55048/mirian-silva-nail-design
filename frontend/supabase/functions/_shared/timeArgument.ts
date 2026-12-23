const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Reads and trims a time argument before any mutating client call is built. */
export function readTimeArgument(
  value: unknown,
  options: { maxLength?: number; required?: boolean } = {},
): string {
  const { maxLength = 5, required = true } = options;
  if (typeof value !== "string") {
    if (!required && value === null) return "";
    if (required) throw new Error("Informe time.");
    return "";
  }
  const cleaned = value.trim();
  if (required && !cleaned) throw new Error("Informe time.");
  if (cleaned.length > maxLength) throw new Error("O campo time é muito longo.");
  if (cleaned && !TIME_PATTERN.test(cleaned)) {
    throw new Error("Data ou horário inválido.");
  }
  return cleaned;
}
