import assert from "node:assert/strict";
import {test} from "node:test";
import {decodeConfirmedAttachments, readAttachmentMetadata, requestedAttachmentIds} from "../supabase/functions/_shared/attachments.ts";
import {encodeAssistantImage, imageMetadata, prepareAssistantImage} from "../src/features/shared/mirianAiAttachments.ts";

const id1 = "11111111-1111-4111-8111-111111111111";
const id2 = "22222222-2222-4222-8222-222222222222";
const bytes = Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3, 0xff, 0xd9]);
const base64 = Buffer.from(bytes).toString("base64");

test("attachment metadata accepts only unique JPEGs and sanitizes display names", () => {
    const result = readAttachmentMetadata([{id: id1, name: "unha\nfrente.png", mime_type: "image/jpeg", size: 450}]);
    assert.deepEqual(result, [{id: id1, name: "unha frente.png", mime_type: "image/jpeg", size: 450}]);
    assert.throws(() => readAttachmentMetadata([{id: id1, name: "a", mime_type: "image/jpeg", size: 1}, {id: id1, name: "b", mime_type: "image/jpeg", size: 1}]), /inválido/);
    assert.throws(() => readAttachmentMetadata([{id: id1, name: "a.svg", mime_type: "image/svg+xml", size: 1}]), /inválido/);
    assert.throws(() => readAttachmentMetadata(Array.from({length: 4}, (_, i) => ({id: `${i}1111111-1111-4111-8111-111111111111`, name: "a.jpg", mime_type: "image/jpeg", size: 1}))), /três/);
});

test("tool attachment IDs must be valid, unique and within the supported count", () => {
    assert.deepEqual(requestedAttachmentIds({attachment_ids: [id1, id2]}), [id1, id2]);
    assert.throws(() => requestedAttachmentIds({attachment_ids: []}), /Anexe/);
    assert.throws(() => requestedAttachmentIds({attachment_ids: [id1, id1]}), /repetidos/);
    assert.throws(() => requestedAttachmentIds({attachment_ids: ["wrong"]}), /válido/);
});

test("confirmation decodes only the exact approved images and enforces the byte limit", () => {
    const decoded = decodeConfirmedAttachments([{id: id2, name: "segunda.jpg", mime_type: "image/jpeg", data_base64: base64}, {id: id1, name: "primeira.jpg", mime_type: "image/jpeg", data_base64: base64}], [id1, id2]);
    assert.deepEqual(decoded.map((item) => item.id), [id1, id2]);
    assert.deepEqual([...decoded[0].bytes], [...bytes]);
    assert.throws(() => decodeConfirmedAttachments([{id: id2, name: "segunda.jpg", mime_type: "image/jpeg", data_base64: base64}], [id1, id2]), /disponíveis/);
    assert.throws(() => decodeConfirmedAttachments([{id: id1, name: "x.jpg", mime_type: "image/jpeg", data_base64: "data:image/jpeg;base64," + base64}], [id1]), /formato/);
    assert.throws(() => decodeConfirmedAttachments([{id: id1, name: "x.jpg", mime_type: "image/jpeg", data_base64: Buffer.from("not a jpeg").toString("base64") }], [id1]), /JPEG/);
    const oversized = Buffer.alloc(900_001, 1).toString("base64");
    assert.throws(() => decodeConfirmedAttachments([{id: id1, name: "x.jpg", mime_type: "image/jpeg", data_base64: oversized}], [id1]), /900 KB/);
});

test("frontend encodes compressed image bytes without changing the selected attachment ID", async () => {
    const image = {id: id1, name: "unha.png", blob: new Blob([bytes], {type: "image/jpeg"}), previewUrl: ""};
    assert.deepEqual(imageMetadata(image), {id: id1, name: "unha.png", mime_type: "image/jpeg", size: bytes.length});
    assert.equal((await encodeAssistantImage(image)).data_base64, base64);
});

test("frontend rejects unsupported and oversized originals before requiring browser canvas APIs", async () => {
    const svg = Object.assign(new Blob(["<svg/>"]), {name: "x.svg"});
    Object.defineProperty(svg, "type", {value: "image/svg+xml"});
    await assert.rejects(prepareAssistantImage(svg), /JPG, PNG ou WebP/);
    const large = Object.assign(new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]), {name: "grande.jpg"});
    Object.defineProperty(large, "type", {value: "image/jpeg"});
    await assert.rejects(prepareAssistantImage(large), /10 MB/);
});
