/* 语音输入 · ASR Voice Input（独立 SillyTavern 扩展）
 * 功能：输入框右侧 🎙 按钮，点击开始 / 停止录音，识别后填入酒馆输入框（可选自动发送）。
 * ASR：默认酒馆专属大模型网站 tavern-asr；可选酒馆本地 Whisper / OpenAI 兼容接口 / 浏览器 Web Speech API。
 * 设置保存在 extensionSettings['tavern-voice-input']。
 */
import {
  getCtx, toast, escapeHtml, WHISPER_MODELS, LANG_OPTIONS,
  transcribeBlob, createMediaRecorder, mediaErrorMessage,
  startWebSpeech, browserSpeechSupported, webSpeechErrorText, computeRms,
} from './lib.js';

const EXT = 'tavern-voice-input';
const LOG = '[VoiceInput]';
const DEFAULTS = {
  asrProvider: 'tavern',          // tavern | server | openai | browser
  tavernAsrModel: 'tavern-asr',
  tavernApiKey: '',
  whisperModel: 'Xenova/whisper-base',
  lang: 'zh',
  openaiBase: '',
  openaiKey: '',
  openaiModel: 'whisper-1',
  micDeviceId: '',
  simpleAudio: false,
  autoSendInput: false,
  maxRecordSec: 60,
  shortcutEnabled: true,
  shortcut: 'Ctrl+Shift+M',
};

let ctx = null;
let settings = null;
let inited = false;
const ui = {};
const st = {
  recording: false,
  starting: false,
  transcribing: false,
  cancelStart: false,
  cancelNext: false,
  mode: '',            // media | webspeech
  stream: null,
  rec: null,
  audioCtx: null,
  analyser: null,
  chunks: [],
  meterBuf: null,
  meterRaf: 0,
  maxRms: 0,
  timer: 0,
  maxTimer: 0,
  startTime: 0,
  webspeech: null,
  barTimer: 0,
  panelOpen: false,
  stopHandled: false,
};

function getSettingsStore() {
  const c = getCtx() || ctx;
  if (!c) return null;
  if (!c.extensionSettings || typeof c.extensionSettings !== 'object') c.extensionSettings = {};
  const es = c.extensionSettings;
  if (!es[EXT] || typeof es[EXT] !== 'object' || Array.isArray(es[EXT])) es[EXT] = {};
  for (const k of Object.keys(DEFAULTS)) {
    if (es[EXT][k] === undefined || es[EXT][k] === null) es[EXT][k] = DEFAULTS[k];
  }
  return es[EXT];
}

function loadSettings() {
  settings = getSettingsStore() || Object.assign({}, DEFAULTS);
  // 类型修正
  settings.autoSendInput = !!settings.autoSendInput;
  settings.micDeviceId = String(settings.micDeviceId || '');
  settings.simpleAudio = !!settings.simpleAudio;
  settings.shortcutEnabled = !!settings.shortcutEnabled;
  if (!['tavern', 'server', 'openai', 'browser'].includes(settings.asrProvider)) settings.asrProvider = 'tavern';
  if (!settings.tavernAsrModel) settings.tavernAsrModel = 'tavern-asr';
  if (settings.defaultsVersion !== 4) {
    // 迁移旧默认值：酒馆专属大模型 tavern-asr 设为默认
    settings.asrProvider = 'tavern';
    settings.defaultsVersion = 4;
    saveSettings();
  }
  if (!['zh', 'en', 'auto'].includes(settings.lang)) settings.lang = 'zh';
  if (!WHISPER_MODELS.some(m => m.value === settings.whisperModel)) settings.whisperModel = DEFAULTS.whisperModel;
  settings.maxRecordSec = Math.max(5, Math.min(180, parseInt(settings.maxRecordSec, 10) || DEFAULTS.maxRecordSec));
}

function saveSettings() {
  try {
    const c = getCtx() || ctx;
    if (c && typeof c.saveSettingsDebounced === 'function') c.saveSettingsDebounced();
  } catch (e) { console.warn(LOG, 'saveSettings failed', e); }
}

/* ─────────────── UI 构建 ─────────────── */

function buildUI() {
  if (document.getElementById('tvi-mic-btn')) return;

  // 输入框右侧按钮（复用 ST 对 #rightSendForm>div 的样式，自动适配主题）
  const rightForm = document.getElementById('rightSendForm') || document.getElementById('send_form');
  if (rightForm) {
    const sendBut = document.getElementById('send_but');
    const mic = document.createElement('div');
    mic.id = 'tvi-mic-btn';
    mic.className = 'fa-solid fa-microphone interactable';
    mic.title = '语音输入（点击开始 / 停止录音）';
    mic.setAttribute('role', 'button');
    mic.setAttribute('tabindex', '0');
    mic.setAttribute('aria-label', '语音输入');
    const gear = document.createElement('div');
    gear.id = 'tvi-settings-btn';
    gear.className = 'fa-solid fa-gear interactable';
    gear.title = '语音输入设置';
    gear.setAttribute('role', 'button');
    gear.setAttribute('tabindex', '0');
    gear.setAttribute('aria-label', '语音输入设置');
    if (sendBut && sendBut.parentElement === rightForm) {
      rightForm.insertBefore(mic, sendBut);
      rightForm.insertBefore(gear, sendBut);
    } else {
      rightForm.appendChild(mic);
      rightForm.appendChild(gear);
    }
    mic.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggleInputMic(); });
    mic.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleInputMic(); }
    });
    gear.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); togglePanel(); });
    gear.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePanel(); }
    });
    ui.mic = mic;
    ui.gear = gear;
  }

  // 输入框上方状态条（录音 / 识别中 / 结果 / 错误）
  const bar = document.createElement('div');
  bar.id = 'tvi-rec-bar';
  bar.className = 'tvi-hidden';
  bar.innerHTML = `
    <span class="tvi-bar-dot"></span>
    <span class="tvi-bar-text" id="tvi-bar-text"></span>
    <span class="tvi-meter" id="tvi-meter"><i id="tvi-meter-fill"></i></span>
    <span class="tvi-bar-time" id="tvi-bar-time">0:00</span>
    <button type="button" class="tvi-bar-cancel" id="tvi-bar-cancel" title="取消本次录音">取消</button>`;
  const formSheld = document.getElementById('form_sheld');
  const sendForm = document.getElementById('send_form');
  if (formSheld && sendForm) formSheld.insertBefore(bar, sendForm);
  else (sendForm || document.body).appendChild(bar);
  ui.bar = bar;
  ui.barText = bar.querySelector('#tvi-bar-text');
  ui.meter = bar.querySelector('#tvi-meter');
  ui.meterFill = bar.querySelector('#tvi-meter-fill');
  ui.barTime = bar.querySelector('#tvi-bar-time');
  ui.barCancel = bar.querySelector('#tvi-bar-cancel');
  ui.barCancel.addEventListener('click', e => { e.preventDefault(); cancelRecording(); });

  // 设置面板
  const panel = document.createElement('div');
  panel.id = 'tvi-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '语音输入设置');
  panel.innerHTML = `
    <div class="tvi-head">
      <div class="tvi-title">🎙 语音输入设置</div>
      <button type="button" class="tvi-close" id="tvi-close" title="关闭">×</button>
    </div>
    <div class="tvi-form">
      <label for="tvi-asr-provider">ASR 来源</label>
      <select id="tvi-asr-provider" class="text_pole">
        <option value="tavern">酒馆专属大模型 · tavern-asr（默认）</option>
        <option value="server">酒馆本地 Whisper（本机模型）</option>
        <option value="openai">自定义 OpenAI 兼容 ASR（自行配置接口与模型）</option>
        <option value="browser">浏览器语音识别（Web Speech）</option>
      </select>

      <label for="tvi-tavern-model" class="tvi-tavern-only">ASR 模型（可自定义）</label>
      <input id="tvi-tavern-model" class="text_pole tvi-tavern-only" type="text" placeholder="tavern-asr" autocomplete="off">
      <label for="tvi-tavern-key" class="tvi-tavern-only">API Key（备用）</label>
      <input id="tvi-tavern-key" class="text_pole tvi-tavern-only" type="password" placeholder="已登录启动器时自动使用酒馆密钥，可留空" autocomplete="off">

      <label for="tvi-whisper-model" class="tvi-server-only">Whisper 模型</label>
      <select id="tvi-whisper-model" class="text_pole tvi-server-only">
        ${WHISPER_MODELS.map(m => `<option value="${escapeHtml(m.value)}">${escapeHtml(m.label)}</option>`).join('')}
      </select>

      <label for="tvi-lang">识别语言</label>
      <select id="tvi-lang" class="text_pole">
        ${LANG_OPTIONS.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}
      </select>

      <label for="tvi-mic-device">麦克风设备</label>
      <div class="tvi-shortcut-row">
        <select id="tvi-mic-device" class="text_pole"><option value="">系统默认麦克风</option></select>
        <button type="button" class="menu_button" id="tvi-mic-refresh" title="刷新麦克风设备（授权后可见设备名称）">↻</button>
      </div>

      <label for="tvi-openai-base" class="tvi-openai-only">接口地址</label>
      <input id="tvi-openai-base" class="text_pole tvi-openai-only" type="text" placeholder="https://api.openai.com/v1" autocomplete="off">
      <label for="tvi-openai-key" class="tvi-openai-only">API Key</label>
      <input id="tvi-openai-key" class="text_pole tvi-openai-only" type="password" placeholder="sk-..." autocomplete="off">
      <label for="tvi-openai-model" class="tvi-openai-only">ASR 模型</label>
      <input id="tvi-openai-model" class="text_pole tvi-openai-only" type="text" placeholder="whisper-1" autocomplete="off">

      <label for="tvi-autosend">识别后</label>
      <select id="tvi-autosend" class="text_pole">
        <option value="false">填入输入框（可继续编辑）</option>
        <option value="true">自动发送消息</option>
      </select>

      <label for="tvi-max-sec">最长录音</label>
      <input id="tvi-max-sec" class="text_pole" type="number" min="5" max="180" step="5">

      <label for="tvi-shortcut-enabled">键盘快捷键</label>
      <div class="tvi-shortcut-row">
        <input id="tvi-shortcut-enabled" type="checkbox">
        <input id="tvi-shortcut" class="text_pole" type="text" placeholder="Ctrl+Shift+M" autocomplete="off">
      </div>

      <div class="tvi-full tvi-hint" id="tvi-provider-hint"></div>
    </div>`;
  document.body.appendChild(panel);
  ui.panel = panel;
  ui.asrProvider = panel.querySelector('#tvi-asr-provider');
  ui.whisperModel = panel.querySelector('#tvi-whisper-model');
  ui.lang = panel.querySelector('#tvi-lang');
  ui.micDevice = panel.querySelector('#tvi-mic-device');
  ui.micRefresh = panel.querySelector('#tvi-mic-refresh');
  ui.openaiBase = panel.querySelector('#tvi-openai-base');
  ui.openaiKey = panel.querySelector('#tvi-openai-key');
  ui.openaiModel = panel.querySelector('#tvi-openai-model');
  ui.tavernModel = panel.querySelector('#tvi-tavern-model');
  ui.tavernKey = panel.querySelector('#tvi-tavern-key');
  ui.autoSend = panel.querySelector('#tvi-autosend');
  ui.maxSec = panel.querySelector('#tvi-max-sec');
  ui.shortcutEnabled = panel.querySelector('#tvi-shortcut-enabled');
  ui.shortcut = panel.querySelector('#tvi-shortcut');
  ui.providerHint = panel.querySelector('#tvi-provider-hint');

  // 回填设置
  ui.asrProvider.value = settings.asrProvider;
  ui.whisperModel.value = settings.whisperModel;
  ui.lang.value = settings.lang;
  refreshMicDevices();
  ui.openaiBase.value = settings.openaiBase || '';
  ui.openaiKey.value = settings.openaiKey || '';
  ui.openaiModel.value = settings.openaiModel || 'whisper-1';
  ui.tavernModel.value = settings.tavernAsrModel || 'tavern-asr';
  ui.tavernKey.value = settings.tavernApiKey || '';
  ui.autoSend.value = String(!!settings.autoSendInput);
  ui.maxSec.value = settings.maxRecordSec;
  ui.shortcutEnabled.checked = !!settings.shortcutEnabled;
  ui.shortcut.value = settings.shortcut || DEFAULTS.shortcut;
  syncFormVisibility();
  refreshMicUi();

  // 设置变更事件
  ui.asrProvider.addEventListener('change', () => {
    settings.asrProvider = ui.asrProvider.value;
    syncFormVisibility(); saveSettings();
  });
  ui.whisperModel.addEventListener('change', () => { settings.whisperModel = ui.whisperModel.value; saveSettings(); });
  ui.lang.addEventListener('change', () => { settings.lang = ui.lang.value; saveSettings(); });
  ui.micDevice.addEventListener('change', () => { settings.micDeviceId = ui.micDevice.value || ''; saveSettings(); });
  ui.micRefresh.addEventListener('click', () => refreshMicDevices());
  ui.openaiBase.addEventListener('input', () => { settings.openaiBase = ui.openaiBase.value.trim(); saveSettings(); });
  ui.openaiKey.addEventListener('input', () => { settings.openaiKey = ui.openaiKey.value.trim(); saveSettings(); });
  ui.openaiModel.addEventListener('input', () => { settings.openaiModel = ui.openaiModel.value.trim() || 'whisper-1'; saveSettings(); });
  ui.tavernModel.addEventListener('input', () => { settings.tavernAsrModel = ui.tavernModel.value.trim() || 'tavern-asr'; saveSettings(); });
  ui.tavernKey.addEventListener('input', () => { settings.tavernApiKey = ui.tavernKey.value.trim(); saveSettings(); });
  ui.autoSend.addEventListener('change', () => { settings.autoSendInput = ui.autoSend.value === 'true'; saveSettings(); });
  ui.maxSec.addEventListener('change', () => {
    settings.maxRecordSec = Math.max(5, Math.min(180, parseInt(ui.maxSec.value, 10) || DEFAULTS.maxRecordSec));
    ui.maxSec.value = settings.maxRecordSec;
    saveSettings();
  });
  ui.shortcutEnabled.addEventListener('change', () => {
    settings.shortcutEnabled = !!ui.shortcutEnabled.checked;
    refreshMicUi(); saveSettings();
  });
  ui.shortcut.addEventListener('input', () => {
    settings.shortcut = ui.shortcut.value.trim() || DEFAULTS.shortcut;
    refreshMicUi(); saveSettings();
  });
  panel.querySelector('#tvi-close').addEventListener('click', () => togglePanel(false));

  document.addEventListener('keydown', onGlobalKeydown, true);
}

async function refreshMicDevices() {
  if (!ui.micDevice) return;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') return;
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const inputs = devs.filter(d => d.kind === 'audioinput');
    const cur = settings.micDeviceId || '';
    ui.micDevice.innerHTML = '<option value="">系统默认麦克风</option>' + inputs.map((d, i) =>
      `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || ('麦克风 ' + (i + 1)))}</option>`).join('');
    if (cur && inputs.some(d => d.deviceId === cur)) ui.micDevice.value = cur;
    else { ui.micDevice.value = ''; if (cur) settings.micDeviceId = ''; }
  } catch (_) { /* ignore */ }
}

function syncFormVisibility() {
  if (!ui.panel) return;
  const p = settings.asrProvider;
  ui.panel.querySelectorAll('.tvi-server-only').forEach(el => el.classList.toggle('tvi-hidden', p !== 'server'));
  ui.panel.querySelectorAll('.tvi-openai-only').forEach(el => el.classList.toggle('tvi-hidden', p !== 'openai'));
  ui.panel.querySelectorAll('.tvi-tavern-only').forEach(el => el.classList.toggle('tvi-hidden', p !== 'tavern'));
  if (p === 'tavern') {
    ui.providerHint.textContent = '默认使用酒馆专属大模型网站 ASR 模型 tavern-asr（经启动器内置酒馆服务端代理，自动使用已登录的像素酒馆密钥；首次识别需联网）。若代理不可用可在上方填写酒馆专属大模型 API Key 直连 deepseektavern.com。';
  } else if (p === 'server') {
    ui.providerHint.textContent = '使用酒馆服务端 /api/speech/recognize（transformers.js Whisper）。首次使用需下载模型，国内网络需要镜像；模型越大越准但越慢，推荐先试 whisper-base。';
  } else if (p === 'openai') {
    ui.providerHint.textContent = '自定义 OpenAI 兼容 ASR：POST {接口地址}/audio/transcriptions（表单字段 file / model / language），可填写任意 OpenAI 兼容或自建 ASR 服务地址、API Key 与模型名，例如 OpenAI whisper-1、Groq whisper-large-v3、SiliconFlow / SenseVoice、本地 faster-whisper / FunASR 等。无需像素酒馆账号或启动器即可使用。';
  } else {
    ui.providerHint.textContent = '使用浏览器内置 Web Speech 识别（Chrome / Edge / Safari，通常需要联网）。不支持的环境会提示改用本地 Whisper。';
  }
}

function togglePanel(force) {
  st.panelOpen = typeof force === 'boolean' ? force : !st.panelOpen;
  if (!ui.panel) return;
  ui.panel.classList.toggle('tvi-open', st.panelOpen);
  if (ui.gear) ui.gear.classList.toggle('tvi-gear-active', st.panelOpen);
}

/* ─────────────── 快捷键 ─────────────── */

function parseShortcut(str) {
  const parts = String(str || '').split('+').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const key = parts[parts.length - 1].toLowerCase();
  const mods = new Set(parts.slice(0, -1).map(s => s.toLowerCase()));
  return {
    key,
    ctrl: mods.has('ctrl') || mods.has('control'),
    shift: mods.has('shift'),
    alt: mods.has('alt') || mods.has('option'),
    meta: mods.has('meta') || mods.has('cmd') || mods.has('command'),
  };
}

function onGlobalKeydown(e) {
  if (e.key === 'Escape' && st.panelOpen) { togglePanel(false); return; }
  if (!settings || !settings.shortcutEnabled) return;
  const sc = parseShortcut(settings.shortcut || DEFAULTS.shortcut);
  if (!sc) return;
  if (!!e.ctrlKey !== sc.ctrl || !!e.shiftKey !== sc.shift || !!e.altKey !== sc.alt || !!e.metaKey !== sc.meta) return;
  const k = String(e.key || '').toLowerCase();
  const code = String(e.code || '').toLowerCase();
  let hit = k === sc.key;
  if (!hit && sc.key.length === 1) hit = code === 'key' + sc.key;
  if (!hit && sc.key === 'space') hit = code === 'space';
  if (!hit) return;
  e.preventDefault();
  e.stopPropagation();
  toggleInputMic();
}

/* ─────────────── 状态条 & 按钮 UI ─────────────── */

function showBar(kind, text, opts = {}) {
  if (!ui.bar) return;
  clearTimeout(st.barTimer);
  ui.bar.classList.remove('tvi-hidden');
  ui.bar.dataset.kind = kind;
  if (ui.barText) ui.barText.textContent = text || '';
  const isRec = kind === 'rec';
  if (ui.meter) ui.meter.classList.toggle('tvi-hidden', !isRec);
  if (ui.barTime) ui.barTime.classList.toggle('tvi-hidden', !isRec);
  if (ui.barCancel) ui.barCancel.classList.toggle('tvi-hidden', !(isRec && opts.cancelable !== false));
  if (!isRec) updateMeter(0);
}

function hideBar() {
  clearTimeout(st.barTimer);
  st.barTimer = 0;
  if (ui.bar) ui.bar.classList.add('tvi-hidden');
}

function autoHideBar(ms) {
  clearTimeout(st.barTimer);
  st.barTimer = setTimeout(() => { st.barTimer = 0; hideBar(); }, ms);
}

function setBarText(text) {
  if (ui.barText) ui.barText.textContent = text || '';
}

function updateMeter(v) {
  if (ui.meterFill) ui.meterFill.style.width = Math.max(0, Math.min(100, Math.round(v * 100))) + '%';
}

function refreshMicUi() {
  if (!ui.mic) return;
  const active = st.recording || st.starting;
  if (st.transcribing) {
    ui.mic.classList.remove('fa-microphone', 'fa-stop', 'tvi-rec');
    ui.mic.classList.add('tvi-busy');
    ui.mic.title = '正在识别语音…';
  } else if (active) {
    ui.mic.classList.remove('fa-microphone', 'fa-gear', 'tvi-busy');
    ui.mic.classList.add('fa-stop', 'tvi-rec');
    ui.mic.title = '正在录音，点击停止';
  } else {
    ui.mic.classList.remove('fa-stop', 'fa-gear', 'tvi-rec', 'tvi-busy');
    ui.mic.classList.add('fa-microphone');
    const sc = settings && settings.shortcutEnabled ? (settings.shortcut || DEFAULTS.shortcut) : '';
    ui.mic.title = '语音输入（点击开始 / 停止录音）' + (sc ? ' · 快捷键 ' + sc : '');
  }
}

function updateTimer() {
  if (!st.startTime) return;
  const sec = Math.max(0, Math.floor((performance.now() - st.startTime) / 1000));
  if (ui.barTime) ui.barTime.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

/* ─────────────── 录音：MediaRecorder + AudioContext 音量 ─────────────── */

async function toggleInputMic() {
  if (st.transcribing) { toast('info', '正在识别语音，请稍候…'); return; }
  if (st.starting) {
    st.cancelStart = true;
    showBar('info', '已取消录音（正在释放麦克风）');
    autoHideBar(1200);
    return;
  }
  if (st.recording) {
    if (st.mode === 'webspeech') stopWebSpeech();
    else stopMediaRecording(false);
    return;
  }
  if (settings.asrProvider === 'browser') {
    startBrowserInput();
  } else {
    await startMediaRecording();
  }
}

async function startMediaRecording() {
  if (st.recording || st.starting) return;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    const msg = '当前页面无法访问麦克风（需要 https 或 localhost 环境）';
    showBar('err', msg); toast('error', msg); autoHideBar(5000);
    return;
  }
  st.starting = true;
  st.cancelStart = false;
  st.chunks = [];
  st.maxRms = 0;
  refreshMicUi();
  showBar('rec', '正在请求麦克风权限…', { cancelable: true });

  let stream;
  try {
    const audioConstraints = settings.simpleAudio ? {} : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (settings.micDeviceId) audioConstraints.deviceId = { exact: settings.micDeviceId };
    const audioReq = Object.keys(audioConstraints).length ? audioConstraints : true;
    // 在用户手势内尽早创建并恢复 AudioContext，避免 await 后 Edge / Safari 将其置为 suspended 导致电平为 0
    let earlyCtx = null;
    try {
      const AC0 = window.AudioContext || window.webkitAudioContext;
      if (AC0) {
        earlyCtx = new AC0();
        if (earlyCtx.state === 'suspended' && earlyCtx.resume) earlyCtx.resume().catch(() => {});
      }
    } catch (_) { earlyCtx = null; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioReq });
    } catch (err) {
      if (settings.micDeviceId) {
        settings.micDeviceId = '';
        if (ui.micDevice) ui.micDevice.value = '';
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioReq === true ? true : Object.assign({}, audioConstraints, { deviceId: undefined }) });
      } else { throw err; }
    }
    refreshMicDevices();
    if (earlyCtx) st.audioCtx = earlyCtx;
  } catch (e) {
    st.starting = false;
    refreshMicUi();
    const msg = mediaErrorMessage(e);
    showBar('err', '无法开始录音：' + msg);
    toast('error', msg);
    autoHideBar(6000);
    return;
  }

  if (st.cancelStart) {
    st.cancelStart = false;
    st.starting = false;
    try { stream.getTracks().forEach(t => t.stop()); } catch (_) { /* ignore */ }
    try { if (earlyCtx) earlyCtx.close(); } catch (_) { /* ignore */ }
    refreshMicUi();
    hideBar();
    return;
  }

  st.stream = stream;
  st.mode = 'media';

  // 音量分析（可选，失败不影响录音）
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      if (!st.audioCtx) st.audioCtx = new AC();
      if (st.audioCtx.state === 'suspended' && st.audioCtx.resume) st.audioCtx.resume().catch(() => {});
      st.analyser = st.audioCtx.createAnalyser();
      st.analyser.fftSize = 1024;
      const src = st.audioCtx.createMediaStreamSource(stream);
      src.connect(st.analyser);
      st.meterBuf = new Uint8Array(st.analyser.fftSize);
    }
  } catch (e) {
    console.warn(LOG, 'analyser setup failed', e);
    st.analyser = null;
  }

  try {
    st.rec = createMediaRecorder(stream);
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    releaseMediaResources({ stopRecorder: true });
    showBar('err', msg); toast('error', msg); autoHideBar(6000);
    return;
  }

  st.stopHandled = false;
  st.rec.ondataavailable = e => { if (e.data && e.data.size) st.chunks.push(e.data); };
  st.rec.onstop = onRecorderStop;
  st.rec.onerror = e => {
    console.error(LOG, 'MediaRecorder error', e);
    st.cancelNext = true;
    releaseMediaResources({ stopRecorder: true });
    const msg = '录音失败：' + ((e && e.error && e.error.message) || '未知错误');
    showBar('err', msg); toast('error', msg); autoHideBar(6000);
  };

  try {
    st.rec.start(250);
  } catch (e) {
    const msg = '无法开始录音：' + (e && e.message ? e.message : e);
    releaseMediaResources({ stopRecorder: true });
    showBar('err', msg); toast('error', msg); autoHideBar(6000);
    return;
  }

  st.starting = false;
  st.recording = true;
  st.startTime = performance.now();
  refreshMicUi();
  showBar('rec', '正在录音…', { cancelable: true });
  if (ui.barTime) ui.barTime.textContent = '0:00';
  st.timer = setInterval(updateTimer, 200);
  startMeterLoop();
  const maxMs = Math.max(5, Math.min(180, Number(settings.maxRecordSec) || DEFAULTS.maxRecordSec)) * 1000;
  st.maxTimer = setTimeout(() => { if (st.recording) stopMediaRecording(false); }, maxMs);
}

function stopMediaRecording(cancel) {
  if (!st.recording) return;
  st.recording = false;
  st.cancelNext = !!cancel;
  const rec = st.rec;
  if (!rec) { onRecorderStop(); return; }
  if (rec.state !== 'inactive') {
    try { rec.stop(); } catch (_) { onRecorderStop(); }
  } else {
    onRecorderStop();
  }
  refreshMicUi();
}

async function onRecorderStop() {
  if (st.stopHandled) return;
  st.stopHandled = true;
  const chunks = st.chunks.slice();
  const cancelled = st.cancelNext;
  st.cancelNext = false;
  st.chunks = [];
  releaseMediaResources();

  if (cancelled) {
    showBar('info', '已取消本次录音');
    autoHideBar(1400);
    return;
  }
  if (!chunks.length) {
    showBar('err', '没有录到声音，请重试');
    toast('warning', '没有录到声音，请重试');
    autoHideBar(3500);
    return;
  }
  const blob = new Blob(chunks, { type: chunks[0].type || 'audio/webm' });
  await recognizeBlob(blob);
}

function releaseMediaResources({ stopRecorder = false } = {}) {
  clearInterval(st.timer); st.timer = 0;
  clearTimeout(st.maxTimer); st.maxTimer = 0;
  if (st.meterRaf) { cancelAnimationFrame(st.meterRaf); st.meterRaf = 0; }
  const rec = st.rec;
  st.rec = null;
  if (rec) {
    try { rec.ondataavailable = null; rec.onstop = null; rec.onerror = null; } catch (_) { /* ignore */ }
    if (stopRecorder) {
      try { if (rec.state !== 'inactive') rec.stop(); } catch (_) { /* ignore */ }
    }
  }
  if (st.stream) {
    try { st.stream.getTracks().forEach(t => t.stop()); } catch (_) { /* ignore */ }
  }
  st.stream = null;
  if (st.audioCtx) {
    try { st.audioCtx.close(); } catch (_) { /* ignore */ }
  }
  st.audioCtx = null;
  st.analyser = null;
  st.meterBuf = null;
  st.recording = false;
  st.starting = false;
  st.startTime = 0;
  updateMeter(0);
  refreshMicUi();
}

function startMeterLoop() {
  if (st.meterRaf) cancelAnimationFrame(st.meterRaf);
  const tick = () => {
    if (!st.analyser || !st.meterBuf) return;
    try {
      const rms = computeRms(st.analyser, st.meterBuf);
      st.maxRms = Math.max(st.maxRms || 0, rms);
      updateMeter(Math.min(1, rms * 12));
    } catch (_) { /* ignore */ }
    st.meterRaf = requestAnimationFrame(tick);
  };
  st.meterRaf = requestAnimationFrame(tick);
}

function cancelRecording() {
  if (st.starting) {
    st.cancelStart = true;
    showBar('info', '已取消录音（正在释放麦克风）');
    autoHideBar(1200);
    return;
  }
  if (st.mode === 'webspeech') {
    abortWebSpeech();
    return;
  }
  if (st.recording) stopMediaRecording(true);
  else hideBar();
}

/* ─────────────── 浏览器 Web Speech 模式 ─────────────── */

function startBrowserInput() {
  if (!browserSpeechSupported()) {
    const msg = '当前浏览器不支持 Web Speech 语音识别，请在设置中改用「酒馆本地 Whisper」';
    showBar('err', msg); toast('error', msg); autoHideBar(5500);
    return;
  }
  st.mode = 'webspeech';
  st.recording = true;
  refreshMicUi();
  showBar('rec', '正在聆听（浏览器语音识别）…', { cancelable: true });
  try {
    let controller = null;
    controller = startWebSpeech({
      lang: settings.lang,
      onUpdate: (text, interim) => {
        if (text) setBarText((interim ? '…' : '') + text);
      },
      onEnd: (text, error) => {
        // 已被取消 / 被新的识别替代：忽略这次结果
        if (st.webspeech !== controller) return;
        st.webspeech = null;
        st.recording = false;
        refreshMicUi();
        if (error && error !== 'no-speech') {
          const msg = webSpeechErrorText(error);
          showBar('err', msg); toast('error', msg); autoHideBar(5000);
          return;
        }
        if (!text) {
          showBar('err', '未识别到文字，请重试');
          autoHideBar(3000);
          return;
        }
        applyTranscript(text);
      },
    });
    st.webspeech = controller;
  } catch (e) {
    st.recording = false;
    st.webspeech = null;
    refreshMicUi();
    const msg = e && e.message ? e.message : String(e);
    showBar('err', msg); toast('error', msg); autoHideBar(5000);
  }
}

function stopWebSpeech() {
  if (st.webspeech) st.webspeech.stop();
  refreshMicUi();
  if (ui.barText) setBarText('正在识别（浏览器语音识别）…');
}

function abortWebSpeech() {
  const ctrl = st.webspeech;
  st.webspeech = null;
  st.recording = false;
  refreshMicUi();
  if (ctrl) ctrl.abort();
  showBar('info', '已取消本次录音');
  autoHideBar(1400);
}

/* ─────────────── 识别与填入输入框 ─────────────── */

async function recognizeBlob(blob) {
  if (st.transcribing) return;
  st.transcribing = true;
  refreshMicUi();
  showBar('proc', '正在识别语音…');
  try {
    const text = String((await transcribeBlob(blob, settings, getCtx() || ctx)) || '').trim();
    st.transcribing = false;
    refreshMicUi();
    if (!text) {
      if ((st.maxRms || 0) < 0.0022) {
        const devName = (ui.micDevice && ui.micDevice.selectedOptions && ui.micDevice.selectedOptions[0]) ? ui.micDevice.selectedOptions[0].textContent : '系统默认麦克风';
        const trackLabel = (st.stream && st.stream.getAudioTracks && st.stream.getAudioTracks()[0] && st.stream.getAudioTracks()[0].label) || '';
        const wasSimple = !!settings.simpleAudio;
        if (!wasSimple) { settings.simpleAudio = true; saveSettings(); }
        const msg = '没有检测到麦克风声音（音量过低）。当前设备：' + devName + (trackLabel ? ' / ' + trackLabel : '') + '。请检查系统输入设备与音量，或切换麦克风设备' + (wasSimple ? '' : '；已自动切换兼容录音模式，请再试一次');
        showBar('err', msg); toast('warning', msg); autoHideBar(8000);
      } else {
        showBar('err', '未识别到文字，请靠近麦克风再试一次');
        toast('warning', '未识别到文字');
      }
      autoHideBar(4000);
      return;
    }
    applyTranscript(text);
  } catch (e) {
    st.transcribing = false;
    refreshMicUi();
    const msg = (e && e.message) ? e.message : String(e);
    console.warn(LOG, 'transcribe failed', msg);
    showBar('err', '识别失败：' + msg);
    toast('error', msg);
    autoHideBar(7000);
  }
}

function applyTranscript(text) {
  const preview = text.length > 42 ? text.slice(0, 42) + '…' : text;
  const ta = document.getElementById('send_textarea');
  if (!ta) {
    showBar('err', '未找到酒馆输入框');
    toast('error', '未找到酒馆输入框');
    autoHideBar(4000);
    return;
  }
  const cur = String(ta.value || '').trim();
  ta.value = cur ? cur + ' ' + text : text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  try { ta.focus(); } catch (_) { /* ignore */ }

  if (settings.autoSendInput) {
    const btn = document.getElementById('send_but') || document.getElementById('send_btn');
    if (btn) {
      btn.click();
      showBar('ok', '已识别并发送：' + preview);
      toast('success', '语音输入已发送');
    } else {
      showBar('err', '未找到发送按钮，文字已填入输入框');
    }
  } else {
    showBar('ok', '已填入输入框：' + preview);
    toast('success', '语音已转文字，可编辑后发送');
  }
  autoHideBar(2800);
}

/* ─────────────── 入口 ─────────────── */

export function init() {
  if (inited) return;
  const boot = () => {
    ctx = getCtx();
    if (!ctx) { setTimeout(boot, 300); return; }
    if (!document.getElementById('send_form') || !document.getElementById('rightSendForm')) {
      setTimeout(boot, 300);
      return;
    }
    try {
      loadSettings();
      buildUI();
      inited = true;
      console.log(LOG, '语音输入扩展已加载');
    } catch (e) {
      console.error(LOG, 'init failed', e);
      setTimeout(boot, 500);
    }
  };
  boot();
}
