import { computed, onUnmounted } from 'vue'
import { chatState, sendMessage, cancelGeneration } from '../stores/chatStore'

/**
 * 流式聊天生命周期管理 composable。
 * 实际流式逻辑已在 chatStore 中封装，此 composable 主要负责组件卸载时自动取消生成。
 */
export function useStreamChat() {
  const isActive = computed(() => chatState.isGenerating)

  // 组件卸载时清理：如果正在生成则自动取消
  onUnmounted(() => {
    if (chatState.isGenerating) {
      cancelGeneration()
    }
  })

  return {
    startStream: (content: string) => sendMessage(content),
    stopStream: () => cancelGeneration(),
    isActive,
    streamingText: computed(() => chatState.streamingText),
  }
}
