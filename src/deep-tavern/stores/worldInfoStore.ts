// ─────────────────────────────────────────────────────────────────────────────
// 世界书 Store（DeepTavern）
//
// 职责：
//   1. 列出所有可用的外部世界书（data/default-user/worlds/*.json）
//   2. 当前选中的世界书（用于注入 prompt）
//   3. 读取/编辑/保存某个世界书
//
// 与 characterStore 协作：
//   - characterStore.stWorldInfo 仍然作为「实际生效的世界书 JSON」给 chatStore 用
//   - 当用户在面板里手动切换世界书时，本 store 会同步更新 characterStore.stWorldInfo
//   - syncWithCurrentCharacter() 只在切换角色时调用，会按新角色重置选中（清除手动覆盖）
// ─────────────────────────────────────────────────────────────────────────────

import { reactive, computed } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import type { DtWorldInfoSummary, WorldInfoFile, WorldInfoEntry } from '../types'
import { characterState } from './characterStore'
import { normalizeWorldInfoFile } from '../lib/worldInfo'

/** 「使用角色卡内置世界书」的特殊标识（character_book） */
export const BUILTIN_CHARACTER_BOOK = '__character_book__'
/** 「不使用世界书」 */
export const NO_WORLD_INFO = ''

interface WorldInfoState {
  /** 所有可选的外部世界书摘要 */
  list: DtWorldInfoSummary[]
  /** 当前选中的世界书：'' = 无 / '__character_book__' = 角色卡内置 / 其它 = 外部世界书名 */
  selectedName: string
  /** 当前打开/正在编辑的世界书 JSON（可为内置 character_book 或外部 world） */
  currentContent: WorldInfoFile | null
  /** 当前内容是否已被修改（待保存） */
  dirty: boolean
  loading: boolean
  saving: boolean
  error: string
}

export const wiState = reactive<WorldInfoState>({
  list: [],
  selectedName: NO_WORLD_INFO,
  currentContent: null,
  dirty: false,
  loading: false,
  saving: false,
  error: '',
})

/** 递增 token：快速切换世界书时丢弃过期读取结果 */
let _selectToken = 0

/** 当前世界书的条目数量（计算属性，便于 UI 展示） */
export const currentEntryCount = computed(() => {
  const c = wiState.currentContent
  if (!c?.entries) return 0
  return Object.keys(c.entries).length
})

/** 拉取外部世界书列表 */
export async function fetchWorldInfoList(): Promise<void> {
  wiState.loading = true
  try {
    wiState.list = await invoke<DtWorldInfoSummary[]>('dt_list_world_infos')
    wiState.error = ''
  } catch (e) {
    wiState.error = String(e)
    wiState.list = []
  } finally {
    wiState.loading = false
  }
}

/**
 * 当前角色变化后，自动决定默认选中哪个世界书（会覆盖之前的手动选择）：
 *   1. 角色卡 extensions.world 关联的外部世界书（如果存在于列表中）
 *   2. 否则若角色卡有 character_book，选「内置」
 *   3. 否则不选（清空）
 */
export async function syncWithCurrentCharacter(): Promise<void> {
  const full = characterState.fullCharData
  // 先确保列表已加载
  if (wiState.list.length === 0) {
    await fetchWorldInfoList()
  }

  if (full?.worldName) {
    // 检查列表里是否真的存在
    const found = wiState.list.find(w => w.name === full.worldName)
    if (found) {
      await selectWorldInfo(full.worldName)
      return
    }
  }

  if (full?.characterBook) {
    await selectWorldInfo(BUILTIN_CHARACTER_BOOK)
    return
  }

  // 新角色没有任何世界书：清空选中，避免界面残留上一个角色的世界书
  await selectWorldInfo(NO_WORLD_INFO)
}

/**
 * 选择某个世界书：
 *   - '' / NO_WORLD_INFO：清空（不注入世界书到 prompt）
 *   - BUILTIN_CHARACTER_BOOK：使用当前角色卡的 character_book
 *   - 其它：外部世界书名
 */
export async function selectWorldInfo(name: string): Promise<void> {
  const token = ++_selectToken
  wiState.selectedName = name
  wiState.dirty = false
  wiState.error = ''

  if (name === NO_WORLD_INFO) {
    wiState.currentContent = null
    characterState.stWorldInfo = null
    return
  }

  if (name === BUILTIN_CHARACTER_BOOK) {
    const book = characterState.fullCharData?.characterBook
    if (book) {
      const normalized = normalizeWorldInfoFile(book as Record<string, unknown>) as unknown as WorldInfoFile
      wiState.currentContent = normalized
      characterState.stWorldInfo = normalized as unknown as Record<string, unknown>
    } else {
      wiState.currentContent = null
      characterState.stWorldInfo = null
      wiState.error = '当前角色卡没有内置世界书'
    }
    return
  }

  // 外部世界书：从 Rust 读取 JSON
  wiState.loading = true
  try {
    const json = await invoke<WorldInfoFile>('dt_read_world_info', { worldName: name })
    if (token !== _selectToken) return
    const normalized = normalizeWorldInfoFile(json as unknown as Record<string, unknown>) as unknown as WorldInfoFile
    wiState.currentContent = normalized
    characterState.stWorldInfo = normalized as unknown as Record<string, unknown>
  } catch (e) {
    if (token !== _selectToken) return
    wiState.error = String(e)
    wiState.currentContent = null
    wiState.selectedName = NO_WORLD_INFO
    characterState.stWorldInfo = null
  } finally {
    if (token === _selectToken) {
      wiState.loading = false
    }
  }
}

/** 更新指定条目（不会立即落盘，标记为 dirty） */
export function updateEntry(uid: string, patch: Partial<WorldInfoEntry>): void {
  const c = wiState.currentContent
  if (!c?.entries) return
  const old = c.entries[uid]
  if (!old) return
  c.entries[uid] = { ...old, ...patch }
  wiState.dirty = true
}

/** 新增一条空白条目，返回新 uid（内容未加载成功时不创建，避免覆盖原文件） */
export function addEntry(): string {
  if (!wiState.currentContent) {
    if (wiState.error || !wiState.selectedName) return ''
    wiState.currentContent = { entries: {} }
  }
  const root = wiState.currentContent
  if (!root.entries) root.entries = {}
  // 找一个未使用的数字 uid
  let uid = 0
  while (root.entries[String(uid)] !== undefined) uid += 1
  const key = String(uid)
  root.entries[key] = {
    uid,
    key: [],
    keysecondary: [],
    comment: '新条目',
    content: '',
    constant: false,
    disable: false,
    position: 0,
    order: 100,
    probability: 100,
    selectiveLogic: 0,
  }
  wiState.dirty = true
  return key
}

/** 删除条目 */
export function deleteEntry(uid: string): void {
  const c = wiState.currentContent
  if (!c?.entries) return
  delete c.entries[uid]
  wiState.dirty = true
}

/** 保存当前世界书：
 *  - 选中外部世界书 → 保存到对应 .json
 *  - 选中角色卡内置 → 仅同步内存（角色卡 PNG 改写不在本期）
 */
export async function saveCurrent(saveAsName?: string): Promise<boolean> {
  if (!wiState.currentContent) return false
  const targetName = saveAsName ?? wiState.selectedName
  if (!targetName || targetName === BUILTIN_CHARACTER_BOOK) {
    // 内置 character_book 暂不支持回写到 PNG；仅保留在内存。
    // 提示用户「另存为」外部世界书后再编辑
    wiState.error = '角色卡内置世界书暂不支持直接保存，请使用「另存为」生成外部世界书'
    return false
  }
  if (saveAsName && wiState.list.some(w => w.name === saveAsName)) {
    wiState.error = `同名世界书「${saveAsName}」已存在，请换一个名称`
    return false
  }
  wiState.saving = true
  try {
    await invoke('dt_save_world_info', {
      worldName: targetName,
      content: wiState.currentContent,
    })
    wiState.dirty = false
    wiState.error = ''
    // 重新拉取列表，更新条目数等元信息
    await fetchWorldInfoList()
    // 如果是「另存为」到一个新名字，切换选中
    if (saveAsName && saveAsName !== wiState.selectedName) {
      wiState.selectedName = saveAsName
    }
    return true
  } catch (e) {
    wiState.error = String(e)
    return false
  } finally {
    wiState.saving = false
  }
}

/** 删除外部世界书（不能删 character_book） */
export async function deleteWorldInfo(name: string): Promise<boolean> {
  if (!name || name === BUILTIN_CHARACTER_BOOK) return false
  try {
    await invoke('dt_delete_world_info', { worldName: name })
    if (wiState.selectedName === name) {
      wiState.selectedName = NO_WORLD_INFO
      wiState.currentContent = null
      characterState.stWorldInfo = null
    }
    await fetchWorldInfoList()
    return true
  } catch (e) {
    wiState.error = String(e)
    return false
  }
}
