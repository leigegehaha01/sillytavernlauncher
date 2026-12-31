// SillyTavern 1.19.1 writes its entire in-memory snapshot on autosave. Keep the
// launcher's latest connection when another tab is still on the previous one.
import fs from 'node:fs';
import path from 'node:path';

const REVISION = 'tavernLauncherChatRevision';
const RESPONSES = 'tavernLauncherResponsesEndpoint';
const routes = [
    '/api/settings/save',
    '/api/launcher-chat/ready',
    '/api/backends/chat-completions/status',
    '/api/backends/chat-completions/generate',
];
const providerFields = [
    'chat_completion_source', 'custom_url', 'custom_model', 'claude_model', 'google_model',
    'reverse_proxy', 'proxy_password', 'custom_include_headers', 'custom_include_body',
    'custom_exclude_body', 'openai_max_context', 'openai_max_tokens', 'max_context_unlocked',
];

export function keepLatestConnection(incoming, saved) {
    const revision = saved?.accountStorage?.[REVISION];
    if (!revision || incoming?.accountStorage?.[REVISION] === revision) return false;
    incoming.accountStorage = { ...incoming.accountStorage, [REVISION]: revision };
    if (saved.accountStorage[RESPONSES]) incoming.accountStorage[RESPONSES] = saved.accountStorage[RESPONSES];
    else delete incoming.accountStorage[RESPONSES];
    incoming.main_api = saved.main_api;
    incoming.power_user = { ...incoming.power_user, auto_connect: saved.power_user?.auto_connect };
    incoming.oai_settings = { ...incoming.oai_settings };
    for (const field of providerFields) {
        if (Object.hasOwn(saved.oai_settings || {}, field)) incoming.oai_settings[field] = saved.oai_settings[field];
        else delete incoming.oai_settings[field];
    }
    for (const k of ['tts', 'sd']) {
        if (saved.extension_settings?.[k]) {
            incoming.extension_settings = { ...incoming.extension_settings, [k]: saved.extension_settings[k] };
        }
    }
    return true;
}

export function installLauncherChat(app) {
    // Registered only after ST's existing authentication, CSRF and body parsing.
    app.post(routes, (req, res, next) => {
        let saved;
        try {
            saved = JSON.parse(fs.readFileSync(path.join(req.user.directories.root, 'settings.json'), 'utf8'));
        } catch (e) {
            if (e.code === 'ENOENT') return next();
            return res.status(503).json({ error: { message: '暂时无法读取酒馆设置，请稍后重试。' } });
        }
        if (req.path === routes[0]) {
            if (req.body && typeof req.body === 'object') keepLatestConnection(req.body, saved);
            return next();
        }
        const current = saved?.accountStorage?.[REVISION];
        const page = req.get('X-Tavern-Chat-Revision');
        const otherEndpoint = req.body?.chat_completion_source === 'custom' &&
            req.body.custom_url !== saved.oai_settings?.custom_url;
        if (current && ((page && page !== current) || (!page && otherEndpoint))) {
            return res.status(409).json({ error: { message: '启动器已更换聊天配置，请刷新酒馆页面。' } });
        }
        if (req.path === routes[1]) return res.sendStatus(204);
        if (req.path === routes[3] && req.body?.chat_completion_source === 'custom') {
            const endpoint = saved.accountStorage?.[RESPONSES];
            req.launcherResponses = Boolean(endpoint && endpoint === req.body.custom_url);
        }
        return next();
    });
}
