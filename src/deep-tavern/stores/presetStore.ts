// ─────────────────────────────────────────────────────────────────────────────
// 预设 Store（DeepTavern）
//
// 职责：
//   1. 列出所有可用的预设文件（OpenAI Settings、TextGen Settings 等）
//   2. 当前选中的预设（用于 sampling 参数注入和 prompt 模板装配）
//      - 优先级：用户手动覆盖 > 角色卡 extensions.deep_tavern_preset > 内存中已选
//   3. 读取/编辑/保存某个预设
//   4. 提供采样参数和 prompt 列表的便捷访问
//
// 与 chatStore 协作：
//   - chatStore.sendMessage 从 presetState.samplingParams 读取 temperature 等参数
//   - chatStore.buildApiMessages 可以参考 presetState.promptOrder 决定 prompt 装配顺序
// ─────────────────────────────────────────────────────────────────────────────

import { reactive, computed, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { characterState } from './characterStore'

/** 预设面板可见性 — 共享 ref 绕开 props 不同步 Bug */
export const presetPanelVisible = ref(false)

/** 预设文件元信息（与 Rust PresetFile 对应） */
export interface PresetFileSummary {
  fileName: string
  category: string
  size: number
  modifiedMs: number | null
}

/** 「不使用预设」 */
export const NO_PRESET = ''

/** 预设标识：category + fileName */
export interface PresetRef {
  category: string
  fileName: string
}

/** 把 PresetRef 转成 store 内部的 selectedKey 字符串：`category::fileName` */
export function refToKey(ref: PresetRef): string {
  return `${ref.category}::${ref.fileName}`
}
export function keyToRef(key: string): PresetRef | null {
  if (!key) return null
  const idx = key.indexOf('::')
  if (idx < 0) return null
  return {
    category: key.slice(0, idx),
    fileName: key.slice(idx + 2),
  }
}

interface PresetState {
  /** 所有可用预设（按修改时间倒序） */
  list: PresetFileSummary[]
  /** 当前选中预设 key：'' 表示无 */
  selectedKey: string
  /** 当前预设的完整 JSON 内容（解析后） */
  currentContent: Record<string, unknown> | null
  /** 当前内容是否被改动（待保存） */
  dirty: boolean
  loading: boolean
  saving: boolean
  error: string
}

export const presetState = reactive<PresetState>({
  list: [],
  selectedKey: NO_PRESET,
  currentContent: null,
  dirty: false,
  loading: false,
  saving: false,
  error: '',
})

/** 当前选中预设的引用 */
export const currentRef = computed<PresetRef | null>(() => keyToRef(presetState.selectedKey))

/** 显示用的预设名（去掉 .json） */
export const currentDisplayName = computed(() => {
  const r = currentRef.value
  if (!r) return ''
  return r.fileName.replace(/\.json$/i, '')
})

/** 从当前预设里抽取的常用 sampling 参数（带兜底） */
export const samplingParams = computed(() => {
  const c = presetState.currentContent || {}
  const num = (k: string, d: number): number => {
    const v = c[k]
    return typeof v === 'number' && Number.isFinite(v) ? v : d
  }
  return {
    temperature: num('temperature', 0.8),
    top_p: num('top_p', 0.95),
    top_k: num('top_k', 0),
    frequency_penalty: num('frequency_penalty', 0),
    presence_penalty: num('presence_penalty', 0),
    max_tokens: num('openai_max_tokens', num('max_tokens', 4096)),
    /** 上下文长度（tokens），用于裁剪历史消息 */
    max_context: num('openai_max_context', num('max_context', 16384)),
  }
})

/** 当前预设里的 prompt 列表（OpenAI 类型预设才有；其他类型为空） */
export const promptList = computed<Array<Record<string, unknown>>>(() => {
  const c = presetState.currentContent
  if (!c) return []
  const arr = c.prompts
  return Array.isArray(arr) ? (arr as Array<Record<string, unknown>>) : []
})

/** 拉取预设列表 */
interface RawPresetFile {
  file_name?: string
  fileName?: string
  category: string
  size: number
  modified_ms?: number | null
  modifiedMs?: number | null
}

export async function fetchPresetList(): Promise<void> {
  presetState.loading = true
  try {
    // 后端 PresetFile 序列化为 snake_case（file_name / modified_ms），这里统一映射为 camelCase
    const raw = await invoke<RawPresetFile[]>('list_presets')
    presetState.list = raw.map(r => ({
      fileName: String(r.file_name ?? r.fileName ?? ''),
      category: r.category,
      size: r.size,
      modifiedMs: r.modified_ms ?? r.modifiedMs ?? null,
    }))
    presetState.error = ''
  } catch (e) {
    presetState.error = String(e)
    presetState.list = []
  } finally {
    presetState.loading = false
  }
}

/**
 * 选择某个预设：传 '' 表示清空
 */
/** 递增 token：快速切换预设时丢弃过期读取结果，避免把 A 的内容写到 B */
let _selectToken = 0

export async function selectPreset(key: string): Promise<void> {
  const token = ++_selectToken
  presetState.selectedKey = key
  presetState.dirty = false
  presetState.error = ''

  if (!key) {
    presetState.currentContent = null
    return
  }
  const ref = keyToRef(key)
  if (!ref) {
    presetState.currentContent = null
    return
  }

  presetState.loading = true
  try {
    const text = await invoke<string>('read_preset_file', {
      category: ref.category,
      fileName: ref.fileName,
    })
    if (token !== _selectToken) return
    try {
      presetState.currentContent = JSON.parse(text) as Record<string, unknown>
    } catch (parseErr) {
      presetState.error = `预设 JSON 解析失败：${String(parseErr)}`
      presetState.currentContent = null
    }
  } catch (e) {
    if (token !== _selectToken) return
    presetState.error = String(e)
    presetState.currentContent = null
  } finally {
    if (token === _selectToken) {
      presetState.loading = false
    }
  }
}

/**
 * 与当前角色同步，决定默认选用哪个预设：
 *   1. 角色卡 extensions.deep_tavern_preset = { category, fileName } 优先
 *   2. 否则保留用户已选；首次加载时不自动选择
 */
export async function syncWithCurrentCharacter(): Promise<void> {
  // 列表先确保已加载
  if (presetState.list.length === 0) {
    await fetchPresetList()
  }
  const ext = characterState.fullCharData?.extensions
  const builtin = (ext as Record<string, unknown> | null)?.deep_tavern_preset as
    | PresetRef
    | undefined
  if (builtin && builtin.category && builtin.fileName) {
    // 检查列表里是否真的存在
    const found = presetState.list.find(
      p => p.category === builtin.category && p.fileName === builtin.fileName,
    )
    if (found) {
      await selectPreset(refToKey(builtin))
      return
    }
  }
  // 角色卡没有内置预设：清空选中（角色切换时调用，不保留上一个角色的预设）
  if (presetState.selectedKey !== NO_PRESET) {
    await selectPreset(NO_PRESET)
  }
}

/** 修改当前预设 JSON 的某个字段（顶层键），标记为 dirty */
export function patchField(key: string, value: unknown): void {
  if (!presetState.currentContent) return
  presetState.currentContent[key] = value
  presetState.dirty = true
}

/** 修改当前预设的 prompt 列表（顺序、enabled、内容） */
export function patchPromptList(next: Array<Record<string, unknown>>): void {
  if (!presetState.currentContent) return
  presetState.currentContent.prompts = next
  presetState.dirty = true
}

/** 保存当前预设回原文件（覆盖） */
export async function saveCurrent(saveAsName?: string): Promise<boolean> {
  const ref = currentRef.value
  if (!presetState.currentContent || !ref) return false
  const targetName = saveAsName ?? ref.fileName
  const overwrite = !saveAsName // 「另存为」时不允许覆盖同名
  presetState.saving = true
  try {
    const text = JSON.stringify(presetState.currentContent, null, 2)
    await invoke('save_preset_file', {
      category: ref.category,
      fileName: targetName,
      content: text,
      overwrite,
    })
    presetState.dirty = false
    presetState.error = ''
    await fetchPresetList()
    if (saveAsName && saveAsName !== ref.fileName) {
      presetState.selectedKey = refToKey({ category: ref.category, fileName: saveAsName })
    }
    return true
  } catch (e) {
    presetState.error = String(e)
    return false
  } finally {
    presetState.saving = false
  }
}

/** 删除某个外部预设 */
export async function deletePreset(ref: PresetRef): Promise<boolean> {
  try {
    await invoke('delete_presets', {
      items: [
        {
          file_name: ref.fileName,
          category: ref.category,
          size: 0,
          modified_ms: null,
        },
      ],
    })
    if (presetState.selectedKey === refToKey(ref)) {
      presetState.selectedKey = NO_PRESET
      presetState.currentContent = null
    }
    await fetchPresetList()
    return true
  } catch (e) {
    presetState.error = String(e)
    return false
  }
}
