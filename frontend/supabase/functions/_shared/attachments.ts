export const MAX_IMAGE_ATTACHMENTS = 3;
export const MAX_IMAGE_BYTES = 900_000;

export type ImageAttachmentMetadata = {
  id: string;
  name: string;
  mime_type: "image/jpeg";
  size: number;
};
export type ImageAttachment = { id: string; name: string; bytes: Uint8Array };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Anexo inv\u00e1lido.");
  }
  return value as Record<string, unknown>;
}

function cleanText(value: unknown, max: number, fallback = "") {
  if (typeof value !== "string") return fallback;
  return [...value.trim()].map((character) =>
    character.charCodeAt(0) < 32 ? " " : character
  ).join("").slice(0, max) || fallback;
}

export function readAttachmentMetadata(
  value: unknown,
): ImageAttachmentMetadata[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_IMAGE_ATTACHMENTS) {
    throw new Error("Anexe no m\u00e1ximo tr\u00eas imagens por comando.");
  }
  const ids = new Set<string>();
  return value.map((raw) => {
    const item = record(raw);
    const id = cleanText(item.id, 36);
    const name = cleanText(item.name, 100, "imagem.jpg");
    const size = item.size;
    if (
      !/^[0-9a-f-]{36}$/i.test(id) || ids.has(id) ||
      item.mime_type !== "image/jpeg" || !Number.isInteger(size) ||
      Number(size) < 1 || Number(size) > 10_000_000
    ) {
      throw new Error(
        "Um anexo de imagem est\u00e1 inv\u00e1lido ou excede o limite permitido.",
      );
    }
    ids.add(id);
    return { id, name, mime_type: "image/jpeg", size: Number(size) };
  });
}

export function requestedAttachmentIds(
  args: Record<string, unknown>,
): string[] {
  const raw = args.attachment_ids;
  if (
    !Array.isArray(raw) || raw.length < 1 || raw.length > MAX_IMAGE_ATTACHMENTS
  ) {
    throw new Error(
      "Anexe a imagem necess\u00e1ria e envie o comando novamente.",
    );
  }
  const ids = raw.map((item) => {
    if (typeof item !== "string" || !/^[0-9a-f-]{36}$/i.test(item)) {
      throw new Error("O anexo selecionado n\u00e3o \u00e9 v\u00e1lido.");
    }
    return item;
  });
  if (new Set(ids).size !== ids.length) {
    throw new Error("A lista de anexos cont\u00e9m itens repetidos.");
  }
  return ids;
}

export function decodeConfirmedAttachments(
  value: unknown,
  requiredIds: string[],
): ImageAttachment[] {
  if (!requiredIds.length) return [];
  if (!Array.isArray(value) || value.length !== requiredIds.length) {
    throw new Error(
      "Os anexos da proposta n\u00e3o est\u00e3o mais dispon\u00edveis. Reenvie as imagens e solicite novamente.",
    );
  }
  const received = new Map<string, ImageAttachment>();
  for (const raw of value) {
    const row = record(raw);
    const id = cleanText(row.id, 36);
    const name = cleanText(row.name, 100, "imagem.jpg");
    const encoded = cleanText(row.data_base64, MAX_IMAGE_BYTES * 2);
    if (
      !/^[0-9a-f-]{36}$/i.test(id) || row.mime_type !== "image/jpeg" ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0 ||
      received.has(id)
    ) {
      throw new Error("O formato de uma imagem anexada n\u00e3o foi aceito.");
    }
    let binary: string;
    try {
      binary = atob(encoded);
    } catch {
      throw new Error("N\u00e3o foi poss\u00edvel ler uma imagem anexada.");
    }
    if (!binary.length || binary.length > MAX_IMAGE_BYTES) {
      throw new Error(
        "Cada imagem deve ter no m\u00e1ximo 900 KB depois da prepara\u00e7\u00e3o.",
      );
    }
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    if (
      bytes.length < 5 || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes[2] !== 0xff || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9
    ) {
      throw new Error(
        "O arquivo anexado n\u00e3o cont\u00e9m uma imagem JPEG v\u00e1lida.",
      );
    }
    received.set(id, { id, name, bytes });
  }
  if (requiredIds.some((id) => !received.has(id))) {
    throw new Error(
      "Os anexos recebidos n\u00e3o correspondem aos da proposta.",
    );
  }
  return requiredIds.map((id) => received.get(id)!);
}
