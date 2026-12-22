<script setup lang="ts">
import { onMounted, reactive, ref, computed } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'vue-sonner'
import {
  PhKey,
  PhFloppyDisk,
  PhArrowCounterClockwise,
  PhEye,
  PhEyeSlash,
  PhPlus,
  PhTrash,
  PhPlugs,
  PhLightning,
  PhStar,
  PhSparkle,
  PhUserCircle,
  PhGear,
  PhCheckCircle,
  PhSignIn,
  PhSignOut,
  PhGlobe,
} from '@phosphor-icons/vue'

const isTauri = !!(window as any).__TAURI_INTERNALS__

interface ApiProvider {
  id: string
  name: string
  format: 'openai' | 'responses' | 'anthropic' | 'google'
  baseUrl: string
  apiKey: string
  model: string
  enabled: boolean
  isDefault?: boolean
}

interface ProviderStore {
  providers: ApiProvider[]
  activeId: string
}

const FORMATS: { value: ApiProvider['format']; label: string; hint: string; placeholder: string }[] = [
  { value: 'openai', label: 'OpenAI Chat Completions', hint: 'POST /chat/completions（兼容 DeepSeek、OpenRouter、自定义中转等）', placeholder: 'https://api.openai.com/v1' },
  { value: 'responses', label: 'OpenAI Responses', hint: 'POST /responses（新版 Response API）', placeholder: 'https://api.openai.com/v1' },
  { value: 'anthropic', label: 'Anthropic Messages', hint: 'POST /messages（Claude 及 Anthropic 兼容代理）', placeholder: 'https://api.anthropic.com/v1' },
  { value: 'google', label: 'Google Gemini', hint: 'streamGenerateContent（Gemini 及兼容端点）', placeholder: 'https://generativelanguage.googleapis.com/v1beta' },
]

const TAVERN_PROVIDER_ID = 'deepseek_tavern'
const CHAT_MODELS = [
  { value: 'deepseek-tavern-v2-pro-ooc', label: 'OOC · 推荐模式（破限 / 角色外对话）' },
  { value: 'deepseek-tavern-v2-pro', label: 'Pro · 均衡模式' },
  { value: 'deepseek-tavern-v2-pro-low', label: 'Low · 自由创作' },
  { value: 'deepseek-tavern-v2-pro-xhigh', label: 'XHigh · 严谨模式' },
]
const TTS_MODELS = [
  { value: 'tavern-speech-2.8-turbo', label: 'tavern-speech-2.8-turbo（MiniMax 语音，约 1 秒返回）' },
  { value: 'gemini-3.1-tts', label: 'gemini-3.1-tts（Gemini 语音）' },
]
const TTS_VOICES = [
  { value: 'female-tianmei', label: 'female-tianmei · 甜美少女' },
  { value: 'female-shaonv', label: 'female-shaonv · 少女' },
  { value: 'male-qn-jingying', label: 'male-qn-jingying · 精英青年' },
  { value: 'male-qn-qingse', label: 'male-qn-qingse · 青涩青年' },
]
const IMAGE_MODELS = [
  { value: 'gpt-image-2.6-flare', label: 'gpt-image-2.6-flare（推荐，速度快，约 15s）' },
  { value: 'gpt-image-2.6-sunburst', label: 'gpt-image-2.6-sunburst（质量高）' },
  { value: 'gpt-image-2.5', label: 'gpt-image-2.5' },
  { value: 'nano-banana-3', label: 'nano-banana-3（尺度宽松，渠道可能临时下线）' },
  { value: 'minimax-h3-image', label: 'minimax-h3-image（4K，尺度较宽）' },
  { value: 'nano-banana-2.1', label: 'nano-banana-2.1' },
]

interface PixelTavernConfig {
  autoApplyApi: boolean
  autoApplyTts: boolean
  autoApplyImage: boolean
  applyTheme: boolean
  preferredModel: string
  ttsModel: string
  imageModel: string
  ttsVoice: string
}

const loading = ref(true)
const saving = ref(false)
const store = reactive<ProviderStore>({ providers: [], activeId: '' })
const showKeys = reactive<Record<string, boolean>>({})
const testing = reactive<Record<string, boolean>>({})
const fetchingModels = reactive<Record<string, boolean>>({})
const modelLists = reactive<Record<string, string[]>>({})
const applying = reactive<Record<string, boolean>>({})

const isTavernProvider = (p: ApiProvider) =>
  p.id === TAVERN_PROVIDER_ID || /deepseektavern\.com/i.test(p.baseUrl || '')

// 酒馆专属大模型已在页面顶部账户区域统一管理，供应商列表只展示其他自定义 API
const visibleProviders = computed(() => store.providers.filter(p => !isTavernProvider(p)))

const maskedKey = (key: string) => {
  if (!key) return ''
  if (key.length <= 10) return '****'
  return `${key.slice(0, 4)}****${key.slice(-4)}`
}

const formatMeta = (fmt: string) => FORMATS.find(f => f.value === fmt) || FORMATS[0]

const defaultProvider = (): ApiProvider => ({
  id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  name: '自定义 API',
  format: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: '',
  enabled: true,
})

const loadProviders = async () => {
  loading.value = true
  try {
    if (!isTauri) {
      loading.value = false
      return
    }
    const res = await invoke<ProviderStore>('pt_list_providers')
    store.providers = res.providers || []
    store.activeId = res.activeId || store.providers[0]?.id || ''
    const tp = store.providers.find(p => isTavernProvider(p))
    if (tp?.model) applyModel.value = tp.model
  } catch (e: any) {
    toast.error('加载 API 配置失败: ' + String(e))
  } finally {
    loading.value = false
  }
}

const saveAll = async () => {
  saving.value = true
  try {
    if (!isTauri) return
    if (!store.activeId && store.providers.length > 0) store.activeId = store.providers[0].id
    const normalized: ProviderStore = {
      activeId: store.activeId,
      providers: store.providers.map(p => ({ ...p, isDefault: p.id === store.activeId })),
    }
    await invoke('pt_save_providers', { store: normalized })
    toast.success('API 配置已保存')
  } catch (e: any) {
    toast.error('保存失败: ' + String(e))
  } finally {
    saving.value = false
  }
}

const applyActiveToSt = async () => {
  const id = store.activeId
  if (!id) return
  applying[id] = true
  try {
    if (!isTauri) return
    await saveAll()
    const provider = store.providers.find(p => p.id === id)
    const notes = provider && isTavernProvider(provider)
      ? await invoke<string[]>('pt_apply_to_st')
      : await invoke<string[]>('pt_apply_provider_to_st', { id })
    toast.success('已应用到 SillyTavern：' + (notes[0] || '完成'))
  } catch (e: any) {
    toast.error('应用失败: ' + String(e))
  } finally {
    applying[id] = false
  }
}

const testProvider = async (p: ApiProvider) => {
  if (!isTauri) return
  if (!p.baseUrl) { toast.error('请先填写 API 端点'); return }
  testing[p.id] = true
  try {
    const result = await invoke<{ ok: boolean; msg: string; models: string[] }>('pt_test_provider', { provider: p })
    if (result.ok) {
      toast.success(result.msg || '连接成功')
      if (result.models?.length) modelLists[p.id] = result.models
    } else {
      toast.error(result.msg || '连接失败')
    }
  } catch (e: any) {
    toast.error('测试失败: ' + String(e))
  } finally {
    testing[p.id] = false
  }
}

const fetchModels = async (p: ApiProvider) => {
  if (!isTauri) return
  if (!p.baseUrl) { toast.error('请先填写 API 端点'); return }
  fetchingModels[p.id] = true
  try {
    const models = await invoke<string[]>('pt_fetch_provider_models', { provider: p })
    modelLists[p.id] = models
    if (models.length === 0) toast.info('端点未返回模型列表，可手动输入模型名')
    else toast.success(`获取到 ${models.length} 个模型`)
  } catch (e: any) {
    toast.error('获取模型列表失败: ' + String(e))
  } finally {
    fetchingModels[p.id] = false
  }
}

const addProvider = () => {
  store.providers.push(defaultProvider())
}

const removeProvider = (p: ApiProvider) => {
  const idx = store.providers.findIndex(x => x.id === p.id)
  if (idx < 0) return
  store.providers.splice(idx, 1)
  if (store.activeId === p.id) store.activeId = store.providers[0]?.id || ''
}

const activeProvider = computed(() => store.providers.find(p => p.id === store.activeId))

interface PtAccountInfo {
  loggedIn: boolean
  username: string
  displayName: string
  balanceUsd: number
  expiresAt: number
  hasApiKey: boolean
  apiKeyMasked: string
}

const account = ref<PtAccountInfo | null>(null)
const accountLoading = ref(false)
const loginForm = reactive({ username: '', password: '' })
const loggingIn = ref(false)
const applyModel = ref('deepseek-tavern-v2-pro-ooc')
const modelApplying = ref(false)
const modelApplyNotes = ref<string[]>([])

const tavernProvider = computed(() => store.providers.find(p => isTavernProvider(p)))

const chatModelOptions = computed(() => {
  const opts = [...CHAT_MODELS]
  const cur = tavernProvider.value?.model || applyModel.value
  if (cur && !opts.some(o => o.value === cur)) {
    opts.unshift({ value: cur, label: `${cur}（当前）` })
  }
  return opts
})

// SillyTavern 自动集成设置（未登录时灰显锁定，登录后激活）
const ptCfg = reactive<PixelTavernConfig>({
  autoApplyApi: true,
  autoApplyTts: true,
  autoApplyImage: true,
  applyTheme: true,
  preferredModel: 'deepseek-tavern-v2-pro-ooc',
  ttsModel: 'tavern-speech-2.8-turbo',
  imageModel: 'gpt-image-2.6-flare',
  ttsVoice: 'female-tianmei',
})
const ptCfgLoading = ref(true)
const ptCfgSaving = ref(false)
const ptCfgApplying = ref(false)
const ptApplyNotes = ref<string[]>([])

const loadPtCfg = async () => {
  if (!isTauri) { ptCfgLoading.value = false; return }
  try {
    const res = await invoke<PixelTavernConfig>('pt_get_pixel_tavern_config')
    Object.assign(ptCfg, res)
    if (res.preferredModel && !tavernProvider.value?.model) applyModel.value = res.preferredModel
  } catch (e) {
    console.error(e)
  } finally {
    ptCfgLoading.value = false
  }
}

const persistPixelTavernConfig = async () => {
  ptCfg.preferredModel = applyModel.value
  await invoke('pt_save_pixel_tavern_config', { config: ptCfg })
}

/** 将当前选中的酒馆专属大模型同步到供应商配置并设为当前 */
const syncTavernProviderSelection = async () => {
  let tp = store.providers.find(p => isTavernProvider(p))
  if (!tp) {
    tp = {
      id: TAVERN_PROVIDER_ID,
      name: '酒馆专属大模型',
      format: 'openai',
      baseUrl: 'https://deepseektavern.com/v1',
      apiKey: '',
      model: applyModel.value,
      enabled: true,
      isDefault: true,
    }
    store.providers.unshift(tp)
  }
  tp.format = 'openai'
  tp.baseUrl = tp.baseUrl || 'https://deepseektavern.com/v1'
  tp.model = applyModel.value
  tp.enabled = true
  store.activeId = tp.id
  const normalized: ProviderStore = {
    activeId: store.activeId,
    providers: store.providers.map(p => ({ ...p, isDefault: p.id === store.activeId })),
  }
  await invoke('pt_save_providers', { store: normalized })
}

const savePtCfg = async () => {
  if (!isTauri) return
  if (!account.value?.loggedIn) {
    toast.info('请先登录像素酒馆账号后使用自动集成')
    return
  }
  ptCfgSaving.value = true
  try {
    await persistPixelTavernConfig()
    toast.success('自动集成设置已保存')
  } catch (e: any) {
    toast.error('保存失败: ' + String(e))
  } finally {
    ptCfgSaving.value = false
  }
}

const applyPtCfg = async () => {
  if (!isTauri) return
  if (!account.value?.loggedIn) {
    toast.info('请先登录像素酒馆账号后使用自动集成')
    return
  }
  ptCfgApplying.value = true
  ptApplyNotes.value = []
  modelApplyNotes.value = []
  try {
    await persistPixelTavernConfig()
    await syncTavernProviderSelection()
    const notes = await invoke<string[]>('pt_apply_to_st')
    ptApplyNotes.value = notes || []
    modelApplyNotes.value = notes || []
    toast.success('已应用到当前选中的酒馆版本')
  } catch (e: any) {
    toast.error('应用失败: ' + (typeof e === 'string' ? e : e?.message || String(e)))
  } finally {
    ptCfgApplying.value = false
  }
}

const loadAccount = async () => {
  if (!isTauri) return
  accountLoading.value = true
  try {
    account.value = await invoke<PtAccountInfo>('pt_session_status')
  } catch (e) {
    console.error(e)
  } finally {
    accountLoading.value = false
  }
}

const doLogin = async () => {
  if (!loginForm.username.trim() || !loginForm.password) {
    toast.error('请输入账号和密码')
    return
  }
  loggingIn.value = true
  try {
    const info = await invoke<PtAccountInfo>('pt_login', {
      username: loginForm.username.trim(),
      password: loginForm.password,
    })
    account.value = info
    loginForm.password = ''
    toast.success('登录成功！已自动生成 launch-tavern-chat 密钥，请选择模型并应用到 SillyTavern')
    await loadProviders()
    const tp = store.providers.find(p => isTavernProvider(p))
    if (tp?.model) applyModel.value = tp.model
    else applyModel.value = 'deepseek-tavern-v2-pro-ooc'

  } catch (e: any) {
    toast.error('登录失败: ' + (typeof e === 'string' ? e : e?.message || String(e)))
  } finally {
    loggingIn.value = false
  }
}

const doLogout = async () => {
  if (!isTauri) return
  await invoke('pt_logout')
  account.value = null
  toast.success('已退出登录')
}

const openWebRegister = async () => {
  if (!isTauri) { window.open('https://chat.xstavern.com/', '_blank'); return }
  try {
    await invoke('pt_open_web_window', { url: 'https://chat.xstavern.com/', title: '像素酒馆', label: 'pixel-tavern-web' })
  } catch (e: any) {
    toast.error('打开网页失败: ' + String(e))
  }
}

const openSiteLink = (url: string) => {
  if (!isTauri) { window.open(url, '_blank'); return }
  openUrl(url).catch(() => { window.open(url, '_blank') })
}

/** 登录后：选择模型 → 直接应用到 SillyTavern（无需填写 API 地址和密钥） */
const applyTavernModel = async () => {
  if (!isTauri) return
  if (!account.value?.loggedIn) {
    toast.error('请先登录像素酒馆账号')
    return
  }
  modelApplying.value = true
  modelApplyNotes.value = []
  ptApplyNotes.value = []
  try {
    // 找到或创建酒馆专属大模型供应商（登录时 backend 已写入 launch-tavern-chat 密钥）
    await syncTavernProviderSelection()
    await persistPixelTavernConfig()
    const notes = await invoke<string[]>('pt_apply_to_st')
    modelApplyNotes.value = notes || []
    ptApplyNotes.value = notes || []
    toast.success(`已将 ${applyModel.value} 应用到 SillyTavern`)
  } catch (e: any) {
    toast.error('应用失败: ' + (typeof e === 'string' ? e : e?.message || String(e)))
  } finally {
    modelApplying.value = false
  }
}

onMounted(() => {
  loadProviders()
  loadAccount()
  loadPtCfg()
})
</script>

<template>
  <div class="flex flex-col gap-4 pb-4">
    <!-- Header -->
    <div class="shrink-0 px-4 py-5 rounded-2xl flex items-center justify-between flex-wrap gap-3"
      style="background: linear-gradient(135deg, rgba(34, 26, 20, 0.95), rgba(45, 31, 20, 0.9)); border: 1px solid rgba(180, 140, 100, 0.2);">
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-xl flex items-center justify-center" style="background: rgba(230, 180, 34, 0.14);">
          <PhKey :size="22" style="color: #e6b422;" weight="duotone" />
        </div>
        <div>
          <h1 class="text-xl font-bold" style="font-family: Georgia, 'Times New Roman', serif; color: #e6b422;">
            API 连接配置
          </h1>
          <p class="text-xs mt-0.5" style="color: #a08060;">
            支持多个 API 供应商：OpenAI Chat Completions / OpenAI Responses / Anthropic / Google。
            酒馆专属大模型为默认首选，可随时切换。
          </p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button class="px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all active:scale-95"
          :disabled="saving"
          style="background: linear-gradient(135deg, #8b6914, #d4a017); color: #fdf4dc; box-shadow: 0 0 16px rgba(230, 180, 34, 0.2);"
          @click="saveAll">
          <PhFloppyDisk :size="15" /> {{ saving ? '保存中...' : '保存配置' }}
        </button>
      </div>
    </div>

    <!-- 像素酒馆账户（登录/注册集成） -->
    <div class="shrink-0 rounded-2xl p-5 space-y-3"
      style="background: rgba(27, 32, 28, 0.86); border: 2px solid #4d5045; box-shadow: 3px 3px 0 rgba(5,7,6,.92);">
      <div class="flex items-center gap-2">
        <PhUserCircle :size="20" style="color: #e5b65b;" weight="duotone" />
        <h2 class="text-base font-bold" style="color: #e5b65b;">像素酒馆账户（与酒馆专属大模型同一账号）</h2>
      </div>

      <div class="rounded-lg px-3 py-2 text-[11px] leading-relaxed" style="background: #121714; border: 1px solid #263c2a; color: #aaa994;">
        你可以用相同的账号密码登录「酒馆专属大模型网站」，查看 token 消耗和模型定价；网站的模型 API 还能接入其他应用，比如 Tavo、SillyTavern、Cherry Studio 等。网址：<a href="https://deepseektavern.com" style="color: #e5b65b;" @click.prevent="openSiteLink('https://deepseektavern.com')">https://deepseektavern.com</a>　找回密钥：<a href="https://deepseektavern.com/reset" style="color: #e5b65b;" @click.prevent="openSiteLink('https://deepseektavern.com/reset')">https://deepseektavern.com/reset</a>
      </div>

      <div v-if="accountLoading" class="text-sm py-2" style="color: #aaa994;">正在检查登录状态...</div>

      <template v-else-if="account?.loggedIn">
        <div class="rounded-xl p-4 space-y-2" style="background: #121714; border: 2px solid #263c2a;">
          <div class="flex items-center justify-between text-sm">
            <span style="color: #aaa994;">当前账号</span>
            <span class="font-bold" style="color: #74a66d;">{{ account.displayName || account.username }}</span>
          </div>
          <div class="flex items-center justify-between text-sm">
            <span style="color: #aaa994;">账户余额</span>
            <span class="font-bold font-mono" style="color: #e5b65b;">${{ (account.balanceUsd ?? 0).toFixed(2) }}</span>
          </div>
          <div class="flex items-center justify-between text-sm">
            <span style="color: #aaa994;">酒馆大模型 API Key（自动生成）</span>
            <span v-if="account.hasApiKey" class="font-mono text-xs" style="color: #74a66d;">{{ account.apiKeyMasked }} ✓</span>
            <span v-else class="text-xs" style="color: #c15849;">未获取，请重新登录或到主站令牌管理创建</span>
          </div>
        </div>

        <!-- 登录后：直接选择模型并应用到 SillyTavern，无需填写 API 和密钥 -->
        <div class="rounded-xl p-4 space-y-2.5" style="background: #121714; border: 2px solid #4d5045;">
          <div class="flex items-center gap-2 text-sm font-bold" style="color: #e5b65b;">
            <PhSparkle :size="16" /> 选择酒馆专属大模型并应用到 SillyTavern
          </div>
          <div class="flex gap-2 flex-wrap items-center">
            <select v-model="applyModel"
              class="flex-1 min-w-[240px] px-3 py-2.5 rounded-lg text-sm outline-none"
              style="background: #1b201c; border: 2px solid #4d5045; color: #eee7d5;">
              <option v-for="m in chatModelOptions" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
            <button class="px-4 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 active:scale-95 disabled:opacity-50"
              :disabled="modelApplying || !account.hasApiKey"
              style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
              @click="applyTavernModel">
              <PhLightning :size="15" /> {{ modelApplying ? '应用中...' : '应用此模型到 SillyTavern' }}
            </button>
          </div>
          <div class="text-[11px] leading-relaxed" style="color: #7f8a7a;">
            登录后已自动生成 <code style="color:#e5b65b;">launch-tavern-chat</code> 密钥并写入酒馆专属大模型供应商，直接选模型点「应用」即可，无需再填写 API 地址与密钥；TTS、图片生成与主题会自动一同配置。
          </div>
          <div v-if="modelApplyNotes.length" class="rounded-lg p-2.5 text-[11px] space-y-1"
            style="background: #1b201c; border: 1px solid #263c2a; color: #aaa994;">
            <div v-for="(n, i) in modelApplyNotes" :key="i">✓ {{ n }}</div>
          </div>
          <div class="flex items-center gap-2 pt-0.5">
            <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"
              style="background: rgba(193, 88, 73, 0.15); color: #c15849; border: 2px solid rgba(193, 88, 73, 0.4);"
              @click="doLogout">
              <PhSignOut :size="13" /> 退出登录
            </button>
            <span class="text-[11px] ml-auto" style="color: #74796d;">当前供应商密钥由账号自动管理</span>
          </div>
        </div>
      </template>

      <template v-else>
        <p class="text-xs" style="color: #aaa994;">
          登录后自动配置酒馆专属大模型 API（自动创建 <code style="color:#e5b65b;">launch-tavern-chat</code> 密钥并写入下方供应商与 SillyTavern），无需繁琐配置。没有账号？点击右侧「网页注册」。
        </p>
        <div class="flex gap-2 flex-wrap items-center">
          <input v-model="loginForm.username" placeholder="用户名" @keydown.enter="doLogin"
            class="px-3 py-2 rounded-lg text-sm outline-none w-44"
            style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;" />
          <input v-model="loginForm.password" type="password" placeholder="密码" @keydown.enter="doLogin"
            class="px-3 py-2 rounded-lg text-sm outline-none w-44"
            style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;" />
          <button class="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 active:scale-95 disabled:opacity-50"
            :disabled="loggingIn"
            style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
            @click="doLogin">
            <PhSignIn :size="15" /> {{ loggingIn ? '登录中...' : '登录' }}
          </button>
          <button class="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 active:scale-95"
            style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;"
            @click="openWebRegister">
            <PhGlobe :size="15" style="color: #e5b65b;" /> 网页注册
          </button>
        </div>
      </template>
    </div>

    <!-- SillyTavern 自动集成（未登录时灰显锁定，登录后激活） -->
    <div class="relative rounded-2xl p-5 space-y-3 transition-all duration-300"
      :style="{
        background: 'rgba(27, 32, 28, 0.86)',
        border: '2px solid #4d5045',
        boxShadow: '3px 3px 0 rgba(5,7,6,.92)',
        opacity: account?.loggedIn ? 1 : 0.42,
        filter: account?.loggedIn ? 'none' : 'grayscale(0.65)',
      }">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2">
          <PhGear :size="20" style="color: #e5b65b;" weight="duotone" />
          <h2 class="text-base font-bold" style="color: #e5b65b;">SillyTavern 自动集成</h2>
        </div>
        <span v-if="account?.loggedIn" class="text-[11px] font-bold flex items-center gap-1" style="color: #74a66d;">
          <PhCheckCircle :size="14" /> 已激活
        </span>
        <span v-else class="text-[11px] font-bold flex items-center gap-1 px-2 py-0.5 rounded-full"
          style="background: rgba(255,255,255,.06); color: #9aa093; border: 1px solid rgba(180,180,170,.2);">
          🔒 登录后激活
        </span>
      </div>

      <div v-if="ptCfgLoading" class="text-sm py-2" style="color: #aaa994;">加载中...</div>
      <fieldset v-else :disabled="!account?.loggedIn" class="space-y-3 border-0 p-0 m-0 min-w-0">
        <label class="flex items-center justify-between text-sm cursor-pointer">
          <span style="color: #eee7d5;">启动酒馆时自动应用聊天 API（酒馆专属大模型优先）</span>
          <input type="checkbox" v-model="ptCfg.autoApplyApi" />
        </label>
        <label class="flex items-center justify-between text-sm cursor-pointer">
          <span style="color: #eee7d5;">自动配置 TTS 语音合成模型</span>
          <input type="checkbox" v-model="ptCfg.autoApplyTts" />
        </label>
        <label class="flex items-center justify-between text-sm cursor-pointer">
          <span style="color: #eee7d5;">自动配置图片生成模型</span>
          <input type="checkbox" v-model="ptCfg.autoApplyImage" />
        </label>
        <label class="flex items-center justify-between text-sm cursor-pointer">
          <span style="color: #eee7d5;">应用「像素酒馆」SillyTavern 主题皮肤</span>
          <input type="checkbox" v-model="ptCfg.applyTheme" />
        </label>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label class="text-[11px] block mb-1" style="color: #aaa994;">默认聊天模型</label>
            <select v-model="applyModel" class="w-full px-2.5 py-2 rounded-lg text-xs outline-none"
              style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
              <option v-for="m in chatModelOptions" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
          </div>
          <div>
            <label class="text-[11px] block mb-1" style="color: #aaa994;">TTS 模型</label>
            <select v-model="ptCfg.ttsModel" class="w-full px-2.5 py-2 rounded-lg text-xs outline-none"
              style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
              <option v-for="m in TTS_MODELS" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
          </div>
          <div>
            <label class="text-[11px] block mb-1" style="color: #aaa994;">TTS 默认音色</label>
            <select v-model="ptCfg.ttsVoice" class="w-full px-2.5 py-2 rounded-lg text-xs outline-none"
              style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
              <option v-for="m in TTS_VOICES" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
          </div>
          <div>
            <label class="text-[11px] block mb-1" style="color: #aaa994;">图片生成模型</label>
            <select v-model="ptCfg.imageModel" class="w-full px-2.5 py-2 rounded-lg text-xs outline-none"
              style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
              <option v-for="m in IMAGE_MODELS" :key="m.value" :value="m.value">{{ m.label }}</option>
            </select>
          </div>
        </div>

        <div class="flex gap-2 pt-1">
          <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
            style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;"
            @click="savePtCfg">
            <PhCheckCircle :size="14" style="color: #74a66d;" /> {{ ptCfgSaving ? '保存中...' : '保存设置' }}
          </button>
          <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
            :disabled="ptCfgApplying"
            style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
            @click="applyPtCfg">
            <PhLightning :size="14" /> {{ ptCfgApplying ? '应用中...' : '立即应用到 SillyTavern' }}
          </button>
        </div>
        <div v-if="ptApplyNotes.length" class="rounded-lg p-3 text-[11px] space-y-1"
          style="background: #121714; border: 2px solid #263c2a; color: #aaa994;">
          <div v-for="(n, i) in ptApplyNotes" :key="i">✓ {{ n }}</div>
        </div>
        <p class="text-[10px]" style="color: #74796d;">
          说明：应用后会在 SillyTavern 里自动配置聊天 API、OpenAI 兼容 TTS（tavern-speech）、图片生成（像素酒馆生图端点）与像素酒馆主题皮肤；
          同时给内置 SillyTavern 打上「自定义生图端点」补丁。启动酒馆时会按开关自动重新应用。
        </p>
      </fieldset>

      <!-- 未登录时遮罩锁定 -->
      <div v-if="!account?.loggedIn && !accountLoading" class="absolute inset-0 rounded-2xl cursor-not-allowed z-10"
        title="登录像素酒馆账号后激活"
        @click="toast.info('请先登录像素酒馆账号后使用 SillyTavern 自动集成')"></div>
    </div>

    <!-- Active provider banner -->
    <div v-if="activeProvider" class="shrink-0 px-4 py-3 rounded-xl flex items-center justify-between flex-wrap gap-2"
      style="background: rgba(39, 174, 96, 0.08); border: 1px solid rgba(39, 174, 96, 0.25);">
      <div class="flex items-center gap-2 text-sm" style="color: #82e0aa;">
        <PhStar :size="16" weight="fill" />
        当前 SillyTavern 使用的 API：<b>{{ activeProvider.name }}</b>
        <span style="color: #9e7a5c;">({{ formatMeta(activeProvider.format).label }} · {{ activeProvider.model || '未设置模型' }})</span>
      </div>
      <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
        :disabled="applying[activeProvider.id]"
        style="background: rgba(39, 174, 96, 0.2); color: #82e0aa; border: 1px solid rgba(39, 174, 96, 0.4);"
        @click="applyActiveToSt">
        <PhPlugs :size="14" /> {{ applying[activeProvider.id] ? '应用中...' : '应用到 SillyTavern' }}
      </button>
    </div>

    <!-- Provider list -->
    <div v-if="loading" class="text-center py-10" style="color: #a08060;">正在加载 API 配置...</div>
    <div v-else class="space-y-4">
      <div v-for="p in visibleProviders" :key="p.id" class="rounded-2xl p-5 space-y-3 transition-all"
        :style="{
          background: p.id === store.activeId ? 'rgba(42, 30, 20, 0.72)' : 'rgba(26, 20, 16, 0.6)',
          border: p.id === store.activeId ? '1px solid rgba(230, 180, 34, 0.45)' : '1px solid rgba(180, 140, 100, 0.15)',
        }">
        <!-- row 1: name + format + active -->
        <div class="flex items-center gap-3 flex-wrap">
          <input v-model="p.name" class="px-3 py-2 rounded-lg text-sm font-bold outline-none flex-1 min-w-[160px]"
            style="background: rgba(18, 14, 10, 0.7); border: 1px solid rgba(180, 140, 100, 0.2); color: #e6b422;" />
          <select v-model="p.format" class="px-3 py-2 rounded-lg text-sm outline-none"
            style="background: rgba(18, 14, 10, 0.7); border: 1px solid rgba(180, 140, 100, 0.25); color: #d4a574;">
            <option v-for="f in FORMATS" :key="f.value" :value="f.value">{{ f.label }}</option>
          </select>
          <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all"
            :style="p.id === store.activeId
              ? { background: 'rgba(230, 180, 34, 0.22)', color: '#e6b422', border: '1px solid rgba(230, 180, 34, 0.5)' }
              : { background: 'rgba(42, 30, 20, 0.6)', color: '#a08060', border: '1px solid rgba(180, 140, 100, 0.2)' }"
            @click="store.activeId = p.id">
            <PhStar :size="13" :weight="p.id === store.activeId ? 'fill' : 'regular'" />
            {{ p.id === store.activeId ? '当前使用中' : '设为当前' }}
          </button>
          <button v-if="store.providers.length > 1" class="p-2 rounded-lg transition-colors"
            style="color: #c15849; background: rgba(193, 88, 73, 0.1);" title="删除此供应商"
            @click="removeProvider(p)">
            <PhTrash :size="15" />
          </button>
        </div>

        <div class="text-[11px]" style="color: #7a5c44;">{{ formatMeta(p.format).hint }}</div>

        <!-- row 2: base url -->
        <div>
          <label class="text-xs font-medium block mb-1" style="color: #a08060;">API 端点 (Base URL)</label>
          <input v-model="p.baseUrl" :placeholder="formatMeta(p.format).placeholder"
            class="w-full px-3 py-2 rounded-lg text-sm outline-none"
            style="background: rgba(18, 14, 10, 0.7); border: 1px solid rgba(180, 140, 100, 0.2); color: #d4a574;" />
        </div>

        <!-- row 3: key -->
        <div>
          <label class="text-xs font-medium block mb-1" style="color: #a08060;">API Key</label>
          <div class="flex gap-2">
            <input :type="showKeys[p.id] ? 'text' : 'password'" v-model="p.apiKey" placeholder="sk-..."
              class="flex-1 px-3 py-2 rounded-lg text-sm outline-none font-mono"
              style="background: rgba(18, 14, 10, 0.7); border: 1px solid rgba(180, 140, 100, 0.2); color: #d4a574;" />
            <button class="px-2.5 rounded-lg" style="background: rgba(42, 30, 20, 0.6); color: #a08060; border: 1px solid rgba(180, 140, 100, 0.15);"
              @click="showKeys[p.id] = !showKeys[p.id]">
              <component :is="showKeys[p.id] ? PhEyeSlash : PhEye" :size="15" />
            </button>
          </div>
          <div v-if="p.apiKey" class="text-[10px] mt-1" style="color: #6b5344;">已填: {{ maskedKey(p.apiKey) }}</div>
        </div>

        <!-- row 4: model -->
        <div>
          <label class="text-xs font-medium block mb-1" style="color: #a08060;">模型</label>
          <div class="flex gap-2">
            <input v-model="p.model" :list="'model-list-' + p.id" placeholder="输入模型名，或点击右侧获取模型列表"
              class="flex-1 px-3 py-2 rounded-lg text-sm outline-none font-mono"
              style="background: rgba(18, 14, 10, 0.7); border: 1px solid rgba(180, 140, 100, 0.2); color: #d4a574;" />
            <datalist :id="'model-list-' + p.id">
              <option v-for="m in (modelLists[p.id] || [])" :key="m" :value="m" />
            </datalist>
            <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1 whitespace-nowrap"
              :disabled="fetchingModels[p.id]"
              style="background: rgba(42, 30, 20, 0.6); color: #d4a574; border: 1px solid rgba(180, 140, 100, 0.2);"
              @click="fetchModels(p)">
              <PhArrowCounterClockwise :size="13" :class="{ 'animate-spin': fetchingModels[p.id] }" />
              {{ fetchingModels[p.id] ? '获取中' : '获取模型' }}
            </button>
          </div>
          <div v-if="modelLists[p.id]?.length" class="mt-2 flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            <button v-for="m in modelLists[p.id].slice(0, 60)" :key="m"
              class="px-2 py-0.5 rounded text-[10px] font-mono transition-colors"
              :style="p.model === m
                ? { background: 'rgba(230, 180, 34, 0.25)', color: '#e6b422', border: '1px solid rgba(230, 180, 34, 0.5)' }
                : { background: 'rgba(42, 30, 20, 0.5)', color: '#a08060', border: '1px solid rgba(180, 140, 100, 0.15)' }"
              @click="p.model = m">{{ m }}</button>
          </div>
        </div>

        <!-- row 5: actions -->
        <div class="flex items-center gap-2 flex-wrap pt-1">
          <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
            :disabled="testing[p.id]"
            style="background: rgba(42, 30, 20, 0.6); color: #d4a574; border: 1px solid rgba(180, 140, 100, 0.25);"
            @click="testProvider(p)">
            <PhLightning :size="14" /> {{ testing[p.id] ? '测试中...' : '测试连接' }}
          </button>
          <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
            :disabled="applying[p.id]"
            style="background: rgba(42, 30, 20, 0.6); color: #d4a574; border: 1px solid rgba(180, 140, 100, 0.25);"
            @click="store.activeId = p.id; applyActiveToSt()">
            <PhPlugs :size="14" /> 应用此 API 到 SillyTavern
          </button>
          <label class="ml-auto flex items-center gap-2 text-xs cursor-pointer" style="color: #a08060;">
            <input type="checkbox" v-model="p.enabled" />
            启用（出现在酒馆聊天可选列表）
          </label>
        </div>
      </div>

      <!-- Add provider -->
      <button class="w-full py-5 rounded-2xl flex flex-col items-center justify-center gap-1.5 transition-all hover:scale-[1.005] active:scale-[0.995]"
        style="background: rgba(42, 30, 20, 0.5); color: #d4a574; border: 1.5px dashed rgba(180, 140, 100, 0.45);"
        @click="addProvider">
        <span class="text-sm font-bold flex items-center gap-2"><PhPlus :size="17" style="color: #e5b65b;" /> 添加 API 供应商</span>
        <span class="text-[11px]" style="color: #8a6e54;">支持 OpenAI Chat Completions / OpenAI Responses / Anthropic / Google Gemini，添加后可随时切换</span>
      </button>

      <div class="text-[11px] leading-relaxed px-1 pb-4" style="color: #6b5344;">
        · 点击「保存配置」后会同步写入启动器配置；点击「应用到 SillyTavern」会把该供应商写入当前选中酒馆版本的 settings.json / secrets.json。<br />
        · 每次启动酒馆时也会按设置自动应用当前 API（可在「像素酒馆介绍」页的集成设置里开关）。<br />
        · Anthropic / Google 如果填写的是官方端点，会使用 ST 原生 Claude / Gemini 渠道；填写代理地址则自动走 ST 的反向代理模式。<br />
        · 提示：OpenAI Responses 格式可在内置 DeepTavern 中使用；SillyTavern 端会以 OpenAI 兼容 custom 模式写入。
      </div>
    </div>
  </div>
</template>
