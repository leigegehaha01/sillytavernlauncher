<script setup lang="ts">
import { computed, ref } from 'vue'
import { chatState, loadChat, deleteChat, fetchChatGroups } from '../stores/chatStore'
import { charactersList, currentCharacter, selectCharacter } from '../stores/characterStore'
import type { ChatFile } from '../types'
import { PhChatCircle, PhTrash } from '@phosphor-icons/vue'
import ConfirmDialog from './ConfirmDialog.vue'

const chatGroups = computed(() => chatState.chatGroups)

/** P2-03: 待删除的聊天信息 */
const pendingDelete = ref<{ charFolder: string; fileName: string } | null>(null)
const showConfirmDialog = ref(false)

/** 加载历史聊天（若属于其他角色，先切换角色卡，保证人设/世界书/预设与聊天匹配） */
async function handleLoadChat(file: ChatFile) {
  const ch = charactersList.value.find(c => `default_${c.name}` === file.charFolder)
  if (ch && currentCharacter.value?.fileName !== ch.fileName) {
    await selectCharacter(ch)
  }
  await loadChat(file.charFolder, file.fileName)
}

/** P2-03: 点击删除按钮 */
function handleDeleteClick(charFolder: string, fileName: string) {
  pendingDelete.value = { charFolder, fileName }
  showConfirmDialog.value = true
}

/** P2-03: 认删除 */
async function handleConfirmDelete() {
  if (!pendingDelete.value) return
  await deleteChat(pendingDelete.value.charFolder, pendingDelete.value.fileName)
  showConfirmDialog.value = false
  pendingDelete.value = null
  fetchChatGroups()
}

/** P2-03: 取消删除 */
function handleCancelDelete() {
  showConfirmDialog.value = false
  pendingDelete.value = null
}

/** 格式化文件大小 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 格式化修改时间 */
function formatModified(ms: number | null): string {
  if (!ms) return ''
  const d = new Date(ms)
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** 判断某个聊天文件是否为当前活跃聊天 */
function isActive(file: ChatFile): boolean {
  return file.charFolder === chatState.currentCharFolder && file.fileName === chatState.currentFileName
}
</script>

<template>
  <div class="p-3">
    <!-- 分组标题 -->
    <div v-if="chatGroups.length === 0" class="text-center py-6">
      <div class="text-xs" style="color: var(--tavern-amber); opacity: 0.6;">暂无聊天记录</div>
    </div>

    <div v-for="group in chatGroups" :key="group.charFolder" class="mb-3">
      <!-- 角色分组标题 -->
      <div class="text-[10px] font-medium mb-1 px-2 uppercase tracking-wider" style="color: var(--tavern-amber-dark);">
        {{ group.charName }}
      </div>

      <!-- 文件列表 -->
      <div class="space-y-0.5">
        <div
          v-for="file in group.files"
          :key="file.fileName"
          class="w-full text-left px-2 py-1.5 rounded-lg flex items-center gap-2 transition-all duration-200 group relative"
          :style="{
            background: isActive(file) ? 'rgba(230, 180, 34, 0.12)' : 'transparent',
            borderLeft: isActive(file) ? '2px solid var(--tavern-gold)' : '2px solid transparent',
          }"
          @mouseenter="($event: MouseEvent) => { if (!isActive(file)) { ($event.currentTarget as HTMLElement).style.background = 'rgba(42, 30, 20, 0.5)'; } }"
          @mouseleave="($event: MouseEvent) => { if (!isActive(file)) { ($event.currentTarget as HTMLElement).style.background = 'transparent'; } }"
        >
          <!-- 点击区域加载聊天 -->
          <div
            class="flex items-center gap-2 flex-1 min-w-0 cursor-pointer"
            @click="handleLoadChat(file)"
          >
            <PhChatCircle :size="14" :style="{ color: isActive(file) ? 'var(--tavern-gold)' : 'var(--tavern-amber)' }" />
            <div class="flex-1 min-w-0">
              <div class="text-xs truncate" :style="{ color: isActive(file) ? 'var(--tavern-gold)' : 'var(--tavern-parchment-dark)' }">
                {{ file.fileName.replace('.jsonl', '') }}
              </div>
              <div class="text-[9px] flex gap-2" style="color: var(--tavern-amber-dark);">
                <span>{{ formatSize(file.size) }}</span>
                <span v-if="file.modifiedMs">{{ formatModified(file.modifiedMs) }}</span>
              </div>
            </div>
          </div>

          <!-- P2-03: 删除按钮 — hover 时显示 -->
          <button
            class="opacity-0 group-hover:opacity-100 transition-opacity duration-150 p-1 rounded hover:bg-red-900/30 shrink-0"
            style="color: var(--tavern-wine);"
            @click.stop="handleDeleteClick(file.charFolder, file.fileName)"
          >
            <PhTrash :size="13" />
          </button>
        </div>
      </div>
    </div>

    <!-- P2-03: 删除确认弹窗 -->
    <ConfirmDialog
      :visible="showConfirmDialog"
      title="删除聊天记录"
      :message="`确定要删除「${pendingDelete?.fileName?.replace('.jsonl', '') || ''}」吗？此操作不可恢复。`"
      confirm-text="删除"
      cancel-text="取消"
      @confirm="handleConfirmDelete"
      @cancel="handleCancelDelete"
    />
  </div>
</template>
