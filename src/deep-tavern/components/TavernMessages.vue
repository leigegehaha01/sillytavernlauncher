<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { chatState, currentChatMessages, retryLast, dismissError } from '../stores/chatStore'
import TavernMessageBubble from './TavernMessageBubble.vue'

const messagesContainer = ref<HTMLElement | null>(null)

// 消息更新时自动滚动到底部
watch(
  () => currentChatMessages.value.length,
  async () => {
    await nextTick()
    scrollToBottom()
  },
)

watch(
  () => chatState.streamingText,
  async () => {
    await nextTick()
    scrollToBottom()
  },
)

function scrollToBottom() {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}
</script>

<template>
  <div
    ref="messagesContainer"
    class="messages-area px-4 py-6 space-y-4"
  >
    <!-- P2-09: 错误状态横幅 -->
    <div v-if="chatState.error" class="error-banner">
      <span class="error-icon">🍷💥</span>
      <span class="error-text">{{ chatState.error }}</span>
      <button class="error-retry-btn" @click="retryLast">🔄 重试</button>
      <button class="error-dismiss-btn" @click="dismissError">✕</button>
    </div>

    <!-- 空状态 -->
    <div v-if="chatState.messages.length === 0 && !chatState.isGenerating" class="flex items-center justify-center h-full">
      <div class="text-center" style="color: var(--tavern-amber);">
        <div class="text-4xl mb-3">🍺</div>
        <div class="text-lg" style="color: var(--tavern-gold);">欢迎来到 DeepTavern</div>
        <div class="text-sm mt-1">选择一位角色开始对话</div>
      </div>
    </div>

    <!-- 消息列表 -->
    <TavernMessageBubble
      v-for="(msg, index) in currentChatMessages"
      :key="index"
      :message="msg"
      :is-streaming="chatState.isGenerating && index === currentChatMessages.length - 1 && !msg.isUser"
    />

    <!-- P1-08: 生成中指示器 — 烛光摇曳小图标 + 文案 -->
    <div v-if="chatState.isGenerating" class="generating-indicator">
      <div class="mini-flame"></div>
      <span class="text-sm" style="color: var(--tavern-amber);">正在斟酒...</span>
    </div>
  </div>
</template>

<style scoped>
/* P1-10: 羊皮卷轴纹理底色 */
.messages-area {
  background:
    /* 暗木色叠加 */
    linear-gradient(180deg, rgba(42, 30, 20, 0.15) 0%, rgba(26, 20, 16, 0.25) 100%),
    /* 羊皮纸底色 */
    var(--tavern-parchment-dark);
  background-color: rgba(42, 30, 20, 0.95);
  background-blend-mode: overlay;
  /* 琥珀色细条滚动条 */
  scrollbar-width: thin;
  scrollbar-color: var(--tavern-amber-dark) transparent;
}

/* Webkit 滚动条样式 */
.messages-area::-webkit-scrollbar {
  width: 6px;
}

.messages-area::-webkit-scrollbar-track {
  background: transparent;
}

.messages-area::-webkit-scrollbar-thumb {
  background: var(--tavern-amber-dark);
  border-radius: 3px;
}

.messages-area::-webkit-scrollbar-thumb:hover {
  background: var(--tavern-amber);
}

/* P1-08: 生成中指示器 */
.generating-indicator {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-radius: 8px;
  background: rgba(42, 30, 20, 0.6);
  border: 1px solid rgba(230, 180, 34, 0.15);
  width: fit-content;
  margin: 0 auto;
}

/* 小火焰图标 */
.mini-flame {
  width: 8px;
  height: 12px;
  background: linear-gradient(to top, var(--tavern-gold), #ff8c00);
  border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
  animation: miniFlamePulse 0.8s ease-in-out infinite;
  box-shadow: 0 0 8px rgba(230, 180, 34, 0.4);
  flex-shrink: 0;
}
</style>
