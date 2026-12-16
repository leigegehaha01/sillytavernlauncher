<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  PhSliders, PhX, PhFloppyDisk, PhArrowsClockwise,
  PhSlidersHorizontal, PhListBullets, PhCode,
} from '@phosphor-icons/vue'
import {
  presetState, presetPanelVisible,
  fetchPresetList, selectPreset, saveCurrent, deletePreset, syncWithCurrentCharacter,
  currentRef, samplingParams,
  refToKey, NO_PRESET,
} from '../stores/presetStore'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ close: [] }>()
const isVisible = computed(() => presetPanelVisible.value || props.visible)

type TabKey = 'sampling' | 'prompts' | 'advanced'
const activeTab = ref<TabKey>('sampling')

const groupedList = computed(() => {
  const map: Record<string, typeof presetState.list> = {}
  for (const p of presetState.list) { if (!map[p.category]) map[p.category] = []; map[p.category].push(p) }
  return map
})
const CATEGORY_LABELS: Record<string, string> = {
  openai: 'OpenAI 设置', textgen: 'TextGen 设置', novel: 'NovelAI 设置',
  kobold: 'Kobold 设置', instruct: 'Instruct 模板', context: 'Context 模板',
  sysprompt: '系统提示词', reasoning: 'Reasoning 模板',
}
const hasPreset = computed(() => !!presetState.currentContent && !!currentRef.value)

async function handleSelect(key: string) { await selectPreset(key) }

async function handleSave() {
  if (presetState.dirty) await saveCurrent()
}

// ── 另存为 ──
const showSaveAs = ref(false)
const saveAsName = ref('')
async function confirmSaveAs() {
  const name = saveAsName.value.trim()
  if (!name || !hasPreset.value) return
  const fileName = name.toLowerCase().endsWith('.json') ? name : `${name}.json`
  const ok = await saveCurrent(fileName)
  if (ok) { showSaveAs.value = false; saveAsName.value = '' }
}

// ── 删除 ──
const showDeleteConfirm = ref(false)
async function confirmDelete() {
  const ref = currentRef.value
  if (!ref) return
  const ok = await deletePreset(ref)
  showDeleteConfirm.value = false
  if (ok) await syncWithCurrentCharacter()
}

// ── 采样参数 ──
const SAMPLING_FIELDS: { key: string; label: string; step: number; min?: number; max?: number }[] = [
  { key: 'temperature', label: 'Temperature', step: 0.01, min: 0, max: 2 },
  { key: 'top_p', label: 'Top P', step: 0.01, min: 0, max: 1 },
  { key: 'top_k', label: 'Top K', step: 1, min: 0 },
  { key: 'frequency_penalty', label: 'Frequency Penalty', step: 0.01, min: -2, max: 2 },
  { key: 'presence_penalty', label: 'Presence Penalty', step: 0.01, min: -2, max: 2 },
  { key: 'openai_max_tokens', label: 'Max Tokens', step: 1, min: 1 },
  { key: 'openai_max_context', label: 'Max Context', step: 1, min: 1 },
]

function presetText(key: string, fallback: number): string {
  const c = presetState.currentContent
  if (!c) return String(fallback)
  if (key === 'max_tokens') return String(samplingParams.value.max_tokens)
  if (key === 'max_context') return String(samplingParams.value.max_context)
  const v = c[key]
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return String(fallback)
}

function fieldValue(key: string): string {
  const c = presetState.currentContent
  if (!c) return ''
  if (key === 'openai_max_tokens') return presetText('max_tokens', 4096)
  if (key === 'openai_max_context') return presetText('max_context', 16384)
  const v = c[key]
  return typeof v === 'number' ? String(v) : ''
}

function patchNumber(key: string, value: string) {
  const n = Number(value)
  if (!Number.isFinite(n)) return
  const c = presetState.currentContent
  if (!c) return
  presetState.currentContent = { ...c, [key]: n }
  presetState.dirty = true
}

// ── Prompts 列表 ──
interface PromptItem { [k: string]: unknown }
const promptList = computed<PromptItem[]>(() => {
  const arr = presetState.currentContent?.prompts
  return Array.isArray(arr) ? (arr as PromptItem[]) : []
})

function patchPrompt(index: number, patch: Record<string, unknown>) {
  const c = presetState.currentContent
  if (!c || !Array.isArray(c.prompts)) return
  const next = (c.prompts as PromptItem[]).map((p, i) => (i === index ? { ...p, ...patch } : p))
  presetState.currentContent = { ...c, prompts: next }
  presetState.dirty = true
}

// ── 高级：原始 JSON ──
const rawJson = ref('')
const rawJsonError = ref('')
watch(
  () => presetState.currentContent,
  c => {
    if (activeTab.value !== 'advanced') return
    rawJson.value = c ? JSON.stringify(c, null, 2) : ''
    rawJsonError.value = ''
  },
)
watch(activeTab, tab => {
  if (tab === 'advanced') {
    rawJson.value = presetState.currentContent ? JSON.stringify(presetState.currentContent, null, 2) : ''
    rawJsonError.value = ''
  }
})
function applyRawJson() {
  try {
    const parsed = JSON.parse(rawJson.value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      rawJsonError.value = '预设顶层必须是 JSON 对象'
      return
    }
    presetState.currentContent = parsed as Record<string, unknown>
    presetState.dirty = true
    rawJsonError.value = ''
  } catch (e) {
    rawJsonError.value = `JSON 解析失败：${String(e)}`
  }
}

// ───── 生命周期 ─────
// 打开面板时只刷新列表，不重跑角色同步（避免覆盖用户手选预设/丢弃未保存修改）
watch(isVisible, v => {
  if (v) fetchPresetList()
})
</script>

<template>
  <div v-if="isVisible" class="ps-panel">
    <div class="panel-handle">
      <div class="handle-bar"></div>
      <span class="handle-text"><PhSliders :size="14" class="inline-icon" />预设<span v-if="presetState.dirty" class="dirty-dot" title="未保存改动">●</span></span>
      <span class="handle-close" @click="emit('close')"><PhX :size="14" /></span>
    </div>

    <div class="select-row">
      <select class="ps-select" :value="presetState.selectedKey" @change="(e: any) => handleSelect(e.target.value)">
        <option :value="NO_PRESET">— 不使用预设 —</option>
        <optgroup v-for="(items, cat) in groupedList" :key="cat" :label="CATEGORY_LABELS[cat] || cat">
          <option v-for="p in items" :key="refToKey(p)" :value="refToKey(p)">{{ p.fileName.replace(/\.json$/i, '') }}</option>
        </optgroup>
      </select>
      <button class="action-btn" title="刷新列表" @click="fetchPresetList"><PhArrowsClockwise :size="14" /></button>
      <button class="action-btn" title="另存为" :disabled="!hasPreset" @click="showSaveAs = !showSaveAs">另存为</button>
      <button class="action-btn" title="删除预设" :disabled="!hasPreset" @click="showDeleteConfirm = true">删除</button>
      <button class="action-btn" :class="{ primary: presetState.dirty }" :disabled="!presetState.dirty || !hasPreset || presetState.saving" title="保存" @click="handleSave"><PhFloppyDisk :size="14" /></button>
    </div>

    <div v-if="showSaveAs && hasPreset" class="select-row">
      <input v-model="saveAsName" class="ps-input" placeholder="新预设名称（无需 .json 后缀）" @keydown.enter="confirmSaveAs" />
      <button class="action-btn primary" :disabled="!saveAsName.trim() || presetState.saving" @click="confirmSaveAs">确定</button>
      <button class="action-btn" @click="showSaveAs = false">取消</button>
    </div>

    <div v-if="showDeleteConfirm && hasPreset" class="select-row">
      <span class="ps-hint">确定删除预设「{{ currentRef?.fileName }}」？此操作不可恢复。</span>
      <button class="action-btn danger" @click="confirmDelete">确认删除</button>
      <button class="action-btn" @click="showDeleteConfirm = false">取消</button>
    </div>

    <div v-if="presetState.error" class="ps-error">{{ presetState.error }}</div>

    <div class="tab-bar">
      <button class="tab-btn" :class="{ active: activeTab === 'sampling' }" @click="activeTab = 'sampling'"><PhSlidersHorizontal :size="12" />采样</button>
      <button class="tab-btn" :class="{ active: activeTab === 'prompts' }" @click="activeTab = 'prompts'"><PhListBullets :size="12" />Prompts</button>
      <button class="tab-btn" :class="{ active: activeTab === 'advanced' }" @click="activeTab = 'advanced'"><PhCode :size="12" />高级</button>
    </div>

    <div class="tab-content">
      <!-- 未选择预设 -->
      <div v-if="!hasPreset" class="ps-empty">请选择一个预设进行查看或编辑</div>

      <!-- 采样 -->
      <div v-else-if="activeTab === 'sampling'" class="sampling-grid">
        <label v-for="f in SAMPLING_FIELDS" :key="f.key" class="sampling-field">
          <span class="sampling-label">{{ f.label }}</span>
          <input
            type="number"
            class="ps-input"
            :step="f.step"
            :min="f.min"
            :max="f.max"
            :value="f.key === 'openai_max_tokens' ? fieldValue('openai_max_tokens') : f.key === 'openai_max_context' ? fieldValue('openai_max_context') : fieldValue(f.key)"
            @change="(e: any) => patchNumber(f.key, e.target.value)"
          />
        </label>
      </div>

      <!-- Prompts -->
      <div v-else-if="activeTab === 'prompts'">
        <div v-if="promptList.length === 0" class="ps-empty">该预设没有 prompts 数组（非 OpenAI 类型预设）</div>
        <div v-else class="prompt-list">
          <div v-for="(p, idx) in promptList" :key="String(p.identifier ?? idx)" class="prompt-item">
            <div class="prompt-head">
              <input
                type="checkbox"
                :checked="p.enabled !== false"
                @change="(e: any) => patchPrompt(idx, { enabled: e.target.checked })"
              />
              <span class="prompt-name">{{ String(p.name ?? p.identifier ?? `Prompt ${idx}`) }}</span>
              <span class="prompt-role">{{ String(p.role ?? 'system') }}</span>
            </div>
            <textarea
              class="ps-textarea"
              rows="3"
              :value="String(p.content ?? '')"
              @change="(e: any) => patchPrompt(idx, { content: e.target.value })"
            />
          </div>
        </div>
      </div>

      <!-- 高级 -->
      <div v-else class="raw-editor">
        <textarea
          v-model="rawJson"
          class="ps-textarea raw-textarea"
          spellcheck="false"
          @blur="applyRawJson"
        />
        <div class="raw-foot">
          <span v-if="rawJsonError" class="ps-error">{{ rawJsonError }}</span>
          <button class="action-btn" @click="applyRawJson">应用</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ps-panel { position: fixed; bottom: 0; left: 0; right: 0; z-index: 1000; background: linear-gradient(180deg, var(--tavern-mid-wood, #3a2e24), var(--tavern-dark-wood, #221a14)); border-top: 2px solid var(--tavern-gold, #e6b422); border-radius: 16px 16px 0 0; padding: 12px 20px 20px; box-shadow: 0 -4px 20px rgba(0,0,0,0.5); max-height: 75vh; display: flex; flex-direction: column; color: var(--tavern-parchment); font-size: 13px; }
.panel-handle { display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 12px; padding: 4px 0; position: relative; }
.handle-bar { width: 40px; height: 4px; border-radius: 2px; background: var(--tavern-amber-dark, #806840); }
.handle-text { font-size: 12px; font-weight: 600; color: var(--tavern-gold); display: inline-flex; align-items: center; gap: 4px; }
.inline-icon { vertical-align: -2px; margin-right: 2px; }
.handle-close { position: absolute; right: 16px; color: var(--tavern-amber-dark); cursor: pointer; padding: 4px; display: inline-flex; }
.handle-close:hover { color: var(--tavern-parchment); }
.dirty-dot { color: var(--tavern-gold); font-size: 10px; margin-left: 4px; }
.select-row { display: flex; gap: 8px; margin-bottom: 8px; align-items: center; }
.ps-select, .ps-input, .ps-textarea { background: rgba(42,30,20,0.7); border: 1px solid rgba(180,140,100,0.25); color: var(--tavern-parchment); border-radius: 8px; padding: 7px 10px; font-size: 12px; outline: none; }
.ps-select { flex: 1; cursor: pointer; }
.ps-input { flex: 1; min-width: 0; }
.ps-textarea { width: 100%; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.ps-select option, .ps-select optgroup { background: #1a1820; color: #e8e2d4; }
.ps-hint { flex: 1; font-size: 12px; color: var(--tavern-amber); }
.ps-error { font-size: 12px; color: var(--tavern-wine, #c0392b); margin-bottom: 6px; }
.ps-empty { padding: 32px; text-align: center; color: var(--tavern-amber-dark); }
.action-btn { min-width: 32px; height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(180,140,100,0.25); background: rgba(42,30,20,0.7); color: var(--tavern-amber); display: inline-flex; align-items: center; justify-content: center; gap: 4px; cursor: pointer; transition: all 0.18s; flex-shrink: 0; font-size: 12px; }
.action-btn:hover:not(:disabled) { border-color: var(--tavern-gold); color: var(--tavern-gold); }
.action-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.action-btn.primary { border-color: var(--tavern-gold); color: var(--tavern-gold); }
.action-btn.danger { border-color: rgba(192, 57, 43, 0.6); color: #e74c3c; }
.tab-bar { display: flex; gap: 2px; border-bottom: 1px solid rgba(180,140,100,0.15); margin-bottom: 0; flex-shrink: 0; }
.tab-btn { flex: 1; padding: 6px 0; display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: none; background: transparent; color: var(--tavern-amber-dark); font-size: 12px; cursor: pointer; border-bottom: 2px solid transparent; }
.tab-btn.active { color: var(--tavern-gold); border-bottom-color: var(--tavern-gold); }
.tab-content { flex: 1; overflow-y: auto; padding-top: 10px; }
.sampling-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
.sampling-field { display: flex; flex-direction: column; gap: 4px; }
.sampling-label { font-size: 11px; color: var(--tavern-amber); }
.prompt-list { display: flex; flex-direction: column; gap: 8px; }
.prompt-item { border: 1px solid rgba(180,140,100,0.15); border-radius: 8px; padding: 8px; background: rgba(42,30,20,0.4); }
.prompt-head { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.prompt-name { font-size: 12px; color: var(--tavern-gold); flex: 1; }
.prompt-role { font-size: 10px; color: var(--tavern-amber-dark); }
.raw-editor { display: flex; flex-direction: column; gap: 8px; }
.raw-textarea { min-height: 260px; }
.raw-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
</style>
