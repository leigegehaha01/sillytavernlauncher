<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import {
  PhStorefront,
  PhMagnifyingGlass,
  PhDownloadSimple,
  PhX,
  PhArrowsClockwise,
  PhStar,
  PhEye,
  PhBookOpen,
  PhCode,
  PhSliders,
  PhWarning,
  PhCheckCircle,
  PhCaretLeft,
  PhCaretRight,
  PhWrench,
  PhSparkle,
} from '@phosphor-icons/vue'

const isTauri = !!(window as any).__TAURI_INTERNALS__

interface MarketCard {
  slug: string
  name: string
  author: string
  description: string
  tags: string[]
  series?: string
  origin?: string
  category?: string
  nsfw: boolean
  preview_url?: string
  download_count: number
  avg_rating?: number | null
  rating_count?: number
  created_at?: string
}

interface MarketSeries { name: string; count?: number; intro?: string }
interface MarketTag { name: string; count?: number }
interface MarketCategory { name: string; count?: number }

interface MarketResource {
  id: string
  type: string
  title: string
  description: string
  collection?: string
  tags?: string[]
  nsfw?: boolean
  file_name: string
  size: number
  download_count?: number
}

type MarketMode = 'cards' | 'preset' | 'worldbook' | 'regex'

const mode = ref<MarketMode>('cards')
const origin = ref<'original' | 'public'>('original')

// ── 角色卡状态 ──
const cards = ref<MarketCard[]>([])
const total = ref(0)
const page = ref(1)
const totalPages = ref(1)
const loading = ref(false)
const error = ref('')

const sort = ref<'popular' | 'downloads'>('popular')
const categoryFilter = ref('')
const seriesFilter = ref('')
const tagFilter = ref('')
const nsfw = ref(false)
const search = ref('')

const categoryList = ref<MarketCategory[]>([])
const seriesList = ref<MarketSeries[]>([])
const tagList = ref<MarketTag[]>([])
const seriesOpen = ref(false)
const coverMap = reactive<Record<string, string>>({})
const imageErrors = reactive<Record<string, boolean>>({})

// ── 资源（预设/世界书/正则）状态 ──
const resources = ref<MarketResource[]>([])
const resTotal = ref(0)
const resPage = ref(1)
const resTotalPages = ref(1)
const resLoading = ref(false)
const resError = ref('')
const resSearch = ref('')
const importingRes = reactive<Record<string, boolean>>({})
const importedRes = reactive<Record<string, boolean>>({})

const filteredCards = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return cards.value
  return cards.value.filter(c =>
    c.name?.toLowerCase().includes(q)
    || (c.description || '').toLowerCase().includes(q)
    || (c.tags || []).some(t => t.toLowerCase().includes(q))
    || (c.author || '').toLowerCase().includes(q)
  )
})

const filteredResources = computed(() => {
  const q = resSearch.value.trim().toLowerCase()
  if (!q) return resources.value
  return resources.value.filter(r =>
    (r.title || '').toLowerCase().includes(q)
    || (r.description || '').toLowerCase().includes(q)
    || (r.collection || '').toLowerCase().includes(q)
    || (r.tags || []).some(t => t.toLowerCase().includes(q))
    || (r.file_name || '').toLowerCase().includes(q)
  )
})

const balancePrompt = ref<{ balance: number; required: number } | null>(null)
const pendingBalanceAction = ref<null | (() => void)>(null)

const parseBalanceError = (e: any): { balance: number; required: number } | null => {
  const s = typeof e === 'string' ? e : e?.message || String(e)
  const m = s.match(/BALANCE_LOW\|([\d.]+)\|([\d.]+)/)
  if (!m) return null
  return { balance: Number(m[1]) || 0, required: Number(m[2]) || 3 }
}

const errorText = (e: any) => {
  const b = parseBalanceError(e)
  if (b) {
    return `像素酒馆账户余额需大于 ${b.required} 元才能下载或导入角色卡（当前余额 ${b.balance.toFixed(2)} 元）。角色卡本身不收费，充值金额仅用于 Token 消耗，请前往像素酒馆充值后再试。`
  }
  return typeof e === 'string' ? e : e?.message || String(e)
}

const showBalancePrompt = (e: any, retry?: () => void) => {
  const b = parseBalanceError(e)
  if (!b) return false
  balancePrompt.value = b
  pendingBalanceAction.value = retry || null
  return true
}

const openRecharge = async () => {
  balancePrompt.value = null
  const url = 'https://chat.xstavern.com/'
  if (!isTauri) {
    window.open(url, '_blank')
    return
  }
  try {
    await invoke('pt_open_web_window', { url, title: '像素酒馆 · 充值', label: 'pixel-tavern-recharge' })
  } catch (e: any) {
    toast.error('打开像素酒馆失败: ' + errorText(e))
  }
}

const recheckBalance = async () => {
  if (!isTauri) return
  try {
    const info = await invoke<any>('pt_session_status')
    if (!info?.loggedIn) {
      toast.error('像素酒馆登录状态已失效，请先重新登录')
      return
    }
    const bal = Number(info.balanceUsd ?? 0)
    const required = balancePrompt.value?.required ?? 3
    if (bal > required) {
      balancePrompt.value = null
      const act = pendingBalanceAction.value
      pendingBalanceAction.value = null
      toast.success(`余额已满足（当前 ${bal.toFixed(2)} 元），继续操作`)
      if (act) act()
      else toast.info('请重新点击下载或导入按钮')
    } else {
      balancePrompt.value = { balance: bal, required }
      toast.error(`余额仍不足：当前 ${bal.toFixed(2)} 元，需大于 ${required} 元才能下载或导入角色卡`)
    }
  } catch (e: any) {
    toast.error('检查余额失败: ' + errorText(e))
  }
}

const formattedSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const originLabel = computed(() => (origin.value === 'original' ? '原创角色卡' : '公开角色卡'))
const modeLabel: Record<MarketMode, string> = {
  cards: '角色卡',
  preset: '预设',
  worldbook: '世界书',
  regex: '正则',
}

const loadList = async () => {
  if (!isTauri) return
  loading.value = true
  error.value = ''
  try {
    const res = await invoke<any>('pt_market_list', {
      page: page.value,
      sort: sort.value,
      series: seriesFilter.value || null,
      tag: tagFilter.value || null,
      category: categoryFilter.value || null,
      nsfw: nsfw.value,
      origin: origin.value,
    })
    if (res?.success === false) throw new Error(res.message || res.error || '加载失败')
    cards.value = res.cards || []
    total.value = res.total || 0
    totalPages.value = res.total_pages || 1
    loadCovers()
  } catch (e: any) {
    error.value = errorText(e)
    cards.value = []
  } finally {
    loading.value = false
  }
}

/** 封面图需要 Referer=chat.xstavern.com，WebView 直接加载会被防盗链拦截，走 Rust 代理转 dataURL */
const loadCovers = () => {
  if (!isTauri) return
  const queue = cards.value.filter(c => c.preview_url && !coverMap[c.preview_url] && !imageErrors[c.preview_url])
  if (queue.length === 0) return
  const next = () => {
    const card = queue.shift()
    if (!card) return
    const url = card.preview_url!
    invoke<string>('pt_fetch_image', { url })
      .then(dataUrl => { coverMap[url] = dataUrl })
      .catch(() => { imageErrors[url] = true })
      .finally(() => next())
  }
  for (let i = 0; i < 6; i++) next()
}

const loadMeta = async () => {
  if (!isTauri) return
  try {
    const c = await invoke<any>('pt_market_meta', { kind: 'categories', nsfw: nsfw.value, origin: origin.value })
    categoryList.value = c.categories || []
  } catch { categoryList.value = [] }
  try {
    const s = await invoke<any>('pt_market_meta', { kind: 'series', nsfw: nsfw.value, origin: origin.value })
    seriesList.value = s.series || []
  } catch { seriesList.value = [] }
  try {
    const t = await invoke<any>('pt_market_meta', { kind: 'tags', nsfw: nsfw.value, origin: origin.value })
    tagList.value = (t.tags || []).slice(0, 40)
  } catch { tagList.value = [] }
}

const loadResources = async () => {
  if (!isTauri) return
  resLoading.value = true
  resError.value = ''
  try {
    const res = await invoke<any>('pt_resources_list', {
      resourceType: mode.value,
      page: resPage.value,
      nsfw: nsfw.value,
    })
    if (res?.success === false) throw new Error(res.message || res.error || '加载失败')
    resources.value = res.resources || []
    resTotal.value = res.total || 0
    resTotalPages.value = res.total_pages || 1
  } catch (e: any) {
    resError.value = errorText(e)
    resources.value = []
  } finally {
    resLoading.value = false
  }
}

const refresh = () => {
  if (mode.value === 'cards') {
    loadList()
    loadMeta()
  } else {
    loadResources()
  }
}

const goPage = (p: number) => {
  if (p < 1 || p > totalPages.value) return
  page.value = p
  loadList()
}

const goResPage = (p: number) => {
  if (p < 1 || p > resTotalPages.value) return
  resPage.value = p
  loadResources()
}

const changeOrigin = (o: 'original' | 'public') => {
  if (origin.value === o) return
  origin.value = o
  categoryFilter.value = ''
  seriesFilter.value = ''
  tagFilter.value = ''
  page.value = 1
}

watch([sort, seriesFilter, tagFilter, categoryFilter, nsfw], () => {
  if (mode.value !== 'cards') return
  page.value = 1
  loadList()
})
watch(origin, () => {
  page.value = 1
  loadMeta()
  if (mode.value === 'cards') loadList()
  else loadResources()
})
watch(nsfw, () => {
  if (mode.value === 'cards') loadMeta()
  else {
    resPage.value = 1
    loadResources()
  }
})
watch(mode, () => {
  if (mode.value === 'cards') {
    loadList()
    loadMeta()
  } else {
    resPage.value = 1
    loadResources()
  }
})

const toggleTag = (name: string) => {
  tagFilter.value = tagFilter.value === name ? '' : name
}

const openBuild = async () => {
  const url = 'https://cardbuilder.xstavern.com/'
  if (!isTauri) { window.open(url, '_blank'); return }
  try {
    await invoke('pt_open_web_window', { url, title: 'Build · 角色卡制作', label: 'pixel-tavern-build' })
  } catch (e: any) {
    toast.error('打开 Build 失败: ' + errorText(e))
  }
}

// ── 资源导入 ──
const importResource = async (item: MarketResource) => {
  if (!isTauri) return
  importingRes[item.id] = true
  try {
    const res = await invoke<any>('pt_import_resource', {
      id: item.id,
      resourceType: item.type,
      fileName: item.file_name,
      nsfw: nsfw.value || !!item.nsfw,
    })
    importedRes[item.id] = true
    toast.success(res?.message || '导入成功')
  } catch (e: any) {
    toast.error('导入失败: ' + errorText(e))
  } finally {
    importingRes[item.id] = false
  }
}

// ── 角色卡详情 & 导入 ──
const detailCard = ref<MarketCard | null>(null)
const detailRaw = ref<any>(null)
const detailLoading = ref(false)
const importOpts = reactive({ card: true, worldbook: true, regex: true, preset: true })
const importing = ref(false)
const importResult = ref<any>(null)
const importError = ref('')

// ── 已导入状态 / 取消导入 ──
interface MarketImportedRecord {
  slug: string
  cardName?: string
  cardPath?: string
  worldName?: string
  presetName?: string
  importedAt?: number
}
const importedMap = reactive<Record<string, MarketImportedRecord>>({})
const existingCharacterNames = ref<string[]>([])
const unimporting = reactive<Record<string, boolean>>({})

const normalizeCharStem = (s: string) => (s || '').replace(/\s*\(\d+\)\s*$/, '').trim()
const isCardImported = (card: MarketCard) => {
  if (importedMap[card.slug]) return true
  const target = normalizeCharStem(card.name)
  return existingCharacterNames.value.some(n => normalizeCharStem(n) === target)
}
const isDetailImported = computed(() => (detailCard.value ? isCardImported(detailCard.value) : false))

const loadImportedStatus = async () => {
  if (!isTauri) return
  try {
    const res = await invoke<Record<string, MarketImportedRecord>>('pt_market_imported_map')
    Object.keys(importedMap).forEach(k => delete importedMap[k])
    Object.assign(importedMap, res || {})
  } catch {}
  try {
    existingCharacterNames.value = await invoke<string[]>('pt_market_existing_characters')
  } catch {}
}

const unimportCard = async (card: MarketCard) => {
  if (!isTauri || unimporting[card.slug]) return
  unimporting[card.slug] = true
  try {
    const removed = await invoke<string[]>('pt_market_unimport', { slug: card.slug, cardName: card.name })
    delete importedMap[card.slug]
    if (importResult.value && detailCard.value?.slug === card.slug) importResult.value = null
    await loadImportedStatus()
    toast.success(removed?.length ? `已取消导入：${removed.join('、')}` : '已取消导入')
  } catch (e: any) {
    toast.error('取消导入失败: ' + errorText(e))
  } finally {
    unimporting[card.slug] = false
  }
}

// ── 全部介绍 / 下载 ──
const fullCardJson = ref<any>(null)
const fullLoading = ref(false)
const fullError = ref('')
const showFullIntro = ref(false)
const downloading = ref(false)

const detailNsfw = computed(() => nsfw.value || !!detailCard.value?.nsfw)

const fullData = computed(() => {
  const j = fullCardJson.value
  if (!j) return null
  return j.data || j
})
const fullExt = computed<any>(() => fullData.value?.extensions || {})
const asEntryArray = (v: any): any[] => {
  if (Array.isArray(v)) return v
  if (v && typeof v === 'object') return Object.values(v)
  return []
}
const fullWorldEntries = computed<any[]>(() => asEntryArray(fullData.value?.character_book?.entries))
const fullRegexScripts = computed<any[]>(() => asEntryArray(fullExt.value?.regex_scripts))
const fullPresets = computed<any[]>(() => asEntryArray(fullExt.value?.pixel_tavern_presets))
const fullJsonText = computed(() => (fullCardJson.value ? JSON.stringify(fullCardJson.value, null, 2) : ''))
const fullAltGreetings = computed<string[]>(() =>
  Array.isArray(fullData.value?.alternate_greetings)
    ? fullData.value.alternate_greetings.filter((x: any) => typeof x === 'string' && x.trim())
    : []
)
const fullDescriptionBlocks = computed<{ label: string; value: string }[]>(() => {
  const d = fullData.value
  if (!d) return []
  const fields: [string, any][] = [
    ['角色描述', d.description],
    ['性格', d.personality],
    ['场景', d.scenario],
    ['开场白', d.first_mes],
    ['对话示例', d.mes_example],
    ['系统提示词', d.system_prompt],
    ['历史后指令', d.post_history_instructions],
    ['作者备注', d.creator_notes],
  ]
  return fields
    .filter(([, v]) => typeof v === 'string' && v.trim())
    .map(([label, v]) => ({ label, value: String(v) }))
})

const worldEntryTitle = (e: any, i: number) =>
  e?.comment || e?.name || e?.key?.find?.((k: string) => k) || `条目 ${i + 1}`
const worldEntryKeys = (e: any): string[] => {
  if (Array.isArray(e?.keys)) return e.keys.filter(Boolean)
  if (Array.isArray(e?.key)) return e.key.filter(Boolean)
  return []
}
const presetPromptList = (p: any): any[] => (Array.isArray(p?.prompts) ? p.prompts : [])

const openDetail = async (card: MarketCard) => {
  detailCard.value = card
  detailRaw.value = null
  importResult.value = null
  importError.value = ''
  fullCardJson.value = null
  fullError.value = ''
  showFullIntro.value = false
  detailLoading.value = true
  // 打开详情时后台预加载 JSON + PNG（并发下载并缓存），之后点击「查看全部介绍 / 下载 / 一键导入」几乎瞬间完成
  if (isTauri) {
    invoke('pt_market_prefetch', { slug: card.slug, nsfw: nsfw.value || card.nsfw }).catch(() => {})
  }
  try {
    const res = await invoke<any>('pt_market_detail', { slug: card.slug, nsfw: nsfw.value || card.nsfw })
    detailRaw.value = res?.card || null
  } catch (e) {
    detailRaw.value = null
  } finally {
    detailLoading.value = false
  }
}

const closeDetail = () => {
  detailCard.value = null
  detailRaw.value = null
  importResult.value = null
  importError.value = ''
  showFullIntro.value = false
  fullCardJson.value = null
  fullError.value = ''
}

const loadFullCard = async (force = false) => {
  if (!detailCard.value || !isTauri) return
  if (fullCardJson.value && !force) return
  fullLoading.value = true
  fullError.value = ''
  if (force) fullCardJson.value = null
  try {
    const res = await invoke<any>('pt_market_full_card', { slug: detailCard.value.slug, nsfw: detailNsfw.value })
    fullCardJson.value = res
  } catch (e: any) {
    fullError.value = errorText(e)
    showBalancePrompt(e, () => { loadFullCard(true) })
  } finally {
    fullLoading.value = false
  }
}

const openFullIntro = async () => {
  showFullIntro.value = true
  await loadFullCard()
}

const downloadMarketCard = async () => {
  if (!detailCard.value || !isTauri || downloading.value) return
  downloading.value = true
  try {
    const res = await invoke<any>('pt_market_download_card', { slug: detailCard.value.slug, nsfw: detailNsfw.value })
    toast.success(`已下载 PNG 图片与 JSON：${res.dir}`, { duration: 5000 })
  } catch (e: any) {
    if (!showBalancePrompt(e, () => downloadMarketCard())) toast.error('下载失败: ' + errorText(e))
  } finally {
    downloading.value = false
  }
}

const doImport = async () => {
  if (!detailCard.value) return
  if (isDetailImported.value) {
    toast.info('该角色卡已导入，如需重新导入请先点击「取消导入」')
    return
  }
  importing.value = true
  importError.value = ''
  importResult.value = null
  try {
    const res = await invoke<any>('pt_market_import', {
      slug: detailCard.value.slug,
      options: { ...importOpts },
      nsfw: detailNsfw.value,
    })
    importResult.value = res
    importedMap[detailCard.value.slug] = {
      slug: detailCard.value.slug,
      cardName: res.cardName,
      cardPath: res.cardPath,
      worldName: res.worldName,
      presetName: res.presetName,
    }
    loadImportedStatus()
    toast.success(`已导入角色卡：${res.cardName}，请刷新 SillyTavern 前端后查看`, { duration: 6000 })
  } catch (e: any) {
    if (showBalancePrompt(e, () => doImport())) {
      importError.value = ''
    } else {
      importError.value = errorText(e)
      toast.error('导入失败: ' + importError.value)
    }
  } finally {
    importing.value = false
  }
}

onMounted(() => {
  loadList()
  loadMeta()
  loadImportedStatus()
})
</script>

<template>
  <div class="h-full flex flex-col gap-3">
    <!-- Header -->
    <div class="shrink-0 px-4 py-4 rounded-2xl flex items-center justify-between flex-wrap gap-3"
      style="background: linear-gradient(135deg, rgba(13, 16, 15, 0.95), rgba(27, 32, 28, 0.92)); border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-xl flex items-center justify-center" style="background: #1b201c; border: 2px solid #e5b65b;">
          <PhStorefront :size="22" style="color: #e5b65b;" weight="duotone" />
        </div>
        <div>
          <h1 class="text-xl font-bold" style="color: #e5b65b; font-family: Georgia, serif;">像素酒馆角色卡集市</h1>
          <p class="text-xs" style="color: #aaa994;">原创 / 公开角色卡 · 预设 · 世界书 · 正则 · Build 角色卡制作</p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95"
          style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
          @click="openBuild">
          <PhWrench :size="14" /> Build 角色卡制作
        </button>
        <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="refresh">
          <PhArrowsClockwise :size="14" :class="{ 'animate-spin': loading || resLoading }" /> 刷新
        </button>
      </div>
    </div>

    <!-- 集市内容类型 Tabs -->
    <div class="shrink-0 flex items-center gap-2 flex-wrap">
      <div class="flex gap-1 p-1 rounded-xl" style="background: rgba(27,32,28,.8); border: 2px solid #3a4038;">
        <button v-for="m in (['cards','preset','worldbook','regex'] as MarketMode[])" :key="m"
          class="px-3 py-1.5 rounded-lg text-xs font-bold transition-all"
          :style="mode === m
            ? { background: 'rgba(229,182,91,.22)', color: '#e5b65b', border: '1px solid rgba(229,182,91,.5)' }
            : { color: '#aaa994', border: '1px solid transparent' }"
          @click="mode = m">
          {{ modeLabel[m] }}
        </button>
      </div>
      <span v-if="mode !== 'cards'" class="text-xs" style="color: #74796d;">
        集市资源库：{{ modeLabel[mode] }} · 共 {{ resTotal }} 个
      </span>
      <span v-else class="text-xs" style="color: #74796d;">
        当前：{{ originLabel }} · 共 {{ total }} 张
      </span>
    </div>

    <!-- ───────────── 角色卡模式 ───────────── -->
    <template v-if="mode === 'cards'">
      <!-- 来源切换（原创 / 公开） -->
      <div class="shrink-0 flex items-center gap-2 flex-wrap text-xs">
        <div class="flex rounded-lg overflow-hidden" style="border: 2px solid #4d5045;">
          <button class="px-3 py-1.5 font-bold transition-all"
            :style="origin === 'original' ? { background: 'rgba(229,182,91,.25)', color: '#e5b65b' } : { background: '#121714', color: '#aaa994' }"
            @click="changeOrigin('original')">原创角色卡</button>
          <button class="px-3 py-1.5 font-bold transition-all"
            :style="origin === 'public' ? { background: 'rgba(229,182,91,.25)', color: '#e5b65b' } : { background: '#121714', color: '#aaa994' }"
            @click="changeOrigin('public')">公开角色卡</button>
        </div>
        <select v-model="sort" class="px-2.5 py-1.5 rounded-lg outline-none"
          style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
          <option value="popular">按热度</option>
          <option value="downloads">按下载量</option>
        </select>
        <select v-if="categoryList.length > 1" v-model="categoryFilter" class="px-2.5 py-1.5 rounded-lg outline-none max-w-48"
          style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
          <option value="">全部分类</option>
          <option v-for="c in categoryList" :key="c.name" :value="c.name">{{ c.name }} ({{ c.count }})</option>
        </select>
        <select v-if="seriesList.length > 0" v-model="seriesFilter" class="px-2.5 py-1.5 rounded-lg outline-none max-w-52"
          style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;">
          <option value="">全部系列</option>
          <option v-for="s in seriesList" :key="s.name" :value="s.name">{{ s.name }} ({{ s.count }})</option>
        </select>
        <div class="relative">
          <button class="px-2.5 py-1.5 rounded-lg flex items-center gap-1"
            style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;" @click="seriesOpen = !seriesOpen">
            <PhSliders :size="13" /> 标签{{ tagFilter ? '：' + tagFilter : '' }}
          </button>
          <div v-if="seriesOpen" class="absolute left-0 top-full mt-1 z-40 w-80 max-h-72 overflow-y-auto rounded-xl p-2 flex flex-wrap gap-1.5"
            style="background: #1b201c; border: 2px solid #4d5045; box-shadow: 3px 3px 0 rgba(5,7,6,.92);">
            <button v-for="t in tagList" :key="t.name" class="px-2 py-1 rounded text-[11px]"
              :style="tagFilter === t.name
                ? { background: 'rgba(229,182,91,.25)', color: '#e5b65b', border: '1px solid #e5b65b' }
                : { background: '#121714', color: '#aaa994', border: '1px solid #3a4038' }"
              @click="toggleTag(t.name)">{{ t.name }} ({{ t.count }})</button>
          </div>
        </div>
        <label class="flex items-center gap-1.5 cursor-pointer" style="color: #aaa994;">
          <input type="checkbox" v-model="nsfw" /> 显示 NSFW
        </label>
        <div class="relative ml-auto">
          <PhMagnifyingGlass :size="14" class="absolute left-2.5 top-1/2 -translate-y-1/2" style="color: #74796d;" />
          <input v-model="search" placeholder="搜索名字 / 标签 / 作者"
            class="pl-8 pr-3 py-1.5 rounded-lg text-xs outline-none w-44"
            style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;" />
        </div>
      </div>

      <!-- Error -->
      <div v-if="error" class="rounded-xl p-6 text-center" style="background: rgba(193,88,73,.08); border: 2px solid rgba(193,88,73,.4);">
        <div class="text-sm mb-3" style="color: #c15849;">{{ error }}</div>
        <button class="px-4 py-2 rounded-lg text-sm font-bold" style="background: #242a23; color: #eee7d5; border: 2px solid #e5b65b;" @click="refresh">重试</button>
      </div>

      <!-- Loading -->
      <div v-else-if="loading && cards.length === 0" class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 gap-3">
        <div v-for="i in 12" :key="i" class="rounded-xl animate-pulse" style="height: 210px; background: #1b201c;"></div>
      </div>

      <!-- Grid -->
      <div v-else class="flex-1 overflow-y-auto pr-1">
        <div class="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6 gap-3">
          <div v-for="c in filteredCards" :key="c.slug"
            class="rounded-xl overflow-hidden flex flex-col cursor-pointer transition-transform hover:-translate-y-0.5"
            style="background: #1b201c; border: 2px solid #3a4038; box-shadow: 3px 3px 0 rgba(5,7,6,.92);"
            @click="openDetail(c)">
            <div class="relative" style="aspect-ratio: 3/4; background: #121714;">
              <img v-if="c.preview_url && coverMap[c.preview_url]" :src="coverMap[c.preview_url]" :alt="c.name" loading="lazy"
                class="w-full h-full object-cover" :style="c.nsfw && !nsfw ? 'filter: blur(10px);' : ''" />
              <div v-else class="w-full h-full flex items-center justify-center" style="color: #4d5045;">
                <PhStorefront :size="40" />
              </div>
              <span v-if="c.nsfw" class="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[10px] font-bold"
                style="background: rgba(193,88,73,.9); color: #fff;">NSFW</span>
              <span v-if="c.origin === 'public'" class="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-bold"
                style="background: rgba(101,148,189,.9); color: #fff;">公开</span>
              <span class="absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1"
                style="background: rgba(8,10,9,.8); color: #e5b65b;">
                <PhDownloadSimple :size="11" /> {{ c.download_count }}
              </span>
              <span v-if="isCardImported(c)" class="absolute bottom-2 left-2 px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1"
                style="background: rgba(39, 110, 66, .92); color: #d8f5dd;">
                <PhCheckCircle :size="11" /> 已导入
              </span>
            </div>
            <div class="p-2 space-y-0.5 flex-1 flex flex-col">
              <div class="text-xs font-bold truncate" style="color: #eee7d5;">{{ c.name }}</div>
              <div class="text-[11px] flex items-center gap-2" style="color: #74796d;">
                <span class="truncate">{{ c.author || '匿名' }}</span>
                <span v-if="c.avg_rating" class="flex items-center gap-0.5" style="color: #e5b65b;">
                  <PhStar :size="10" weight="fill" /> {{ c.avg_rating?.toFixed(1) }}
                </span>
              </div>
              <div class="flex flex-wrap gap-1 pt-1">
                <span v-for="t in (c.tags || []).slice(0, 3)" :key="t"
                  class="px-1.5 py-0.5 rounded text-[10px] truncate max-w-[90px]"
                  style="background: #121714; color: #aaa994; border: 1px solid #3a4038;">{{ t }}</span>
              </div>
              <div class="mt-auto pt-2 flex gap-1">
                <button class="flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1"
                  :style="isCardImported(c)
                    ? { background: 'rgba(116,166,109,.15)', color: '#9dc996', border: '1px solid rgba(116,166,109,.4)' }
                    : { background: 'rgba(229,182,91,.15)', color: '#e5b65b', border: '1px solid rgba(229,182,91,.4)' }"
                  @click.stop="openDetail(c)">
                  <component :is="isCardImported(c) ? PhCheckCircle : PhEye" :size="13" />
                  {{ isCardImported(c) ? '已导入 · 查看' : '查看 / 导入' }}
                </button>
                <button v-if="isCardImported(c)" class="px-2 py-1.5 rounded-lg text-[11px] font-bold shrink-0"
                  style="background: rgba(193,88,73,.12); color: #c15849; border: 1px solid rgba(193,88,73,.4);"
                  :disabled="unimporting[c.slug]"
                  @click.stop="unimportCard(c)">
                  {{ unimporting[c.slug] ? '处理中' : '取消导入' }}
                </button>
              </div>
            </div>
          </div>
        </div>
        <div v-if="filteredCards.length === 0 && !loading" class="text-center py-12 text-sm" style="color: #74796d;">
          没有找到匹配的角色卡
        </div>
      </div>

      <!-- Pagination -->
      <div class="shrink-0 flex items-center justify-center gap-3">
        <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-40"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" :disabled="page <= 1" @click="goPage(page - 1)">
          <PhCaretLeft :size="14" /> 上一页
        </button>
        <span class="text-xs" style="color: #aaa994;">{{ page }} / {{ totalPages }}</span>
        <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-40"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" :disabled="page >= totalPages" @click="goPage(page + 1)">
          下一页 <PhCaretRight :size="14" />
        </button>
      </div>
    </template>

    <!-- ───────────── 资源模式（预设 / 世界书 / 正则） ───────────── -->
    <template v-else>
      <div class="shrink-0 flex items-center gap-2 flex-wrap text-xs">
        <label class="flex items-center gap-1.5 cursor-pointer" style="color: #aaa994;">
          <input type="checkbox" v-model="nsfw" /> 显示 NSFW
        </label>
        <div class="relative ml-auto">
          <PhMagnifyingGlass :size="14" class="absolute left-2.5 top-1/2 -translate-y-1/2" style="color: #74796d;" />
          <input v-model="resSearch" placeholder="搜索标题 / 合集 / 标签"
            class="pl-8 pr-3 py-1.5 rounded-lg text-xs outline-none w-52"
            style="background: #121714; border: 2px solid #4d5045; color: #eee7d5;" />
        </div>
      </div>

      <div v-if="resError" class="rounded-xl p-6 text-center" style="background: rgba(193,88,73,.08); border: 2px solid rgba(193,88,73,.4);">
        <div class="text-sm mb-3" style="color: #c15849;">{{ resError }}</div>
        <button class="px-4 py-2 rounded-lg text-sm font-bold" style="background: #242a23; color: #eee7d5; border: 2px solid #e5b65b;" @click="loadResources">重试</button>
      </div>

      <div v-else-if="resLoading && resources.length === 0" class="space-y-3">
        <div v-for="i in 5" :key="i" class="rounded-xl animate-pulse" style="height: 92px; background: #1b201c;"></div>
      </div>

      <div v-else class="flex-1 overflow-y-auto pr-1 space-y-2">
        <div v-for="r in filteredResources" :key="r.id"
          class="rounded-xl p-4 flex items-start gap-4"
          style="background: #1b201c; border: 2px solid #3a4038; box-shadow: 3px 3px 0 rgba(5,7,6,.92);">
          <div class="w-10 h-10 rounded-lg flex items-center justify-center shrink-0" style="background: #121714; border: 2px solid #4d5045;">
            <PhBookOpen v-if="r.type === 'worldbook'" :size="18" style="color: #e5b65b;" />
            <PhCode v-else-if="r.type === 'regex'" :size="18" style="color: #e5b65b;" />
            <PhSliders v-else :size="18" style="color: #e5b65b;" />
          </div>
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-sm font-bold" style="color: #eee7d5;">{{ r.title }}</span>
              <span v-if="r.collection" class="px-1.5 py-0.5 rounded text-[10px]" style="background: #121714; color: #aaa994; border: 1px solid #3a4038;">{{ r.collection }}</span>
              <span v-if="r.nsfw" class="px-1.5 py-0.5 rounded text-[10px] font-bold" style="background: rgba(193,88,73,.9); color: #fff;">NSFW</span>
            </div>
            <p class="text-xs mt-1 line-clamp-2" style="color: #aaa994;">{{ r.description }}</p>
            <div class="flex items-center gap-3 flex-wrap mt-1.5 text-[10px]" style="color: #74796d;">
              <span>{{ r.file_name }} · {{ formattedSize(r.size) }}</span>
              <span v-if="r.download_count" class="flex items-center gap-0.5"><PhDownloadSimple :size="10" /> {{ r.download_count }}</span>
              <span v-for="t in (r.tags || []).slice(0, 4)" :key="t" class="px-1 rounded" style="background: #121714; color: #8f8f7e;">{{ t }}</span>
            </div>
          </div>
          <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 active:scale-95 disabled:opacity-50"
            :disabled="importingRes[r.id]"
            :style="importedRes[r.id]
              ? { background: '#242a23', color: '#74a66d', border: '2px solid #3a4038' }
              : { background: 'linear-gradient(180deg, #e5b65b, #c2973c)', color: '#14110b', border: '2px solid #ffd986' }"
            @click="importResource(r)">
            <component :is="importedRes[r.id] ? PhCheckCircle : PhDownloadSimple" :size="13" />
            {{ importedRes[r.id] ? '已导入' : importingRes[r.id] ? '导入中...' : '导入到 SillyTavern' }}
          </button>
        </div>
        <div v-if="filteredResources.length === 0 && !resLoading" class="text-center py-12 text-sm" style="color: #74796d;">
          暂无{{ modeLabel[mode] }}资源
        </div>
      </div>

      <!-- 资源分页 -->
      <div class="shrink-0 flex items-center justify-center gap-3">
        <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-40"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" :disabled="resPage <= 1" @click="goResPage(resPage - 1)">
          <PhCaretLeft :size="14" /> 上一页
        </button>
        <span class="text-xs" style="color: #aaa994;">{{ resPage }} / {{ resTotalPages }}</span>
        <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-40"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" :disabled="resPage >= resTotalPages" @click="goResPage(resPage + 1)">
          下一页 <PhCaretRight :size="14" />
        </button>
      </div>
    </template>

    <!-- Detail modal -->
    <div v-if="detailCard" class="absolute inset-0 z-[200] flex items-center justify-center p-6" style="background: rgba(5,7,6,.78); backdrop-filter: blur(4px);" @click.self="closeDetail">
      <div class="rounded-2xl w-full max-w-3xl max-h-[86vh] overflow-hidden flex flex-col"
        style="background: #1b201c; border: 2px solid #e5b65b; box-shadow: 5px 5px 0 rgba(5,7,6,.92);">
        <div class="flex items-center justify-between px-5 py-3 shrink-0" style="border-bottom: 2px solid #4d5045;">
          <div class="text-base font-bold truncate" style="color: #e5b65b;">{{ detailCard.name }}</div>
          <button class="p-1.5 rounded-lg" style="color: #aaa994; background: #242a23;" @click="closeDetail"><PhX :size="16" /></button>
        </div>
        <div class="flex-1 overflow-y-auto p-5 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-5">
          <div>
            <img v-if="detailCard.preview_url && coverMap[detailCard.preview_url]" :src="coverMap[detailCard.preview_url]" :alt="detailCard.name"
              class="w-full rounded-xl object-cover" style="aspect-ratio: 2/3; border: 2px solid #4d5045;"
              :style="detailCard.nsfw && !nsfw ? 'filter: blur(14px);' : ''" />
            <div v-else class="w-full rounded-xl flex items-center justify-center" style="aspect-ratio: 2/3; background: #121714; border: 2px solid #4d5045; color: #4d5045;">
              <PhStorefront :size="40" />
            </div>
            <div class="mt-3 text-[11px] space-y-1" style="color: #aaa994;">
              <div>来源：{{ detailCard.origin === 'public' ? '公开角色卡' : '原创角色卡' }}</div>
              <div>作者：{{ detailCard.author || '匿名' }}</div>
              <div>下载：{{ detailCard.download_count }} · 评分：{{ detailCard.avg_rating ? detailCard.avg_rating.toFixed(1) : '-' }}</div>
              <div v-if="detailCard.series">系列：{{ detailCard.series }}</div>
            </div>
          </div>
          <div class="space-y-3">
            <div class="flex flex-wrap gap-1.5">
              <span v-if="detailCard.category" class="px-2 py-0.5 rounded text-[11px]"
                style="background: rgba(101,148,189,.15); color: #8fb4d6; border: 1px solid rgba(101,148,189,.35);">{{ detailCard.category }}</span>
              <span v-for="t in detailCard.tags || []" :key="t" class="px-2 py-0.5 rounded text-[11px]"
                style="background: #121714; color: #aaa994; border: 1px solid #3a4038;">{{ t }}</span>
            </div>
            <!-- 全部介绍 / 下载 -->
            <div class="flex flex-wrap gap-2">
              <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95"
                style="background: rgba(101,148,189,.15); color: #8fb4d6; border: 2px solid rgba(101,148,189,.4);"
                @click="openFullIntro">
                <PhBookOpen :size="14" /> 查看全部介绍
              </button>
              <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                :disabled="downloading"
                style="background: rgba(229,182,91,.15); color: #e5b65b; border: 2px solid rgba(229,182,91,.4);"
                @click="downloadMarketCard">
                <PhDownloadSimple :size="14" /> {{ downloading ? '下载中...' : '下载 PNG + JSON' }}
              </button>
              <span v-if="isDetailImported" class="px-2.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1"
                style="background: rgba(116,166,109,.15); color: #9dc996; border: 2px solid rgba(116,166,109,.4);">
                <PhCheckCircle :size="14" /> 已导入
              </span>
            </div>
            <p class="text-xs leading-relaxed whitespace-pre-wrap" style="color: #cfc8b4; max-height: 180px; overflow-y: auto;">
              {{ detailCard.description }}
            </p>

            <!-- resource counts -->
            <div class="rounded-xl p-3 space-y-2" style="background: #121714; border: 2px solid #3a4038;">
              <div class="text-xs font-bold" style="color: #e5b65b;">导入到当前选中的 SillyTavern 版本</div>
              <div v-if="detailLoading" class="text-[11px]" style="color: #74796d;">正在读取详情...</div>
              <!-- 已导入：显示状态 + 取消导入 -->
              <template v-else-if="isDetailImported">
                <div class="rounded-lg p-3 space-y-2" style="background: rgba(116,166,109,.1); border: 1px solid rgba(116,166,109,.4);">
                  <div class="text-xs font-bold flex items-center gap-1.5" style="color: #9dc996;">
                    <PhCheckCircle :size="14" /> 此角色卡已导入 SillyTavern
                  </div>
                  <div class="text-[11px] leading-relaxed" style="color: #aaa994;">
                    已导入的角色卡不会重复导入。如需重新导入或从 SillyTavern 移除，请先点击「取消导入」。
                  </div>
                  <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                    :disabled="unimporting[detailCard.slug]"
                    style="background: rgba(193,88,73,.15); color: #c15849; border: 2px solid rgba(193,88,73,.4);"
                    @click="unimportCard(detailCard)">
                    <PhX :size="13" /> {{ unimporting[detailCard.slug] ? '处理中...' : '取消导入' }}
                  </button>
                </div>
              </template>
              <template v-else>
                <div v-if="detailRaw?.resource_counts" class="text-[11px] flex gap-3" style="color: #aaa994;">
                  <span v-if="detailRaw.resource_counts.worldbook"><PhBookOpen :size="12" class="inline" /> 世界书 {{ detailRaw.resource_counts.worldbook }}</span>
                  <span v-if="detailRaw.resource_counts.regex"><PhCode :size="12" class="inline" /> 正则 {{ detailRaw.resource_counts.regex }}</span>
                  <span v-if="detailRaw.resource_counts.preset"><PhSliders :size="12" class="inline" /> 预设 {{ detailRaw.resource_counts.preset }}</span>
                </div>
                <div class="flex flex-wrap gap-4 text-xs">
                  <label class="flex items-center gap-1.5 cursor-pointer" style="color: #eee7d5;"><input type="checkbox" v-model="importOpts.card" /> 角色卡 PNG</label>
                  <label class="flex items-center gap-1.5 cursor-pointer" style="color: #eee7d5;"><input type="checkbox" v-model="importOpts.worldbook" /> 世界书</label>
                  <label class="flex items-center gap-1.5 cursor-pointer" style="color: #eee7d5;"><input type="checkbox" v-model="importOpts.regex" /> 正则脚本</label>
                  <label class="flex items-center gap-1.5 cursor-pointer" style="color: #eee7d5;"><input type="checkbox" v-model="importOpts.preset" /> 预设</label>
                </div>
                <button class="w-full py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 active:scale-[.99] disabled:opacity-50"
                  :disabled="importing"
                  style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
                  @click="doImport">
                  <PhSparkle :size="15" /> {{ importing ? '正在下载并导入...' : '一键导入 SillyTavern' }}
                </button>
                <p class="text-[10px]" style="color: #74796d;">
                  打开详情时已自动并发预加载角色卡数据，查看介绍 / 下载 / 一键导入共享缓存，导入更快。需要先登录像素酒馆账号，且账户余额需大于 3 元才能下载或导入角色卡（角色卡本身不收费，充值仅用于 Token 消耗）；世界书会自动关联到角色卡，正则写入 ST 正则扩展并启用，预设写入 OpenAI Settings 并激活。
                </p>
              </template>
            </div>

            <!-- import result -->
            <div v-if="importResult" class="rounded-xl p-3 text-xs space-y-1" style="background: rgba(116,166,109,.1); border: 2px solid rgba(116,166,109,.4); color: #9dc996;">
              <div class="font-bold flex items-center gap-1.5"><PhCheckCircle :size="14" /> 导入成功：{{ importResult.cardName }}</div>
              <div v-if="importResult.worldName">世界书：{{ importResult.worldName }}</div>
              <div v-if="importResult.regexCount">正则脚本：{{ importResult.regexCount }} 条</div>
              <div v-if="importResult.presetName">预设：{{ importResult.presetName }}</div>
              <div class="break-all" style="color: #aaa994;">角色卡路径：{{ importResult.cardPath }}</div>
              <div class="font-bold" style="color: #e5b65b;">请刷新 SillyTavern 前端（刷新页面或重新进入）后才能在角色列表中看到该角色卡。</div>
              <div v-for="(w, i) in importResult.warnings || []" :key="i" style="color: #e5b65b;">⚠ {{ w }}</div>
            </div>
            <div v-if="importError" class="rounded-xl p-3 text-xs flex items-start gap-2" style="background: rgba(193,88,73,.1); border: 2px solid rgba(193,88,73,.4); color: #e07a6b;">
              <PhWarning :size="14" class="mt-0.5 shrink-0" />
              <span>{{ importError }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 全部介绍子弹窗 -->
    <div v-if="showFullIntro && detailCard" class="absolute inset-0 z-[300] flex items-center justify-center p-6"
      style="background: rgba(5,7,6,.82); backdrop-filter: blur(5px);" @click.self="showFullIntro = false">
      <div class="rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col"
        style="background: #1b201c; border: 2px solid #e5b65b; box-shadow: 5px 5px 0 rgba(5,7,6,.92);">
        <div class="flex items-center justify-between gap-3 px-5 py-3 shrink-0" style="border-bottom: 2px solid #4d5045;">
          <div class="min-w-0">
            <div class="text-base font-bold truncate" style="color: #e5b65b;">全部介绍 · {{ detailCard.name }}</div>
            <div class="text-[11px]" style="color: #74796d;">角色卡完整描述 · 世界书 · 正则 · 预设</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              :disabled="downloading"
              style="background: rgba(229,182,91,.15); color: #e5b65b; border: 1px solid rgba(229,182,91,.4);"
              @click="downloadMarketCard">
              <PhDownloadSimple :size="13" /> {{ downloading ? '下载中...' : '下载 PNG + JSON' }}
            </button>
            <button class="p-1.5 rounded-lg" style="color: #aaa994; background: #242a23;" @click="showFullIntro = false"><PhX :size="16" /></button>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto p-5 space-y-4">
          <div v-if="fullLoading" class="text-sm text-center py-10" style="color: #aaa994;">正在加载完整角色卡数据...</div>
          <div v-else-if="fullError" class="rounded-xl p-4 text-xs space-y-2" style="background: rgba(193,88,73,.1); border: 2px solid rgba(193,88,73,.4); color: #e07a6b;">
            <div class="flex items-start gap-2"><PhWarning :size="14" class="mt-0.5 shrink-0" /><span>{{ fullError }}</span></div>
            <button class="px-3 py-1.5 rounded-lg font-bold" style="background: #242a23; color: #eee7d5; border: 1px solid #e5b65b;" @click="loadFullCard(true)">重试</button>
          </div>
          <template v-else-if="fullData">
            <!-- 基本信息 -->
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span class="font-bold" style="color: #e5b65b;">{{ fullData.name || detailCard.name }}</span>
              <span v-if="fullData.creator" style="color: #aaa994;">作者：{{ fullData.creator }}</span>
              <span v-if="fullData.character_version" style="color: #aaa994;">版本：{{ fullData.character_version }}</span>
              <span v-for="t in (Array.isArray(fullData.tags) ? fullData.tags : [])" :key="t"
                class="px-1.5 py-0.5 rounded text-[10px]" style="background: #121714; color: #aaa994; border: 1px solid #3a4038;">{{ t }}</span>
            </div>

            <!-- 全部描述 -->
            <section class="rounded-xl p-4 space-y-3" style="background: #121714; border: 2px solid #3a4038;">
              <div class="text-sm font-bold flex items-center gap-2" style="color: #e5b65b;"><PhBookOpen :size="16" /> 角色卡完整描述</div>
              <div v-if="fullDescriptionBlocks.length === 0" class="text-xs" style="color: #74796d;">该角色卡没有文字描述内容。</div>
              <div v-for="b in fullDescriptionBlocks" :key="b.label" class="space-y-1">
                <div class="text-[11px] font-bold" style="color: #9a8b73;">{{ b.label }}</div>
                <div class="text-xs leading-relaxed whitespace-pre-wrap rounded-lg p-3"
                  style="background: #1b201c; color: #d6d0bc; border: 1px solid #2e3530;">{{ b.value }}</div>
              </div>
              <div v-if="fullAltGreetings.length" class="space-y-1">
                <div class="text-[11px] font-bold" style="color: #9a8b73;">备选开场白（{{ fullAltGreetings.length }}）</div>
                <div v-for="(g, gi) in fullAltGreetings" :key="gi" class="text-xs leading-relaxed whitespace-pre-wrap rounded-lg p-3"
                  style="background: #1b201c; color: #d6d0bc; border: 1px solid #2e3530;">
                  <div class="text-[10px] mb-1" style="color: #74796d;">#{{ gi + 1 }}</div>{{ g }}
                </div>
              </div>
            </section>

            <!-- 世界书 -->
            <section class="rounded-xl p-4 space-y-3" style="background: #121714; border: 2px solid #3a4038;">
              <div class="text-sm font-bold flex items-center gap-2" style="color: #e5b65b;">
                <PhBookOpen :size="16" /> 世界书
                <span class="text-xs font-normal" style="color: #74796d;">共 {{ fullWorldEntries.length }} 条</span>
              </div>
              <div v-if="fullWorldEntries.length === 0" class="text-xs" style="color: #74796d;">该角色卡不包含世界书。</div>
              <div v-for="(e, i) in fullWorldEntries" :key="i" class="rounded-lg p-3 space-y-1.5"
                style="background: #1b201c; border: 1px solid #2e3530;">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-xs font-bold" style="color: #eee7d5;">{{ worldEntryTitle(e, i) }}</span>
                  <span class="text-[10px]" style="color: #74796d;">
                    {{ e.enabled === false ? '未启用' : '已启用' }}
                    <template v-if="e.insertion_order !== undefined"> · 顺序 {{ e.insertion_order }}</template>
                  </span>
                </div>
                <div v-if="worldEntryKeys(e).length" class="flex flex-wrap gap-1">
                  <span v-for="k in worldEntryKeys(e)" :key="k" class="px-1.5 py-0.5 rounded text-[10px]"
                    style="background: #121714; color: #e5b65b; border: 1px solid #3a4038;">{{ k }}</span>
                </div>
                <div class="text-xs leading-relaxed whitespace-pre-wrap" style="color: #cfc8b4;">{{ e.content || '（无内容）' }}</div>
              </div>
            </section>

            <!-- 正则 -->
            <section class="rounded-xl p-4 space-y-3" style="background: #121714; border: 2px solid #3a4038;">
              <div class="text-sm font-bold flex items-center gap-2" style="color: #e5b65b;">
                <PhCode :size="16" /> 正则脚本
                <span class="text-xs font-normal" style="color: #74796d;">共 {{ fullRegexScripts.length }} 条</span>
              </div>
              <div v-if="fullRegexScripts.length === 0" class="text-xs" style="color: #74796d;">该角色卡不包含正则脚本。</div>
              <div v-for="(r, i) in fullRegexScripts" :key="r.id || i" class="rounded-lg p-3 space-y-1.5"
                style="background: #1b201c; border: 1px solid #2e3530;">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <span class="text-xs font-bold" style="color: #eee7d5;">{{ r.scriptName || `正则 ${i + 1}` }}</span>
                  <span class="text-[10px]" style="color: #74796d;">{{ r.disabled ? '未启用' : '已启用' }}</span>
                </div>
                <div class="space-y-1 text-[11px]">
                  <div><span style="color: #9a8b73;">匹配：</span><code class="block max-h-32 overflow-y-auto break-all whitespace-pre-wrap" style="color: #8fb4d6;">{{ r.findRegex }}</code></div>
                  <div><span style="color: #9a8b73;">替换：</span><code class="block max-h-40 overflow-y-auto whitespace-pre-wrap break-all" style="color: #9dc996;">{{ r.replaceString }}</code></div>
                </div>
              </div>
            </section>

            <!-- 预设 -->
            <section class="rounded-xl p-4 space-y-3" style="background: #121714; border: 2px solid #3a4038;">
              <div class="text-sm font-bold flex items-center gap-2" style="color: #e5b65b;">
                <PhSliders :size="16" /> 预设
                <span class="text-xs font-normal" style="color: #74796d;">共 {{ fullPresets.length }} 个</span>
              </div>
              <div v-if="fullPresets.length === 0" class="text-xs" style="color: #74796d;">该角色卡不包含预设。</div>
              <div v-for="(p, i) in fullPresets" :key="i" class="rounded-lg p-3 space-y-2"
                style="background: #1b201c; border: 1px solid #2e3530;">
                <div class="text-xs font-bold" style="color: #eee7d5;">{{ p.name || `预设 ${i + 1}` }}</div>
                <div class="flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style="color: #aaa994;">
                  <span v-if="p.model">模型：{{ p.model }}</span>
                  <span v-if="p.temperature !== undefined">温度：{{ p.temperature }}</span>
                  <span v-if="p.top_p !== undefined">top_p：{{ p.top_p }}</span>
                  <span v-if="p.max_tokens !== undefined">max_tokens：{{ p.max_tokens }}</span>
                  <span v-if="p.frequency_penalty !== undefined">frequency_penalty：{{ p.frequency_penalty }}</span>
                  <span v-if="p.presence_penalty !== undefined">presence_penalty：{{ p.presence_penalty }}</span>
                </div>
                <div v-if="p.system_prompt" class="space-y-1">
                  <div class="text-[11px] font-bold" style="color: #9a8b73;">系统提示词</div>
                  <div class="text-xs leading-relaxed whitespace-pre-wrap rounded p-2" style="background: #121714; color: #d6d0bc;">{{ p.system_prompt }}</div>
                </div>
                <div v-if="p.post_history_instructions" class="space-y-1">
                  <div class="text-[11px] font-bold" style="color: #9a8b73;">历史后指令</div>
                  <div class="text-xs leading-relaxed whitespace-pre-wrap rounded p-2" style="background: #121714; color: #d6d0bc;">{{ p.post_history_instructions }}</div>
                </div>
                <div v-if="presetPromptList(p).length" class="space-y-1.5">
                  <div class="text-[11px] font-bold" style="color: #9a8b73;">提示词条目（{{ presetPromptList(p).length }}）</div>
                  <div v-for="(pr, pi) in presetPromptList(p)" :key="pi" class="rounded p-2 space-y-1"
                    style="background: #121714; border: 1px solid #2e3530;">
                    <div class="flex items-center justify-between gap-2 text-[11px]">
                      <span style="color: #e5b65b;">{{ pr.identifier || pr.name || `条目 ${pi + 1}` }}</span>
                      <span style="color: #74796d;">{{ pr.role || 'system' }} · {{ pr.enabled === false ? '未启用' : '已启用' }}</span>
                    </div>
                    <div class="text-[11px] leading-relaxed whitespace-pre-wrap" style="color: #cfc8b4;">{{ pr.content }}</div>
                  </div>
                </div>
              </div>
            </section>

            <!-- 原始 JSON（折叠） -->
            <details class="rounded-xl p-4" style="background: #121714; border: 2px solid #3a4038;">
              <summary class="text-sm font-bold cursor-pointer" style="color: #e5b65b;">原始角色卡 JSON</summary>
              <pre class="mt-3 text-[10px] leading-relaxed whitespace-pre-wrap break-all max-h-80 overflow-y-auto rounded-lg p-3"
                style="background: #1b201c; color: #aaa994; border: 1px solid #2e3530;">{{ fullJsonText }}</pre>
            </details>
          </template>
        </div>
      </div>
    </div>

    <!-- 余额不足提示 -->
    <div v-if="balancePrompt" class="fixed inset-0 z-[500] flex items-center justify-center p-6"
      style="background: rgba(5,7,6,.84); backdrop-filter: blur(5px);" @click.self="balancePrompt = null">
      <div class="rounded-2xl w-full max-w-md p-5"
        style="background: #1b201c; border: 2px solid #e5b65b; box-shadow: 5px 5px 0 rgba(5,7,6,.92);">
        <div class="text-base font-bold mb-2" style="color: #e5b65b;">余额不足，暂时无法下载 / 导入角色卡</div>
        <div class="text-xs leading-relaxed mb-3" style="color: #cfc8b4;">
          当前像素酒馆账户余额为 <b style="color: #eee7d5;">{{ balancePrompt.balance.toFixed(2) }} 元</b>，下载和导入角色卡需要账户余额<b style="color: #e5b65b;">大于 {{ balancePrompt.required }} 元</b>。
        </div>
        <div class="rounded-lg p-3 text-xs leading-relaxed mb-4" style="background: #121714; border: 1px solid #3a4038; color: #aaa994;">
          💡 <b style="color: #9dc996;">角色卡本身不收费</b>。充值的金额仅用于在 SillyTavern 聊天时消耗模型 Token，不会因为下载或导入角色卡而额外扣费。
        </div>
        <div class="flex gap-2">
          <button class="flex-1 py-2.5 rounded-lg text-sm font-bold active:scale-[.99]"
            style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
            @click="openRecharge">前往像素酒馆充值</button>
          <button class="px-4 py-2.5 rounded-lg text-sm font-bold active:scale-[.99]"
            style="background: #242a23; color: #eee7d5; border: 1px solid #5a5f52;"
            @click="balancePrompt = null">知道了</button>
        </div>
        <button class="mt-3 text-[11px] underline" style="color: #8fb4d6;" @click="recheckBalance">
          我已完成充值，重新检查余额
        </button>
      </div>
    </div>
  </div>
</template>
