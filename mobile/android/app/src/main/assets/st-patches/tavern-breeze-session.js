
/* TAVERN_BREEZE_SESSION start — 酒馆专属大模型 Breeze 实时语音会话创建代理（服务端注入密钥） */
router.post('/tavern-breeze-session', async (req, res) => {
    try {
        const b = req.body || {};
        const dirs = req.user.directories;
        const key = readSecret(dirs, SECRET_KEYS.CUSTOM_OPENAI_TTS)
            || readSecret(dirs, SECRET_KEYS.CUSTOM)
            || readSecret(dirs, SECRET_KEYS.OPENAI);
        if (!key) return res.status(400).json({ error: '未找到酒馆专属大模型 API Key，请先在启动器登录像素酒馆账号' });
        const voice = String(b.voice || 'voc_BfHgYrij_zV1E98djBzbzgpx').trim();
        const url = 'https://deepseektavern.com/v1/tts-breeze/text-to-speech/' + encodeURIComponent(voice) + '/realtime-sessions';
        const payload = {
            output_format: 'pcm',
            language_code: b.language || 'zh',
            voice_settings: { speed: Number(b.speed) || 1, volume: Number(b.volume) || 1 },
        };
        const wantedModel = String(b.model || '').trim();
        if (/^breeze-tts-/i.test(wantedModel)) payload.model_id = wantedModel;
        if (b.inactivity_timeout_seconds) payload.inactivity_timeout_seconds = Math.max(1, Math.min(180, Number(b.inactivity_timeout_seconds) || 30));
        if (b.instructions) payload.instructions = String(b.instructions).slice(0, 500);
        const up = await fetch(url, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const txt = await up.text();
        if (!up.ok) return res.status(up.status).json({ error: txt.slice(0, 300) });
        let data;
        try { data = JSON.parse(txt); } catch (_) { return res.status(500).json({ error: '实时会话返回异常' }); }
        const wsUrl = String(data.websocket_url || data.direct_websocket_url || '');
        if (!wsUrl.startsWith('wss://deepseektavern.com/')) return res.status(500).json({ error: '实时会话地址异常' });
        return res.json({
            websocket_url: wsUrl,
            expires_at: data.expires_at || '',
            audio_format: data.audio_format || { codec: 'pcm_s16le', sample_rate: 24000, channels: 1, sample_width_bits: 16 },
        });
    } catch (e) {
        console.error('[tavern-breeze-session]', e);
        return res.status(500).json({ error: (e && e.message) || String(e) });
    }
});

