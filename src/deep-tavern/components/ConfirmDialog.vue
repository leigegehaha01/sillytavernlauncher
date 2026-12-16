<script setup lang="ts">
const props = defineProps<{
  visible: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
}>()

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

function handleConfirm() {
  emit('confirm')
}

function handleCancel() {
  emit('cancel')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="confirm-fade">
      <div v-if="visible" class="confirm-overlay" @click.self="handleCancel">
        <div class="confirm-dialog">
          <!-- 标题 -->
          <div class="confirm-title">{{ title }}</div>
          <!-- 内容 -->
          <div class="confirm-message">{{ message }}</div>
          <!-- 按钮 -->
          <div class="confirm-actions">
            <button class="confirm-btn-cancel" @click="handleCancel">
              {{ cancelText || '取消' }}
            </button>
            <button class="confirm-btn-confirm" @click="handleConfirm">
              {{ confirmText || '确认' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(2px);
}

.confirm-dialog {
  background: linear-gradient(135deg, var(--tavern-dark-wood), var(--tavern-mid-wood));
  border: 2px solid var(--tavern-gold);
  border-radius: 12px;
  padding: 24px;
  min-width: 320px;
  max-width: 420px;
  box-shadow:
    0 0 20px rgba(230, 180, 34, 0.2),
    0 8px 32px rgba(0, 0, 0, 0.5);
  animation: confirmIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both;
}

.confirm-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--tavern-gold);
  margin-bottom: 12px;
  text-shadow: 0 0 8px rgba(230, 180, 34, 0.2);
}

.confirm-message {
  font-size: 13px;
  color: var(--tavern-parchment);
  line-height: 1.6;
  margin-bottom: 20px;
  background: rgba(0, 0, 0, 0.2);
  padding: 12px;
  border-radius: 8px;
  border: 1px solid rgba(180, 140, 100, 0.1);
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.confirm-btn-cancel {
  padding: 6px 16px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid rgba(180, 140, 100, 0.2);
  background: rgba(42, 30, 20, 0.6);
  color: var(--tavern-amber);
  transition: all 0.15s ease;
}

.confirm-btn-cancel:hover {
  border-color: rgba(180, 140, 100, 0.4);
  color: var(--tavern-parchment);
}

.confirm-btn-confirm {
  padding: 6px 16px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: none;
  background: var(--tavern-wine);
  color: var(--tavern-parchment);
  transition: all 0.15s ease;
}

.confirm-btn-confirm:hover {
  background: #a52d00;
  box-shadow: 0 0 8px rgba(139, 37, 0, 0.4);
}

/* Transition classes */
.confirm-fade-enter-active {
  transition: opacity 0.2s ease;
}

.confirm-fade-leave-active {
  transition: opacity 0.15s ease;
}

.confirm-fade-enter-from,
.confirm-fade-leave-to {
  opacity: 0;
}
</style>
