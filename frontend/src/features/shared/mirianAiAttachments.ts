export const MAX_ASSISTANT_IMAGES = 3;
export const MAX_ASSISTANT_IMAGE_BYTES = 900_000;

export type AssistantImage = {
    id: string;
    name: string;
    blob: Blob;
    previewUrl: string;
};

export type AssistantImageMetadata = {
    id: string;
    name: string;
    mime_type: "image/jpeg";
    size: number;
};

export type ConfirmedAssistantImage = AssistantImageMetadata & {data_base64: string};

function canvasBlob(canvas: HTMLCanvasElement, quality: number) {
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Não foi possível preparar esta imagem.")), "image/jpeg", quality);
    });
}

function newAttachmentId() {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const bytes = new Uint8Array(16);
    if (typeof crypto.getRandomValues === "function") crypto.getRandomValues(bytes);
    else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function prepareAssistantImage(file: File): Promise<AssistantImage> {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Escolha uma imagem JPG, PNG ou WebP.");
    if (file.size > 10 * 1024 * 1024) throw new Error("Cada imagem original deve ter até 10 MB.");

    let source: CanvasImageSource;
    let width: number;
    let height: number;
    let release: () => void;
    if (typeof createImageBitmap === "function") {
        const bitmap = await createImageBitmap(file);
        source = bitmap;
        width = bitmap.width;
        height = bitmap.height;
        release = () => bitmap.close();
    } else {
        const sourceUrl = URL.createObjectURL(file);
        const image = new Image();
        image.src = sourceUrl;
        try {
            await image.decode();
        } catch {
            URL.revokeObjectURL(sourceUrl);
            throw new Error("Não foi possível abrir esta imagem.");
        }
        source = image;
        width = image.naturalWidth;
        height = image.naturalHeight;
        release = () => URL.revokeObjectURL(sourceUrl);
    }

    try {
        const scale = Math.min(1, 1600 / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Não foi possível preparar esta imagem.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.86, 0.78, 0.68, 0.58, 0.48]) {
            const blob = await canvasBlob(canvas, quality);
            if (blob.size <= MAX_ASSISTANT_IMAGE_BYTES) {
                return {id: newAttachmentId(), name: file.name.slice(0, 100) || "imagem.jpg", blob, previewUrl: URL.createObjectURL(blob)};
            }
        }
        throw new Error("Não foi possível reduzir esta imagem para o limite de envio. Escolha uma imagem menor.");
    } finally {
        release();
    }
}

export function imageMetadata(image: AssistantImage): AssistantImageMetadata {
    return {id: image.id, name: image.name, mime_type: "image/jpeg", size: image.blob.size};
}

export async function encodeAssistantImage(image: AssistantImage): Promise<ConfirmedAssistantImage> {
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return {...imageMetadata(image), data_base64: btoa(binary)};
}

export function releaseAssistantImages(images: AssistantImage[]) {
    for (const image of images) URL.revokeObjectURL(image.previewUrl);
}
