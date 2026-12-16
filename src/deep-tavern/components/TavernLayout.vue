<script setup lang="ts">
import { computed } from 'vue'
import TavernSidebar from './TavernSidebar.vue'
import TavernTopBar from './TavernTopBar.vue'
import TavernMessages from './TavernMessages.vue'
import TavernInput from './TavernInput.vue'
import CharacterSelector from './CharacterSelector.vue'
import { characterState } from '../stores/characterStore'

/** 角色选择器是否打开：完全由「当前是否选中了角色」驱动，避免局部 ref 与全局 store 不同步 */
const showCharacterSelector = computed(() => !characterState.selectedCharacter)

/** 关闭角色选择器但没选中：等价于"放弃选择"，回到「未选中」态由父级处理 */
function handleSelectorClose() {
  // 如果用户什么都没选就关闭，且本来也没选中，就保持未选中（让上层/路由决定下一步）
  // 这里不做额外操作；选中流程会在 CharacterSelector 内调用 selectCharacter
}
</script>

<template>
  <!-- 注意：背景透明，让 DeepTavernView 的 .background-layer 透出来 -->
  <div class="flex flex-col h-full">
    <!-- 顶栏 -->
    <TavernTopBar class="shrink-0" style="height: 48px;" />
    <!-- 三栏主体 -->
    <div class="flex flex-1 overflow-hidden">
      <!-- 左侧栏 -->
      <TavernSidebar class="shrink-0" style="width: 220px;" />
      <!-- 中间消息区 -->
      <div class="flex flex-col flex-1 overflow-hidden" style="background: rgba(42,30,20,0.06); backdrop-filter: blur(0px);">
        <TavernMessages class="flex-1 overflow-y-auto" />
        <TavernInput class="shrink-0" />
      </div>
    </div>
    <!-- 角色选择遮罩 -->
    <CharacterSelector v-if="showCharacterSelector" @select="handleSelectorClose" />
  </div>
</template>
