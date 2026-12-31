import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { installLauncherChat, keepLatestConnection } from '../../mobile/android/app/src/main/assets/st-patches/launcher-chat.mjs';

const saved = {
    main_api: 'openai',
    accountStorage: { tavernLauncherChatRevision: 'new' },
    power_user: { auto_connect: true },
    oai_settings: { chat_completion_source: 'custom', custom_model: 'new-model', custom_url: 'https://example.invalid/v1' },
};

test('a stale autosave keeps the latest connection and unrelated user edits', () => {
    const incoming = {
        power_user: { theme: 'dark', auto_connect: false }, main_api: 'koboldhorde',
        accountStorage: { marker: '1' }, oai_settings: { custom_include_headers: 'stale', temperature: 0.6 },
    };
    assert.equal(keepLatestConnection(incoming, saved), true);
    assert.deepEqual(incoming.power_user, { theme: 'dark', auto_connect: true });
    assert.equal(incoming.main_api, 'openai');
    assert.deepEqual(incoming.oai_settings, { ...saved.oai_settings, temperature: 0.6 });
    assert.deepEqual(incoming.accountStorage, { marker: '1', tavernLauncherChatRevision: 'new' });
});

test('same-revision settings and settings outside the launcher are editable', () => {
    const incoming = { accountStorage: { ...saved.accountStorage }, main_api: 'custom' };
    assert.equal(keepLatestConnection(incoming, saved), false);
    assert.equal(keepLatestConnection(incoming, {}), false);
    assert.equal(incoming.main_api, 'custom');
});

test('a stale tab cannot generate with a switched key or post it to an old endpoint', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-chat-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const settings = path.join(root, 'settings.json');
    fs.writeFileSync(settings, JSON.stringify(saved));
    let run;
    installLauncherChat({ post(paths, handler) {
        run = (url, header, body = {}) => {
            assert.ok(paths.includes(url));
            let result;
            const req = { path: url, user: { directories: { root } }, get: () => header, body };
            const res = {
                status(code) { result = code; return this; },
                json() {}, sendStatus(code) { result = code; },
            };
            handler(req, res, () => { result = 'next'; });
            return result;
        };
    } });
    const ready = '/api/launcher-chat/ready';
    const generate = '/api/backends/chat-completions/generate';
    assert.equal(run(ready, 'initial'), 409);
    assert.equal(run(ready, 'old'), 409);
    assert.equal(run(ready, 'new'), 204);
    assert.equal(run(generate, 'old'), 409);
    assert.equal(run(generate, undefined, { chat_completion_source: 'custom', custom_url: 'https://old.invalid' }), 409);
    assert.equal(run(generate, 'new'), 'next');
    const old = { main_api: 'koboldhorde' };
    assert.equal(run('/api/settings/save', 'old', old), 'next');
    assert.equal(old.main_api, 'openai');
    fs.writeFileSync(settings, '{');
    assert.equal(run('/api/settings/save', 'new', old), 503);
    assert.equal(run(generate, 'new'), 503);
});
