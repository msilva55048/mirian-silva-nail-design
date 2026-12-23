import { resolveBusinessPeriod } from "../_shared/timePeriod.ts";
import { type ToolArgs } from "./types.ts";

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

export function isTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function safeObject(value: unknown): ToolArgs {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Parâmetros da ferramenta inválidos.");
  }
  return value as ToolArgs;
}

export function toolPayloadForModel(value: unknown) {
  const serialized = JSON.stringify(value) ?? "null";
  if (serialized.length <= 18_000) return serialized;
  return JSON.stringify({
    truncated: true,
    note:
      "A resposta excede o limite de contexto. Informe um intervalo ou filtro mais específico.",
    excerpt: serialized.slice(0, 17_000),
  });
}

export function textArg(args: ToolArgs, key: string, max = 180, required = true) {
  const value = args[key];
  if (typeof value !== "string") {
    if (!required && value === null) return "";
    if (required) throw new Error(`Informe ${key}.`);
    return "";
  }
  const cleaned = value.trim();
  if (required && !cleaned) throw new Error(`Informe ${key}.`);
  if (cleaned.length > max) throw new Error(`O campo ${key} é muito longo.`);
  return cleaned;
}

export function intArg(args: ToolArgs, key: string, min = 0, max = 2_000_000) {
  const value = args[key];
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`Valor inválido para ${key}.`);
  }
  return Number(value);
}

export function dateRange(args: ToolArgs) {
  const relative = resolveBusinessPeriod(args.period);
  if (relative) return relative;
  const from = textArg(args, "date_from", 10);
  const to = textArg(args, "date_to", 10);
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) {
    throw new Error("Informe um intervalo de datas válido.");
  }
  if (
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000 > 366
  ) throw new Error("O intervalo máximo é de 12 meses.");
  return { from, to };
}

export function clientDateRange(periodArg: unknown, fromArg: unknown, toArg: unknown) {
  if (typeof periodArg === "string" && periodArg !== "custom") {
    return resolveBusinessPeriod(periodArg);
  }
  const from = typeof fromArg === "string" ? fromArg : "";
  const to = typeof toArg === "string" ? toArg : "";
  return isIsoDate(from) && isIsoDate(to) && from <= to ? { from, to } : null;
}
