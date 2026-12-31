<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { springNotice } from '../lib/springOffer'
import { startSpringSplash } from './spring-festival-splash'
import './spring-festival-splash.css'

defineProps<{ show: boolean }>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'recharge'): void
}>()

const canvas = ref<HTMLCanvasElement | null>(null)
const go = ref<HTMLButtonElement | null>(null)
const skip = ref<HTMLButtonElement | null>(null)
let api: { stop: () => void } | null = null

onMounted(() => {
  // 首屏动画初始化必须容错：任何异常都不能影响启动器主流程
  try {
    api = startSpringSplash({
      canvas: canvas.value,
      go: go.value,
      skip: skip.value,
      onRecharge: () => emit('recharge'),
      onSkip: () => emit('close'),
    })
  } catch (err) {
    console.warn('spring splash init failed', err)
    emit('close')
  }
})

onBeforeUnmount(() => {
  api?.stop()
  api = null
})
</script>

<template>
  <transition name="sf-fade">
    <div v-if="show" class="sf-splash" role="status" aria-live="polite">
      <canvas
        ref="canvas"
        :aria-label="'酒馆启动器，三羊开泰。' + springNotice"
      ></canvas>
      <button ref="go" class="sf-go" type="button" aria-label="立即充值"></button>
      <button ref="skip" class="sf-skip" type="button">跳过 »</button>
    </div>
  </transition>
</template>
