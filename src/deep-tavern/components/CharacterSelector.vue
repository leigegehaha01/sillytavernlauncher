<script setup lang="ts">
import { onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { characterState, charactersList, currentCharacter, fetchCharacters, selectCharacter } from '../stores/characterStore'
import { createChat } from '../stores/chatStore'
import { selectBgMode } from '../stores/backgroundStore'
import CharacterCard from './CharacterCard.vue'
import { PhX, PhArrowLeft, PhChatCircle } from '@phosphor-icons/vue'
import type { DtCharacter } from '../types'

const emit = defineEmits<{
  select: []
}>()

const router = useRouter()
const characters = computed(() => charactersList.value)
const hasSelected = computed(() => !!currentCharacter.value)

onMounted(() => {
  fetchCharacters()
})

async function handleSelectCharacter(char: DtCharacter) {
  if (!char) return
  await selectCharacter(char)
  // 自动切换到角色卡背景
  if (char.avatarBase64) {
    selectBgMode('character')
  }
  // 创建新聊天（使用角色的 first_mes 作为开场白）
  await createChat(char.name, char.firstMes || undefined)
  emit('select')
}

/** 直接进入聊天（不选角色卡） */
async function handleDirectChat() {
  // 创建一个"自由对话"模式的虚拟角色
  await selectCharacter({
    fileName: '_direct_chat',
    name: 'AI 助手',
    description: '你是一个友好、智能的 AI 助手。',
    firstMes: '你好！欢迎来到 DeepTavern 🍺 有什么我可以帮你的吗？',
    personality: '友好、健谈',
    avatarBase64: '',
  })
  // 直接聊天保持当前背景模式
  await createChat('AI 助手', '你好！欢迎来到 DeepTavern 🍺 有什么我可以帮你的吗？')
  emit('select')
}

/** 关闭遮罩：仅在已选中角色时允许"取消选择新角色"返回聊天，否则返回主界面 */
function handleClose() {
  if (hasSelected.value) {
    emit('select')
  } else {
    router.push('/')
  }
}
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-center justify-center" style="background: rgba(10, 8, 6, 0.92); backdrop-filter: blur(2px);">
    <!-- 左上角：返回主界面（未选中状态时） -->
    <button
      v-if="!hasSelected"
      class="absolute top-6 left-6 px-4 py-2 rounded-lg flex items-center gap-2 transition-all duration-200 tavern-btn-hover"
      style="background: rgba(42,30,20,0.6); color: var(--tavern-amber); border: 1px solid rgba(180,140,100,0.2);"
      @click="router.push('/')"
    >
      <PhArrowLeft :size="16" />
      <span class="text-sm">返回主界面</span>
    </button>

    <!-- 右上角：关闭按钮 -->
    <button
      class="absolute top-6 right-6 w-10 h-10 rounded-lg flex items-center justify-center transition-all duration-200 tavern-btn-hover"
      style="color: var(--tavern-amber); background: rgba(42,30,20,0.6); border: 1px solid rgba(180,140,100,0.2);"
      :title="hasSelected ? '返回聊天' : '返回主界面'"
      @click="handleClose"
    >
      <PhX :size="24" />
    </button>

    <div class="w-full max-w-4xl px-8">
      <!-- 标题 -->
      <h2 class="text-3xl mb-2 text-center" style="color: var(--tavern-gold); font-family: Georgia, 'Times New Roman', serif; text-shadow: 0 0 12px rgba(230, 180, 34, 0.3);">
        🍺 选择你的同伴
      </h2>
      <p class="text-center mb-8" style="color: var(--tavern-amber);">
        从酒馆的宾客中选择一位角色开始对话
      </p>

      <!-- 直接进入聊天按钮 -->
      <div class="flex justify-center mb-6">
        <button
          class="flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium transition-all duration-300"
          style="background: linear-gradient(135deg, rgba(230, 180, 34, 0.2), rgba(230, 180, 34, 0.1)); color: var(--tavern-gold); border: 1px solid rgba(230, 180, 34, 0.3); box-shadow: 0 0 20px rgba(230, 180, 34, 0.1);"
          @mouseenter="($event: MouseEvent) => { ($event.currentTarget as HTMLElement).style.boxShadow = '0 0 30px rgba(230, 180, 34, 0.25)'; ($event.currentTarget as HTMLElement).style.borderColor = 'rgba(230, 180, 34, 0.5)'; }"
          @mouseleave="($event: MouseEvent) => { ($event.currentTarget as HTMLElement).style.boxShadow = '0 0 20px rgba(230, 180, 34, 0.1)'; ($event.currentTarget as HTMLElement).style.borderColor = 'rgba(230, 180, 34, 0.3)'; }"
          @click="handleDirectChat"
        >
          <PhChatCircle :size="18" weight="fill" />
          直接开始聊天
        </button>
      </div>

      <!-- 加载状态 -->
      <div v-if="characterState.loading" class="text-center py-12" style="color: var(--tavern-amber);">
        <div class="text-xl mb-2">正在翻阅名册...</div>
      </div>

      <!-- 错误状态 -->
      <div v-else-if="characterState.error" class="text-center py-12" style="color: var(--tavern-wine);">
        <div class="text-xl mb-2">⚠️ 加载角色失败</div>
        <div class="text-sm">{{ characterState.error }}</div>
      </div>

      <!-- 空列表 -->
      <div v-else-if="characters.length === 0" class="text-center py-12" style="color: var(--tavern-amber);">
        <div class="text-xl mb-2">酒馆里暂无宾客</div>
        <div class="text-sm">请先在「角色卡管理」中导入角色卡</div>
      </div>

      <!-- 角色卡网格 -->
      <div v-else class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 max-h-[70vh] overflow-y-auto px-2 py-2" style="scrollbar-width: thin; scrollbar-color: var(--tavern-amber-dark) transparent;">
        <CharacterCard
          v-for="(char, index) in characters"
          :key="char.fileName"
          :character="char"
          :delay="index * 50"
          @click="handleSelectCharacter(char)"
        />
      </div>
    </div>
  </div>
</template>
