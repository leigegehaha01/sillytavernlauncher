
/* TAVERN_ASR_PROXY start — 酒馆专属大模型 tavern-asr 本地代理（密钥由服务端读取，不暴露给前端） */
router.post('/tavern-transcribe', async (req, res) => {
    try {
        const body = req.body || {};
        if (!body.audio) return res.status(400).json({ error: '缺少音频数据' });
        const dirs = req.user.directories;
        const key = readSecret(dirs, SECRET_KEYS.CUSTOM_OPENAI_TTS)
            || readSecret(dirs, SECRET_KEYS.CUSTOM)
            || readSecret(dirs, SECRET_KEYS.OPENAI);
        if (!key) return res.status(400).json({ error: '未找到酒馆专属大模型 API Key，请先在启动器登录像素酒馆账号' });
        const b64 = String(body.audio).includes(',') ? String(body.audio).split(',')[1] : String(body.audio);
        const buf = Buffer.from(b64, 'base64');
        const fd = new FormData();
        fd.append('file', buf, { filename: 'voice.wav', contentType: 'audio/wav' });
        fd.append('model', body.model || 'tavern-asr');
        const lang = body.lang && body.lang !== 'auto' ? (body.lang === 'zh' ? 'zh' : body.lang) : '';
        if (lang) fd.append('language', lang);
        fd.append('response_format', 'json');
        const upstream = await fetch('https://deepseektavern.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + key, ...fd.getHeaders() },
            body: fd,
        });
        const txt = await upstream.text();
        if (!upstream.ok) return res.status(upstream.status).json({ error: txt.slice(0, 300) });
        let data; try { data = JSON.parse(txt); } catch (_) { data = { text: txt }; }
        return res.json({ text: String((data && data.text) || '').trim() });
    } catch (e) {
        console.error('[tavern-transcribe]', e);
        return res.status(500).json({ error: (e && e.message) || String(e) });
    }
});
/* TAVERN_ASR_PROXY end */

