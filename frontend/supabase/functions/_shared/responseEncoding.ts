export const UTF8_JSON = "application/json; charset=utf-8";

const utf8 = new TextDecoder("utf-8", { fatal: true });
const windows1252 = new TextDecoder("windows-1252");
const continuationBytes = new Map<string, number>();
for (let byte = 0x80; byte <= 0xbf; byte++) {
  continuationBytes.set(String.fromCharCode(byte), byte);
  const decoded = windows1252.decode(Uint8Array.of(byte));
  if (decoded !== "\uFFFD") continuationBytes.set(decoded, byte);
}
const continuation = `[${[...continuationBytes.keys()].join("")}]`;
const mojibake = new RegExp(
  `[\u00c2-\u00df]${continuation}|[\u00e0-\u00ef]${continuation}{2}|[\u00f0-\u00f4]${continuation}{3}`,
  "g",
);

function repairMojibake(text: string): string {
  return text.replace(mojibake, (match) => {
    const [lead, ...tail] = [...match];
    try {
      return utf8.decode(Uint8Array.of(
        lead.charCodeAt(0),
        ...tail.map((character) => continuationBytes.get(character)!),
      ));
    } catch {
      return match;
    }
  });
}

export async function readUtf8Json(
  response: Request | Response,
): Promise<unknown> {
  return JSON.parse(utf8.decode(await response.arrayBuffer()));
}

export function cleanReplyText(text: string): string {
  const unescaped = text.replace(
    /\\+(?:u([\da-f]{4})|r\\+n|n|t)/g,
    (sequence, hex: string | undefined) => {
      if (hex) return String.fromCharCode(Number.parseInt(hex, 16));
      return sequence.endsWith("t") ? " " : "\n";
    },
  );
  const cleaned = repairMojibake(repairMojibake(unescaped))
    .normalize("NFC")
    .replace(
      /[#*0-9]\uFE0F?\u20E3|[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Regional_Indicator}\u{E0020}-\u{E007F}✓✔✗✘•]|\uFE0E|\uFE0F|\u200D/gu,
      "",
    )
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\p{Cc}/gu, (character) => "\n\r\t".includes(character) ? character : "")
    .replace(/[^\S\n]+\n/g, "\n")
    .trim();
  if (!cleaned || /[\uFFFD\uD800-\uDFFF]/u.test(cleaned)) {
    return "Não foi possível exibir o texto corretamente.";
  }
  return cleaned;
}

export function aiJsonResponse(
  body: unknown,
  status: number,
  headers: HeadersInit,
) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", UTF8_JSON);
  const json = JSON.stringify(
    body,
    (key, value: unknown) =>
      typeof value === "string" &&
        ["reply", "error", "summary", "label"].includes(key)
        ? cleanReplyText(value)
        : value,
  );
  return new Response(json, { status, headers: responseHeaders });
}
