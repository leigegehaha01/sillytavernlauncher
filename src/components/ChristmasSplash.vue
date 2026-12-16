<script setup lang="ts">
import config from '../lib/config'
import './christmas-splash.css'

defineProps<{
  show: boolean
  greeting?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()
</script>

<template>
  <transition name="xs-fade">
    <div
      v-if="show"
      class="xs-splash"
      role="status"
      aria-live="polite"
      aria-label="酒馆启动器正在打开"
      @click="emit('close')"
    >
      <!-- 像素夜空 & 雪地小镇 -->
      <div class="xs-sky" aria-hidden="true"></div>
      <div class="xs-land" aria-hidden="true"><i class="xs-lights"></i></div>
      <div class="xs-snow" aria-hidden="true"></div>

      <!-- 品牌 Logo -->
      <div class="xs-logo">
        <div class="xs-logo-badge">
          <img :src="config.appIcon" alt="Tavern Deepseek" />
          <span class="xs-mini-hat" aria-hidden="true">
            <i class="hat-body"></i>
            <i class="hat-brim"></i>
            <i class="hat-pom"></i>
          </span>
        </div>
        <h1 class="xs-title">酒馆启动器</h1>
        <p class="xs-subtitle"><span>🎄</span> 联合像素酒馆 <span>🎁</span></p>
      </div>

      <!-- 会打开的像素圣诞礼物盒 -->
      <div class="xs-gift" aria-hidden="true">
        <i class="xs-light"></i>
        <i class="xs-confetti"></i>
        <i class="xs-star"></i>
        <i class="xs-box"></i>
        <i class="xs-lid"></i>
      </div>

      <!-- 飘带 -->
      <div class="xs-offer">
        <strong>专属折扣 · 双 12 限时充值活动</strong>
        <time>
          充值 200 享 8.5 折，充值 500 享 8 折，充值 1000 及以上享 7.5 折<br />
          活动限时，12 月结束后恢复原价
        </time>
      </div>

      <div class="xs-status"><span>{{ greeting || '正在打开酒馆启动器…' }}</span></div>
      <button class="xs-skip" type="button" @click.stop="emit('close')">点击跳过 ›</button>
    </div>
  </transition>
</template>
