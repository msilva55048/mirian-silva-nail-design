import assert from "node:assert/strict";
import {test} from "node:test";
import {cropRect, drag, frameStyle, INITIAL_FRAME, zoomBy} from "../src/features/shared/photoCrop.ts";

test("foto em pé: arrastar para baixo mostra a parte de cima, sem deixar vazio", () => {
    const moved = drag(1000, 2000, INITIAL_FRAME, 40, 150, 300);
    assert.deepEqual(moved, {x: 50, y: 0, zoom: 1});
    assert.deepEqual(cropRect(1000, 2000, moved), {sx: 0, sy: 0, size: 1000});
});
test("com aproximação dá para mover nos dois sentidos, e o recorte acompanha a tela", () => {
    const frame = drag(1000, 2000, zoomBy(INITIAL_FRAME, 2), -75, 0, 300);
    assert.equal(frame.x, 75);
    const {sx, size} = cropRect(1000, 2000, frame);
    assert.equal(-parseFloat(frameStyle(1000, 2000, frame).left) / 100 * size, sx);
    assert.equal(zoomBy(frame, 10).zoom, 4);
    assert.equal(zoomBy(frame, 0.01).zoom, 1);
});
