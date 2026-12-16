import { reactive, computed } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import type { DtCharacter, DtCharacterFull } from '../types'
import { normalizeWorldInfoFile } from '../lib/worldInfo'

export interface CharacterState {
  characters: DtCharacter[]
  selectedCharacter: DtCharacter | null
  /** 完整角色卡数据（V2 spec），由 Rust 端直接解析 PNG tEXt chunk 获得 */
  fullCharData: DtCharacterFull | null
  /**
   * SillyTavern 完整角色卡数据（V2 spec）— ST API 返回的原始结构
   * 用于兼容旧 chatStore 引用；优先级低于 fullCharData
   */
  stCharData: Record<string, unknown> | null
  /** 角色关联的世界书数据（character_book 或外部 world JSON） */
  stWorldInfo: Record<string, unknown> | null
  /** SillyTavern 是否可用 */
  stAvailable: boolean
  loading: boolean
  error: string
}

export const characterState = reactive<CharacterState>({
  characters: [],
  selectedCharacter: null,
  fullCharData: null,
  stCharData: null,
  stWorldInfo: null,
  stAvailable: false,
  loading: false,
  error: '',
})

export const charactersList = computed(() => characterState.characters)
export const currentCharacter = computed(() => characterState.selectedCharacter)
export const avatarUrl = computed(() => {
  if (!characterState.selectedCharacter) return ''
  const base64 = characterState.selectedCharacter.avatarBase64
  if (!base64) return ''
  if (base64.startsWith('data:')) return base64
  return `data:image/png;base64,${base64}`
})

/** 检测 SillyTavern 服务是否可用 */
export async function checkStAvailable() {
  try {
    characterState.stAvailable = await invoke<boolean>('dt_check_st_available')
  } catch {
    characterState.stAvailable = false
  }
}

/** 通过 SillyTavern API 获取完整角色卡数据（作为 fallback 增强） */
async function fetchStCharData(avatarUrl: string): Promise<Record<string, unknown> | null> {
  if (!characterState.stAvailable) return null
  try {
    return await invoke<Record<string, unknown>>('dt_proxy_st_api', {
      path: '/api/characters/get',
      body: { avatar_url: avatarUrl },
    })
  } catch (e) {
    console.warn('[characterStore] ST API 获取角色卡失败:', e)
    return null
  }
}

/** 通过 SillyTavern API 获取世界书数据 */
async function fetchStWorldInfo(worldName: string): Promise<Record<string, unknown> | null> {
  if (!characterState.stAvailable || !worldName) return null
  try {
    return await invoke<Record<string, unknown>>('dt_proxy_st_api', {
      path: '/api/worldinfo/get',
      body: { name: worldName },
    })
  } catch (e) {
    console.warn('[characterStore] ST API 获取世界书失败:', e)
    return null
  }
}

/** 通过本地 Rust 命令读取世界书 JSON（不经过 ST 服务） */
async function fetchLocalWorldInfo(worldName: string): Promise<Record<string, unknown> | null> {
  if (!worldName) return null
  try {
    return await invoke<Record<string, unknown>>('dt_read_world_info', {
      worldName,
    })
  } catch (e) {
    console.warn('[characterStore] 本地读取世界书失败:', e)
    return null
  }
}

/** 递增 token：快速切换角色时丢弃旧请求的过期结果 */
let _selectToken = 0

export async function fetchCharacters() {
  characterState.loading = true
  try {
    // 检查 ST 是否可用（仅作为信息提示，不影响角色卡读取）
    await checkStAvailable()
    characterState.characters = await invoke<DtCharacter[]>('dt_list_characters')
    characterState.error = ''
  } catch (e) {
    characterState.error = String(e)
  } finally {
    characterState.loading = false
  }
}

export async function selectCharacter(char: DtCharacter) {
  const token = ++_selectToken
  characterState.selectedCharacter = char
  characterState.fullCharData = null
  characterState.stCharData = null
  characterState.stWorldInfo = null

  if (!char.fileName) return

  // 第一优先：直接通过 Rust 解析 PNG，获取完整 V2 数据（不依赖 ST 服务）
  try {
    const full = await invoke<DtCharacterFull>('dt_read_character_full', {
      fileName: char.fileName,
    })
    if (token !== _selectToken) return
    characterState.fullCharData = full
    console.info('[characterStore] 已加载完整角色卡:', {
      name: full.name,
      hasDescription: !!full.description,
      hasSystemPrompt: !!full.systemPrompt,
      hasScenario: !!full.scenario,
      hasMesExample: !!full.mesExample,
      hasCharacterBook: !!full.characterBook,
      worldName: full.worldName,
      alternateGreetingsCount: full.alternateGreetings.length,
    })

    // 同步到 stCharData 形态，兼容 chatStore 中现有的读取逻辑
    characterState.stCharData = {
      data: {
        name: full.name,
        description: full.description,
        first_mes: full.firstMes,
        personality: full.personality,
        scenario: full.scenario,
        mes_example: full.mesExample,
        system_prompt: full.systemPrompt,
        post_history_instructions: full.postHistoryInstructions,
        creator_notes: full.creatorNotes,
        tags: full.tags,
        alternate_greetings: full.alternateGreetings,
        character_book: full.characterBook,
        extensions: full.extensions,
      },
    }

    // 角色卡内置世界书（V2 character_book 数组结构 → 归一化为 ST 世界书结构）
    if (full.characterBook) {
      characterState.stWorldInfo = normalizeWorldInfoFile(full.characterBook as Record<string, unknown>) as Record<string, unknown> | null
    }

    // 关联外部世界书：先尝试本地文件，再尝试 ST API
    if (full.worldName) {
      let world = await fetchLocalWorldInfo(full.worldName)
      if (!world && characterState.stAvailable) {
        world = await fetchStWorldInfo(full.worldName)
      }
      if (token !== _selectToken) return
      if (world) {
        // 如果同时存在内置 character_book 和外部 world，外部 world 优先（与 ST 行为一致）
        characterState.stWorldInfo = (normalizeWorldInfoFile(world) ?? world) as Record<string, unknown>
        console.info('[characterStore] 已加载外部世界书:', full.worldName)
      } else {
        console.warn('[characterStore] 外部世界书未找到:', full.worldName)
      }
    }
  } catch (e) {
    console.error('[characterStore] 本地解析角色卡失败，回退到 ST API:', e)
    // 兜底：尝试通过 ST API
    if (characterState.stAvailable) {
      const stData = await fetchStCharData(char.fileName)
      if (token !== _selectToken) return
      if (stData) {
        characterState.stCharData = stData
        const data = stData.data as Record<string, unknown> | undefined
        const extensions = data?.extensions as Record<string, unknown> | undefined
        const worldName = extensions?.world as string | undefined
        if (worldName) {
          const stWorld = await fetchStWorldInfo(worldName)
          if (token !== _selectToken) return
          characterState.stWorldInfo = (normalizeWorldInfoFile(stWorld) ?? stWorld) as Record<string, unknown> | null
        }
        const charBook = data?.character_book as Record<string, unknown> | undefined
        if (charBook && !characterState.stWorldInfo) {
          characterState.stWorldInfo = normalizeWorldInfoFile(charBook) as Record<string, unknown> | null
        }
      }
    }
  }
  if (token !== _selectToken) return

  // 通知世界书 store 同步选中（角色卡 worldName 优先 / 否则内置 character_book）
  // 动态导入避免循环依赖
  try {
    const { syncWithCurrentCharacter } = await import('./worldInfoStore')
    await syncWithCurrentCharacter()
  } catch (e) {
    console.warn('[characterStore] 同步世界书 store 失败:', e)
  }
}

export function clearSelection() {
  _selectToken++
  characterState.selectedCharacter = null
  characterState.fullCharData = null
  characterState.stCharData = null
  characterState.stWorldInfo = null
}

/**
 * 保存当前角色卡的 extensions 字段（部分合并写入 PNG tEXt chunk）。
 *
 * 用途示例：写入 `deep_tavern_preset = { category, fileName }` 标记角色卡内置预设。
 *
 * @param extensionsPatch 待合并到 extensions 中的字段（深合并语义由后端实现，前端只需传补丁）
 */
export async function saveCharacterCard(
  extensionsPatch: Record<string, unknown>,
): Promise<boolean> {
  const char = characterState.selectedCharacter
  if (!char || !char.fileName) {
    characterState.error = '当前未选择角色卡，无法保存'
    return false
  }

  try {
    await invoke<void>('dt_save_character_extensions', {
      fileName: char.fileName,
      extensionsPatch,
    })

    // 重新加载完整角色卡数据以同步前端状态
    const full = await invoke<DtCharacterFull>('dt_read_character_full', {
      fileName: char.fileName,
    })
    characterState.fullCharData = full

    // 同步 stCharData 中的 extensions（保持其它子字段不变）
    if (characterState.stCharData) {
      const data = (characterState.stCharData.data ?? {}) as Record<string, unknown>
      data.extensions = full.extensions
      ;(characterState.stCharData as Record<string, unknown>).data = data
    } else {
      characterState.stCharData = {
        data: {
          name: full.name,
          description: full.description,
          first_mes: full.firstMes,
          personality: full.personality,
          scenario: full.scenario,
          mes_example: full.mesExample,
          system_prompt: full.systemPrompt,
          post_history_instructions: full.postHistoryInstructions,
          creator_notes: full.creatorNotes,
          tags: full.tags,
          alternate_greetings: full.alternateGreetings,
          character_book: full.characterBook,
          extensions: full.extensions,
        },
      }
    }
    characterState.error = ''
    return true
  } catch (e) {
    characterState.error = `保存角色卡失败: ${String(e)}`
    console.error('[characterStore] saveCharacterCard 失败:', e)
    return false
  }
}
