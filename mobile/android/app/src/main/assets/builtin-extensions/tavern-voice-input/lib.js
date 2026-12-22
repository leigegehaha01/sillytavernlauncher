/* 语音扩展共享工具库（ASR 录音 / 音频转码 / Web Speech）
 * 说明：本文件在两个独立插件 tavern-voice-input 与 tavern-realtime-voice-chat 中各有一份副本，
 *       两个插件互不依赖，均可单独安装运行。
 */

export function getCtx() {
  try {
    return (window.SillyTavern && typeof window.SillyTavern.getContext === 'function')
      ? window.SillyTavern.getContext()
      : null;
  } catch (_) {
    return null;
  }
}

export function toast(type, msg) {
  try {
    if (window.toastr && typeof window.toastr[type] === 'function') {
      window.toastr[type](msg);
      return;
    }
  } catch (_) { /* ignore */ }
  console.log('[TavernVoice]', type, msg);
}

export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const WHISPER_MODELS = [
  { value: 'Xenova/whisper-tiny', label: 'whisper-tiny · 最快' },
  { value: 'Xenova/whisper-base', label: 'whisper-base · 推荐' },
  { value: 'Xenova/whisper-small', label: 'whisper-small · 最准但慢' },
];


export const TAVERN_API_BASE = 'https://deepseektavern.com/v1';
export const TAVERN_ASR_MODEL = 'tavern-asr';
export const BREEZE_TTS_MODEL = 'tavern-tts-breeze';
export const BREEZE_TTS_VOICE_DEFAULT = 'voc_BfHgYrij_zV1E98djBzbzgpx';

export const LANG_OPTIONS = [
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
  { value: 'auto', label: '自动检测' },
];

export function normalizeLang(lang) {
  return (lang === 'zh' || lang === 'en') ? lang : null;
}

export function browserSpeechSupported() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/* ─────────────── MediaRecorder 兼容 ─────────────── */

export function pickMimeType() {
  if (typeof window.MediaRecorder === 'undefined') return '';
  const types = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/wav',
  ];
  for (const t of types) {
    try {
      if (window.MediaRecorder.isTypeSupported(t)) return t;
    } catch (_) { /* ignore */ }
  }
  return '';
}

export function createMediaRecorder(stream) {
  if (typeof window.MediaRecorder === 'undefined') {
    throw new Error('当前环境不支持 MediaRecorder 录音，请改用浏览器语音识别或更换浏览器');
  }
  const mime = pickMimeType();
  if (mime) {
    try {
      return new window.MediaRecorder(stream, { mimeType: mime });
    } catch (_) { /* 回退到默认 mimeType */ }
  }
  try {
    return new window.MediaRecorder(stream);
  } catch (e) {
    throw new Error('无法创建录音器：' + (e && e.message ? e.message : e));
  }
}

export function mediaErrorMessage(err) {
  const name = err && err.name;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return '当前页面无法访问麦克风（需要 https 或 localhost 环境）';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return '麦克风权限被拒绝或不可用，请在系统 / 浏览器设置中允许麦克风访问后重试';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return '未找到可用的麦克风设备';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '麦克风正被其他程序占用或无法读取，请关闭占用麦克风的应用后重试';
  }
  if (name === 'OverconstrainedError') {
    return '麦克风不支持当前录音参数';
  }
  if (name === 'AbortError') {
    return '录音启动被中断，请重试';
  }
  return (err && err.message) ? err.message : String(err || '未知错误');
}

/* ─────────────── 音频转码：任意音频 → 16k 单声道 PCM16 WAV ─────────────── */

export async function blobToWav(blob) {
  if (!blob || !blob.size) throw new Error('没有录到有效音频');
  const arrayBuf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('当前环境不支持 WebAudio 音频解码');
  const ac = new AC();
  let decoded;
  try {
    decoded = await new Promise((resolve, reject) => {
      let settled = false;
      const ok = buf => { if (!settled) { settled = true; resolve(buf); } };
      const fail = err => { if (!settled) { settled = true; reject(err || new Error('音频解码失败')); } };
      try {
        const maybe = ac.decodeAudioData(arrayBuf.slice(0), ok, fail);
        if (maybe && typeof maybe.then === 'function') maybe.then(ok, fail);
      } catch (e) {
        fail(e);
      }
    });
  } catch (e) {
    throw new Error('音频解码失败（' + (e && e.message ? e.message : '格式不受支持') + '），请重试录音');
  } finally {
    try { await ac.close(); } catch (_) { /* ignore */ }
  }
  if (!decoded || !decoded.length) throw new Error('录音内容为空');

  const srcRate = decoded.sampleRate;
  const targetRate = 16000;
  const ch0 = decoded.getChannelData(0);
  const ch1 = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : null;
  const ratio = srcRate / targetRate;
  const outLen = Math.max(1, Math.round(decoded.length / ratio));
  const out = new Float32Array(outLen);
  const lastIdx = decoded.length - 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(lastIdx, i0 + 1);
    const frac = pos - i0;
    const s0 = ch1 ? (ch0[i0] + ch1[i0]) * 0.5 : ch0[i0];
    const s1 = ch1 ? (ch0[i1] + ch1[i1]) * 0.5 : ch0[i1];
    out[i] = s0 + (s1 - s0) * frac;
  }

  const buf = new ArrayBuffer(44 + out.length * 2);
  const dv = new DataView(buf);
  const w = (off, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(off + i, str.charCodeAt(i)); };
  w(0, 'RIFF');
  dv.setUint32(4, 36 + out.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, targetRate, true);
  dv.setUint32(28, targetRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  w(36, 'data');
  dv.setUint32(40, out.length * 2, true);
  let off = 44;
  for (let i = 0; i < out.length; i++, off += 2) {
    const s = Math.max(-1, Math.min(1, out[i]));
    dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const wavBlob = new Blob([buf], { type: 'audio/wav' });
  const b64 = await blobToBase64(wavBlob);
  return { blob: wavBlob, dataUri: 'data:audio/wav;base64,' + b64, durationMs: Math.round((out.length / targetRate) * 1000) };
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : s);
    };
    fr.onerror = () => reject(fr.error || new Error('读取音频失败'));
    fr.readAsDataURL(blob);
  });
}

/* ─────────────── ASR ─────────────── */

function getHeaders(ctx) {
  try {
    if (ctx && typeof ctx.getRequestHeaders === 'function') return ctx.getRequestHeaders() || {};
  } catch (_) { /* ignore */ }
  return {};
}

/* 把录音 Blob 发送到 ASR 服务（server = 酒馆本地 Whisper，openai = OpenAI 兼容接口） */
export async function transcribeBlob(blob, settings, ctx) {
  const provider = settings.asrProvider || 'tavern';
  if (provider === 'browser') throw new Error('浏览器语音识别不需要上传音频');

  const wav = await blobToWav(blob);

  // 默认：酒馆专属大模型网站 tavern-asr（经酒馆本地服务端代理注入密钥；不可用时用设置里的 Key 直连）
  if (provider === 'tavern') {
    const lang = normalizeLang(settings.lang);
    const model = String(settings.tavernAsrModel || TAVERN_ASR_MODEL).trim() || TAVERN_ASR_MODEL;
    let proxyErr = '';
    try {
      const headers = Object.assign({ 'Content-Type': 'application/json' }, getHeaders(ctx));
      const res = await fetch('/api/speech/tavern-transcribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({ audio: wav.dataUri, model, lang: lang || 'auto' }),
      });
      if (res.ok) {
        let data;
        try { data = await res.json(); } catch (_) { throw new Error('酒馆 ASR 代理返回了无法解析的内容'); }
        if (data && data.error) throw new Error(String(data.error));
        return String((data && data.text) || '').trim();
      }
      let msg = '';
      try {
        const j = await res.json();
        msg = j && (j.error || j.message) ? String(j.error || j.message) : '';
      } catch (_) {
        try { msg = (await res.text()).trim().slice(0, 240); } catch (__) { /* ignore */ }
      }
      proxyErr = msg || ('HTTP ' + res.status);
    } catch (e) {
      proxyErr = (e && e.message) ? e.message : String(e);
    }
    const key = String(settings.tavernApiKey || '').trim();
    if (!key) {
      throw new Error('酒馆专属大模型 ASR（' + model + '）调用失败：' + proxyErr + '。请确认已在启动器登录像素酒馆账号；或在设置中填写酒馆专属大模型 API Key');
    }
    const fd = new FormData();
    fd.append('file', wav.blob, 'voice.wav');
    fd.append('model', model);
    if (lang) fd.append('language', lang);
    fd.append('response_format', 'json');
    let r2;
    try {
      r2 = await fetch(TAVERN_API_BASE + '/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key },
        body: fd,
      });
    } catch (e) {
      throw new Error('无法连接酒馆专属大模型网站：' + (e && e.message ? e.message : e));
    }
    const txt = await r2.text();
    if (!r2.ok) throw new Error('酒馆专属大模型 ASR 失败（HTTP ' + r2.status + '）：' + txt.slice(0, 240));
    let data;
    try { data = JSON.parse(txt); } catch (_) { throw new Error('酒馆专属大模型 ASR 返回了无法解析的内容'); }
    if (data && data.error) throw new Error('酒馆专属大模型 ASR 失败：' + (data.error.message || JSON.stringify(data.error)));
    return String((data && data.text) || '').trim();
  }

  if (provider === 'openai') {
    const base = String(settings.openaiBase || '').trim().replace(/\/+$/, '');
    if (!base) throw new Error('请先在语音设置中填写 OpenAI 兼容 ASR 接口地址');
    const fd = new FormData();
    fd.append('file', wav.blob, 'voice.wav');
    fd.append('model', settings.openaiModel || 'whisper-1');
    const lang = normalizeLang(settings.lang);
    if (lang) fd.append('language', lang);
    fd.append('response_format', 'json');
    const headers = {};
    if (settings.openaiKey) headers['Authorization'] = 'Bearer ' + String(settings.openaiKey).trim();
    let res;
    try {
      res = await fetch(base + '/audio/transcriptions', { method: 'POST', headers, body: fd });
    } catch (e) {
      throw new Error('无法连接 ASR 接口：' + (e && e.message ? e.message : e));
    }
    if (!res.ok) {
      let text = '';
      try { text = (await res.text()).slice(0, 300); } catch (_) { /* ignore */ }
      throw new Error('ASR 接口返回 HTTP ' + res.status + (text ? '：' + text : ''));
    }
    let data;
    try { data = await res.json(); } catch (_) { throw new Error('ASR 接口返回了无法解析的内容'); }
    return String(data.text || '').trim();
  }

  // 默认：SillyTavern 服务端本地 Whisper /api/speech/recognize
  const headers = Object.assign({ 'Content-Type': 'application/json' }, getHeaders(ctx));
  const lang = normalizeLang(settings.lang);
  const body = {
    model: settings.whisperModel || 'Xenova/whisper-base',
    audio: wav.dataUri,
  };
  if (lang) body.lang = lang;
  let res;
  try {
    res = await fetch('/api/speech/recognize', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error('无法连接酒馆服务，请确认 SillyTavern 正在运行');
  }
  if (!res.ok) {
    let text = '';
    try { text = (await res.text()).trim().slice(0, 300); } catch (_) { /* ignore */ }
    if (res.status === 403) {
      throw new Error('酒馆接口拒绝请求（HTTP 403），请刷新页面后重试');
    }
    if (res.status === 404) {
      throw new Error('酒馆服务端未找到 /api/speech/recognize 接口，请确认 SillyTavern 版本 >= 1.12');
    }
    const hint = res.status >= 500
      ? '。可能是 Whisper 模型下载失败（请检查网络/镜像）、服务端推理出错或音频无法解析；可在设置中换用 whisper-tiny 后重试'
      : '';
    throw new Error('酒馆本地 Whisper 识别失败（HTTP ' + res.status + '）' + (text ? '：' + text : '') + hint);
  }
  let data;
  try { data = await res.json(); } catch (_) { throw new Error('酒馆 Whisper 接口返回了无法解析的内容'); }
  if (data && data.error) throw new Error('酒馆 Whisper 识别失败：' + (data.error.message || JSON.stringify(data.error)));
  return String((data && data.text) || '').trim();
}

/* ─────────────── 浏览器 Web Speech API ─────────────── */

/**
 * 启动浏览器语音识别（Chrome / Edge / Safari）。
 * @param {{lang?: string, onUpdate?: (text: string, interim: boolean) => void, onEnd?: (text: string, error: string) => void}} opts
 */
export function startWebSpeech(opts) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) throw new Error('当前浏览器不支持 Web Speech 语音识别，请改用酒馆本地 Whisper');
  const rec = new SR();
  rec.lang = opts && opts.lang === 'en' ? 'en-US' : 'zh-CN';
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  let lastError = '';
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (opts && opts.onEnd) opts.onEnd(finalText.trim(), lastError);
  };
  rec.onresult = e => {
    let interim = '';
    try {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
    } catch (_) { /* ignore */ }
    if (opts && opts.onUpdate) opts.onUpdate((finalText + interim).trim(), !!interim);
  };
  rec.onerror = e => {
    const code = e && e.error ? e.error : 'unknown';
    if (code !== 'aborted' && code !== 'no-speech') lastError = code;
    else if (code === 'no-speech') lastError = 'no-speech';
  };
  rec.onend = () => finish();
  rec.start();
  return {
    stop() { try { rec.stop(); } catch (_) { /* ignore */ } },
    abort() {
      finished = true;
      try { rec.abort(); } catch (_) { /* ignore */ }
    },
    get active() { return !finished; },
  };
}

export function webSpeechErrorText(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return '浏览器语音识别权限被拒绝，请在浏览器设置中允许麦克风';
    case 'no-speech':
      return '没有听到语音，请再试一次';
    case 'audio-capture':
      return '未找到可用的麦克风';
    case 'network':
      return '浏览器语音识别需要联网，当前网络不可用';
    case 'language-not-supported':
      return '浏览器不支持当前识别语言';
    default:
      return '浏览器语音识别失败：' + (code || '未知错误');
  }
}

/* ─────────────── 文本清理 ─────────────── */

/* 把角色回复清理成适合朗读 / 面板展示的纯文本 */
export function cleanForSpeech(raw) {
  let s = String(raw == null ? '' : raw);
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, ' ')
    .replace(/<details[\s\S]*?<\/details>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/[*_~#>|]+/g, '')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s;
}

/* 过滤明显无意义的占位回复 */
export function isPlaceholderReply(raw) {
  const t = String(raw == null ? '' : raw).trim();
  if (!t) return true;
  if (/^[.。…\s-]+$/.test(t)) return true;
  return false;
}

/* 计算输入框 AudioBuffer 的 RMS（0~1） */
export function computeRms(analyser, buf) {
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / buf.length);
}
