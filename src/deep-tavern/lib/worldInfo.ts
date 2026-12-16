// ─────────────────────────────────────────────────────────────────────────────
// 世界书数据归一化
//
// 同时兼容两种数据来源：
//   1. SillyTavern 外部世界书：{ entries: { "0": { key, keysecondary, disable, order, position: 0|1|2|3|4 } } }
//   2. 角色卡 V2/V3 内嵌 character_book：{ entries: [{ keys, secondary_keys, enabled, insertion_order,
//      position: "before_char"|"after_char", extensions: { position, depth, role, probability } }] }
// ─────────────────────────────────────────────────────────────────────────────

export interface NormalizedWorldInfoEntry {
  uid: number | string
  key: string[]
  keysecondary: string[]
  comment: string
  content: string
  constant: boolean
  selective: boolean
  order: number
  disable: boolean
  position: number
  depth?: number
  role?: number
  probability: number
  selectiveLogic?: number
  [k: string]: unknown
}

export interface NormalizedWorldInfoFile {
  entries: Record<string, NormalizedWorldInfoEntry>
  [k: string]: unknown
}

function toStrArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(x => String(x)).filter(Boolean)
  if (typeof v === 'string') return v.split(/[,，;；]/).map(s => s.trim()).filter(Boolean)
  return []
}

function mapPosition(rawPos: unknown): number | undefined {
  if (typeof rawPos === 'number' && Number.isFinite(rawPos)) return rawPos
  if (typeof rawPos === 'string') {
    switch (rawPos.toLowerCase()) {
      case 'before_char': return 0
      case 'after_char': return 1
      case 'antop': return 2
      case 'anbottom': return 3
      case 'atdepth':
      case '@d': return 4
    }
  }
  return undefined
}

export function normalizeWorldInfoEntry(raw: Record<string, unknown>, fallbackUid: number | string = 0): NormalizedWorldInfoEntry {
  const ext = (raw.extensions && typeof raw.extensions === 'object')
    ? (raw.extensions as Record<string, unknown>)
    : {}

  const enabled = raw.enabled
  const disable = raw.disable !== undefined
    ? Boolean(raw.disable)
    : (enabled !== undefined ? !Boolean(enabled) : false)

  const order = raw.order ?? raw.insertion_order ?? raw.insertionOrder
  const position = mapPosition(raw.position) ?? mapPosition(ext.position) ?? 0
  const depth = raw.depth ?? ext.depth
  const role = raw.role ?? ext.role
  const probability = raw.probability ?? ext.probability
  const selectiveLogic = raw.selectiveLogic ?? ext.selectiveLogic
  const key = toStrArray(raw.key ?? raw.keys)
  const keysecondary = toStrArray(raw.keysecondary ?? raw.secondary_keys ?? raw.secondaryKeys)

  // 归一化后统一使用 SillyTavern 外部世界书的字段名
  const rest: Record<string, unknown> = { ...raw }
  delete rest.keys
  delete rest.secondary_keys
  delete rest.secondaryKeys
  delete rest.enabled
  delete rest.insertion_order
  delete rest.insertionOrder

  return {
    ...rest,
    uid: (raw.uid as number | string | undefined) ?? fallbackUid,
    key,
    keysecondary,
    comment: typeof raw.comment === 'string' ? raw.comment : (typeof raw.name === 'string' ? raw.name : ''),
    content: typeof raw.content === 'string' ? raw.content : '',
    constant: Boolean(raw.constant),
    selective: raw.selective !== undefined
      ? Boolean(raw.selective)
      : (raw.keysecondary !== undefined || raw.secondary_keys !== undefined || selectiveLogic !== undefined),
    order: typeof order === 'number' ? order : 100,
    disable,
    position,
    depth: typeof depth === 'number' ? depth : undefined,
    role: typeof role === 'number' ? role : undefined,
    probability: typeof probability === 'number' ? probability : 100,
    selectiveLogic: typeof selectiveLogic === 'number' ? selectiveLogic : undefined,
  }
}

/** 把任意世界书 / character_book 内容归一化为 { entries: { uid: entry } } */
export function normalizeWorldInfoFile(raw: Record<string, unknown> | null | undefined): NormalizedWorldInfoFile | null {
  if (!raw || typeof raw !== 'object') return null
  const out: NormalizedWorldInfoFile = { ...raw, entries: {} }
  const entriesRaw = raw.entries

  if (Array.isArray(entriesRaw)) {
    entriesRaw.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        const entry = normalizeWorldInfoEntry(item as Record<string, unknown>, idx)
        out.entries[String(entry.uid ?? idx)] = entry
      }
    })
  } else if (entriesRaw && typeof entriesRaw === 'object') {
    for (const [uid, item] of Object.entries(entriesRaw as Record<string, unknown>)) {
      if (item && typeof item === 'object') {
        out.entries[uid] = normalizeWorldInfoEntry(item as Record<string, unknown>, uid)
      }
    }
  }
  return out
}
