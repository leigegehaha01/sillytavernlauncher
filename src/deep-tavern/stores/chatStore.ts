import { reactive, computed } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { ChatGroup, ChatMessage, StreamChunk, CreateChatResult, DtCharacter } from '../types'
import { configState, endpoint, apiKey, activeProvider } from './configStore'
import { currentCharacter, characterState } from './characterStore'
import { samplingParams as presetSamplingParams } from './presetStore'

export interface ChatState {
  chatGroups: ChatGroup[]
  messages: ChatMessage[]
  currentCharFolder: string
  currentFileName: string
  streamingText: string
  isGenerating: boolean
  isLoading: boolean
  error: string
  _unlistenChunk: UnlistenFn | null
  _unlistenDone: UnlistenFn | null
  _unlistenError: UnlistenFn | null
  /** P2-09: 最后一条用户消息，用于重试 */
  _lastUserMessage: string
}

export const chatState = reactive<ChatState>({
  chatGroups: [],
  messages: [],
  currentCharFolder: '',
  currentFileName: '',
  streamingText: '',
  isGenerating: false,
  isLoading: false,
  error: '',
  _unlistenChunk: null,
  _unlistenDone: null,
  _unlistenError: null,
  _lastUserMessage: '',
})

/** 当前这次生成的目标聊天（发送时捕获，避免生成中途切换聊天写错文件） */
interface GenerationTarget {
  charFolder: string
  fileName: string
  charName: string
}
let _activeTarget: GenerationTarget | null = null
/** 本次生成的唯一 id，用来过滤旧生成残留的流式事件 */
let _clientId = ''
/** 已经 finalize 过的生成 id，防止重复收尾 */
let _finalizedClientId = ''

function newClientId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`
  }
}

export const currentChatMessages = computed<ChatMessage[]>(() => {
  const all = [...chatState.messages]
  if (chatState.streamingText) {
    all.push({
      name: currentCharacter.value?.name || 'AI',
      isUser: false,
      isSystem: false,
      mes: chatState.streamingText,
      sendDate: new Date().toISOString(),
    })
  }
  return all
})

export const isStreaming = computed(() => chatState.isGenerating)

export async function fetchChatGroups() {
  try {
    chatState.chatGroups = await invoke<ChatGroup[]>('dt_list_chats')
  } catch (e) {
    chatState.error = String(e)
  }
}

function cleanupListeners() {
  if (chatState._unlistenChunk) {
    chatState._unlistenChunk()
    chatState._unlistenChunk = null
  }
  if (chatState._unlistenDone) {
    chatState._unlistenDone()
    chatState._unlistenDone = null
  }
  if (chatState._unlistenError) {
    chatState._unlistenError()
    chatState._unlistenError = null
  }
}

/** 如有正在进行的生成，先取消并收尾（用于切换/新建/清空聊天前） */
async function cancelOngoingGeneration() {
  if (!chatState.isGenerating) return
  if (_clientId && _finalizedClientId !== _clientId) {
    try {
      await invoke('dt_cancel_generation')
    } catch (e) {
      console.error('取消生成失败:', e)
    }
    finalizeStream('cancelled')
  } else {
    // 仍处于发送前准备阶段（监听器/请求尚未建立）
    chatState.isGenerating = false
    chatState.streamingText = ''
    _activeTarget = null
  }
}

export async function loadChat(charFolder: string, fileName: string) {
  await cancelOngoingGeneration()
  chatState.isLoading = true
  try {
    const rawMessages = await invoke<Record<string, unknown>[]>('dt_read_chat', {
      charFolder,
      fileName,
    })
    chatState.messages = rawMessages.map((raw: Record<string, unknown>) => ({
      name: String(raw.name || ''),
      isUser: Boolean(raw.is_user),
      isSystem: Boolean(raw.is_system),
      mes: String(raw.mes || ''),
      sendDate: String(raw.send_date || ''),
    }))
    chatState.currentCharFolder = charFolder
    chatState.currentFileName = fileName
    chatState._lastUserMessage = ''
    chatState.error = ''
  } catch (e) {
    chatState.error = String(e)
  } finally {
    chatState.isLoading = false
  }
}

export async function createChat(charName: string, greeting?: string) {
  await cancelOngoingGeneration()
  try {
    const result = await invoke<Record<string, unknown>>('dt_create_chat', {
      charName,
      greeting: greeting || '',
    })
    // 兼容 snake_case 和 camelCase
    const charFolder = String(result.char_folder ?? result.charFolder ?? '')
    const fileName = String(result.file_name ?? result.fileName ?? '')
    chatState.currentCharFolder = charFolder
    chatState.currentFileName = fileName
    await loadChat(charFolder, fileName)
    return { charFolder, fileName, charName } as CreateChatResult
  } catch (e) {
    chatState.error = String(e)
    throw e
  }
}

/** 把一条用户消息加入本地并持久化到当前聊天文件 */
async function pushAndPersistUserMessage(content: string): Promise<void> {
  const target = _activeTarget
  const userMsg: ChatMessage = {
    name: '用户',
    isUser: true,
    isSystem: false,
    mes: content,
    sendDate: new Date().toISOString(),
  }
  chatState.messages.push(userMsg)

  if (!target) return
  try {
    await invoke('dt_append_message', {
      charFolder: target.charFolder,
      fileName: target.fileName,
      message: {
        name: userMsg.name,
        is_user: userMsg.isUser,
        is_system: userMsg.isSystem,
        mes: userMsg.mes,
        send_date: userMsg.sendDate,
      },
    })
  } catch (e) {
    console.error('保存用户消息失败:', e)
  }
}

/**
 * 发送一条新消息：先持久化用户消息，再请求 AI 流式回复。
 */
export async function sendMessage(content: string) {
  // 同步加锁：防止在 await 窗口内重复进入
  if (chatState.isGenerating) return

  const charFolder = chatState.currentCharFolder
  const fileName = chatState.currentFileName
  if (!charFolder || !fileName) {
    chatState.error = '请先选择或新建一个聊天'
    return
  }

  chatState.isGenerating = true
  chatState.streamingText = ''
  chatState.error = ''
  chatState._lastUserMessage = content
  _activeTarget = {
    charFolder,
    fileName,
    charName: currentCharacter.value?.name || 'AI',
  }

  try {
    await pushAndPersistUserMessage(content)
  } catch (e) {
    console.error('保存用户消息失败:', e)
  }

  // 保存用户消息期间可能被取消（如切换聊天）
  if (!chatState.isGenerating || !_activeTarget) return

  await runGeneration()
}

/** 重试上一次用户消息（不重复插入用户消息） */
export async function retryLast() {
  const lastMsg = chatState._lastUserMessage
  if (!lastMsg || chatState.isGenerating) return
  if (!chatState.currentCharFolder || !chatState.currentFileName) return
  chatState.error = ''
  chatState.isGenerating = true
  chatState.streamingText = ''
  _activeTarget = {
    charFolder: chatState.currentCharFolder,
    fileName: chatState.currentFileName,
    charName: currentCharacter.value?.name || 'AI',
  }
  await runGeneration()
}

/** 真正发起一次生成（调用方负责设置 isGenerating 与 _activeTarget） */
async function runGeneration() {
  const target = _activeTarget
  if (!target) {
    chatState.isGenerating = false
    return
  }

  // 构造 OpenAI 格式的 messages 数组（SillyTavern 风格 prompt 组装）
  let apiMessages: { role: string; content: string; name?: string }[]
  try {
    apiMessages = buildApiMessages(currentCharacter.value)
  } catch (e) {
    chatState.error = `组装提示词失败: ${String(e)}`
    finalizeStream('error')
    return
  }

  // Debug: 打印 prompt 组装结果，方便排查角色卡/世界书是否生效
  console.info('[chatStore] 发送 API messages:', {
    count: apiMessages.length,
    model: configState.selectedModel,
    hasCharacterData: !!characterState.fullCharData,
    characterName: currentCharacter.value?.name,
    messages: apiMessages.map(m => ({
      role: m.role,
      contentLength: m.content.length,
      preview: m.content.slice(0, 80),
    })),
  })

  const clientId = newClientId()
  _clientId = clientId
  _finalizedClientId = ''

  try {
    cleanupListeners()

    chatState._unlistenChunk = await listen<StreamChunk>('dt-stream-chunk', (event) => {
      const payload = event.payload as StreamChunk & { client_id?: string }
      if (payload.client_id && payload.client_id !== _clientId) return
      appendStreamChunk(payload.delta)
    })
    chatState._unlistenDone = await listen('dt-stream-done', (event) => {
      const payload = event.payload as { client_id?: string } | null
      if (payload?.client_id && payload.client_id !== _clientId) return
      finalizeStream('done')
    })
    chatState._unlistenError = await listen<{ error: string; client_id?: string }>('dt-stream-error', (event) => {
      const payload = event.payload
      if (payload.client_id && payload.client_id !== _clientId) return
      chatState.error = payload.error
      finalizeStream('error')
    })

    const sp = presetSamplingParams.value
    const params: Record<string, unknown> = {
      temperature: sp.temperature,
      top_p: sp.top_p,
      max_tokens: sp.max_tokens,
    }
    if (sp.frequency_penalty) params.frequency_penalty = sp.frequency_penalty
    if (sp.presence_penalty) params.presence_penalty = sp.presence_penalty
    if (sp.top_k) params.top_k = sp.top_k

    await invoke('dt_send_message', {
      endpoint: endpoint.value,
      apiKey: apiKey.value,
      model: configState.selectedModel,
      messages: apiMessages,
      params,
      clientId,
      apiFormat: activeProvider.value?.format || 'openai',
    })
  } catch (e) {
    chatState.error = String(e)
    finalizeStream('error')
  }
}

function appendStreamChunk(delta: string) {
  chatState.streamingText += delta
}

type FinalizeReason = 'done' | 'error' | 'cancelled'

async function finalizeStream(reason: FinalizeReason = 'done') {
  if (!_clientId || _finalizedClientId === _clientId) return
  _finalizedClientId = _clientId

  // 清理事件监听
  cleanupListeners()

  const target = _activeTarget
  const text = chatState.streamingText
  // 先同步重置流式状态，避免落盘 await 期间界面重复显示气泡
  chatState.streamingText = ''
  chatState.isGenerating = false
  _activeTarget = null

  // 出错时丢弃截断的半条回复，不写入聊天记录
  if (!text || reason === 'error') return

  const aiMsg: ChatMessage = {
    name: target?.charName || currentCharacter.value?.name || 'AI',
    isUser: false,
    isSystem: false,
    mes: text,
    sendDate: new Date().toISOString(),
  }

  // 仅当当前仍停留在同一个聊天时更新 UI；否则只落盘到原聊天文件
  const stillSameChat = !!target
    && chatState.currentCharFolder === target.charFolder
    && chatState.currentFileName === target.fileName
  if (stillSameChat) {
    chatState.messages.push(aiMsg)
  }

  if (!target) return
  try {
    await invoke('dt_append_message', {
      charFolder: target.charFolder,
      fileName: target.fileName,
      message: {
        name: aiMsg.name,
        is_user: aiMsg.isUser,
        is_system: aiMsg.isSystem,
        mes: aiMsg.mes,
        send_date: aiMsg.sendDate,
      },
    })
  } catch (e) {
    console.error('保存 AI 消息失败:', e)
  }
}

export async function cancelGeneration() {
  try {
    await invoke('dt_cancel_generation')
  } catch (e) {
    console.error('取消生成失败:', e)
  }
  // 后端会立即发 dt-stream-done 收尾；若迟迟没有（理论上不会），这里不做强制收尾以免丢失已生成内容
}

export function clearChat() {
  if (chatState.isGenerating) {
    cancelGeneration()
    finalizeStream('cancelled')
  }
  chatState.messages = []
  chatState.streamingText = ''
  chatState.currentCharFolder = ''
  chatState.currentFileName = ''
  chatState._lastUserMessage = ''
  chatState.error = ''
}

/** P2-09: 清除错误状态 */
export function dismissError() {
  chatState.error = ''
}

/** P2-03: 删除聊天 */
export async function deleteChat(charFolder: string, fileName: string) {
  if (chatState.isGenerating && chatState.currentCharFolder === charFolder && chatState.currentFileName === fileName) {
    await cancelOngoingGeneration()
  }
  try {
    await invoke('dt_delete_chat', { charFolder, fileName })
    for (const group of chatState.chatGroups) {
      const idx = group.files.findIndex(f => f.fileName === fileName)
      if (idx !== -1) {
        group.files.splice(idx, 1)
        break
      }
    }
    chatState.chatGroups = chatState.chatGroups.filter(g => g.files.length > 0)
    if (chatState.currentFileName === fileName) {
      clearChat()
    }
  } catch (e) {
    chatState.error = String(e)
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Prompt 组装（SillyTavern 风格）
// ─────────────────────────────────────────────────────────────────────────────

interface WorldInfoEntry {
  uid?: number
  key: string[]
  keysecondary: string[]
  comment?: string
  content?: string
  constant: boolean
  selective: boolean
  order: number
  disable: boolean
  position: number
  depth?: number
  role?: number
  probability?: number | null
  group?: string
}

function toStrArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(x => String(x)).filter(Boolean)
  if (typeof v === 'string') return v.split(/[,，;；]/).map(s => s.trim()).filter(Boolean)
  return []
}

/**
 * 归一化世界书条目：同时兼容 SillyTavern 外部世界书格式（key/keysecondary/disable/position:0|1）
 * 与角色卡 V2 内嵌 character_book 格式（keys/secondary_keys/enabled/insertion_order/position:"before_char"|"after_char"）。
 */
function normalizeWorldInfoEntry(raw: Record<string, unknown>): WorldInfoEntry {
  const ext = (raw.extensions && typeof raw.extensions === 'object')
    ? (raw.extensions as Record<string, unknown>)
    : {}

  let position: number | undefined
  const rawPos = raw.position ?? ext.position
  if (typeof rawPos === 'number') {
    position = rawPos
  } else if (typeof rawPos === 'string') {
    const p = rawPos.toLowerCase()
    if (p === 'before_char') position = 0
    else if (p === 'after_char') position = 1
    else if (p === 'antop') position = 2
    else if (p === 'anbottom') position = 3
    else if (p === 'atdepth' || p === '@d') position = 4
  }

  const enabled = raw.enabled
  const disable = raw.disable !== undefined ? Boolean(raw.disable) : (enabled !== undefined ? !Boolean(enabled) : false)

  const role = raw.role ?? ext.role
  const depth = raw.depth ?? ext.depth

  const order = raw.order ?? raw.insertion_order ?? raw.insertionOrder
  const prob = raw.probability ?? ext.probability

  const selectiveLogicRaw = raw.selectiveLogic ?? ext.selectiveLogic
  const selective = raw.selective !== undefined
    ? Boolean(raw.selective)
    : (raw.keysecondary !== undefined || raw.secondary_keys !== undefined || selectiveLogicRaw !== undefined)

  return {
    uid: typeof raw.uid === 'number' ? raw.uid : undefined,
    key: toStrArray(raw.key ?? raw.keys),
    keysecondary: toStrArray(raw.keysecondary ?? raw.secondary_keys),
    comment: typeof raw.comment === 'string' ? raw.comment : (typeof raw.name === 'string' ? raw.name : undefined),
    content: typeof raw.content === 'string' ? raw.content : undefined,
    constant: Boolean(raw.constant),
    selective,
    order: typeof order === 'number' ? order : 100,
    disable,
    position: position ?? 0,
    depth: typeof depth === 'number' ? depth : undefined,
    role: typeof role === 'number' ? role : undefined,
    probability: typeof prob === 'number' ? prob : null,
    group: typeof raw.group === 'string' ? raw.group : undefined,
  }
}

function roleName(role: number | undefined): 'system' | 'user' | 'assistant' {
  // SillyTavern 约定：0=system, 1=user, 2=assistant
  if (role === 1) return 'user'
  if (role === 2) return 'assistant'
  return 'system'
}

/**
 * 按照 SillyTavern 的方式组装 API messages 数组
 *
 * 顺序：
 * 1. System prompt（角色 system_prompt 或默认）
 * 2. 世界书常驻条目（position = before_char / 0）
 * 3. 角色描述（description）
 * 4. 角色性格（personality）
 * 5. 场景设定（scenario）
 * 6. 世界书触发条目（根据最近消息中的关键词匹配）
 * 7. 世界书常驻条目（position = after_char / 1）
 * 8. 消息示例（mes_example，作为 assistant/user 对话对）
 * 9. 聊天历史（含 depth prompt 与世界书 @D 深度注入）
 * 10. 世界书 Author Note 顶部/底部条目（position 2/3）
 * 11. Post-history instructions
 */
function buildApiMessages(character: DtCharacter | null): { role: string; content: string; name?: string }[] {
  const msgs: { role: string; content: string; name?: string }[] = []
  const charData = characterState.stCharData?.data as Record<string, unknown> | undefined
  const userName = '用户'
  const charName = character?.name || 'AI'
  const ph = (text: string) => replacePlaceholders(text, charName, userName)

  // ─── 1. System prompt ───────────────────────────────────────────────────
  let systemPrompt = ''
  if (charData?.system_prompt) {
    systemPrompt = String(charData.system_prompt)
  } else if (character?.description) {
    systemPrompt = character.description
  }

  if (systemPrompt) {
    msgs.push({ role: 'system', content: ph(systemPrompt) })
  }

  // ─── 2. 世界书常驻条目（before_char） ───────────────────────────────────
  const worldEntries = getWorldInfoEntries()
  const constants = worldEntries.filter(e => e.constant && !e.disable)
  const beforeEntries = constants.filter(e => e.position === 0)
  beforeEntries.sort((a, b) => a.order - b.order)
  for (const entry of beforeEntries) {
    if (entry.content) {
      msgs.push({ role: 'system', content: ph(entry.content) })
    }
  }

  // ─── 3. 角色描述（如果有 ST 完整数据则从 ST 读） ────────────────────────
  const description = charData?.description
    ? String(charData.description)
    : character?.description || ''
  if (description && !systemPrompt.includes(description)) {
    msgs.push({ role: 'system', content: ph(description) })
  }

  // ─── 4. 角色性格 ────────────────────────────────────────────────────────
  const personality = charData?.personality
    ? String(charData.personality)
    : character?.personality || ''
  if (personality) {
    msgs.push({ role: 'system', content: ph(`性格: ${personality}`) })
  }

  // ─── 5. 场景设定 ────────────────────────────────────────────────────────
  const scenario = charData?.scenario ? String(charData.scenario) : ''
  if (scenario) {
    msgs.push({ role: 'system', content: ph(scenario) })
  }

  // 准备聊天历史（世界书 depth 注入、角色 depth prompt 会插入其中）
  const historyMsgs: { role: string; content: string; name?: string }[] = []
  for (const m of chatState.messages) {
    if (m.isSystem) {
      historyMsgs.push({ role: 'system', content: m.mes })
    } else if (m.isUser) {
      historyMsgs.push({ role: 'user', content: m.mes, name: userName })
    } else {
      historyMsgs.push({ role: 'assistant', content: m.mes, name: charName })
    }
  }
  const insertAtDepth = (content: string, depth: number, role: string) => {
    const insertIdx = Math.max(0, historyMsgs.length - Math.max(0, depth))
    historyMsgs.splice(insertIdx, 0, {
      role,
      content,
      name: role === 'assistant' ? charName : role === 'user' ? userName : undefined,
    })
  }

  // ─── 6. 世界书触发条目（根据最近消息关键词匹配） ────────────────────────
  const triggeredEntries = matchWorldInfoEntries(worldEntries, chatState.messages)
  const afterTriggered: WorldInfoEntry[] = []
  for (const entry of triggeredEntries) {
    if (!entry.content) continue
    if (entry.position === 4) continue // @D 深度注入稍后插入历史
    if (entry.position === 1) { afterTriggered.push(entry); continue }
    if (entry.position === 2 || entry.position === 3) { afterTriggered.push(entry); continue }
    const role = roleName(entry.role)
    msgs.push({
      role,
      content: ph(entry.content),
      name: role === 'assistant' ? charName : role === 'user' ? userName : undefined,
    })
  }

  // ─── 7. 世界书常驻条目（after_char） ────────────────────────────────────
  const afterEntries = constants.filter(e => e.position === 1)
  afterEntries.sort((a, b) => a.order - b.order)
  for (const entry of afterEntries) {
    if (entry.content) {
      msgs.push({ role: 'system', content: ph(entry.content) })
    }
  }

  // ─── 8. 消息示例（mes_example） ─────────────────────────────────────────
  const mesExample = charData?.mes_example ? String(charData.mes_example) : ''
  if (mesExample) {
    const exampleMessages = parseMesExample(mesExample, charName, userName)
    msgs.push(...exampleMessages)
  }

  // ─── 9. Depth prompt ────────────────────────────────────────────────────
  const extensions = charData?.extensions as Record<string, unknown> | undefined
  const depthPrompt = extensions?.depth_prompt as Record<string, unknown> | undefined
  const depthContent = depthPrompt?.prompt ? String(depthPrompt.prompt) : ''
  const depthDepth = typeof depthPrompt?.depth === 'number' ? depthPrompt.depth : 4
  const depthRole = depthPrompt?.role === 'assistant' ? 'assistant'
    : depthPrompt?.role === 'user' ? 'user' : 'system'

  if (depthContent) {
    insertAtDepth(ph(depthContent), depthDepth, depthRole)
  }

  // 世界书 @D 深度注入（常驻 + 触发）
  for (const entry of [...constants, ...triggeredEntries]) {
    if (entry.position !== 4 || !entry.content) continue
    // 触发的已由 triggeredEntries 收集，常驻的只在此处理；避免同一触发条目重复注入
    if (!entry.constant && !triggeredEntries.includes(entry)) continue
    insertAtDepth(ph(entry.content), entry.depth ?? 4, roleName(entry.role))
  }

  // ─── 10. 聊天历史 ────────────────────────────────────────────────────────
  msgs.push(...historyMsgs)

  // 世界书 Author Note 顶部 / 底部（position 2 / 3）
  const anTop = [...constants, ...triggeredEntries].filter(e => !e.disable && e.position === 2 && e.content)
  const anBottom = [...constants, ...triggeredEntries].filter(e => !e.disable && e.position === 3 && e.content)
  const seenAn = new Set<string>()
  for (const entry of anTop) {
    if (!entry.content || seenAn.has(entry.content)) continue
    seenAn.add(entry.content)
    msgs.push({ role: 'system', content: ph(entry.content) })
  }

  // ─── 11. Post-history instructions ──────────────────────────────────────
  const postHistory = charData?.post_history_instructions
    ? String(charData.post_history_instructions)
    : ''
  if (postHistory) {
    msgs.push({ role: 'system', content: ph(postHistory) })
  }

  for (const entry of anBottom) {
    if (!entry.content) continue
    msgs.push({ role: 'system', content: ph(entry.content) })
  }

  return msgs
}

/** 替换 SillyTavern 占位符 */
function replacePlaceholders(text: string, charName: string, userName: string): string {
  return text
    .replace(/\{\{char\}\}/gi, charName)
    .replace(/\{\{user\}\}/gi, userName)
    .replace(/<char>/gi, charName)
    .replace(/<user>/gi, userName)
    .replace(/\{\{model\}\}/gi, 'DeepSeek')
}

/** 从 stWorldInfo 提取并归一化所有条目 */
function getWorldInfoEntries(): WorldInfoEntry[] {
  const entries: WorldInfoEntry[] = []

  const wi = characterState.stWorldInfo
  if (!wi) return entries

  const raw = wi.entries
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        entries.push(normalizeWorldInfoEntry(item as Record<string, unknown>))
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const item of Object.values(raw as Record<string, unknown>)) {
      if (item && typeof item === 'object') {
        entries.push(normalizeWorldInfoEntry(item as Record<string, unknown>))
      }
    }
  }

  return entries
}

/** 根据聊天消息中的关键词匹配世界书条目 */
function matchWorldInfoEntries(
  allEntries: WorldInfoEntry[],
  messages: ChatMessage[],
): WorldInfoEntry[] {
  const matched: WorldInfoEntry[] = []

  // 取最近 10 条消息作为匹配范围
  const recentMessages = messages.slice(-10)
  const recentText = recentMessages.map(m => m.mes).join(' ').toLowerCase()

  for (const entry of allEntries) {
    if (entry.disable || entry.constant) continue // 常驻条目已单独处理
    if (entry.key.length === 0) continue

    // 检查主关键词是否匹配
    const hasPrimaryMatch = entry.key.some(k => {
      const pattern = k.trim().toLowerCase()
      if (!pattern) return false
      return recentText.includes(pattern)
    })

    if (!hasPrimaryMatch) continue

    // 如果启用了选择性激活，还需检查次要关键词
    if (entry.selective && entry.keysecondary.length > 0) {
      const hasSecondaryMatch = entry.keysecondary.some(k => {
        const pattern = k.trim().toLowerCase()
        return !!pattern && recentText.includes(pattern)
      })
      if (!hasSecondaryMatch) continue
    }

    // 概率检查
    if (entry.probability != null && entry.probability < 100) {
      if (Math.random() * 100 > entry.probability) continue
    }

    matched.push(entry)
  }

  // 按 order 排序
  matched.sort((a, b) => a.order - b.order)

  return matched
}

/** 解析 mes_example 中的对话示例 */
function parseMesExample(
  mesExample: string,
  charName: string,
  userName: string,
): { role: string; content: string; name?: string }[] {
  const result: { role: string; content: string; name?: string }[] = []

  // SillyTavern 格式: <START>\n用户: xxx\n角色名: yyy
  const blocks = mesExample.split(/<START>/i)

  for (const block of blocks) {
    const lines = block.trim().split('\n')
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue

      // 匹配 "角色名: 内容" 或 "用户: 内容" 格式
      const colonIdx = trimmed.indexOf(':')
      if (colonIdx === -1) continue

      const speaker = trimmed.substring(0, colonIdx).trim()
      const content = replacePlaceholders(trimmed.substring(colonIdx + 1).trim(), charName, userName)

      if (speaker.toLowerCase() === userName.toLowerCase() || speaker === '{{user}}') {
        result.push({ role: 'user', content, name: userName })
      } else {
        result.push({ role: 'assistant', content, name: charName })
      }
    }
  }

  return result
}
