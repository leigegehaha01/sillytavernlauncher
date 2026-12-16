<script setup lang="ts">
import { ref } from 'vue'
import { chatState, sendMessage, cancelGeneration, createChat } from '../stores/chatStore'
import { currentCharacter } from '../stores/characterStore'
import { PhPaperPlaneTilt, PhStopCircle } from '@phosphor-icons/vue'

const inputText = ref('')
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const isFocused = ref(false)

/** 自动调整 textarea 高度 */
function autoResize() {
  const el = textareaRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 150) + 'px'
}

/** 发送消息 */
async function handleSend() {
  const text = inputText.value.trim()
  if (!text || chatState.isGenerating) return

  // 确保已有聊天
  if (!chatState.currentFileName && currentCharacter.value) {
    await createChat(
      currentCharacter.value.name,
      currentCharacter.value.firstMes || undefined,
    )
  }

  inputText.value = ''
  if (textareaRef.value) {
    textareaRef.value.style.height = 'auto'
  }
  await sendMessage(text)
}

/** 键盘事件：Enter 发送、Shift+Enter 换行 */
function handleKeydown(e: KeyboardEvent) {
  // 中文输入法组合态下按 Enter 是选词，不应发送
  if (e.isComposing || e.keyCode === 229) return
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    handleSend()
  }
}

/** 取消生成 */
function handleCancel() {
  cancelGeneration()
}
</script>

<template>
  <div class="px-4 py-3" style="background: rgba(26, 20, 16, 0.5); border-top: 1px solid rgba(180, 140, 100, 0.1);">
    <div class="flex items-end gap-2 max-w-4xl mx-auto">
      <!-- 输入区域 -->
      <div class="flex-1 relative">
        <textarea
          ref="textareaRef"
          v-model="inputText"
          :placeholder="chatState.isGenerating ? 'AI 正在思考...' : '输入消息... (Enter 发送，Shift+Enter 换行)'"
          :disabled="chatState.isGenerating"
          class="w-full resize-none rounded-xl px-4 py-2.5 text-sm outline-none transition-all duration-300"
          :class="{ 'input-focused': isFocused }"
          style="background: rgba(42, 30, 20, 0.8); border: 1px solid rgba(180, 140, 100, 0.2); color: var(--tavern-parchment); min-height: 42px; max-height: 150px;"
          @input="autoResize"
          @keydown="handleKeydown"
          @focus="isFocused = true"
          @blur="isFocused = false"
          rows="1"
        />
      </div>

      <!-- 发送/取消按钮 — P2-06: 添加 tavern-btn-hover -->
      <button
        v-if="!chatState.isGenerating"
        class="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-200 tavern-btn-hover"
        :style="{
          background: inputText.trim() ? 'var(--tavern-gold)' : 'rgba(42, 30, 20, 0.6)',
          color: inputText.trim() ? 'var(--tavern-dark-wood)' : 'var(--tavern-amber)',
          cursor: inputText.trim() ? 'pointer' : 'not-allowed',
        }"
        :disabled="!inputText.trim()"
        @click="handleSend"
      >
        <PhPaperPlaneTilt :size="18" weight="fill" />
      </button>
      <button
        v-else
        class="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-200 tavern-btn-hover"
        style="background: var(--tavern-wine); color: var(--tavern-parchment); cursor: pointer;"
        @click="handleCancel"
      >
        <PhStopCircle :size="20" weight="fill" />
      </button>
    </div>
  </div>
</template>

<style scoped>
/* P1-05: 聚焦时金色脉冲呼吸光效 */
.input-focused {
  border-color: rgba(230, 180, 34, 0.4) !important;
  animation: pulseGold 2s ease-in-out infinite;
}
</style>
