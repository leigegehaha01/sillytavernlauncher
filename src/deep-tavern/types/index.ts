// ─────────────────────────────────────────────────────────────────────────────
// DeepTavern TypeScript 类型定义
// ─────────────────────────────────────────────────────────────────────────────

/** 角色卡数据 */
export interface DtCharacter {
  /** 角色卡文件名（不含路径） */
  fileName: string
  /** 角色名称 */
  name: string
  /** 角色描述 */
  description: string
  /** 角色开场白 */
  firstMes: string
  /** 角色性格 */
  personality: string
  /** 角色头像 Base64 编码（可能为空串） */
  avatarBase64: string
}

/** 完整 V2 角色卡数据（不依赖 SillyTavern 服务，由 Rust 端 dt_read_character_full 返回） */
export interface DtCharacterFull {
  fileName: string
  name: string
  description: string
  firstMes: string
  personality: string
  scenario: string
  mesExample: string
  systemPrompt: string
  postHistoryInstructions: string
  creatorNotes: string
  tags: string[]
  alternateGreetings: string[]
  /** 角色卡内置的世界书（character_book） */
  characterBook: Record<string, unknown> | null
  /** 关联的外部世界书名称（extensions.world） */
  worldName: string | null
  /** depth_prompt / regex_scripts 等扩展 */
  extensions: Record<string, unknown> | null
  avatarBase64: string
}

/** API Provider 配置 */
export interface ApiProviderConfig {
  /** Provider 唯一标识 key */
  key: string
  /** Provider 显示标签 */
  label: string
  /** API 端点 URL */
  endpoint: string
  /** API Key */
  apiKey: string
  /** 默认模型 */
  model: string
  /** 是否已启用 */
  enabled: boolean
  /** API 格式：openai | responses | anthropic | google */
  format?: string
}

/** 聊天分组（按角色） */
export interface ChatGroup {
  /** 角色文件夹名（如 default_CharName） */
  charFolder: string
  /** 角色名称 */
  charName: string
  /** 该角色下的聊天文件列表 */
  files: ChatFile[]
}

/** 聊天文件 */
export interface ChatFile {
  /** 文件名 */
  fileName: string
  /** 所属角色文件夹 */
  charFolder: string
  /** 文件大小（字节） */
  size: number
  /** 最后修改时间（毫秒时间戳），可能为 null */
  modifiedMs: number | null
}

/** 聊天消息 */
export interface ChatMessage {
  /** 发送者名称 */
  name: string
  /** 是否为用户消息 */
  isUser: boolean
  /** 是否为系统消息 */
  isSystem: boolean
  /** 消息内容 */
  mes: string
  /** 发送时间（ISO 格式或 SillyTavern 格式） */
  sendDate: string
}

/** 流式响应块 */
export interface StreamChunk {
  /** 增量文本 */
  delta: string
  /** 完成原因，可能为 null */
  finishReason: string | null
  /** 所属生成请求 id */
  client_id?: string
}

/** 聊天参数 */
export interface ChatParams {
  /** 温度（0-2） */
  temperature: number
  /** Top-P 采样（0-1） */
  topP: number
  /** 最大生成 token 数 */
  maxTokens: number
  /** 频率惩罚 */
  frequencyPenalty?: number
  /** 存在惩罚 */
  presencePenalty?: number
}

/** 创建聊天结果 */
export interface CreateChatResult {
  /** 角色文件夹名 */
  charFolder: string
  /** 聊天文件名 */
  fileName: string
  /** 角色名称 */
  charName: string
}

/** 世界书摘要（dt_list_world_infos 返回） */
export interface DtWorldInfoSummary {
  /** 世界书名（不含 .json 后缀） */
  name: string
  /** 文件名 foo.json */
  fileName: string
  /** 条目数量 */
  entryCount: number
  /** 文件大小（字节） */
  size: number
  /** 最后修改时间 */
  modifiedMs: number | null
}

/** 世界书条目（按 SillyTavern 1.18 wi 规范的常用字段） */
export interface WorldInfoEntry {
  /** 唯一 id（在文件内通常是数字字符串 key） */
  uid?: number | string
  /** 触发关键词 */
  key?: string[]
  /** 次级关键词（与主关键词同时命中才触发） */
  keysecondary?: string[]
  /** 注释 / 标题 */
  comment?: string
  /** 内容（注入到 prompt 的文本） */
  content?: string
  /** 是否常驻（不依赖关键词） */
  constant?: boolean
  /** 是否禁用 */
  disable?: boolean
  /** 注入位置：0=before_char, 1=after_char, 2=ANTop, 3=ANBottom, 4=@D */
  position?: number
  /** 优先顺序 */
  order?: number
  /** 概率 */
  probability?: number
  /** 选择性逻辑：0=AND ANY, 1=NOT ALL, 2=NOT ANY, 3=AND ALL */
  selectiveLogic?: number
  /** 其他字段保留 */
  [key: string]: unknown
}

/** 世界书完整内容（{entries: { [id]: WorldInfoEntry }} 结构） */
export interface WorldInfoFile {
  entries: Record<string, WorldInfoEntry>
  [key: string]: unknown
}
