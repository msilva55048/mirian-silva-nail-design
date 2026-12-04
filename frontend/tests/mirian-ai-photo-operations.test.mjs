import assert from "node:assert/strict";
import {test} from "node:test";
import {createNailRecord, replaceProfilePhoto} from "../supabase/functions/_shared/photoOperations.ts";

const profileId = "11111111-1111-4111-8111-111111111111";
const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const image = (id) => ({id, name: `${id}.jpg`, bytes: Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 0xff, 0xd9])});

function fakeClient(options = {}) {
    const state = {
        profile: {id: profileId, user_id: userId, full_name: "Cliente de teste", profile_photo_path: options.oldPath ?? `${profileId}/photo-old.jpg`},
        record: null,
        photos: [],
        objects: new Map(),
        uploads: [],
        removed: [],
        rpcArgs: null,
    };
    const client = {
        from(table) {
            if (table === "client_profiles") return {
                select() { let column = "", value = ""; return {eq(name, val) {column = name; value = val; return {async maybeSingle() {return {data: state.profile && state.profile[column] === value ? {...state.profile} : null, error: null};}};}};},
            };
            if (table === "nail_records") return {
                insert(value) {return {select() {return {async single() {state.record = {id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", ...value, created_at: "2030-01-01T00:00:00Z"};return {data: state.record, error: null};}};}};},
                delete() {return {async eq(_, id) {if (state.record?.id === id) state.record = null;return {error: null};}};},
            };
            if (table === "nail_record_photos") return {
                async insert(rows) {if (options.failPhotoRows) return {error: new Error("photo row failed")};state.photos.push(...rows);return {error: null};},
                delete() {return {async eq(_, id) {state.photos = state.photos.filter((photo) => photo.nail_record_id !== id);return {error: null};}};},
            };
            throw new Error(`Unexpected table ${table}`);
        },
        storage: {from(bucket) {return {
            async upload(path, blob, settings) {state.uploads.push({bucket, path, settings, bytes: new Uint8Array(await blob.arrayBuffer())});if (options.failUploadAt === state.uploads.length) return {error: new Error("upload failed")};state.objects.set(`${bucket}/${path}`, blob);return {error: null};},
            async remove(paths) {state.removed.push({bucket, paths});for (const item of paths) state.objects.delete(`${bucket}/${item}`);return {error: options.failRemove ? new Error("remove failed") : null};},
        };}},
        async rpc(name, args) {state.rpcArgs = {name, args};if (options.rpcStatus === 0) return {error: new Error("network unavailable"), status: 0};if (options.rpcError) return {error: new Error("permission denied"), status: 403};state.profile.profile_photo_path = args.p_photo_path;return {error: null, status: 200};},
    };
    return {client, state};
}

test("client profile replacement uploads immutable path, updates the authorized RPC, then removes the old object", async () => {
    const {client, state} = fakeClient();
    const result = await replaceProfilePhoto(client, userId, false, null, image("11111111-1111-4111-8111-111111111112"));
    assert.match(result.profile_photo_path, new RegExp(`^${profileId}/photo-[0-9a-f-]{36}\\.jpg$`));
    assert.equal(state.rpcArgs.name, "set_client_profile_photo_path");
    assert.equal(state.rpcArgs.args.p_client_id, profileId);
    assert.equal(state.profile.profile_photo_path, result.profile_photo_path);
    assert(state.objects.has(`client-profile-photos/${result.profile_photo_path}`));
    assert.deepEqual(state.removed[0].paths, [`${profileId}/photo-old.jpg`]);
});

test("a client cannot upload to another profile and a denied update cleans only the new photo", async () => {
    const unauthorized = fakeClient();
    await assert.rejects(replaceProfilePhoto(unauthorized.client, userId, false, profileId, image(profileId)), /Acesso restrito/);
    assert.equal(unauthorized.state.uploads.length, 0);
    const denied = fakeClient({rpcError: true});
    await assert.rejects(replaceProfilePhoto(denied.client, userId, true, profileId, image(profileId)), /permission denied/);
    assert.equal(denied.state.profile.profile_photo_path, `${profileId}/photo-old.jpg`);
    assert.equal(denied.state.objects.size, 0);
    assert.deepEqual(denied.state.removed[0].paths, [denied.state.uploads[0].path]);
});

test("an uncertain network result preserves the possibly referenced new profile photo", async () => {
    const {client, state} = fakeClient({rpcStatus: 0});
    await assert.rejects(replaceProfilePhoto(client, userId, true, profileId, image(profileId)), /confirmar se a foto foi salva/);
    assert.equal(state.objects.size, 1);
    assert.equal(state.removed.length, 0);
});

test("creating nail history saves notes and all attached photos under the existing private bucket paths", async () => {
    const {client, state} = fakeClient();
    const result = await createNailRecord(client, true, profileId, "  Observa\u00e7\u00e3o  ", [image("11111111-1111-4111-8111-111111111112"), image("11111111-1111-4111-8111-111111111113")]);
    assert.equal(result.created, true);
    assert.equal(result.photos_added, 2);
    assert.equal(state.record.notes, "Observa\u00e7\u00e3o");
    assert.equal(state.photos.length, 2);
    assert(state.photos.every((photo) => photo.photo_path.startsWith(`${profileId}/${state.record.id}/`)));
    assert.equal(state.objects.size, 2);
});

test("non-admin history writes are denied and failed photo-row insertion rolls back the record and objects", async () => {
    const denied = fakeClient();
    await assert.rejects(createNailRecord(denied.client, false, profileId, "", [image(profileId)]), /Acesso restrito/);
    assert.equal(denied.state.uploads.length, 0);
    const failed = fakeClient({failPhotoRows: true});
    await assert.rejects(createNailRecord(failed.client, true, profileId, "", [image(profileId)]), /photo row failed/);
    assert.equal(failed.state.record, null);
    assert.equal(failed.state.photos.length, 0);
    assert.equal(failed.state.objects.size, 0);
    assert.equal(failed.state.removed.length, 1);
});
