<script setup lang="ts">
import { onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { currentCharacter, avatarUrl, clearSelection } from '../stores/characterStore'
import { fetchChatGroups, createChat, clearChat } from '../stores/chatStore'
import ChatHistoryList from './ChatHistoryList.vue'
import { PhPlus, PhArrowLeft, PhUsersThree } from '@phosphor-icons/vue'

const router = useRouter()

const initial = computed(() => {
  return currentCharacter.value?.name ? currentCharacter.value.name.charAt(0).toUpperCase() : '?'
})

onMounted(() => {
  fetchChatGroups()
})

/** 返回主界面 */
function handleBackHome() {
  router.push('/')
}

/** 新建聊天（同一个角色） */
async function handleNewChat() {
  if (!currentCharacter.value) return
  await createChat(
    currentCharacter.value.name,
    currentCharacter.value.firstMes || undefined,
  )
  fetchChatGroups()
}

/** 切换其它角色：清空当前选择，让 CharacterSelector 重新出现 */
function handleChangeCharacter() {
  clearChat()
  clearSelection()
}
</script>

<template>
  <div class="h-full flex flex-col" style="background: rgba(26, 20, 16, 0.30); backdrop-filter: blur(2px); border-right: 1px solid rgba(180, 140, 100, 0.1);">
    <!-- 返回主界面 -->
    <div class="px-3 py-2 border-b" style="border-color: rgba(180, 140, 100, 0.1);">
      <button
        class="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-all duration-200 tavern-btn-hover"
        style="background: rgba(42, 30, 20, 0.6); color: var(--tavern-amber); border: 1px solid rgba(180, 140, 100, 0.15);"
        @click="handleBackHome"
      >
        <PhArrowLeft :size="14" />
        返回主界面
      </button>
    </div>

    <!-- 当前角色信息 -->
    <div class="p-4 border-b" style="border-color: rgba(180, 140, 100, 0.1);">
      <div class="flex items-center gap-3">
        <!-- 角色头像 -->
        <div class="w-10 h-10 rounded-full shrink-0 overflow-hidden flex items-center justify-center" style="background: var(--tavern-mid-wood); border: 2px solid rgba(180, 140, 100, 0.25);">
          <img v-if="avatarUrl" :src="avatarUrl" :alt="currentCharacter?.name" class="w-full h-full object-cover" />
          <span v-else class="text-lg font-bold" style="color: var(--tavern-gold);">{{ initial }}</span>
        </div>
        <!-- 角色名 -->
        <div class="flex-1 min-w-0">
          <div class="text-sm font-medium truncate" style="color: var(--tavern-parchment);">
            {{ currentCharacter?.name || '未选择角色' }}
          </div>
          <div v-if="currentCharacter?.personality" class="text-[10px] truncate" style="color: var(--tavern-amber);">
            {{ currentCharacter.personality }}
          </div>
        </div>
      </div>

      <!-- 操作按钮 -->
      <div class="flex gap-2 mt-3">
        <button
          class="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs transition-all duration-200 tavern-btn-hover"
          style="background: rgba(42, 30, 20, 0.6); color: var(--tavern-amber); border: 1px solid rgba(180, 140, 100, 0.15);"
          :disabled="!currentCharacter"
          @click="handleNewChat"
        >
          <PhPlus :size="14" />
          新对话
        </button>
        <button
          class="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-xs transition-all duration-200 tavern-btn-hover"
          style="background: rgba(42, 30, 20, 0.6); color: var(--tavern-amber); border: 1px solid rgba(180, 140, 100, 0.15);"
          title="切换角色"
          @click="handleChangeCharacter"
        >
          <PhUsersThree :size="14" />
        </button>
      </div>
    </div>

    <!-- 聊天历史 -->
    <div class="flex-1 overflow-y-auto">
      <ChatHistoryList />
    </div>
  </div>
</template>
