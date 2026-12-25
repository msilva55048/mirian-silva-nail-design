/** Enquadramento da foto de perfil: x e y de 0 a 100, zoom de 1 a 4. */
export type Frame = {x: number; y: number; zoom: number};
export const INITIAL_FRAME: Frame = {x: 50, y: 50, zoom: 1};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Quadrado recortado da imagem original. */
export function cropRect(width: number, height: number, {x, y, zoom}: Frame) {
    const size = Math.min(width, height) / zoom;
    return {sx: (width - size) * x / 100, sy: (height - size) * y / 100, size};
}

/** Posição da imagem dentro da moldura, em % do lado da moldura. */
export function frameStyle(width: number, height: number, {x, y, zoom}: Frame) {
    const short = Math.min(width, height);
    const w = width / short * zoom * 100;
    const h = height / short * zoom * 100;
    return {width: `${w}%`, height: `${h}%`, left: `${-(w - 100) * x / 100}%`, top: `${-(h - 100) * y / 100}%`};
}

/** Arrastar a imagem (dx e dy em pixels) numa moldura de lado `box`: ela acompanha o dedo, sem deixar vazio. */
export function drag(width: number, height: number, frame: Frame, dx: number, dy: number, box: number): Frame {
    const short = Math.min(width, height);
    const spareX = box * (width / short * frame.zoom - 1);
    const spareY = box * (height / short * frame.zoom - 1);
    return {
        ...frame,
        x: spareX > 0.5 ? clamp(frame.x - dx / spareX * 100, 0, 100) : frame.x,
        y: spareY > 0.5 ? clamp(frame.y - dy / spareY * 100, 0, 100) : frame.y,
    };
}

export const zoomBy = (frame: Frame, factor: number): Frame => ({...frame, zoom: clamp(frame.zoom * factor, 1, 4)});
