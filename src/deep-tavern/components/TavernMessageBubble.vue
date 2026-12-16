<script setup lang="ts">
import { computed, ref } from 'vue'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { PhCaretDown, PhCaretUp, PhBrain } from '@phosphor-icons/vue'
import type { ChatMessage } from '../types'

const props = defineProps<{
  message: ChatMessage
  isStreaming: boolean
}>()

const isUser = computed(() => props.message.isUser)
const isSystem = computed(() => props.message.isSystem)
const displayName = computed(() => props.message.name || (props.message.isUser ? '用户' : 'AI'))
const initial = computed(() => displayName.value.charAt(0).toUpperCase())

/** 思考过程展开/收起状态 */
const thinkingExpanded = ref(false)

/**
 * 从消息内容中提取思考标签内容
 * 兼容三种格式：
 *   <thinking>...</thinking>   ← 后端 chat_engine 包裹后的标准格式
 *   <think>...</think>          ← DeepSeek 原生格式
 *   ```thinking ... ```         ← 极少数 fallback
 * 支持流式场景：标签未闭合时视为正在思考中
 */
const THINK_TAG_PATTERNS = [
  { open: /<thinking>/, close: /<\/thinking>/, openTag: '<thinking>', closeTag: '</thinking>' },
  { open: /<think>/, close: /<\/think>/, openTag: '<think>', closeTag: '</think>' },
]

const thinkingContent = computed(() => {
  const raw = props.message.mes || ''
  for (const pat of THINK_TAG_PATTERNS) {
    const openIdx = raw.search(pat.open)
    if (openIdx === -1) continue
    const afterOpen = raw.slice(openIdx + pat.openTag.length)
    const closeIdx = afterOpen.search(pat.close)
    if (closeIdx !== -1) {
      return { text: afterOpen.slice(0, closeIdx).trim(), isThinkingDone: true }
    }
    // 未闭合 → 流式中
    return { text: afterOpen.trim(), isThinkingDone: false }
  }
  return null
})

/** 是否有思考内容 */
const hasThinking = computed(() => thinkingContent.value !== null)

/** 正在思考中（流式 + 未闭合标签） */
const isThinkingInProgress = computed(() =>
  hasThinking.value && !thinkingContent.value!.isThinkingDone
)

/** 去掉思考标签后的正文内容 */
const bodyContent = computed(() => {
  let body = props.message.mes || ''
  // 移除已闭合的两种思考标签
  body = body.replace(/<thinking>[\s\S]*?<\/thinking>/g, '')
  body = body.replace(/<think>[\s\S]*?<\/think>/g, '')
  // 流式中：移除未闭合的思考标签及其后的所有内容
  body = body.replace(/<thinking>[\s\S]*$/, '')
  body = body.replace(/<think>[\s\S]*$/, '')
  return body.trim()
})

/** 是否还有正文内容（思考之外的内容） */
const hasBody = computed(() => bodyContent.value.length > 0)

/** Markdown 渲染 — 仅非流式消息使用 */
const renderedMarkdown = computed(() => {
  const html = marked.parse(bodyContent.value, { breaks: true, gfm: true }) as string
  return DOMPurify.sanitize(html)
})

/** 思考内容 Markdown 渲染 */
const renderedThinking = computed(() => {
  if (!thinkingContent.value) return ''
  const html = marked.parse(thinkingContent.value.text, { breaks: true, gfm: true }) as string
  return DOMPurify.sanitize(html)
})
</script>

<template>
  <div
    class="flex gap-3 message-bubble message-bubble-hover"
    :class="isUser ? 'flex-row-reverse' : 'flex-row'"
    :style="{ animation: isUser ? 'slideInRight 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both' : 'slideInLeft 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both' }"
  >
    <!-- 头像 -->
    <div
      class="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-bold"
      :style="{
        background: isUser ? 'var(--tavern-sapphire)' : 'var(--tavern-mid-wood)',
        color: isUser ? '#fff' : 'var(--tavern-gold)',
        border: isUser ? '1px solid rgba(52, 152, 219, 0.3)' : '1px solid rgba(180, 140, 100, 0.2)',
      }"
    >
      {{ initial }}
    </div>

    <!-- 消息气泡 -->
    <div class="max-w-[75%]">
      <!-- 发送者名称 -->
      <div
        class="text-[11px] mb-1 font-medium"
        :style="{
          color: isUser ? 'var(--tavern-sapphire)' : 'var(--tavern-amber)',
          textAlign: isUser ? 'right' : 'left',
        }"
      >
        {{ displayName }}
      </div>

      <!-- 消息内容 -->
      <div
        class="rounded-xl px-4 py-2.5 text-sm leading-relaxed"
        :style="{
          background: isUser
            ? 'linear-gradient(135deg, rgba(52, 152, 219, 0.2), rgba(52, 152, 219, 0.1))'
            : 'linear-gradient(135deg, rgba(42, 30, 20, 0.8), rgba(26, 20, 16, 0.9))',
          border: isUser
            ? '1px solid rgba(52, 152, 219, 0.25)'
            : '1px solid rgba(180, 140, 100, 0.15)',
          color: isSystem ? 'var(--tavern-amber)' : 'var(--tavern-parchment)',
        }"
      >
        <!-- ====== 思考过程区域 ====== -->
        <div v-if="hasThinking" class="thinking-block">
          <!-- 思考过程标题栏（点击展开/收起） -->
          <button
            class="thinking-header"
            @click="thinkingExpanded = !thinkingExpanded"
          >
            <PhBrain :size="14" weight="fill" class="thinking-icon" />
            <span class="thinking-label">
              {{ isThinkingInProgress ? '正在斟酒...' : '斟酒思考过程' }}
            </span>
            <PhCaretDown
              v-if="!thinkingExpanded"
              :size="12"
              class="thinking-caret"
            />
            <PhCaretUp
              v-else
              :size="12"
              class="thinking-caret"
            />
          </button>

          <!-- 思考内容（默认隐藏，点击标题展开） -->
          <transition name="thinking-slide">
            <div v-if="thinkingExpanded" class="thinking-content">
              <div class="message-content" v-html="renderedThinking" />
            </div>
          </transition>
        </div>

        <!-- ====== 正文内容 ====== -->
        <!-- 流式消息用纯文本+光标 -->
        <template v-if="isStreaming">
          <!-- 思考进行中时，正文还没出现 → 只显示思考动画 -->
          <template v-if="hasThinking && !hasBody">
            <div v-if="isThinkingInProgress" class="thinking-anim">
              <div class="pouring-wine"></div>
            </div>
          </template>
          <!-- 有正文时显示正文 -->
          <template v-else>
            <span style="white-space: pre-wrap; word-break: break-word;">{{ bodyContent }}</span>
            <span
              class="inline-block ml-0.5"
              style="color: var(--tavern-gold); animation: cursorBlink 1s step-end infinite; font-weight: bold;"
            >▍</span>
          </template>
        </template>
        <!-- 非流式消息用 Markdown 渲染 -->
        <div v-else-if="hasBody" class="message-content" v-html="renderedMarkdown" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ====== 思考过程区块样式 ====== */
.thinking-block {
  margin-bottom: 8px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(230, 180, 34, 0.15);
  background: rgba(0, 0, 0, 0.15);
}

.thinking-header {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 6px 10px;
  background: rgba(230, 180, 34, 0.06);
  border: none;
  cursor: pointer;
  color: var(--tavern-amber);
  font-size: 12px;
  transition: background 0.2s ease;
}

.thinking-header:hover {
  background: rgba(230, 180, 34, 0.12);
}

.thinking-icon {
  color: var(--tavern-gold);
  flex-shrink: 0;
  animation: brainPulse 2s ease-in-out infinite;
}

.thinking-label {
  flex: 1;
  text-align: left;
  font-style: italic;
}

.thinking-caret {
  color: var(--tavern-amber-dark);
  flex-shrink: 0;
  transition: transform 0.2s ease;
}

.thinking-content {
  padding: 8px 10px;
  border-top: 1px solid rgba(230, 180, 34, 0.1);
  max-height: 300px;
  overflow-y: auto;
  font-size: 12px;
  line-height: 1.5;
  color: var(--tavern-parchment-dark);
  scrollbar-width: thin;
  scrollbar-color: var(--tavern-amber-dark) transparent;
}

.thinking-content::-webkit-scrollbar {
  width: 4px;
}

.thinking-content::-webkit-scrollbar-thumb {
  background: var(--tavern-amber-dark);
  border-radius: 2px;
}

/* 思考过程展开/收起动画 */
.thinking-slide-enter-active,
.thinking-slide-leave-active {
  transition: all 0.3s ease;
  max-height: 300px;
  overflow: hidden;
}

.thinking-slide-enter-from,
.thinking-slide-leave-to {
  max-height: 0;
  opacity: 0;
  padding-top: 0;
  padding-bottom: 0;
}

/* ====== 正在斟酒动画 ====== */
.thinking-anim {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 0;
}

.pouring-wine {
  width: 24px;
  height: 32px;
  position: relative;
  animation: pouringWine 1.5s ease-in-out infinite;
}

.pouring-wine::before {
  content: '🍷';
  font-size: 22px;
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
}

/* 大脑脉冲动画 */
@keyframes brainPulse {
  0%, 100% { opacity: 0.6; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.1); }
}

/* 斟酒动画 */
@keyframes pouringWine {
  0%, 100% { transform: rotate(0deg) translateY(0); }
  25% { transform: rotate(-15deg) translateY(-2px); }
  50% { transform: rotate(15deg) translateY(-1px); }
  75% { transform: rotate(-5deg) translateY(0); }
}
</style>
