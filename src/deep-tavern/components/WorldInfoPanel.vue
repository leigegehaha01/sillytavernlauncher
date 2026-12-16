<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import {
  PhBook, PhPlus, PhTrash, PhFloppyDisk, PhX,
  PhMagnifyingGlass, PhCaretDown, PhCaretRight, PhArrowsClockwise,
} from '@phosphor-icons/vue'
import {
  wiState,
  fetchWorldInfoList,
  selectWorldInfo,
  saveCurrent,
  deleteWorldInfo,
  addEntry,
  deleteEntry,
  updateEntry,
  currentEntryCount,
  BUILTIN_CHARACTER_BOOK,
  NO_WORLD_INFO,
} from '../stores/worldInfoStore'
import { characterState } from '../stores/characterStore'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ close: [] }>()

const filter = ref('')
const expandedUid = ref<string | null>(null)
const showSaveAs = ref(false)
const saveAsName = ref('')

const hasBuiltinBook = computed(() => !!characterState.fullCharData?.characterBook)
const builtinBookEntryCount = computed(() => {
  const book = characterState.fullCharData?.characterBook as
    | { entries?: Record<string, unknown> | unknown[] } | undefined
  if (!book?.entries) return 0
  if (Array.isArray(book.entries)) return book.entries.length
  return Object.keys(book.entries).length
})
const linkedWorldName = computed(() => characterState.fullCharData?.worldName ?? '')

const filteredEntries = computed(() => {
  const c = wiState.currentContent
  if (!c?.entries) return [] as Array<{ uid: string; entry: Record<string, unknown> }>
  const list: Array<{ uid: string; entry: Record<string, unknown> }> = []
  for (const [uid, entry] of Object.entries(c.entries)) {
    list.push({ uid, entry: entry as Record<string, unknown> })
  }
  const q = filter.value.trim().toLowerCase()
  const filtered = q
    ? list.filter(({ entry }) => {
        const comment = String(entry.comment ?? '').toLowerCase()
        const content = String(entry.content ?? '').toLowerCase()
        const keys = Array.isArray(entry.key) ? (entry.key as string[]).join(',').toLowerCase() : ''
        return comment.includes(q) || content.includes(q) || keys.includes(q)
      })
    : list
  filtered.sort((a, b) => Number(a.entry.order ?? 100) - Number(b.entry.order ?? 100))
  return filtered
})

function keysToString(keys: unknown): string {
  return Array.isArray(keys) ? (keys as string[]).join(', ') : ''
}
function stringToKeys(s: string): string[] {
  return s.split(/[,，;；]/).map(x => x.trim()).filter(Boolean)
}

onMounted(() => { fetchWorldInfoList() })

// 只在角色真正切换时同步（characterStore.selectCharacter 已负责调用）；
// 打开面板只刷新列表，不覆盖用户手选世界书/丢弃未保存修改
watch(() => props.visible, v => {
  if (v) fetchWorldInfoList()
})

async function handleSelect(name: string) {
  await selectWorldInfo(name)
  expandedUid.value = null
}

function handleAddEntry() {
  if (wiState.selectedName === NO_WORLD_INFO) return
  expandedUid.value = addEntry()
}

async function handleSave() {
  if (wiState.selectedName === BUILTIN_CHARACTER_BOOK) {
    showSaveAs.value = true
    saveAsName.value = (characterState.fullCharData?.name ?? 'character') + ' 世界书'
    return
  }
  await saveCurrent()
}

async function handleSaveAsConfirm() {
  const name = saveAsName.value.trim()
  if (!name) return
  if (/[\\/:*?"<>|]/.test(name)) {
    alert('名称包含非法字符（不能含 \\ / : * ? " < > |）')
    return
  }
  const ok = await saveCurrent(name)
  if (ok) showSaveAs.value = false
}

async function handleDelete(name: string) {
  if (!confirm(`确认删除世界书「${name}」？此操作不可恢复。`)) return
  await deleteWorldInfo(name)
}

function toggleExpand(uid: string) {
  expandedUid.value = expandedUid.value === uid ? null : uid
}

const POSITION_LABELS: Record<number, string> = {
  0: '角色定义之前',
  1: '角色定义之后',
  2: 'Author Note 顶部',
  3: 'Author Note 底部',
  4: '@D 深度注入',
}
</script>

<template>
  <Transition name="wi-panel">
    <div v-if="visible" class="wi-panel">
      <div class="panel-handle">
        <div class="handle-bar"></div>
        <span class="handle-text">
          <PhBook :size="14" class="inline-icon" />
          世界书
          <span v-if="wiState.dirty" class="dirty-dot" title="未保存改动">●</span>
        </span>
        <span class="handle-close" @click="emit('close')">
          <PhX :size="14" />
        </span>
      </div>

      <div class="select-row">
        <div class="select-wrap">
          <select
            class="wi-select"
            :value="wiState.selectedName"
            @change="(e) => handleSelect(((e.target as HTMLSelectElement).value))"
          >
            <option :value="NO_WORLD_INFO">— 不使用世界书 —</option>
            <option v-if="hasBuiltinBook" :value="BUILTIN_CHARACTER_BOOK">
              📖 角色卡内置（{{ builtinBookEntryCount }} 条）
            </option>
            <option v-for="w in wiState.list" :key="w.fileName" :value="w.name">
              {{ w.name === linkedWorldName ? '🔗 ' : '' }}{{ w.name }}（{{ w.entryCount }} 条）
            </option>
          </select>
          <PhCaretDown :size="12" class="select-caret" />
        </div>

        <button class="action-btn" title="刷新列表" @click="fetchWorldInfoList">
          <PhArrowsClockwise :size="14" />
        </button>
        <button class="action-btn" title="新建条目"
          :disabled="wiState.selectedName === NO_WORLD_INFO"
          @click="handleAddEntry">
          <PhPlus :size="14" />
        </button>
        <button class="action-btn" :class="{ primary: wiState.dirty }"
          title="保存"
          :disabled="!wiState.dirty || wiState.saving"
          @click="handleSave">
          <PhFloppyDisk :size="14" />
        </button>
        <button v-if="wiState.selectedName && wiState.selectedName !== BUILTIN_CHARACTER_BOOK && wiState.selectedName !== NO_WORLD_INFO"
          class="action-btn danger"
          title="删除该世界书"
          @click="handleDelete(wiState.selectedName)">
          <PhTrash :size="14" />
        </button>
      </div>

      <div v-if="wiState.error" class="wi-error">{{ wiState.error }}</div>
      <div v-if="hasBuiltinBook && wiState.selectedName === BUILTIN_CHARACTER_BOOK" class="hint-bar">
        当前为「角色卡内置世界书」。修改后点保存会引导你「另存为」一份外部世界书。
      </div>
      <div v-else-if="!characterState.fullCharData" class="hint-bar">
        请先选择角色，再编辑世界书。
      </div>

      <div v-if="wiState.currentContent" class="search-row">
        <PhMagnifyingGlass :size="12" class="search-icon" />
        <input v-model="filter" type="text" class="search-input" placeholder="按关键词、注释或内容搜索…" />
        <span class="entry-count">{{ filteredEntries.length }} / {{ currentEntryCount }} 条</span>
      </div>

      <div v-if="wiState.currentContent" class="entries-list">
        <div v-for="{ uid, entry } in filteredEntries" :key="uid"
          class="entry-card"
          :class="{ disabled: entry.disable, constant: entry.constant, expanded: expandedUid === uid }">
          <div class="entry-header" @click="toggleExpand(uid)">
            <PhCaretRight v-if="expandedUid !== uid" :size="12" class="caret" />
            <PhCaretDown v-else :size="12" class="caret" />
            <span class="entry-title">{{ entry.comment || `(无标题 #${uid})` }}</span>
            <span v-if="entry.constant" class="badge badge-constant" title="常驻条目">常驻</span>
            <span v-if="entry.disable" class="badge badge-disabled" title="已禁用">禁</span>
            <span v-if="Array.isArray(entry.key) && (entry.key as string[]).length" class="entry-keys">
              {{ (entry.key as string[]).slice(0, 3).join('｜') }}{{ (entry.key as string[]).length > 3 ? '…' : '' }}
            </span>
            <button class="entry-del" title="删除条目" @click.stop="deleteEntry(uid)">
              <PhTrash :size="12" />
            </button>
          </div>

          <div v-if="expandedUid === uid" class="entry-body" @click.stop>
            <div class="form-row">
              <label class="form-label">标题 / 注释</label>
              <input type="text" class="form-input"
                :value="entry.comment ?? ''"
                @input="updateEntry(uid, { comment: ($event.target as HTMLInputElement).value })" />
            </div>
            <div class="form-row">
              <label class="form-label">关键词（,分隔）</label>
              <input type="text" class="form-input" placeholder="例：吧台, 调酒师, 卡座"
                :value="keysToString(entry.key)"
                @input="updateEntry(uid, { key: stringToKeys(($event.target as HTMLInputElement).value) })" />
            </div>
            <div class="form-row">
              <label class="form-label">次级关键词（可选）</label>
              <input type="text" class="form-input" placeholder="与主关键词同时命中才触发"
                :value="keysToString(entry.keysecondary)"
                @input="updateEntry(uid, { keysecondary: stringToKeys(($event.target as HTMLInputElement).value) })" />
            </div>
            <div class="form-row">
              <label class="form-label">内容</label>
              <textarea class="form-textarea" rows="6"
                :value="(entry.content as string) ?? ''"
                @input="updateEntry(uid, { content: ($event.target as HTMLTextAreaElement).value })"></textarea>
            </div>

            <div class="form-grid">
              <label class="form-check">
                <input type="checkbox"
                  :checked="!!entry.constant"
                  @change="updateEntry(uid, { constant: ($event.target as HTMLInputElement).checked })" />
                <span>常驻（不依赖关键词）</span>
              </label>
              <label class="form-check">
                <input type="checkbox"
                  :checked="!!entry.disable"
                  @change="updateEntry(uid, { disable: ($event.target as HTMLInputElement).checked })" />
                <span>禁用</span>
              </label>
              <label class="form-check">
                <span class="form-label-inline">注入位置</span>
                <select class="form-input form-input-sm"
                  :value="(entry.position ?? 0) as number"
                  @change="updateEntry(uid, { position: Number(($event.target as HTMLSelectElement).value) })">
                  <option v-for="(label, val) in POSITION_LABELS" :key="val" :value="Number(val)">
                    {{ label }}
                  </option>
                </select>
              </label>
              <label class="form-check">
                <span class="form-label-inline">优先级</span>
                <input type="number" class="form-input form-input-sm"
                  :value="(entry.order ?? 100) as number"
                  @input="updateEntry(uid, { order: Number(($event.target as HTMLInputElement).value) })" />
              </label>
              <label class="form-check">
                <span class="form-label-inline">概率%</span>
                <input type="number" class="form-input form-input-sm" min="0" max="100"
                  :value="(entry.probability ?? 100) as number"
                  @input="updateEntry(uid, { probability: Number(($event.target as HTMLInputElement).value) })" />
              </label>
            </div>
          </div>
        </div>

        <div v-if="filteredEntries.length === 0" class="empty-tip">
          {{ filter ? '没有命中过滤条件的条目' : '暂无条目，点击 ＋ 新建一条' }}
        </div>
      </div>

      <!-- 另存为对话框 -->
      <div v-if="showSaveAs" class="save-as-mask" @click.self="showSaveAs = false">
        <div class="save-as-dialog">
          <div class="dialog-title">另存为新世界书</div>
          <input v-model="saveAsName" type="text" class="form-input" placeholder="输入世界书名称（不含 .json）" />
          <div class="dialog-actions">
            <button class="action-btn" @click="showSaveAs = false">取消</button>
            <button class="action-btn primary" @click="handleSaveAsConfirm">保存</button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.wi-panel {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 50;
  background: linear-gradient(180deg, var(--tavern-mid-wood), var(--tavern-dark-wood));
  border-top: 2px solid var(--tavern-gold);
  border-radius: 16px 16px 0 0;
  padding: 12px 20px 20px;
  box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.5);
  max-height: 75vh;
  display: flex;
  flex-direction: column;
}

.panel-handle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: default;
  margin-bottom: 12px;
  padding: 4px 0;
  position: relative;
}
.handle-bar {
  width: 40px; height: 4px;
  border-radius: 2px;
  background: var(--tavern-amber-dark);
}
.handle-text {
  font-size: 12px; font-weight: 600;
  color: var(--tavern-gold);
  display: inline-flex; align-items: center; gap: 4px;
}
.inline-icon { vertical-align: -2px; margin-right: 2px; }
.dirty-dot {
  margin-left: 4px;
  color: var(--tavern-wine);
  font-size: 12px;
  animation: gentlePulse 1.5s ease-in-out infinite;
}
.handle-close {
  position: absolute; right: 16px;
  color: var(--tavern-amber-dark);
  cursor: pointer;
  padding: 4px;
  display: inline-flex;
}
.handle-close:hover { color: var(--tavern-parchment); }

.select-row {
  display: flex; gap: 8px; margin-bottom: 8px;
  align-items: center;
}
.select-wrap { position: relative; flex: 1; }
.wi-select {
  width: 100%;
  background: rgba(42, 30, 20, 0.7);
  border: 1px solid rgba(180, 140, 100, 0.25);
  color: var(--tavern-parchment);
  border-radius: 8px;
  padding: 7px 28px 7px 10px;
  font-size: 12px;
  appearance: none;
  cursor: pointer;
  outline: none;
}
.wi-select:focus { border-color: var(--tavern-gold); }
.select-caret {
  position: absolute; right: 8px; top: 50%;
  transform: translateY(-50%);
  color: var(--tavern-amber);
  pointer-events: none;
}
.action-btn {
  min-width: 32px; height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(180, 140, 100, 0.25);
  background: rgba(42, 30, 20, 0.7);
  color: var(--tavern-amber);
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  cursor: pointer;
  transition: all 0.18s;
  flex-shrink: 0;
  font-size: 12px;
}
.action-btn:hover:not(:disabled) {
  border-color: var(--tavern-gold);
  color: var(--tavern-gold);
  background: rgba(60, 42, 28, 0.85);
}
.action-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.action-btn.primary {
  background: rgba(230, 180, 34, 0.18);
  border-color: rgba(230, 180, 34, 0.55);
  color: var(--tavern-gold);
  animation: gentlePulse 2s ease-in-out infinite;
}
.action-btn.danger:hover {
  border-color: var(--tavern-wine);
  color: var(--tavern-wine);
  background: rgba(139, 37, 0, 0.2);
}

.wi-error {
  font-size: 11px;
  color: var(--tavern-wine);
  background: rgba(139, 37, 0, 0.18);
  padding: 6px 10px;
  border-radius: 6px;
  margin-bottom: 8px;
  border: 1px solid rgba(139, 37, 0, 0.35);
}
.hint-bar {
  font-size: 11px;
  color: var(--tavern-amber);
  background: rgba(230, 180, 34, 0.07);
  padding: 6px 10px;
  border-radius: 6px;
  margin-bottom: 8px;
  border: 1px solid rgba(230, 180, 34, 0.18);
}

.search-row {
  display: flex;
  align-items: center;
  gap: 6px;
  background: rgba(42, 30, 20, 0.6);
  border: 1px solid rgba(180, 140, 100, 0.18);
  border-radius: 8px;
  padding: 6px 10px;
  margin-bottom: 8px;
}
.search-icon { color: var(--tavern-amber); }
.search-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  color: var(--tavern-parchment);
  font-size: 12px;
}
.search-input::placeholder { color: var(--tavern-amber-dark); }
.entry-count {
  font-size: 10px;
  color: var(--tavern-amber-dark);
  flex-shrink: 0;
}

.entries-list {
  flex: 1;
  overflow-y: auto;
  display: flex; flex-direction: column;
  gap: 6px;
  padding-right: 4px;
}
.entry-card {
  border: 1px solid rgba(180, 140, 100, 0.2);
  border-radius: 8px;
  background: rgba(34, 24, 18, 0.55);
  transition: border-color 0.18s, background 0.18s;
}
.entry-card.expanded { border-color: rgba(230, 180, 34, 0.4); }
.entry-card.disabled { opacity: 0.5; }
.entry-card.constant { border-left: 3px solid var(--tavern-emerald); }

.entry-header {
  display: flex; align-items: center; gap: 6px;
  padding: 8px 10px;
  cursor: pointer;
  user-select: none;
}
.entry-header:hover { background: rgba(60, 42, 28, 0.4); }
.caret { color: var(--tavern-amber-dark); flex-shrink: 0; }
.entry-title {
  font-size: 12px;
  color: var(--tavern-parchment);
  font-weight: 500;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.badge {
  font-size: 9px;
  padding: 2px 5px;
  border-radius: 4px;
  flex-shrink: 0;
  font-weight: 600;
}
.badge-constant {
  background: rgba(39, 174, 96, 0.18);
  color: var(--tavern-emerald);
  border: 1px solid rgba(39, 174, 96, 0.35);
}
.badge-disabled {
  background: rgba(139, 37, 0, 0.2);
  color: var(--tavern-wine);
}
.entry-keys {
  font-size: 10px;
  color: var(--tavern-amber-dark);
  flex-shrink: 0;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-del {
  background: transparent;
  border: none;
  color: var(--tavern-amber-dark);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: inline-flex;
  flex-shrink: 0;
}
.entry-del:hover {
  color: var(--tavern-wine);
  background: rgba(139, 37, 0, 0.18);
}

.entry-body {
  padding: 10px 12px 12px 24px;
  display: flex; flex-direction: column; gap: 8px;
  border-top: 1px dashed rgba(180, 140, 100, 0.18);
}
.form-row { display: flex; flex-direction: column; gap: 4px; }
.form-label {
  font-size: 10px;
  color: var(--tavern-amber);
  font-weight: 500;
}
.form-label-inline {
  font-size: 10px;
  color: var(--tavern-amber);
  font-weight: 500;
  white-space: nowrap;
}
.form-input, .form-textarea {
  background: rgba(20, 14, 10, 0.6);
  border: 1px solid rgba(180, 140, 100, 0.22);
  color: var(--tavern-parchment);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  outline: none;
  transition: border-color 0.18s;
}
.form-input:focus, .form-textarea:focus {
  border-color: var(--tavern-gold);
}
.form-input-sm { padding: 4px 6px; min-width: 80px; }
.form-textarea { resize: vertical; line-height: 1.5; font-family: inherit; }
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 14px;
  margin-top: 4px;
}
.form-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--tavern-parchment);
  cursor: pointer;
}
.form-check input[type='checkbox'] { accent-color: var(--tavern-gold); }

.empty-tip {
  text-align: center;
  font-size: 11px;
  color: var(--tavern-amber-dark);
  padding: 24px 0;
}

/* 另存为对话框 */
.save-as-mask {
  position: fixed; inset: 0; z-index: 60;
  background: rgba(0, 0, 0, 0.45);
  display: flex; align-items: center; justify-content: center;
}
.save-as-dialog {
  background: var(--tavern-mid-wood);
  border: 1px solid var(--tavern-gold);
  border-radius: 12px;
  padding: 18px 20px;
  width: 360px;
  display: flex; flex-direction: column; gap: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
}
.dialog-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--tavern-gold);
}
.dialog-actions {
  display: flex; justify-content: flex-end; gap: 8px;
}

/* 进出动画 */
.wi-panel-enter-active, .wi-panel-leave-active {
  transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1), opacity 0.2s ease;
}
.wi-panel-enter-from, .wi-panel-leave-to {
  transform: translateY(100%);
  opacity: 0;
}

@keyframes gentlePulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}
</style>

