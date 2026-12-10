import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {validatePublicEnvironment} from '../build/publicEnvironment.ts';

const {publicKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
const jwk = publicKey.export({format: 'jwk'});
const vapid = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
const valid = {VITE_SUPABASE_URL: 'https://test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic', VITE_WEB_PUSH_VAPID_PUBLIC_KEY: vapid};

test('online build accepts the complete public configuration', () => assert.doesNotThrow(() => validatePublicEnvironment(valid)));
for (const name of Object.keys(valid)) {
    for (const value of ['', '[SENSITIVE]']) {
        test(`online build rejects ${name} ${value ? 'redacted' : 'missing'} without exposing values`, () => {
            assert.throws(() => validatePublicEnvironment({...valid, [name]: value}), new RegExp(name));
        });
    }
}
test('online build rejects malformed VAPID and URL values', () => {
    for (const value of ['undefined', 'sua_chave_vapid_publica', 'AAAA', vapid.slice(1)]) {
        assert.throws(() => validatePublicEnvironment({...valid, VITE_WEB_PUSH_VAPID_PUBLIC_KEY: value}), /VITE_WEB_PUSH/);
    }
    assert.throws(() => validatePublicEnvironment({...valid, VITE_SUPABASE_URL: 'http://test.supabase.co'}), /VITE_SUPABASE_URL/);
});
test('only exact maintenance mode bypasses online environment requirements', () => {
    assert.doesNotThrow(() => validatePublicEnvironment({VITE_MAINTENANCE_MODE: 'true'}));
    for (const value of ['false', 'TRUE', '1', '']) assert.throws(() => validatePublicEnvironment({VITE_MAINTENANCE_MODE: value}));
});

test('isolated build requires loopback Supabase and accepts no production target', () => {
    const isolated = {...valid, VITE_MIRIAN_AI_ENVIRONMENT: 'isolated', VITE_SUPABASE_URL: 'http://127.0.0.1:54321'};
    assert.doesNotThrow(() => validatePublicEnvironment(isolated));
    assert.throws(() => validatePublicEnvironment({...isolated, VITE_SUPABASE_URL: valid.VITE_SUPABASE_URL}), /Supabase isolado local obrigatório/);
    assert.doesNotThrow(() => validatePublicEnvironment({...isolated, VITE_SUPABASE_URL: 'http://mirian-ai-test.localhost:54321'}));
});
