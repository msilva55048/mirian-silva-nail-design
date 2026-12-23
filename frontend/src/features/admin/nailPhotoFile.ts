const MAX_SIDE = 2000;
const QUALITY = 0.85;

/**
 * Reduz a foto da unha antes do envio (a câmera do celular gera arquivos de vários MB).
 * Se o navegador não conseguir abrir ou se não houver ganho, envia a foto original.
 */
export async function prepareNailPhoto(file: File): Promise<File> {
    try {
        const bitmap = await createImageBitmap(file, {imageOrientation: "from-image"});
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) return file;
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
        if (!blob || blob.size >= file.size) return file;
        return new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "foto"}.jpg`, {type: "image/jpeg"});
    } catch {
        return file;
    }
}
