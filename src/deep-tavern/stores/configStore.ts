import { reactive, computed } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import type { ApiProviderConfig } from '../types'

export type ConnectionStatus = 'checking' | 'connected' | 'disconnected'

/** 固定模型选项：Pro / Low / XHigh */
export interface ModelOption {
  id: string       // 实际发给 API 的 model 字段
  label: string    // 显示名
  desc: string     // 简短描述
}

export const FIXED_MODEL_OPTIONS: ModelOption[] = [
  { id: 'deepseek-tavern-v2-pro-ooc',   label: 'OOC',   desc: '推荐模式 · 破限/角色外对话' },
  { id: 'deepseek-tavern-v2-pro',      label: 'Pro',   desc: '均衡模式' },
  { id: 'deepseek-tavern-v2-pro-low',  label: 'Low',   desc: '自由创作' },
  { id: 'deepseek-tavern-v2-pro-xhigh', label: 'XHigh', desc: '严谨模式' },
]

/** 余额信息 */
export interface BalanceInfo {
  success: boolean
  balance: number
  lowBalance: boolean
  error: string
}

export interface ConfigState {
  providers: ApiProviderConfig[]
  /** 当前可用的模型选项（固定 3 个 + API 动态拉取） */
  models: string[]
  /** 是否使用动态模型列表（API 拉取） */
  useDynamicModels: boolean
  /** 动态模型列表（从 /v1/models 拉取） */
  dynamicModels: string[]
  selectedProviderKey: string
  selectedModel: string
  connected: boolean
  /** 三态连接状态 */
  connectionStatus: ConnectionStatus
  loading: boolean
  error: string
  /** 心跳定时器 ID */
  _healthTimer: ReturnType<typeof setInterval> | null
  /** API Key 是否已填入（非空且非 masked） */
  hasApiKey: boolean
  /** 余额信息 */
  balance: BalanceInfo
  /** 余额加载中 */
  balanceLoading: boolean
}

export const configState = reactive<ConfigState>({
  providers: [],
  models: FIXED_MODEL_OPTIONS.map(m => m.id),
  useDynamicModels: false,
  dynamicModels: [],
  selectedProviderKey: '',
  selectedModel: FIXED_MODEL_OPTIONS[0].id, // 默认 OOC（推荐）
  connected: false,
  connectionStatus: 'disconnected',
  loading: false,
  error: '',
  _healthTimer: null,
  hasApiKey: false,
  balance: { success: false, balance: -1, lowBalance: false, error: '' },
  balanceLoading: false,
})

export const activeProvider = computed(() =>
  configState.providers.find(p => p.key === configState.selectedProviderKey) || null
)

export const endpoint = computed(() => activeProvider.value?.endpoint || '')
export const apiKey = computed(() => activeProvider.value?.apiKey || '')

/** 当前选中模型的显示标签 */
export const selectedModelLabel = computed(() => {
  const opt = FIXED_MODEL_OPTIONS.find(m => m.id === configState.selectedModel)
  return opt?.label || configState.selectedModel
})

/** 当前可选模型列表（根据模式切换） */
export const availableModels = computed(() => {
  const provider = activeProvider.value
  if (configState.useDynamicModels && configState.dynamicModels.length > 0) {
    return configState.dynamicModels
  }
  if (provider && provider.key !== 'deepseek_tavern') {
    const list = provider.model ? [provider.model] : []
    for (const m of configState.dynamicModels) {
      if (!list.includes(m)) list.push(m)
    }
    return list.length > 0 ? list : FIXED_MODEL_OPTIONS.map(m => m.id)
  }
  return FIXED_MODEL_OPTIONS.map(m => m.id)
})

/** 获取模型显示名（固定选项优先显示标签，动态列表直接显示 ID） */
export function getModelDisplayName(id: string): string {
  const opt = FIXED_MODEL_OPTIONS.find(m => m.id === id)
  if (opt) return `${opt.label} — ${opt.desc}`
  return id
}

export async function fetchApiConfig() {
  configState.loading = true
  configState.connectionStatus = 'checking'
  try {
    configState.providers = await invoke<ApiProviderConfig[]>('dt_get_api_config')

    // 自动选中第一个 enabled 的 provider
    const enabled = configState.providers.find(p => p.enabled)
    const target = enabled || configState.providers[0]

    if (target) {
      configState.selectedProviderKey = target.key
      // 检测 API Key 是否已填入且非 masked
      configState.hasApiKey = !!(target.apiKey && !target.apiKey.includes('*'))

      if (configState.hasApiKey) {
        configState.connected = true
        configState.connectionStatus = 'connected'
      } else {
        configState.connected = false
        configState.connectionStatus = 'disconnected'
      }

      // 模型列表默认固定 3 个（仅酒馆专属模型）；其它供应商使用其配置的模型
      configState.models = FIXED_MODEL_OPTIONS.map(m => m.id)
      if (target.model) {
        configState.selectedModel = target.model
      } else if (target.key === 'deepseek_tavern') {
        configState.selectedModel = FIXED_MODEL_OPTIONS[0].id
      } else {
        configState.selectedModel = target.model || ''
      }
    } else {
      configState.connected = false
      configState.connectionStatus = 'disconnected'
      configState.hasApiKey = false
    }
    configState.error = ''
  } catch (e) {
    configState.error = String(e)
    configState.connected = false
    configState.connectionStatus = 'disconnected'
    configState.hasApiKey = false
  } finally {
    configState.loading = false
  }
}

/** 从 API 动态拉取可用模型列表 */
export async function fetchDynamicModels() {
  if (!endpoint.value || !configState.hasApiKey) return
  try {
    const list = await invoke<string[]>('dt_get_models', {
      endpoint: endpoint.value,
      apiKey: apiKey.value,
      apiFormat: activeProvider.value?.format || 'openai',
    })
    configState.dynamicModels = list
    // 如果当前选中的固定模型不在动态列表中，切换到动态列表时自动选第一个
    if (configState.useDynamicModels && list.length > 0 && !list.includes(configState.selectedModel)) {
      configState.selectedModel = list[0]
    }
  } catch (e) {
    configState.error = String(e)
    configState.dynamicModels = []
  }
}

/** 切换固定/动态模型模式 */
export function toggleDynamicModels(useDynamic: boolean) {
  configState.useDynamicModels = useDynamic
  if (useDynamic) {
    // 切换到动态模式时自动拉取模型
    fetchDynamicModels()
    configState.models = configState.dynamicModels.length > 0 ? configState.dynamicModels : FIXED_MODEL_OPTIONS.map(m => m.id)
  } else {
    // 切回固定模式：保留当前仍是固定模型的选择，只有不在固定列表时才回退到默认
    configState.models = FIXED_MODEL_OPTIONS.map(m => m.id)
    if (!configState.models.includes(configState.selectedModel)) {
      configState.selectedModel = FIXED_MODEL_OPTIONS[0].id
    }
  }
}

/** 查询余额 */
export async function fetchBalance() {
  if (!endpoint.value || !configState.hasApiKey) return
  configState.balanceLoading = true
  try {
    const info = await invoke<BalanceInfo>('dt_get_balance', {
      endpoint: endpoint.value,
      apiKey: apiKey.value,
    })
    configState.balance = info
  } catch (e) {
    configState.balance = {
      success: false,
      balance: -1,
      lowBalance: false,
      error: String(e),
    }
  } finally {
    configState.balanceLoading = false
  }
}

export function selectProvider(key: string) {
  configState.selectedProviderKey = key
  const provider = configState.providers.find(p => p.key === key)

  if (provider) {
    configState.hasApiKey = !!(provider.apiKey && !provider.apiKey.includes('*'))
    configState.connected = configState.hasApiKey
    configState.connectionStatus = configState.hasApiKey ? 'connected' : 'disconnected'
  } else {
    configState.hasApiKey = false
    configState.connected = false
    configState.connectionStatus = 'disconnected'
  }

  // 切换 provider 时重置模型列表/余额，避免把上一个 provider 的模型发给新端点
  configState.balance = { success: false, balance: -1, lowBalance: false, error: '' }
  if (configState.useDynamicModels) {
    configState.dynamicModels = []
    fetchDynamicModels()
    configState.models = FIXED_MODEL_OPTIONS.map(m => m.id)
  } else {
    configState.models = FIXED_MODEL_OPTIONS.map(m => m.id)
  }
  // 非酒馆专属 provider：只有固定模型列表时才尝试匹配其默认模型，否则等动态拉取
  const providerModel = provider?.model || ''
  if (provider?.key !== 'deepseek_tavern' && providerModel) {
    configState.selectedModel = providerModel
  } else if (providerModel && configState.models.includes(providerModel)) {
    configState.selectedModel = providerModel
  } else if (!configState.models.includes(configState.selectedModel)) {
    configState.selectedModel = FIXED_MODEL_OPTIONS[0].id
  }
  if (configState.hasApiKey) fetchBalance()
}

export function selectModel(model: string) {
  configState.selectedModel = model
}

/** 心跳健康检测 */
export async function startHealthCheck() {
  stopHealthCheck()
  await performHealthCheck()
  configState._healthTimer = setInterval(performHealthCheck, 30_000)
}

async function performHealthCheck() {
  if (!endpoint.value || !configState.hasApiKey) {
    configState.connectionStatus = 'disconnected'
    configState.connected = false
    return
  }
  try {
    await invoke<string[]>('dt_get_models', {
      endpoint: endpoint.value,
      apiKey: apiKey.value,
      apiFormat: activeProvider.value?.format || 'openai',
    })
    configState.connectionStatus = 'connected'
    configState.connected = true
  } catch {
    configState.connectionStatus = 'disconnected'
    configState.connected = false
  }
}

export function stopHealthCheck() {
  if (configState._healthTimer) {
    clearInterval(configState._healthTimer)
    configState._healthTimer = null
  }
}
