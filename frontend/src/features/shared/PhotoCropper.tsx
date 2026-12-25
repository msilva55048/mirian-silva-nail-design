import {useRef, useState} from "react";
import {drag, type Frame, frameStyle, zoomBy} from "./photoCrop";

type Props = {url: string; frame: Frame; onChange: (update: (frame: Frame) => Frame) => void};

/** Foto grande para arrastar com o dedo (ou o mouse) e aproximar com dois dedos. */
export default function PhotoCropper({url, frame, onChange}: Props) {
    const [image, setImage] = useState<{width: number; height: number} | null>(null);
    const pointers = useRef(new Map<number, {x: number; y: number}>());

    function move(dx: number, dy: number, box: number) {
        if (image) onChange((current) => drag(image.width, image.height, current, dx, dy, box));
    }

    return <div className="profile-photo__cropper">
        <div className="profile-photo__frame" tabIndex={0} aria-label="Arraste a foto para enquadrar"
            onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
            }}
            onPointerMove={(event) => {
                const before = pointers.current.get(event.pointerId);
                if (!before) return;
                const now = {x: event.clientX, y: event.clientY};
                const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
                pointers.current.set(event.pointerId, now);
                if (other) {
                    const previous = Math.hypot(before.x - other.x, before.y - other.y);
                    const factor = previous ? Math.hypot(now.x - other.x, now.y - other.y) / previous : 1;
                    onChange((current) => zoomBy(current, factor));
                } else move(now.x - before.x, now.y - before.y, event.currentTarget.clientWidth);
            }}
            onPointerUp={(event) => pointers.current.delete(event.pointerId)}
            onPointerCancel={(event) => pointers.current.delete(event.pointerId)}
            onKeyDown={(event) => {
                const step: Record<string, [number, number]> = {ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10]};
                if (step[event.key]) move(...step[event.key], event.currentTarget.clientWidth);
                else if (event.key === "+" || event.key === "=") onChange((current) => zoomBy(current, 1.1));
                else if (event.key === "-") onChange((current) => zoomBy(current, 1 / 1.1));
                else return;
                event.preventDefault();
            }}>
            <img src={url} alt="Prévia da nova foto" draggable={false}
                style={image ? frameStyle(image.width, image.height, frame) : {visibility: "hidden"}}
                onLoad={(event) => setImage({width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight})} />
        </div>
        <p>Arraste a foto para posicionar. Com dois dedos, aproxime.</p>
    </div>;
}
