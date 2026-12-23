import type { SupabaseClient } from "@supabase/supabase-js";

const PRIVATE_TOKEN = /\[DADO_PRIVADO_\d{4}\]/g;
const SENSITIVE_FIELD =
  /^(?:full_name|client_name|client_phone|phone|phone_digits|email|client_email|birth_date|referral|pregnant|diabetes|bariatric|chemotherapy|thyroid|nail_biting|allergies|mycosis|continuous_medication|cleaning_products|profession|work_schedule|musical_taste|notes)$/i;
const HEALTH_FIELD =
  /^(?:birth_date|referral|pregnant|diabetes|bariatric|chemotherapy|thyroid|nail_biting|allergies|mycosis|continuous_medication|cleaning_products|profession|work_schedule)$/i;

export type PrivacyContext = {
  maskText(value: string): string;
  maskValue(value: string): string;
  resolve<T>(value: T): T;
  sanitizeToolResult(value: unknown, toolName: string): unknown;
  restoreText(value: string): string;
};

export function createPrivacyContext(): PrivacyContext {
  const aliases = new Map<string, string>();
  const foldedAliases = new Map<string, string>();
  const privateValues: string[] = [];
  let privateTextPattern: RegExp | null = null;

  function maskValue(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return value;
    privateValues.push(trimmed);
    const existing = aliases.get(trimmed);
    if (existing) return existing;
    const token = `[DADO_PRIVADO_${String(aliases.size + 1).padStart(4, "0")}]`;
    aliases.set(trimmed, token);
    foldedAliases.set(foldText(trimmed), token);
    privateTextPattern = null;
    return value.replace(trimmed, token);
  }

  function maskText(value: string) {
    let result = value;
    const structuredIdentifierRanges = [...value.matchAll(
      /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+){2,}-\d{6,12}\b/g,
    )].map((match) => ({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length }));
    const phoneMatches = [...value.matchAll(
      /(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9\s*)?\d(?:[\s.-]*\d){7,10}/g,
    )];
    const detected = [
      ...value.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi),
      ...phoneMatches.filter((match) => {
        const start = match.index ?? 0;
        const end = start + match[0].length;
        return !structuredIdentifierRanges.some((range) =>
          range.start <= start && range.end >= end
        );
      }),
    ].map((match) => match[0]);
    const contextualNames = [
      ...value.matchAll(
        /\b(?:cliente(?:\s+(?:chamada?|nova|cadastrada|sem cadastro))?|clienta|para(?:\s+a)?|com\s+a\s+cliente|nome completo(?: de)?|chama-se)\s+/gi,
      ),
    ]
      .flatMap((marker) => {
        const end = (marker.index ?? 0) + marker[0].length;
        const remaining = value.slice(end);
        const candidate = remaining.match(
          /^([\p{Lu}][\p{L}'-]*(?:\s+[\p{Lu}][\p{L}'-]*){0,3})/u,
        )?.[1];
        const completeCandidate = candidate?.replace(/-+$/, "");
        if (completeCandidate && completeCandidate.includes("-") &&
          new RegExp(`^${escapeRegExp(completeCandidate)}-\\d+\\b`, "u").test(remaining)) {
          return [];
        }
        return candidate ? [candidate] : [];
      });
    detected.push(...contextualNames);
    const excludedNameWords = new Set([
      "segunda",
      "terca",
      "quarta",
      "quinta",
      "sexta",
      "sabado",
      "domingo",
      "janeiro",
      "fevereiro",
      "marco",
      "abril",
      "maio",
      "junho",
      "julho",
      "agosto",
      "setembro",
      "outubro",
      "novembro",
      "dezembro",
      "esmaltao",
      "alongamento",
      "reparo",
      "blindagem",
      "gel",
      "unha",
      "unhas",
    ]);
    for (const item of detected) {
      if (
        contextualNames.includes(item) &&
        excludedNameWords.has(
          item.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .toLocaleLowerCase("pt-BR"),
        )
      ) continue;
      result = result.replaceAll(item, maskValue(item));
    }
    if (!privateTextPattern) {
      const names = [
        ...new Set(
          privateValues.filter((item) =>
            /^[\p{L}][\p{L}\s'-]{1,80}$/u.test(item)
          ),
        ),
      ].sort((a, b) => b.length - a.length);
      privateTextPattern = names.length
        ? new RegExp(
          `(^|[^\\p{L}\\p{N}])(${
            names.map(escapeRegExp).join("|")
          })(?=$|[^\\p{L}\\p{N}])`,
          "giu",
        )
        : /$a/gu;
    }
    result = result.replace(
      privateTextPattern,
      (_match, prefix: string, value: string) => {
        const exact = aliases.get(value) ?? foldedAliases.get(foldText(value));
        return `${prefix}${exact ?? value}`;
      },
    );
    return result;
  }

  function resolve<T>(value: T): T {
    if (typeof value === "string") {
      let result: string = value as string;
      for (const [privateValue, token] of aliases) {
        result = result.replaceAll(token, privateValue);
      }
      return result as T;
    }
    if (Array.isArray(value)) return value.map((item) => resolve(item)) as T;
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, resolve(item)]),
      ) as T;
    }
    return value;
  }

  function sanitizeToolResult(value: unknown, toolName: string): unknown {
    if (toolName === "prepare_whatsapp_message") {
      return { prepared_only: true, status: "not_sent" };
    }
    const financeByClient = toolName === "get_finance_summary" &&
      (value as { group_by?: unknown } | null)?.group_by === "client";
    const walk = (
      item: unknown,
      parentKey = "",
      inAnamnesis = false,
    ): unknown => {
      if (Array.isArray(item)) {
        if (parentKey === "groups" && financeByClient) {
          return item.map((entry) => walk(entry, "client_group", inAnamnesis));
        }
        return item.map((entry) => walk(entry, parentKey, inAnamnesis));
      }
      if (!item || typeof item !== "object") {
        if (typeof item !== "string") return item;
        if (
          inAnamnesis || SENSITIVE_FIELD.test(parentKey) ||
          (financeByClient && parentKey === "key")
        ) return maskValue(item);
        return maskText(item);
      }
      return Object.fromEntries(
        Object.entries(item).map(([key, child]) => {
          const isAnamnesis = inAnamnesis || key === "anamnesis" ||
            HEALTH_FIELD.test(key);
          const hideEntireValue = SENSITIVE_FIELD.test(key) ||
            (financeByClient && parentKey === "client_group" && key === "key");
          if (child === null || child === undefined) return [key, child];
          if (hideEntireValue) {
            if (
              typeof child === "string" || typeof child === "number" ||
              typeof child === "boolean"
            ) return [key, maskValue(String(child))];
            return [key, maskValue(JSON.stringify(child))];
          }
          if (
            ["signed_url", "photo_path", "profile_photo_path", "actor_user_id"]
              .includes(key)
          ) return [key, "[DADO_PRIVADO]"];
          if (
            (key === "id" || /_id$/i.test(key)) && typeof child === "string" &&
            /^[0-9a-f-]{36}$/i.test(child)
          ) return [key, maskValue(child)];
          return [key, walk(child, key, isAnamnesis)];
        }),
      );
    };
    return walk(value);
  }

  function restoreText(value: string) {
    return value.replace(PRIVATE_TOKEN, (token) => {
      for (const [privateValue, alias] of aliases) {
        if (alias === token) return privateValue;
      }
      return token;
    });
  }

  return { maskText, maskValue, resolve, sanitizeToolResult, restoreText };
}

export async function addKnownPrivateValues(
  context: PrivacyContext,
  client: SupabaseClient,
  isAdmin: boolean,
  userEmail?: string | null,
) {
  if (userEmail) context.maskValue(userEmail);
  if (isAdmin) {
    const [profiles, appointments] = await Promise.all([
      client.from("client_profiles").select("full_name,phone,email").limit(
        5_000,
      ),
      client.from("appointments").select(
        "client_name,client_phone,client_email",
      ).order("appointment_date", { ascending: false }).limit(5_000),
    ]);
    if (profiles.error) throw profiles.error;
    if (appointments.error) throw appointments.error;
    for (const profile of profiles.data ?? []) {
      if (profile.full_name) {
        const fullName = String(profile.full_name);
        context.maskValue(fullName);
        for (const part of fullName.split(/\s+/)) {
          if (part.length >= 3 && !/^(?:da|de|do|das|dos|e)$/i.test(part)) {
            context.maskValue(part);
          }
        }
      }
      for (const value of [profile.phone, profile.email]) {
        if (value) context.maskValue(String(value));
      }
    }
    for (const appointment of appointments.data ?? []) {
      if (appointment.client_name) {
        const fullName = String(appointment.client_name);
        context.maskValue(fullName);
        for (const part of fullName.split(/\s+/)) {
          if (part.length >= 3 && !/^(?:da|de|do|das|dos|e)$/i.test(part)) {
            context.maskValue(part);
          }
        }
      }
      for (
        const value of [appointment.client_phone, appointment.client_email]
      ) if (value) context.maskValue(String(value));
    }
    return;
  }
  const { data, error } = await client.rpc("get_my_client_profile");
  if (error) throw error;
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  for (const profile of rows) {
    if (!profile || typeof profile !== "object") continue;
    const record = profile as Record<string, unknown>;
    for (const key of ["full_name", "phone", "email"]) {
      if (record[key]) context.maskValue(String(record[key]));
    }
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function foldText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}
