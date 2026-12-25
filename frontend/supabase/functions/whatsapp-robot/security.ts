const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** Compara sem revelar, pelo tempo de resposta, em que ponto os textos diferem. */
export async function sameText(a: string, b: string) {
    if (!a || !b) return false;
    const [x, y] = await Promise.all([a, b].map(async (value) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)))));
    let difference = 0;
    for (let index = 0; index < x.length; index += 1) difference |= x.charCodeAt(index) ^ y.charCodeAt(index);
    return difference === 0;
}

/** Garante que o aviso veio mesmo da Meta. */
export async function validSignature(body: string, header: string | null, secret: string) {
    if (!secret || !header?.startsWith("sha256=")) return false;
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
    return sameText(header.slice(7), hex(await crypto.subtle.sign("HMAC", key, encoder.encode(body))));
}

/** O WhatsApp às vezes informa celulares brasileiros sem o nono dígito. */
export function samePhone(a: string, b: string) {
    const normalize = (phone: string) => {
        const digits = phone.replace(/\D/g, "");
        return digits.startsWith("55") && digits.length === 13 && digits[4] === "9" ? digits.slice(0, 4) + digits.slice(5) : digits;
    };
    return normalize(a).length >= 12 && normalize(a) === normalize(b);
}
