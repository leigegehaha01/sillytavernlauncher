/* 语音通话 · Realtime Voice Call（微信通话式界面 + 按住说话 + Breeze 实时语音）
 * 交互：点击悬浮「语音通话」→ 接通 → 按住说话、松开自动发送 → 对方实时语音回答 → 再按住说话。
 * 默认模型：ASR = 酒馆专属大模型 tavern-asr；TTS = 酒馆专属大模型 tavern-tts-breeze（WebSocket 实时合成）。
 * 所有请求只走酒馆专属大模型网站（deepseektavern.com），密钥由酒馆服务端代理读取。
 */
import {
  getCtx, toast, escapeHtml, LANG_OPTIONS,
  transcribeBlob, createMediaRecorder, mediaErrorMessage,
  computeRms, cleanForSpeech, isPlaceholderReply,
  TAVERN_API_BASE, TAVERN_ASR_MODEL, BREEZE_TTS_MODEL, BREEZE_TTS_VOICE_DEFAULT,
} from './lib.js';

const EXT = 'tavern-realtime-voice-chat';
const LOG = '[RealtimeCall]';
const DEFAULTS = {
  asrProvider: 'tavern',
  tavernAsrModel: 'tavern-asr',
  tavernApiKey: '',
  openaiBase: '',
  openaiKey: '',
  openaiModel: 'whisper-1',
  whisperModel: 'Xenova/whisper-base',
  lang: 'zh',
  micDeviceId: '',
  simpleAudio: false,
  ttsMode: 'breeze',
  breezeModel: 'tavern-tts-breeze',
  breezeVoice: 'voc_BfHgYrij_zV1E98djBzbzgpx',
  breezeSpeed: 1.0,
  replyTimeoutMs: 120000,
  captionHeight: 96,
};

let ctx = null;
let settings = null;
let inited = false;
const ui = {};
const st = {
  overlayOpen: false,
  callActive: false,
  state: 'idle',           // idle | ready | recording | transcribing | waiting | speaking | error
  pttHeld: false,
  starting: false,
  recording: false,
  chunks: [],
  stream: null,
  rec: null,
  audioCtx: null,
  analyser: null,
  meterBuf: null,
  meterRaf: 0,
  maxTimer: 0,
  maxRms: 0,
  callStart: 0,
  timerInt: 0,
  awaitingReply: false,
  replyTimer: 0,
  checkTimer: 0,
  endTimer: 0,
  sentBaseline: -1,
  lastHandledKey: '',
  speakToken: 0,
  messages: [],
  currentVoiceAudio: null,
  currentVoiceUrl: '',
  stream: null,
};
let breezeRt = null; // 延迟初始化，见 createBreezeRt()

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function loadSettings() {
  const c = getCtx() || ctx;
  if (!c) return;
  if (!c.extensionSettings || typeof c.extensionSettings !== 'object') c.extensionSettings = {};
  const es = c.extensionSettings;
  if (!es[EXT] || typeof es[EXT] !== 'object' || Array.isArray(es[EXT])) es[EXT] = {};
  for (const k of Object.keys(DEFAULTS)) {
    if (es[EXT][k] === undefined || es[EXT][k] === null) es[EXT][k] = DEFAULTS[k];
  }
  if (!['tavern', 'openai', 'server'].includes(es[EXT].asrProvider)) es[EXT].asrProvider = 'tavern';
  es[EXT].ttsMode = 'breeze';
  es[EXT].tavernAsrModel = String(es[EXT].tavernAsrModel || 'tavern-asr').trim() || 'tavern-asr';
  es[EXT].openaiBase = String(es[EXT].openaiBase || '').trim();
  es[EXT].openaiKey = String(es[EXT].openaiKey || '').trim();
  es[EXT].openaiModel = String(es[EXT].openaiModel || 'whisper-1').trim() || 'whisper-1';
  es[EXT].whisperModel = String(es[EXT].whisperModel || 'Xenova/whisper-base').trim() || 'Xenova/whisper-base';
  es[EXT].breezeModel = String(es[EXT].breezeModel || 'tavern-tts-breeze').trim() || 'tavern-tts-breeze';
  es[EXT].breezeVoice = String(es[EXT].breezeVoice || 'voc_BfHgYrij_zV1E98djBzbzgpx');
  es[EXT].breezeSpeed = clamp(parseFloat(es[EXT].breezeSpeed) || 1, 0.5, 1.5);
  es[EXT].micDeviceId = String(es[EXT].micDeviceId || '');
  es[EXT].simpleAudio = !!es[EXT].simpleAudio;
  es[EXT].tavernApiKey = String(es[EXT].tavernApiKey || '');
  if (!['zh', 'en', 'auto'].includes(es[EXT].lang)) es[EXT].lang = 'zh';
  es[EXT].replyTimeoutMs = clamp(parseInt(es[EXT].replyTimeoutMs, 10) || DEFAULTS.replyTimeoutMs, 10000, 600000);
  es[EXT].captionHeight = clamp(parseInt(es[EXT].captionHeight, 10) || DEFAULTS.captionHeight, 54, 420);
  if (es[EXT].defaultsVersion !== 5) {
    es[EXT].asrProvider = 'tavern';
    es[EXT].ttsMode = 'breeze';
    es[EXT].defaultsVersion = 5;
    saveSettings();
  }
  settings = es[EXT];
}
function saveSettings() {
  try { const c = getCtx() || ctx; if (c && typeof c.saveSettingsDebounced === 'function') c.saveSettingsDebounced(); } catch (_) {}
}

/* ─────────────── 通话界面（微信通话风格） ─────────────── */

/* Each browser has its own layout. Save fractions of the available space,
 * not pixels or a position shared across the user's devices. */
function bindCallButton(fab, reset) {
  const key = EXT + ':fab-position';
  let position = null;
  let drag = null;
  let blockClick = false;
  try {
    const p = JSON.parse(localStorage.getItem(key));
    if (p && [p.x, p.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) position = p;
  } catch (_) {} // Storage may be disabled.

  function bounds() {
    const vv = window.visualViewport;
    const style = getComputedStyle(fab);
    const px = name => parseFloat(style.getPropertyValue('--trv-' + name)) || 0;
    const { width, height } = fab.getBoundingClientRect();
    const left = (vv?.offsetLeft || 0) + px('safe-left') + 8;
    const top = (vv?.offsetTop || 0) + px('safe-top') + 8;
    const right = (vv?.offsetLeft || 0) + (vv?.width || document.documentElement.clientWidth) - width;
    const bottom = (vv?.offsetTop || 0) + (vv?.height || document.documentElement.clientHeight) - height;
    return {
      left, top,
      w: Math.max(0, right - px('safe-right') - 8 - left),
      h: Math.max(0, bottom - px('safe-bottom') - 8 - top),
      defaultX: right - px('default-right'), defaultY: bottom - px('default-bottom'),
    };
  }
  function place(b, x, y) {
    fab.style.left = clamp(x, b.left, b.left + b.w) + 'px';
    fab.style.top = clamp(y, b.top, b.top + b.h) + 'px';
  }
  function layout() {
    const b = bounds();
    if (drag) drag.bounds = b;
    if (drag?.moved) place(b, drag.x, drag.y);
    else if (position) place(b, b.left + position.x * b.w, b.top + position.y * b.h);
    else place(b, b.defaultX, b.defaultY);
  }
  function save(b, x, y) {
    position = {
      x: b.w ? clamp((x - b.left) / b.w, 0, 1) : position?.x ?? 1,
      y: b.h ? clamp((y - b.top) / b.h, 0, 1) : position?.y ?? 1,
    };
    try { localStorage.setItem(key, JSON.stringify(position)); } catch (_) {}
    layout();
  }
  function restore() {
    position = null;
    try { localStorage.removeItem(key); } catch (_) {}
    layout();
  }

  function move(e) {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    drag.moved = blockClick = true;
    fab.classList.add('trv-moving');
    drag.x = drag.left + dx;
    drag.y = drag.top + dy;
    place(drag.bounds, drag.x, drag.y);
  }
  function finish(e) {
    if (!drag || (e.pointerId != null && drag.id !== e.pointerId)) return;
    if (e.type === 'pointerup') move(e);
    const d = drag;
    drag = null;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', finish, true);
    window.removeEventListener('pointercancel', finish, true);
    window.removeEventListener('blur', finish);
    fab.classList.remove('trv-moving');
    try { fab.releasePointerCapture(d.id); } catch (_) {}
    if (e.type === 'pointerup' && d.moved) save(d.bounds, d.x, d.y);
    else if (d.moved) layout(); // An interrupted gesture leaves the saved position intact.
  }
  fab.addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary || e.button !== 0) return;
    blockClick = false;
    const { left, top } = fab.getBoundingClientRect();
    drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, left, top, bounds: bounds() };
    try { fab.setPointerCapture(e.pointerId); } catch (_) {}
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', finish);
  });
  fab.addEventListener('lostpointercapture', finish);
  fab.addEventListener('click', e => {
    // A keyboard or assistive activation has no preceding pointerdown.
    if (blockClick && e.detail !== 0) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    openOverlay();
  });
  fab.addEventListener('keydown', e => {
    if (drag || e.altKey || e.ctrlKey || e.metaKey) return;
    const deltas = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (e.key !== 'Home' && !Object.hasOwn(deltas, e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Home') return restore();
    const [dx, dy] = deltas[e.key];
    const rect = fab.getBoundingClientRect();
    save(bounds(), rect.left + dx * 12, rect.top + dy * 12);
  });
  reset.addEventListener('click', restore);
  fab.style.right = fab.style.bottom = 'auto';
  window.addEventListener('resize', layout);
  window.visualViewport?.addEventListener('resize', layout);
  window.visualViewport?.addEventListener('scroll', layout);
  if (window.ResizeObserver) new ResizeObserver(layout).observe(fab);
  layout();
}

function buildUI() {
  if (document.getElementById('trv-call')) return;
  const fab = document.createElement('button');
  fab.id = 'trv-fab';
  fab.type = 'button';
  fab.title = '点击打开语音通话，拖动可移动位置。聚焦后用方向键移动，Home 键复位';
  fab.setAttribute('aria-label', '语音通话');
  fab.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight Home');
  fab.innerHTML = '<span class="trv-fab-ico">📞</span><span>语音通话</span>';
  document.body.appendChild(fab);

  const overlay = document.createElement('div');
  overlay.id = 'trv-call';
  overlay.innerHTML = `
    <div class="trv-call-bg"></div>
    <div class="trv-call-top">
      <span class="trv-call-top-title" id="trv-call-top-title">语音通话</span>
      <button type="button" class="trv-call-min" id="trv-call-min" title="收起">⌄</button>
    </div>

    <div class="trv-precall" id="trv-precall">
      <div class="trv-pc-avatar-wrap"><img id="trv-pc-avatar" alt="" /><div class="trv-pc-avatar-ph">🎭</div></div>
      <div class="trv-pc-name" id="trv-pc-name">未选择角色</div>
      <div class="trv-pc-sub">语音通话 · Tavern Breeze 实时语音</div>
      <div class="trv-pc-hint" id="trv-pc-hint">接通后按住说话，松开即可发送；对方会用 Tavern Breeze 实时语音回答</div>
      <div class="trv-pc-actions">
        <button type="button" class="trv-circle-btn red" id="trv-pc-cancel" title="取消">✕<span>取消</span></button>
        <button type="button" class="trv-circle-btn green" id="trv-pc-start" title="开始通话">📞<span>开始通话</span></button>
      </div>
    </div>

    <div class="trv-active" id="trv-active">
      <div class="trv-call-center">
        <div class="trv-call-avatar-wrap" id="trv-call-avatar-wrap">
          <div class="trv-avatar-ripple"></div><div class="trv-avatar-ripple r2"></div>
          <img id="trv-call-avatar" alt="" /><div class="trv-avatar-ph">🎭</div>
        </div>
        <div class="trv-call-name" id="trv-call-name">未选择角色</div>
        <div class="trv-call-status" id="trv-call-status">按住说话</div>
        <div class="trv-call-timer" id="trv-call-timer">00:00</div>
        <div class="trv-wave" id="trv-wave" aria-hidden="true">
          ${Array.from({ length: 24 }).map((_, i) => `<i style="animation-delay:${(i % 8) * 0.09}s"></i>`).join('')}
        </div>
        <div class="trv-caption-wrap" id="trv-caption-wrap">
          <div class="trv-call-caption" id="trv-call-caption">接通后按住下方按钮说话，文字记录会自动保存在酒馆聊天里</div>
          <button type="button" class="trv-caption-grip" id="trv-caption-grip" title="拖动调整字幕高度，点击展开 / 收起" aria-label="拖动调整字幕高度"><i></i><i></i><i></i></button>
        </div>
      </div>
      <div class="trv-call-bottom">
        <div class="trv-ptt-row">
          <button type="button" class="trv-call-side" id="trv-call-settings" title="语音设置"><span>⚙</span><small>设置</small></button>
          <button type="button" class="trv-ptt" id="trv-ptt" aria-label="按住说话">
            <span class="trv-ptt-ico">🎙</span>
            <span class="trv-ptt-label" id="trv-ptt-label">按住 说话</span>
            <span class="trv-ptt-sub" id="trv-ptt-sub">松开后发送</span>
            <span class="trv-ptt-meter"><i id="trv-ptt-meter-fill"></i></span>
          </button>
          <button type="button" class="trv-call-side danger" id="trv-call-hangup" title="挂断"><span>📞</span><small>挂断</small></button>
        </div>
        <div class="trv-call-tip">默认模型：tavern-asr + tavern-tts-breeze（酒馆专属大模型）</div>
      </div>
    </div>

    <div class="trv-sheet-mask" id="trv-sheet-mask"></div>
    <div class="trv-sheet" id="trv-sheet" role="dialog" aria-label="语音设置">
      <div class="trv-sheet-head"><b>⚙ 语音设置</b><button type="button" id="trv-sheet-close">×</button></div>
      <div class="trv-sheet-body">
        <label for="trv-mic-device">麦克风设备</label>
        <div class="trv-mic-row"><select id="trv-mic-device" class="text_pole"><option value="">系统默认麦克风</option></select><button type="button" class="menu_button" id="trv-mic-refresh" title="刷新麦克风设备">↻</button></div>
        <label for="trv-lang">识别语言</label>
        <select id="trv-lang" class="text_pole">${LANG_OPTIONS.map(o => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}</select>

        <label for="trv-asr-provider">ASR 来源（可自定义模型）</label>
        <select id="trv-asr-provider" class="text_pole">
          <option value="tavern">酒馆专属大模型 tavern-asr（启动器默认）</option>
          <option value="openai">自定义 OpenAI 兼容 ASR（自己填接口与模型）</option>
          <option value="server">酒馆本地 Whisper（transformers.js）</option>
        </select>

        <div class="trv-asr-group" data-asr="tavern">
          <label for="trv-tavern-asr-model">ASR 模型（酒馆专属大模型）</label>
          <input id="trv-tavern-asr-model" class="text_pole" type="text" placeholder="tavern-asr" autocomplete="off">
        </div>

        <div class="trv-asr-group" data-asr="openai">
          <label for="trv-openai-base">ASR 接口地址（Base URL）</label>
          <input id="trv-openai-base" class="text_pole" type="text" placeholder="https://api.openai.com/v1" autocomplete="off">
          <label for="trv-openai-key">ASR API Key</label>
          <input id="trv-openai-key" class="text_pole" type="password" placeholder="sk-..." autocomplete="off">
          <label for="trv-openai-model">ASR 模型</label>
          <input id="trv-openai-model" class="text_pole" type="text" placeholder="whisper-1" autocomplete="off">
          <div class="trv-sheet-sub">调用 {接口地址}/audio/transcriptions（OpenAI 兼容协议），支持任意自建或第三方 ASR 服务与模型名。</div>
        </div>

        <div class="trv-asr-group" data-asr="server">
          <label for="trv-whisper-model">Whisper 模型</label>
          <select id="trv-whisper-model" class="text_pole">
            <option value="Xenova/whisper-tiny">whisper-tiny · 最快</option>
            <option value="Xenova/whisper-base">whisper-base · 推荐</option>
            <option value="Xenova/whisper-small">whisper-small · 最准但慢</option>
          </select>
          <div class="trv-sheet-sub">调用酒馆服务端 /api/speech/recognize（本地 Whisper 模型，无需外部 ASR 服务）。</div>
        </div>

        <label for="trv-breeze-model">TTS 模型（Breeze）</label>
        <input id="trv-breeze-model" class="text_pole" type="text" placeholder="tavern-tts-breeze" list="trv-tts-models" autocomplete="off">
        <datalist id="trv-tts-models">
          <option value="tavern-tts-breeze"></option>
          <option value="breeze-tts-2-multilingual"></option>
          <option value="breeze-tts-2.6"></option>
          <option value="breeze-tts-2.5"></option>
          <option value="breeze-tts-2"></option>
        </datalist>
        <label for="trv-breeze-voice">Breeze 音色 ID</label>
        <input id="trv-breeze-voice" class="text_pole" type="text" placeholder="voc_BfHgYrij_zV1E98djBzbzgpx" autocomplete="off">
        <label for="trv-breeze-speed">Breeze 语速 <span id="trv-breeze-speed-val" class="trv-val"></span></label>
        <input id="trv-breeze-speed" type="range" min="0.6" max="1.5" step="0.05">
        <label for="trv-breeze-key">酒馆专属大模型 API Key（备用）</label>
        <input id="trv-breeze-key" class="text_pole" type="password" placeholder="已登录启动器时自动使用酒馆密钥，可留空" autocomplete="off">
        <button type="button" id="trv-fab-reset">恢复通话按钮到右下角</button>
        <div class="trv-sheet-info">ASR 可自由选择：酒馆专属大模型 <code>tavern-asr</code>、自定义 OpenAI 兼容接口（自填 Base URL / API Key / 模型名）、酒馆本地 Whisper。TTS 默认 <code>tavern-tts-breeze</code>，支持填写其他 Breeze 模型名。使用自定义 ASR 时无需像素酒馆账号或启动器。录音文字会自动填入酒馆聊天；如提示麦克风无声，请切换麦克风设备或再试一次（会自动启用兼容录音模式）。</div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  ui.overlay = overlay;
  ui.fab = fab;
  ui.precall = overlay.querySelector('#trv-precall');
  ui.active = overlay.querySelector('#trv-active');
  ui.pcName = overlay.querySelector('#trv-pc-name');
  ui.pcAvatar = overlay.querySelector('#trv-pc-avatar');
  ui.pcHint = overlay.querySelector('#trv-pc-hint');
  ui.callAvatar = overlay.querySelector('#trv-call-avatar');
  ui.callName = overlay.querySelector('#trv-call-name');
  ui.statusText = overlay.querySelector('#trv-call-status');
  ui.timer = overlay.querySelector('#trv-call-timer');
  ui.caption = overlay.querySelector('#trv-call-caption');
  ui.captionWrap = overlay.querySelector('#trv-caption-wrap');
  ui.grip = overlay.querySelector('#trv-caption-grip');
  ui.wave = overlay.querySelector('#trv-wave');
  ui.ptt = overlay.querySelector('#trv-ptt');
  ui.pttLabel = overlay.querySelector('#trv-ptt-label');
  ui.pttSub = overlay.querySelector('#trv-ptt-sub');
  ui.pttMeter = overlay.querySelector('#trv-ptt-meter-fill');
  ui.avatarWrap = overlay.querySelector('#trv-call-avatar-wrap');
  ui.micDevice = overlay.querySelector('#trv-mic-device');
  ui.micRefresh = overlay.querySelector('#trv-mic-refresh');
  ui.lang = overlay.querySelector('#trv-lang');
  ui.asrProvider = overlay.querySelector('#trv-asr-provider');
  ui.asrGroups = overlay.querySelectorAll('.trv-asr-group');
  ui.tavernAsrModel = overlay.querySelector('#trv-tavern-asr-model');
  ui.openaiBase = overlay.querySelector('#trv-openai-base');
  ui.openaiKey = overlay.querySelector('#trv-openai-key');
  ui.openaiModel = overlay.querySelector('#trv-openai-model');
  ui.whisperModel = overlay.querySelector('#trv-whisper-model');
  ui.breezeModel = overlay.querySelector('#trv-breeze-model');
  ui.breezeVoice = overlay.querySelector('#trv-breeze-voice');
  ui.breezeSpeed = overlay.querySelector('#trv-breeze-speed');
  ui.breezeSpeedVal = overlay.querySelector('#trv-breeze-speed-val');
  ui.breezeKey = overlay.querySelector('#trv-breeze-key');
  ui.sheet = overlay.querySelector('#trv-sheet');
  ui.sheetMask = overlay.querySelector('#trv-sheet-mask');

  ui.lang.value = settings.lang;
  ui.asrProvider.value = settings.asrProvider || 'tavern';
  ui.tavernAsrModel.value = settings.tavernAsrModel || 'tavern-asr';
  ui.openaiBase.value = settings.openaiBase || '';
  ui.openaiKey.value = settings.openaiKey || '';
  ui.openaiModel.value = settings.openaiModel || 'whisper-1';
  ui.whisperModel.value = settings.whisperModel || 'Xenova/whisper-base';
  ui.breezeModel.value = settings.breezeModel || 'tavern-tts-breeze';
  syncAsrFields();
  ui.breezeVoice.value = settings.breezeVoice;
  ui.breezeSpeed.value = settings.breezeSpeed;
  ui.breezeSpeedVal.textContent = Number(settings.breezeSpeed).toFixed(2) + 'x';
  ui.breezeKey.value = settings.tavernApiKey || '';
  refreshMicDevices();
  applyCaptionHeight(settings.captionHeight || DEFAULTS.captionHeight);

  // 事件
  bindCallButton(fab, overlay.querySelector('#trv-fab-reset'));
  overlay.querySelector('#trv-call-min').addEventListener('click', closeOverlay);
  overlay.querySelector('#trv-pc-cancel').addEventListener('click', closeOverlay);
  overlay.querySelector('#trv-pc-start').addEventListener('click', startCall);
  overlay.querySelector('#trv-call-hangup').addEventListener('click', () => stopCall('已挂断'));
  overlay.querySelector('#trv-call-settings').addEventListener('click', () => toggleSheet(true));
  overlay.querySelector('#trv-sheet-close').addEventListener('click', () => toggleSheet(false));
  ui.sheetMask.addEventListener('click', () => toggleSheet(false));
  ui.lang.addEventListener('change', () => { settings.lang = ui.lang.value; saveSettings(); });
  ui.asrProvider.addEventListener('change', () => { settings.asrProvider = ui.asrProvider.value; saveSettings(); syncAsrFields(); });
  ui.tavernAsrModel.addEventListener('input', () => { settings.tavernAsrModel = ui.tavernAsrModel.value.trim() || 'tavern-asr'; saveSettings(); });
  ui.openaiBase.addEventListener('input', () => { settings.openaiBase = ui.openaiBase.value.trim(); saveSettings(); });
  ui.openaiKey.addEventListener('input', () => { settings.openaiKey = ui.openaiKey.value.trim(); saveSettings(); });
  ui.openaiModel.addEventListener('input', () => { settings.openaiModel = ui.openaiModel.value.trim() || 'whisper-1'; saveSettings(); });
  ui.whisperModel.addEventListener('change', () => { settings.whisperModel = ui.whisperModel.value; saveSettings(); });
  ui.breezeModel.addEventListener('change', () => { settings.breezeModel = ui.breezeModel.value.trim() || DEFAULTS.breezeModel; saveSettings(); closeBreezeSocket(); });
  ui.breezeVoice.addEventListener('change', () => { settings.breezeVoice = ui.breezeVoice.value.trim() || DEFAULTS.breezeVoice; saveSettings(); closeBreezeSocket(); });
  ui.breezeSpeed.addEventListener('input', () => { settings.breezeSpeed = clamp(parseFloat(ui.breezeSpeed.value) || 1, 0.5, 1.5); ui.breezeSpeedVal.textContent = Number(settings.breezeSpeed).toFixed(2) + 'x'; saveSettings(); });
  ui.breezeKey.addEventListener('input', () => { settings.tavernApiKey = ui.breezeKey.value.trim(); saveSettings(); });
  ui.micDevice.addEventListener('change', () => { settings.micDeviceId = ui.micDevice.value || ''; saveSettings(); });
  ui.micRefresh.addEventListener('click', () => refreshMicDevices());

  // 按住说话（Pointer Events，支持鼠标 / 触摸）
  ui.ptt.addEventListener('pointerdown', onPttDown);
  ui.ptt.addEventListener('pointerup', onPttUp);
  ui.ptt.addEventListener('pointercancel', onPttUp);
  ui.ptt.addEventListener('lostpointercapture', onPttUp);
  ui.ptt.addEventListener('contextmenu', e => e.preventDefault());
  // 字幕文本框：拖动底部把手调整高度；轻点把手在默认 / 展开之间切换
  ui.grip.addEventListener('pointerdown', onGripDown);
  ui.grip.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('pointermove', onGripMove, { passive: false });
  window.addEventListener('pointerup', onGripUp);
  window.addEventListener('pointercancel', onGripUp);
  window.addEventListener('resize', () => { if (ui.caption) applyCaptionHeight(settings.captionHeight || DEFAULTS.captionHeight); });
  // 空格键按住说话（通话面板打开时）
  document.addEventListener('keydown', e => {
    if (!st.overlayOpen || !st.callActive || e.code !== 'Space' || e.repeat) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    e.preventDefault(); onPttDown(e);
  });
  document.addEventListener('keyup', e => {
    if (e.code === 'Space' && st.pttHeld) { e.preventDefault(); onPttUp(e); }
  });

  refreshCharacter();
  updateCallUI();
}

function syncAsrFields() {
  const p = ui.asrProvider ? ui.asrProvider.value : 'tavern';
  if (ui.asrGroups) ui.asrGroups.forEach(g => g.classList.toggle('trv-hidden', g.dataset.asr !== p));
}

function captionMaxHeight() {
  const center = ui.active ? ui.active.querySelector('.trv-call-center') : null;
  const avail = (center ? center.clientHeight : (window.innerHeight * 0.6)) - 250;
  return Math.max(120, Math.min(420, Math.round(avail)));
}
function applyCaptionHeight(h, persist) {
  if (!ui.caption) return;
  const maxH = captionMaxHeight();
  const val = Math.round(clamp(Number(h) || DEFAULTS.captionHeight, 54, maxH));
  ui.caption.style.height = val + 'px';
  if (ui.captionWrap) ui.captionWrap.style.maxHeight = maxH + 'px';
  settings.captionHeight = val;
  if (persist) saveSettings();
  return val;
}
function onGripDown(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!ui.caption || !ui.grip) return;
  st.gripDrag = {
    pointerId: e && e.pointerId,
    startY: e && typeof e.clientY === 'number' ? e.clientY : 0,
    startH: ui.caption.getBoundingClientRect().height,
    moved: false,
  };
  st.gripBlockClick = false;
  try { if (e && e.pointerId !== undefined) ui.grip.setPointerCapture(e.pointerId); } catch (_) {}
  ui.grip.classList.add('dragging');
}
function onGripMove(e) {
  const d = st.gripDrag;
  if (!d) return;
  if (e && e.preventDefault) e.preventDefault();
  const y = e && typeof e.clientY === 'number' ? e.clientY : d.startY;
  const dy = y - d.startY;
  if (Math.abs(dy) > 3) d.moved = true;
  if (!d.moved) return;
  applyCaptionHeight(d.startH + dy, false);
}
function onGripUp(e) {
  const d = st.gripDrag;
  if (!d) return;
  st.gripDrag = null;
  if (ui.grip) ui.grip.classList.remove('dragging');
  try { if (d.pointerId !== undefined && ui.grip && ui.grip.releasePointerCapture) ui.grip.releasePointerCapture(d.pointerId); } catch (_) {}
  if (!d.moved) {
    // 轻点：在默认高度与展开高度之间切换（方便手机操作）
    const maxH = captionMaxHeight();
    const cur = ui.caption ? Math.round(ui.caption.getBoundingClientRect().height) : 96;
    const large = Math.min(maxH, Math.max(180, Math.round(window.innerHeight * 0.32)));
    applyCaptionHeight(cur < large - 20 ? large : DEFAULTS.captionHeight, true);
  } else {
    applyCaptionHeight(settings.captionHeight || DEFAULTS.captionHeight, true);
  }
}

async function refreshMicDevices() {
  if (!ui.micDevice || !navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') return;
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

function toggleSheet(open) {
  if (!ui.sheet) return;
  ui.sheet.classList.toggle('trv-open', !!open);
  ui.sheetMask.classList.toggle('trv-open', !!open);
  if (open) refreshMicDevices();
}

function refreshCharacter() {
  const c = getCtx() || ctx;
  if (!c) return;
  let name = '';
  let avatarUrl = '';
  try {
    const ch = c.characters && c.characterId !== undefined ? c.characters[c.characterId] : null;
    name = ch && ch.name ? ch.name : (c.name2 || '');
    if (!name) {
      const arr = Array.isArray(c.chat) ? c.chat : [];
      for (let i = arr.length - 1; i >= 0; i--) {
        const m = arr[i];
        if (m && !m.is_user && !m.is_system && m.name) { name = m.name; break; }
      }
    }
    if (ch && ch.avatar && typeof c.getThumbnailUrl === 'function') {
      try { avatarUrl = c.getThumbnailUrl('avatar', ch.avatar); } catch (_) { avatarUrl = ''; }
    }
  } catch (e) { console.warn(LOG, 'refreshCharacter', e); }
  name = name || '未选择角色';
  for (const el of [ui.pcName, ui.callName]) if (el) el.textContent = name;
  for (const el of [ui.pcAvatar, ui.callAvatar]) {
    if (!el) continue;
    if (avatarUrl) { if (el.getAttribute('src') !== avatarUrl) el.src = avatarUrl; el.style.display = ''; }
    else { el.removeAttribute('src'); el.style.display = 'none'; }
  }
}

function openOverlay() {
  const c = getCtx() || ctx;
  const hasChat = c && ((c.characterId !== undefined && c.characterId !== null) || c.groupId);
  refreshCharacter();
  st.overlayOpen = true;
  ui.overlay.classList.add('trv-open');
  if (!hasChat) {
    ui.pcHint.textContent = '请先在酒馆中打开一个角色聊天，再发起语音通话';
  } else {
    ui.pcHint.textContent = '接通后按住说话，松开即可发送；对方会用 Tavern Breeze 实时语音回答';
  }
  updateCallUI();
}
function closeOverlay() {
  if (st.callActive) stopCall('已取消');
  st.overlayOpen = false;
  ui.overlay.classList.remove('trv-open');
  toggleSheet(false);
}

/* ─────────────── 状态 / 计时 / 字幕 ─────────────── */

function setState(state, text) {
  st.state = state;
  if (text && ui.statusText) ui.statusText.textContent = text;
  updateCallUI();
}
function setStatus(text) { if (ui.statusText) ui.statusText.textContent = text || ''; }
function setMeter(v) {
  if (ui.pttMeter) ui.pttMeter.style.width = Math.max(0, Math.min(100, Math.round(v * 100))) + '%';
}
function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function updateCallUI() {
  if (!ui.overlay) return;
  const active = st.callActive;
  ui.precall.classList.toggle('trv-hidden', active);
  ui.active.classList.toggle('trv-hidden', !active);
  ui.fab.classList.toggle('trv-fab-active', active);
  ui.overlay.classList.toggle('trv-in-call', active);
  ui.overlay.dataset.state = st.state;
  const labels = {
    ready: ['按住 说话', '松开后发送'],
    recording: ['松开 发送', '正在说话…'],
    transcribing: ['正在识别…', '请稍候'],
    waiting: ['对方正在思考…', '请稍候'],
    speaking: st.awaitingReply ? ['对方正在回答…', '请稍候'] : ['对方正在说话…', '按住可打断'],
    error: ['按住 说话', '松开后发送'],
    idle: ['按住 说话', '松开后发送'],
  };
  const pair = labels[st.state] || labels.idle;
  if (ui.pttLabel) ui.pttLabel.textContent = pair[0];
  if (ui.pttSub) ui.pttSub.textContent = pair[1];
  if (ui.ptt) {
    ui.ptt.classList.toggle('is-recording', st.state === 'recording');
    ui.ptt.classList.toggle('is-busy', st.state === 'transcribing' || st.state === 'waiting');
    ui.ptt.classList.toggle('is-speaking', st.state === 'speaking');
    ui.ptt.disabled = false;
  }
  if (ui.avatarWrap) {
    ui.avatarWrap.classList.toggle('is-recording', st.state === 'recording');
    ui.avatarWrap.classList.toggle('is-thinking', st.state === 'transcribing' || st.state === 'waiting');
    ui.avatarWrap.classList.toggle('is-speaking', st.state === 'speaking');
  }
}

function startTimer() {
  clearInterval(st.timerInt);
  st.callStart = Date.now();
  if (ui.timer) ui.timer.textContent = '00:00';
  st.timerInt = setInterval(() => {
    if (ui.timer) ui.timer.textContent = fmtTime(Date.now() - st.callStart);
  }, 1000);
}
function stopTimer() { clearInterval(st.timerInt); st.timerInt = 0; }

function addMessage(role, who, text) {
  st.messages.push({ role, who, text });
  if (st.messages.length > 80) st.messages.shift();
  if (ui.caption) {
    if (role === 'sys') ui.caption.textContent = text;
    else ui.caption.innerHTML = `<b class="${role === 'user' ? 'u' : 'b'}">${escapeHtml(who)}：</b>${escapeHtml(text)}`;
  }
}

/* ─────────────── 通话主流程 ─────────────── */

function startCall() {
  const c = getCtx() || ctx;
  if (!c) { toast('error', '酒馆尚未就绪'); return; }
  const hasChat = (c.characterId !== undefined && c.characterId !== null) || c.groupId;
  if (!hasChat) {
    ui.pcHint.textContent = '请先在酒馆中打开一个角色聊天，再发起语音通话';
    toast('warning', '请先打开一个角色聊天');
    return;
  }
  if (st.callActive) return;
  refreshCharacter();
  st.callActive = true;
  st.awaitingReply = false;
  st.messages = [];
  st.lastHandledKey = '';
  st.sentBaseline = -1;
  clearTimeout(st.replyTimer); clearTimeout(st.checkTimer); clearTimeout(st.endTimer);
  // 在用户手势内提前创建/恢复 AudioContext，避免 Edge / Safari 挂起导致播放无声
  try { breezeAudioCtx(); } catch (_) {}
  // 预热 Breeze 实时会话：首次回复不再等待建联（会话建联需要数秒）
  prewarmBreeze();
  startTimer();
  setState('ready', '按住 说话');
  addMessage('sys', '', '通话已接通，按住下方按钮说话');
  updateCallUI();
}

function stopCall(reason = '已结束通话') {
  if (!st.callActive && !st.overlayOpen) return;
  const dur = st.callStart ? fmtTime(Date.now() - st.callStart) : '';
  st.callActive = false;
  st.pttHeld = false;
  st.awaitingReply = false;
  clearTimeout(st.replyTimer); clearTimeout(st.checkTimer); clearTimeout(st.endTimer);
  stopPttRecording(true);
  stopTimer();
  st.gripDrag = null;
  st.stream = null;
  stopSpeaking();
  st.transcribing = false;
  setMeter(0);
  updateCallUI();
  st.overlayOpen = false;
  ui.overlay.classList.remove('trv-open');
  toggleSheet(false);
  if (reason) toast('info', (dur ? reason + ' · 通话时长 ' + dur : reason));
}

/* ─────────────── 按住说话：录音 ─────────────── */

function onPttDown(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!st.callActive) return;
  if (st.pttHeld || st.recording || st.starting) return;
  if (st.awaitingReply || st.state === 'transcribing' || st.state === 'waiting') {
    setStatus('对方正在回答，请稍候…');
    return;
  }
  if (st.state === 'speaking') {
    // 打断对方朗读（barge-in）
    st.stream = null;
    stopSpeaking();
  }
  st.pttHeld = true;
  try { if (ui.ptt && ui.ptt.setPointerCapture && e && e.pointerId !== undefined) ui.ptt.setPointerCapture(e.pointerId); } catch (_) {}
  startPttRecording();
}

function onPttUp(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!st.pttHeld) return;
  st.pttHeld = false;
  if (st.recording) stopPttRecording(false);
  else if (st.starting) st.cancelStart = true;
  else updateCallUI();
}

async function startPttRecording() {
  if (st.recording || st.starting) return;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    setState('error', '当前页面无法访问麦克风（需要 https 或 localhost 环境）');
    return;
  }
  st.starting = true;
  st.cancelStart = false;
  st.chunks = [];
  st.maxRms = 0;
  st.smoothRms = 0;
  setState('recording', '正在聆听… 松开即可发送');
  const audioConstraints = settings.simpleAudio ? {} : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (settings.micDeviceId) audioConstraints.deviceId = { exact: settings.micDeviceId };
  const audioReq = Object.keys(audioConstraints).length ? audioConstraints : true;
  let earlyCtx = null;
  try {
    const AC0 = window.AudioContext || window.webkitAudioContext;
    if (AC0) {
      earlyCtx = new AC0();
      if (earlyCtx.state === 'suspended' && earlyCtx.resume) earlyCtx.resume().catch(() => {});
    }
  } catch (_) { earlyCtx = null; }
  let stream;
  try {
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
  } catch (e) {
    st.starting = false;
    try { if (earlyCtx) earlyCtx.close(); } catch (_) {}
    const msg = mediaErrorMessage(e);
    setState('error', '无法使用麦克风：' + msg);
    toast('error', msg);
    return;
  }
  if (!st.callActive) {
    st.starting = false;
    try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
    try { if (earlyCtx) earlyCtx.close(); } catch (_) {}
    return;
  }
  if (!st.pttHeld || st.cancelStart) {
    // 权限弹窗期间用户已松手：自动继续录音 1.2 秒，避免白按（若仍然按住则保持）
    st.starting = false;
    st.cancelStart = false;
    try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
    try { if (earlyCtx) earlyCtx.close(); } catch (_) {}
    setState('ready', '已松开，请重新按住说话');
    return;
  }
  st.stream = stream;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      st.audioCtx = earlyCtx || new AC();
      if (st.audioCtx.state === 'suspended' && st.audioCtx.resume) st.audioCtx.resume().catch(() => {});
      st.analyser = st.audioCtx.createAnalyser();
      st.analyser.fftSize = 1024;
      const src = st.audioCtx.createMediaStreamSource(stream);
      src.connect(st.analyser);
      st.meterBuf = new Uint8Array(st.analyser.fftSize);
    }
  } catch (e) { st.analyser = null; }
  try {
    st.rec = createMediaRecorder(stream);
  } catch (e) {
    st.starting = false;
    try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
    try { if (st.audioCtx) st.audioCtx.close(); } catch (_) {}
    st.audioCtx = null; st.stream = null;
    setState('error', e && e.message ? e.message : String(e));
    return;
  }
  st.rec.ondataavailable = e => { if (e.data && e.data.size) st.chunks.push(e.data); };
  st.rec.onstop = onPttRecorderStop;
  st.rec.onerror = e => { console.warn(LOG, 'MediaRecorder error', e); stopPttRecording(false); };
  try { st.rec.start(200); } catch (e) {
    st.starting = false;
    try { stream.getTracks().forEach(t => t.stop()); } catch (_) {}
    try { if (st.audioCtx) st.audioCtx.close(); } catch (_) {}
    st.audioCtx = null; st.stream = null;
    setState('error', '无法开始录音：' + (e && e.message ? e.message : e));
    return;
  }
  st.starting = false;
  st.recording = true;
  updateCallUI();
  // 音量表
  const tick = () => {
    if (!st.recording || !st.analyser || !st.meterBuf) return;
    try {
      const rms = computeRms(st.analyser, st.meterBuf);
      st.maxRms = Math.max(st.maxRms || 0, rms);
      st.smoothRms = st.smoothRms ? st.smoothRms * 0.55 + rms * 0.45 : rms;
      setMeter(Math.min(1, st.smoothRms * 12));
    } catch (_) {}
    st.meterRaf = requestAnimationFrame(tick);
  };
  st.meterRaf = requestAnimationFrame(tick);
  // 最长 60 秒自动结束
  clearTimeout(st.maxTimer);
  st.maxTimer = setTimeout(() => { if (st.recording) { st.pttHeld = false; stopPttRecording(false); } }, 60000);
}

function stopPttRecording(cancel) {
  clearTimeout(st.maxTimer); st.maxTimer = 0;
  cancelAnimationFrame(st.meterRaf); st.meterRaf = 0;
  if (st.starting) { st.starting = false; st.cancelStart = true; }
  if (!st.recording) { if (cancel) updateCallUI(); return; }
  st.recording = false;
  st.cancelNext = !!cancel;
  const rec = st.rec;
  if (rec && rec.state !== 'inactive') {
    try { rec.stop(); } catch (_) { onPttRecorderStop(); }
  } else {
    onPttRecorderStop();
  }
}

function releaseCaptureResources() {
  clearTimeout(st.maxTimer); st.maxTimer = 0;
  cancelAnimationFrame(st.meterRaf); st.meterRaf = 0;
  if (st.stream) { try { st.stream.getTracks().forEach(t => t.stop()); } catch (_) {} }
  st.stream = null;
  if (st.audioCtx) { try { st.audioCtx.close(); } catch (_) {} }
  st.audioCtx = null; st.analyser = null; st.meterBuf = null; st.rec = null;
  st.recording = false; st.starting = false;
  setMeter(0);
}

async function onPttRecorderStop() {
  if (st.stopHandled) return;
  st.stopHandled = true;
  const chunks = st.chunks.slice();
  st.chunks = [];
  const cancelled = !!st.cancelNext;
  st.cancelNext = false;
  st.stopHandled = false;
  releaseCaptureResources();
  if (cancelled || !st.callActive) { if (st.callActive) { setState('ready', '按住 说话'); } return; }
  if (!chunks.length) {
    setState('error', '没有录到声音，请再按住说话');
    return;
  }
  const blob = new Blob(chunks, { type: chunks[0].type || 'audio/webm' });
  await handleCapturedBlob(blob);
}

/* ─────────────── 识别 → 发送 → 等待回复 ─────────────── */

async function handleCapturedBlob(blob) {
  if (!st.callActive) return;
  st.transcribing = true;
  setState('transcribing', '正在识别语音…');
  try {
    const text = String((await transcribeBlob(blob, settings, getCtx() || ctx)) || '').trim();
    st.transcribing = false;
    if (!st.callActive) return;
    if (!text) {
      if ((st.maxRms || 0) < 0.0022) {
        const devName = (ui.micDevice && ui.micDevice.selectedOptions && ui.micDevice.selectedOptions[0]) ? ui.micDevice.selectedOptions[0].textContent : '系统默认麦克风';
        const wasSimple = !!settings.simpleAudio;
        if (!wasSimple) { settings.simpleAudio = true; saveSettings(); }
        const msg = '没有检测到麦克风声音。当前设备：' + devName + '。请检查系统输入设备/权限，或在设置中切换麦克风设备' + (wasSimple ? '' : '；已自动切换兼容录音模式，请再按一次');
        setState('error', msg);
        addMessage('sys', '', msg);
        toast('warning', msg);
        return;
      }
      setState('ready', '没有听清，请再按住说话');
      addMessage('sys', '', '没有听清，请再按住说话');
      return;
    }
    const c = getCtx() || ctx;
    const userName = (c && c.name1) ? c.name1 : '我';
    addMessage('user', userName, text);
    st.awaitingReply = true;
    st.lastHandledKey = '';
    beginSpeechStream();
    setState('waiting', '对方正在思考…');
    if (!sendTextToChat(text)) {
      st.awaitingReply = false;
      setState('error', '消息发送失败：未找到酒馆输入框');
      return;
    }
    const timeoutMs = clamp(Number(settings.replyTimeoutMs) || DEFAULTS.replyTimeoutMs, 10000, 600000);
    clearTimeout(st.replyTimer);
    st.replyTimer = setTimeout(() => {
      if (!st.callActive || !st.awaitingReply) return;
      if (tryTakeReplyFromChat()) return;
      st.awaitingReply = false;
      abortActiveSpeech();
      setState('error', '等待角色回复超时，请再按一次说话');
      addMessage('sys', '', '等待角色回复超时');
    }, timeoutMs);
    clearTimeout(st.checkTimer);
    st.checkTimer = setTimeout(() => {
      if (!st.callActive || !st.awaitingReply) return;
      const cc = getCtx() || ctx;
      const chat = (cc && Array.isArray(cc.chat)) ? cc.chat : [];
      if (st.sentBaseline >= 0 && chat.length <= st.sentBaseline && !st.generationSeen) {
        if (tryTakeReplyFromChat()) return;
        st.awaitingReply = false;
        abortActiveSpeech();
        setState('error', '消息未发出，请检查酒馆 API 连接后重试');
      }
    }, 3500);
  } catch (e) {
    st.transcribing = false;
    const msg = e && e.message ? e.message : String(e);
    console.error(LOG, 'ASR failed', e);
    setState('error', '语音识别失败：' + msg);
    addMessage('sys', '', '语音识别失败：' + msg);
    toast('error', msg);
  }
}

function sendTextToChat(text) {
  const ta = document.getElementById('send_textarea');
  const btn = document.getElementById('send_but') || document.getElementById('send_btn');
  if (!ta || !btn) return false;
  const c = getCtx() || ctx;
  st.sentBaseline = (c && Array.isArray(c.chat)) ? c.chat.length : 0;
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  btn.click();
  return true;
}

function findReplyMessage(messageId) {
  const c = getCtx() || ctx;
  const chat = (c && Array.isArray(c.chat)) ? c.chat : [];
  let id = Number(messageId);
  if (!Number.isFinite(id) || id < 0 || id >= chat.length) id = chat.length - 1;
  if (id < 0) return null;
  const msg = chat[id];
  if (!msg || msg.is_user || msg.is_system) return null;
  if (st.sentBaseline >= 0 && id <= st.sentBaseline) return null;
  const raw = String(msg.mes == null ? '' : msg.mes);
  if (isPlaceholderReply(raw)) return null;
  const clean = cleanForSpeech(raw);
  if (!clean) return null;
  return { msg, raw, clean, id };
}
function onMessageRendered(messageId) {
  refreshCharacter();
  if (!st.callActive || !st.awaitingReply) return;
  const found = findReplyMessage(messageId);
  if (!found) return;
  const key = found.id + ':' + found.clean.slice(0, 80);
  if (st.lastHandledKey === key) return;
  st.lastHandledKey = key;
  deliverReply(found);
}
function tryTakeReplyFromChat() {
  const c = getCtx() || ctx;
  const chat = (c && Array.isArray(c.chat)) ? c.chat : [];
  for (let i = chat.length - 1; i >= 0; i--) {
    if (st.sentBaseline >= 0 && i <= st.sentBaseline) break;
    const msg = chat[i];
    if (!msg || msg.is_user || msg.is_system) continue;
    const raw = String(msg.mes == null ? '' : msg.mes);
    if (isPlaceholderReply(raw)) continue;
    const clean = cleanForSpeech(raw);
    if (!clean) continue;
    const key = i + ':' + clean.slice(0, 80);
    if (st.lastHandledKey === key) continue;
    st.lastHandledKey = key;
    deliverReply({ msg, raw, clean, id: i });
    return true;
  }
  return false;
}
function onGenerationStarted() {
  if (!st.callActive || !st.awaitingReply) return;
  st.generationSeen = true;
  clearTimeout(st.checkTimer); st.checkTimer = 0;
  if (st.state === 'waiting') setStatus('对方正在思考…');
}
function onGenerationEnded() {
  if (!st.callActive || !st.awaitingReply) return;
  clearTimeout(st.endTimer);
  st.endTimer = setTimeout(() => {
    if (!st.callActive || !st.awaitingReply) return;
    if (tryTakeReplyFromChat()) return;
    st.awaitingReply = false;
    clearTimeout(st.replyTimer);
    abortActiveSpeech();
    setState('error', '角色回复失败或为空，请再按一次说话');
    addMessage('sys', '', '角色回复失败或为空');
  }, 550);
}
function deliverReply(found) {
  if (!st.callActive) return;
  st.awaitingReply = false;
  clearTimeout(st.replyTimer); clearTimeout(st.checkTimer); clearTimeout(st.endTimer);
  const c = getCtx() || ctx;
  const who = (found.msg && found.msg.name) || (c && c.name2) || '角色';
  addMessage('bot', who, found.clean || '（空回复）');
  let stream = st.stream;
  if (!stream || stream.done || stream.token !== st.speakToken) {
    beginSpeechStream();
    stream = st.stream;
  }
  stream.who = who;
  stream.raw = String(found.raw || '');
  feedStreamText(stream, true);
  stream.finished = true;
  updateCallUI();
  pumpSpeechStream();
}

function onStreamToken(text) {
  if (!st.callActive || !st.awaitingReply || !st.stream) return;
  const s = st.stream;
  if (s.finished || s.done) return;
  const raw = String(text == null ? '' : text);
  if (!raw) return;
  s.raw = raw;
  const clean = cleanStreamingSpeech(raw, false);
  if (clean && ui.caption) {
    const c = getCtx() || ctx;
    const who = s.who || (c && c.name2) || '角色';
    ui.caption.innerHTML = `<b class="b">${escapeHtml(who)}：</b>${escapeHtml(clean.slice(-200))}`;
  }
  feedStreamText(s, false);
}

/* ─────────────── Breeze 实时语音（WebSocket） + 同步回退 ─────────────── */

function createBreezeRt() {
  return {
    ws: null, ready: false, connecting: null, audioCtx: null, nextTime: 0,
    sources: new Set(), audioFormat: null, voice: '', speed: 0, model: '', seq: 0,
    active: false, awaitingCancel: false, waiters: [], bytesThisReply: 0,
  };
}
function breezeAudioCtx() {
  if (!breezeRt) breezeRt = createBreezeRt();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('当前环境不支持 WebAudio 播放');
  if (!breezeRt.audioCtx) breezeRt.audioCtx = new AC();
  if (breezeRt.audioCtx.state === 'suspended' && breezeRt.audioCtx.resume) breezeRt.audioCtx.resume().catch(() => {});
  return breezeRt.audioCtx;
}
function breezeWaitEvent(types, timeoutMs) {
  return new Promise((resolve, reject) => {
    const w = { types, resolve, reject, timer: 0 };
    w.timer = setTimeout(() => {
      const i = breezeRt.waiters.indexOf(w);
      if (i >= 0) breezeRt.waiters.splice(i, 1);
      reject(new Error('实时语音等待超时'));
    }, timeoutMs);
    breezeRt.waiters.push(w);
  });
}
function breezeResolveEvent(msg) {
  for (let i = 0; i < breezeRt.waiters.length; i++) {
    const w = breezeRt.waiters[i];
    if (w.types.includes(msg.type)) { breezeRt.waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(msg); return; }
  }
}
function breezeRejectWaiters(err) {
  for (const w of breezeRt.waiters.splice(0)) { clearTimeout(w.timer); w.reject(err); }
}
function breezeSchedulePcm(buf) {
  if (!buf || !buf.byteLength) return;
  try {
    const rate = Number(breezeRt.audioFormat && breezeRt.audioFormat.sample_rate) || 24000;
    const i16 = new Int16Array(buf, 0, Math.floor(buf.byteLength / 2));
    if (!i16.length) return;
    const f32 = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
    const ac = breezeAudioCtx();
    const ab = ac.createBuffer(1, f32.length, rate);
    try { ab.copyToChannel(f32, 0); } catch (_) { ab.getChannelData(0).set(f32); }
    const src = ac.createBufferSource();
    src.buffer = ab;
    src.connect(ac.destination);
    const startAt = Math.max(ac.currentTime + 0.04, breezeRt.nextTime || 0);
    src.start(startAt);
    breezeRt.nextTime = startAt + ab.duration;
    breezeRt.sources.add(src);
    breezeRt.bytesThisReply += buf.byteLength;
    src.onended = () => { try { breezeRt.sources.delete(src); } catch (_) {} };
  } catch (e) { console.warn(LOG, 'schedule pcm failed', e); }
}
function breezeHandleMessage(ev) {
  const data = ev.data;
  if (typeof data === 'string') {
    let msg; try { msg = JSON.parse(data); } catch (_) { return; }
    const type = String((msg && msg.type) || '');
    if (type === 'session.ready') { breezeRt.ready = true; if (msg.audio_format) breezeRt.audioFormat = msg.audio_format; }
    else if (type === 'turn.done') breezeRt.active = false;
    else if (type === 'turn.cancelled') { breezeRt.active = false; breezeRt.awaitingCancel = false; }
    else if (type === 'error' || type === 'session.error') breezeRejectWaiters(new Error(String(msg.message || msg.error || '实时语音错误')));
    else if (type === 'turn.error') { const err = new Error(String(msg.message || msg.error || '实时合成失败')); breezeRejectWaiters(err); }
    breezeResolveEvent(msg);
    return;
  }
  if (data instanceof ArrayBuffer) breezeSchedulePcm(data);
  else if (data && typeof data.arrayBuffer === 'function') data.arrayBuffer().then(breezeSchedulePcm).catch(() => {});
}
function breezeCloseSocket() {
  if (!breezeRt) return;
  const ws = breezeRt.ws;
  breezeRt.ws = null; breezeRt.ready = false; breezeRt.connecting = null; breezeRt.audioFormat = null;
  if (ws) { try { ws.onmessage = null; ws.onerror = null; ws.onclose = null; ws.close(); } catch (_) {} }
  breezeRejectWaiters(new Error('实时语音连接已断开'));
}
function openBreezeSocket(data) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WebSocket(data.websocket_url); } catch (e) { reject(new Error('无法连接实时语音：' + (e && e.message ? e.message : e))); return; }
    ws.binaryType = 'arraybuffer';
    breezeRt.ws = ws;
    if (data.audio_format) breezeRt.audioFormat = data.audio_format;
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; try { ws.close(); } catch (_) {} reject(new Error('实时语音连接超时')); } }, 10000);
    ws.onmessage = ev => {
      if (typeof ev.data === 'string') {
        let msg; try { msg = JSON.parse(ev.data); } catch (_) { return; }
        if (msg.type === 'session.ready' && !settled) {
          settled = true; clearTimeout(timer); breezeRt.ready = true;
          if (msg.audio_format) breezeRt.audioFormat = msg.audio_format;
          resolve(ws);
          return;
        }
      }
      breezeHandleMessage(ev);
    };
    ws.onerror = () => { if (!settled) { settled = true; clearTimeout(timer); reject(new Error('实时语音 WebSocket 连接失败')); } };
    ws.onclose = () => {
      if (!settled) { settled = true; clearTimeout(timer); reject(new Error('实时语音连接被关闭')); return; }
      if (breezeRt.ws === ws) { breezeRt.ws = null; breezeRt.ready = false; }
      breezeRejectWaiters(new Error('实时语音连接已断开'));
    };
  });
}
function breezeModelName() {
  return String(settings.breezeModel || BREEZE_TTS_MODEL).trim() || BREEZE_TTS_MODEL;
}
async function ensureBreezeRealtime(voice, speed, lang, model) {
  if (!breezeRt) breezeRt = createBreezeRt();
  model = String(model || breezeModelName()).trim() || BREEZE_TTS_MODEL;
  if (breezeRt.ws && breezeRt.ws.readyState === 1 && breezeRt.ready && breezeRt.voice === voice && Math.abs(breezeRt.speed - speed) < 0.001 && breezeRt.model === model) return breezeRt.ws;
  if (breezeRt.connecting) return await breezeRt.connecting;
  breezeRt.connecting = (async () => {
    try {
      if (breezeRt.ws) breezeCloseSocket();
      const ext = getCtx() || ctx;
      let data = null;
      let proxyErr = '';
      try {
        const res = await fetch('/api/speech/tavern-breeze-session', {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, ext && ext.getRequestHeaders ? ext.getRequestHeaders() : {}),
          body: JSON.stringify({ voice, speed, model, language: lang === 'en' ? 'en' : 'zh', inactivity_timeout_seconds: 180 }),
        });
        if (res.ok) data = await res.json();
        else { try { const j = await res.json(); proxyErr = (j && (j.error || j.message)) || ('HTTP ' + res.status); } catch (_) { proxyErr = 'HTTP ' + res.status; } }
      } catch (e) { proxyErr = e && e.message ? e.message : String(e); }
      if (!data || !data.websocket_url) {
        const key = String(settings.tavernApiKey || '').trim();
        if (!key) throw new Error('创建 Breeze 实时会话失败：' + (proxyErr || '无返回') + '。请确认已登录启动器像素酒馆账号，或在设置填写酒馆专属大模型 API Key');
        const url = 'https://deepseektavern.com/v1/tts-breeze/text-to-speech/' + encodeURIComponent(voice) + '/realtime-sessions';
        const directBody = { output_format: 'pcm', language_code: lang === 'en' ? 'en' : 'zh', voice_settings: { speed, volume: 1 }, inactivity_timeout_seconds: 180 };
        if (/^breeze-tts-/i.test(model)) directBody.model_id = model;
        const r2 = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
          body: JSON.stringify(directBody),
        });
        if (!r2.ok) throw new Error('创建 Breeze 实时会话失败（HTTP ' + r2.status + '）');
        data = await r2.json();
      }
      if (!data.websocket_url) throw new Error('实时会话未返回 websocket_url');
      if (!String(data.websocket_url).startsWith('wss://deepseektavern.com/')) throw new Error('实时会话地址异常');
      const ws = await openBreezeSocket(data);
      breezeRt.voice = voice; breezeRt.speed = speed; breezeRt.model = model;
      return ws;
    } finally { breezeRt.connecting = null; }
  })();
  return await breezeRt.connecting;
}
function cancelBreezeRealtimePlayback() {
  if (!breezeRt) return;
  for (const src of [...breezeRt.sources]) { try { src.stop(); } catch (_) {} }
  breezeRt.sources.clear(); breezeRt.nextTime = 0;
  if (breezeRt.ws && breezeRt.ws.readyState === 1 && breezeRt.active) {
    try { breezeRt.ws.send(JSON.stringify({ type: 'turn.cancel' })); breezeRt.awaitingCancel = true; } catch (_) {}
  }
  breezeRt.active = false;
  breezeRejectWaiters(new Error('已取消'));
}
function splitForBreezeTurns(text) {
  const out = [];
  let cur = '';
  for (const ch of String(text || '')) {
    cur += ch;
    if ('。！？!?；;\n'.includes(ch) && cur.length > 80) { out.push(cur); cur = ''; }
    else if (cur.length >= 450) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  const turns = [];
  let b = '';
  for (const part of out) { if ((b + part).length > 900 && b) { turns.push(b); b = ''; } b += part; }
  if (b) turns.push(b);
  return turns;
}
async function breezeRunTurn(text, token) {
  const voice = String(settings.breezeVoice || BREEZE_TTS_VOICE_DEFAULT).trim() || BREEZE_TTS_VOICE_DEFAULT;
  const speed = clamp(parseFloat(settings.breezeSpeed) || 1, 0.5, 1.5);
  const ws = await ensureBreezeRealtime(voice, speed, settings.lang, breezeModelName());
  if (token !== st.speakToken) return 'cancelled';
  if (breezeRt.awaitingCancel) {
    try { await breezeWaitEvent(['turn.cancelled', 'turn.done'], 2500); } catch (_) {}
    breezeRt.awaitingCancel = false;
  }
  if (token !== st.speakToken) return 'cancelled';
  const turnId = 'turn_' + Date.now() + '_' + (++breezeRt.seq);
  const startedP = breezeWaitEvent(['turn.started', 'error', 'turn.error'], 10000);
  ws.send(JSON.stringify({ type: 'turn.start', turn_id: turnId }));
  breezeRt.active = true;
  const started = await startedP;
  if (started.type !== 'turn.started') throw new Error(String(started.error || started.message || '实时合成启动失败'));
  if (token !== st.speakToken) return 'cancelled';
  const doneP = breezeWaitEvent(['turn.done', 'turn.cancelled', 'error', 'turn.error'], 180000);
  const enc = new TextEncoder();
  let buf = '';
  for (const ch of text) {
    if (enc.encode(buf + ch).length > 1500) { ws.send(JSON.stringify({ type: 'text.append', text: buf })); buf = ch; }
    else buf += ch;
  }
  if (buf) ws.send(JSON.stringify({ type: 'text.append', text: buf }));
  ws.send(JSON.stringify({ type: 'text.flush' }));
  ws.send(JSON.stringify({ type: 'turn.end' }));
  const done = await doneP;
  breezeRt.active = false;
  if (done.type === 'turn.cancelled') return 'cancelled';
  if (done.type !== 'turn.done') throw new Error(String(done.error || done.message || '实时合成失败'));
  return 'done';
}
async function waitBreezeDrained(token) {
  const ac = breezeRt && breezeRt.audioCtx;
  if (!ac) return;
  const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    if (token !== st.speakToken) return;
    const remain = (breezeRt.nextTime || 0) - ac.currentTime;
    if (remain <= 0.06 && breezeRt.sources.size === 0) return;
    await new Promise(r => setTimeout(r, Math.max(60, Math.min(250, remain > 0 ? remain * 1000 : 100))));
  }
}
/* 流式朗读：LLM 还在生成时，按短句实时送入 Breeze 实时语音，首句到达即开口 */
function cleanStreamingSpeech(raw, finished) {
  let x = String(raw == null ? '' : raw);
  // 未闭合的思考 / 详情 / 代码块先整体丢弃
  x = x.replace(/<(think|reasoning|details)\b[^>]*>[\s\S]*$/i, ' ');
  x = x.replace(/<(think|reasoning|details)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  if (!finished) x = x.replace(/```[\s\S]*$/, ' ');
  return cleanForSpeech(x);
}

function takeSpeechClauses(delta, first) {
  const out = [];
  let cur = '';
  let isFirst = !!first;
  for (const ch of String(delta || '')) {
    cur += ch;
    const hard = '。！？!?；;…\n'.includes(ch);
    const soft = '，,、：:~～'.includes(ch);
    if (hard && cur.trim().length >= 1) {
      out.push(cur); cur = ''; isFirst = false;
    } else if (soft && isFirst && cur.trim().length >= 8) {
      out.push(cur); cur = ''; isFirst = false;
    } else if (cur.length >= 120) {
      out.push(cur); cur = ''; isFirst = false;
    }
  }
  return { out, rest: cur };
}

function prewarmBreeze() {
  try {
    const voice = String(settings.breezeVoice || BREEZE_TTS_VOICE_DEFAULT).trim() || BREEZE_TTS_VOICE_DEFAULT;
    const speed = clamp(parseFloat(settings.breezeSpeed) || 1, 0.5, 1.5);
    ensureBreezeRealtime(voice, speed, settings.lang, breezeModelName()).catch(e => console.warn(LOG, 'Breeze 预连接失败', e));
  } catch (e) { console.warn(LOG, 'prewarm failed', e); }
}

function beginSpeechStream() {
  stopSpeaking();
  const token = st.speakToken;
  if (breezeRt) breezeRt.bytesThisReply = 0;
  st.stream = {
    token, raw: '', spokenClean: '', queue: [], pumping: false,
    finished: false, done: false, started: false, fallback: false,
    syncText: '', firstClauseSent: false, who: '',
  };
  prewarmBreeze();
}

function feedStreamText(s, final) {
  if (!s || s.done) return;
  const clean = cleanStreamingSpeech(s.raw, !!final);
  if (!clean) return;
  if (!clean.startsWith(s.spokenClean)) {
    // 流式重写（例如原因/格式变化）：只对新增部分继续，避免重复朗读
    if (!final || clean.length <= s.spokenClean.length) return;
    const tail = clean.slice(s.spokenClean.length);
    const res = takeSpeechClauses(tail, !s.firstClauseSent);
    s.spokenClean = clean;
    if (res.out.length) {
      s.firstClauseSent = true;
      for (const c of res.out) enqueueSpeechClause(s, c);
    }
    return;
  }
  const delta = clean.slice(s.spokenClean.length);
  if (!delta) return;
  const res = takeSpeechClauses(delta, !s.firstClauseSent);
  if (res.out.length) {
    s.spokenClean += res.out.join('');
    s.firstClauseSent = true;
    for (const c of res.out) enqueueSpeechClause(s, c);
  }
  if (final && res.rest.trim()) {
    s.spokenClean += res.rest;
    s.firstClauseSent = true;
    enqueueSpeechClause(s, res.rest);
  }
}

function enqueueSpeechClause(s, text) {
  if (!s || s.token !== st.speakToken || s.done) return;
  const t = String(text || '').trim();
  if (!t) return;
  s.queue.push(t);
  pumpSpeechStream();
}

async function pumpSpeechStream() {
  const s = st.stream;
  if (!s || s.pumping || s.done || s.token !== st.speakToken) return;
  s.pumping = true;
  try {
    while (s.token === st.speakToken && !s.done) {
      if (s.queue.length) {
        const part = s.queue.shift();
        if (s.fallback) { s.syncText += part; continue; }
        if (!s.started) {
          s.started = true;
          setState('speaking', '对方正在说话…');
        }
        const r = await breezeSpeakChunk(part, s.token);
        if (s.token !== st.speakToken) return;
        if (r !== 'done' && r !== 'cancelled') {
          console.warn(LOG, 'Breeze 实时朗读失败，回退同步', r);
          s.fallback = true;
          s.syncText += part;
          setStatus('实时语音未成功，回退同步语音…');
        }
        continue;
      }
      if (s.finished) {
        if (s.fallback && s.syncText.trim()) {
          try { await speakBreezeSync(s.syncText, s.token); } catch (e) { console.warn(LOG, 'Breeze 同步回退失败', e); if (s.token === st.speakToken) setStatus('语音回复失败'); }
        } else if (s.started) {
          await waitBreezeDrained(s.token);
        }
        if (s.token === st.speakToken) {
          s.done = true;
          if (st.stream === s) st.stream = null;
          if (st.callActive) setState('ready', '按住 说话');
        }
        return;
      }
      break;
    }
  } finally {
    s.pumping = false;
    if (s.token === st.speakToken && !s.done && (s.queue.length || s.finished)) pumpSpeechStream();
  }
}

async function breezeSpeakChunk(text, token) {
  try {
    const voice = String(settings.breezeVoice || BREEZE_TTS_VOICE_DEFAULT).trim() || BREEZE_TTS_VOICE_DEFAULT;
    const speed = clamp(parseFloat(settings.breezeSpeed) || 1, 0.5, 1.5);
    await ensureBreezeRealtime(voice, speed, settings.lang, breezeModelName());
    if (token !== st.speakToken) return 'cancelled';
    breezeAudioCtx();
    if (!breezeRt.sources.size) breezeRt.nextTime = 0;
    const before = breezeRt.bytesThisReply || 0;
    const r = await breezeRunTurn(text, token);
    if (token !== st.speakToken) return 'cancelled';
    if (r === 'done' && (breezeRt.bytesThisReply || 0) <= before) return 'error:no-audio';
    return r;
  } catch (e) {
    if (token !== st.speakToken) return 'cancelled';
    console.warn(LOG, 'Breeze realtime chunk failed', e);
    return 'error:' + (e && e.message ? e.message : String(e));
  }
}

function abortActiveSpeech() {
  if (st.stream) {
    st.stream.done = true;
    st.stream.finished = true;
    st.stream.token = -1;
  }
  st.stream = null;
  stopSpeaking();
}

/* 回退：Breeze HTTP 同步（经酒馆服务端 /api/openai/custom/generate-voice 代理） */
function cleanupVoiceAudio() {
  if (st.currentVoiceAudio) { try { st.currentVoiceAudio.pause(); } catch (_) {} st.currentVoiceAudio = null; }
  if (st.currentVoiceUrl) { try { URL.revokeObjectURL(st.currentVoiceUrl); } catch (_) {} st.currentVoiceUrl = ''; }
}
async function speakBreezeSync(text, token) {
  const ext = getCtx() || ctx;
  const model = String(settings.breezeModel || BREEZE_TTS_MODEL).trim() || BREEZE_TTS_MODEL;
  const voice = String(settings.breezeVoice || BREEZE_TTS_VOICE_DEFAULT).trim() || BREEZE_TTS_VOICE_DEFAULT;
  const speed = clamp(parseFloat(settings.breezeSpeed) || 1, 0.5, 1.5);
  const res = await fetch('/api/openai/custom/generate-voice', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, ext && ext.getRequestHeaders ? ext.getRequestHeaders() : {}),
    body: JSON.stringify({ provider_endpoint: 'https://deepseektavern.com/v1/audio/speech', model, input: text, voice, speed, response_format: 'mp3' }),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const blob = await res.blob();
  if (token !== st.speakToken) return 'cancelled';
  cleanupVoiceAudio();
  st.currentVoiceUrl = URL.createObjectURL(blob);
  const audio = new Audio(st.currentVoiceUrl);
  st.currentVoiceAudio = audio;
  return await new Promise(resolve => {
    let done = false;
    const finish = r => { if (done) return; done = true; clearTimeout(guard); if (st.currentVoiceAudio === audio) cleanupVoiceAudio(); resolve(token === st.speakToken ? r : 'cancelled'); };
    let guard = 0;
    const arm = () => { clearTimeout(guard); const dur = (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : Math.max(8, text.length * 0.36); guard = setTimeout(() => finish('timeout'), Math.min(180000, dur * 1000 + 8000)); };
    audio.onended = () => finish('done');
    audio.onerror = () => finish('error');
    audio.onloadedmetadata = arm;
    audio.play().then(arm).catch(() => finish('error'));
  });
}

async function speakReply(raw, token) {
  const text = cleanForSpeech(raw);
  cancelAudioPlayback();
  if (!text) return;
  if (settings.ttsMode !== 'breeze') { // 仅支持 Breeze 默认；静音/其他回退空
    await new Promise(r => setTimeout(r, 150));
    return;
  }
  const rt = await speakBreezeRealtime(text, token);
  if (token !== st.speakToken) return;
  if (rt === 'done' || rt === 'cancelled') return;
  // 实时失败 → 回退同步 Breeze
  setStatus('实时语音未成功，回退同步语音…');
  try {
    const r = await speakBreezeSync(text, token);
    if (token === st.speakToken && r !== 'done' && r !== 'cancelled') setStatus('语音播放失败');
  } catch (e) {
    if (token === st.speakToken) setStatus('语音回复失败：' + (e && e.message ? e.message : e));
  }
}

function cancelAudioPlayback() {
  cleanupVoiceAudio();
  cancelBreezeRealtimePlayback();
}
function stopSpeaking() {
  st.speakToken++;
  cancelAudioPlayback();
}
function onChatChanged() {
  if (st.callActive) stopCall('已切换聊天');
  else { refreshCharacter(); }
}

/* ─────────────── 入口 ─────────────── */

export function init() {
  if (inited) return;
  const boot = () => {
    ctx = getCtx();
    if (!ctx) { setTimeout(boot, 300); return; }
    if (!document.getElementById('send_form')) { setTimeout(boot, 300); return; }
    loadSettings();
    buildUI();
    inited = true;
    const c = getCtx() || ctx;
    if (c && c.eventSource && c.eventTypes) {
      const et = c.eventTypes;
      const on = (evt, fn) => { if (evt) c.eventSource.on(evt, fn); };
      on(et.CHARACTER_MESSAGE_RENDERED, onMessageRendered);
      on(et.MESSAGE_RECEIVED, onMessageRendered);
      on(et.GENERATION_STARTED, onGenerationStarted);
      on(et.GENERATION_ENDED, onGenerationEnded);
      on(et.STREAM_TOKEN_RECEIVED, onStreamToken);
      on(et.CHAT_CHANGED, onChatChanged);
      if (et.CHARACTER_EDITED) on(et.CHARACTER_EDITED, refreshCharacter);
    }
    console.log('[RealtimeCall] 语音通话扩展已加载');
  };
  boot();
}
