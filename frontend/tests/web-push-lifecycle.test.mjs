// Execute the actual client/admin modules against deterministic browser/backend
// doubles. These tests do not demonstrate delivery to a real push provider.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

const sources = Object.fromEntries(await Promise.all(['client', 'admin'].map(async scope => [scope, await readFile(new URL(`../src/lib/${scope}Push.ts`, import.meta.url), 'utf8')])));
function setup(scope, options = {}) {
    const events = [];
    const state = {permission: 'granted', configured: true, registered: false, subscription: null, ...options};
    const subscription = {toJSON: () => ({endpoint: 'https://push.invalid/test', keys: {p256dh: 'test', auth: 'test'}}), async unsubscribe() { events.push('physical-unsubscribe'); state.subscription = null; }};
    let activate;
    const ready = new Promise(resolve => { activate = resolve; });
    const registration = {active: options.waitForActivation ? null : {}, pushManager: {
        async getSubscription() { return state.subscription; },
        async subscribe() { assert(registration.active, 'subscription must wait for activation'); events.push('push-subscribe'); state.subscription = subscription; return subscription; },
    }};
    if (!options.waitForActivation) activate(registration);
    const serviceWorker = {
        async register(path) { assert.equal(path, '/push-sw.js'); events.push('register'); return registration; },
        async getRegistration() { return registration; },
        ready,
    };
    const Notification = {get permission() {return state.permission;}, async requestPermission() { events.push('permission'); state.permission = state.requestedPermission ?? 'granted'; return state.permission; }};
    const config = {isWebPushSupported: () => state.supported !== false, hasWebPushConfiguration: () => state.configured, vapidPublicKey: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString('base64url'), webPushConfigurationError: 'Configuração Web Push indisponível.'};
    const supabase = {functions: {async invoke(name, {body}) {
        assert.equal(name, `${scope}-web-push`);
        events.push(body.action);
        if (state.backendError) return {error: new Error('Backend unavailable')};
        if (body.action === 'subscribe' && !state.rejectPersistence) state.registered = true;
        if (body.action === 'unsubscribe' && !state.rejectRemoval) state.registered = false;
        return {data: {registered: state.registered}, error: null};
    }}};
    const exports = {};
    const javascript = ts.transpileModule(sources[scope], {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}}).outputText;
    vm.runInNewContext(javascript, {exports, require(name) { return name === './supabase' ? {supabase} : config; }, navigator: {serviceWorker, userAgent: state.ios ? 'iPhone' : 'Desktop', platform: '', maxTouchPoints: 0}, window: {atob: value => Buffer.from(value, 'base64').toString('binary'), matchMedia: () => ({matches: !!state.standalone})}, Notification, Uint8Array, Response});
    return {api: exports, state, events, subscription, activate() {registration.active = {}; activate(registration);}};
}
for (const scope of ['client', 'admin']) {
    const title = scope === 'client' ? 'Client' : 'Admin';
    const enabled = scope === 'client' ? 'active' : 'enabled';
    const disabled = scope === 'client' ? 'inactive' : 'disabled';
    const get = `get${title}PushState`, enable = `enable${title}Push`, disable = `disable${title}Push`;
    for (const [options, expected] of [[{supported: false}, 'unsupported'], [{configured: false}, 'configuration-error'], [{permission: 'denied'}, 'blocked'], [{permission: 'default'}, disabled]]) {
        test(`${scope}: state ${expected} never prompts or subscribes automatically`, async () => {
            const h = setup(scope, options);
            assert.equal(await h.api[get](), expected);
            assert.deepEqual(h.events, []);
        });
    }
    test(`${scope}: physical subscription without backend scope remains disabled`, async () => {
        const h = setup(scope); h.state.subscription = h.subscription;
        assert.equal(await h.api[get](), disabled);
        h.state.registered = true;
        assert.equal(await h.api[get](), enabled);
        assert(!h.events.includes('permission'));
    });
    test(`${scope}: user activation requests permission before any asynchronous registration and waits for active worker`, async () => {
        const h = setup(scope, {permission: 'default', waitForActivation: true});
        const pending = h.api[enable]();
        assert.equal(h.events[0], 'permission');
        await new Promise(resolve => setImmediate(resolve));
        assert(!h.events.includes('push-subscribe'));
        h.activate(); await pending;
        assert.equal(await h.api[get](), enabled);
        assert(h.events.indexOf('subscribe') < h.events.indexOf('status'));
    });
    test(`${scope}: denied permission never creates a subscription`, async () => {
        const h = setup(scope, {permission: 'default', requestedPermission: 'denied'});
        await assert.rejects(h.api[enable](), /permissão/);
        assert.deepEqual(h.events, ['permission']);
        assert.equal(await h.api[get](), 'blocked');
    });
    test(`${scope}: missing configuration prevents activation`, async () => {
        const h = setup(scope, {configured: false});
        await assert.rejects(h.api[enable](), /Web Push/);
        assert.deepEqual(h.events, []);
    });
    test(`${scope}: failed backend persistence rolls back only a newly created subscription`, async () => {
        const h = setup(scope, {rejectPersistence: true});
        await assert.rejects(h.api[enable](), /não confirmou/);
        assert(h.events.includes('physical-unsubscribe'));
        const existing = setup(scope, {backendError: true}); existing.state.subscription = existing.subscription;
        await assert.rejects(existing.api[enable](), /Backend/);
        assert(!existing.events.includes('physical-unsubscribe'));
    });
    test(`${scope}: disabling preserves physical subscription used by the other scope`, async () => {
        const h = setup(scope, {registered: true}); h.state.subscription = h.subscription;
        await h.api[disable]();
        assert.equal(await h.api[get](), disabled);
        assert.equal(h.state.subscription, h.subscription);
        assert(!h.events.includes('physical-unsubscribe'));
    });
    test(`${scope}: backend failures are propagated rather than reported as disabled`, async () => {
        const h = setup(scope, {backendError: true}); h.state.subscription = h.subscription;
        await assert.rejects(h.api[get](), /Backend/);
    });
    test(`${scope}: refresh rechecks backend scope without permission prompt`, async () => {
        const h = setup(scope, {registered: true}); h.state.subscription = h.subscription;
        assert.equal(await h.api[get](), enabled);
        assert.equal(await h.api[get](), enabled);
        assert(!h.events.includes('permission'));
    });
}
test('iPhone outside installed app receives installation guidance without a prompt', async () => {
    const h = setup('client', {ios: true});
    assert.equal(await h.api.getClientPushState(), 'ios-home-screen');
    await assert.rejects(h.api.enableClientPush(), /Tela de Início/);
    assert.deepEqual(h.events, []);
});
