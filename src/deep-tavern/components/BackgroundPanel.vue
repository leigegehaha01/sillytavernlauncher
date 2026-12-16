<script setup lang="ts">
import {
  bgState,
  GRADIENT_PRESETS,
  VIDEO_PRESETS,
  selectBgMode,
  selectGradient,
  selectVideo,
  setBlur,
  setBrightness,
} from '../stores/backgroundStore'
import type { BgMode } from '../stores/backgroundStore'

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

/** 缩略图背景样式 */
function thumbStyle(preset: typeof GRADIENT_PRESETS[number]): string {
  return preset.gradient
}

/** 模式标签配置 */
const modeTabs: { key: BgMode; label: string; icon: string }[] = [
  { key: 'gradient', label: '纯色渐变', icon: '🎨' },
  { key: 'video', label: '动态视频', icon: '🎬' },
  { key: 'character', label: '角色卡', icon: '🃏' },
]
</script>

<template>
  <Transition name="bg-panel">
    <div v-if="visible" class="background-panel">
      <!-- 顶部手柄 -->
      <div class="panel-handle" @click="emit('close')">
        <div class="handle-bar"></div>
        <span class="handle-text">背景设置</span>
        <span class="handle-close">✕</span>
      </div>

      <!-- 三选一模式标签 -->
      <div class="mode-tabs">
        <button
          v-for="tab in modeTabs"
          :key="tab.key"
          class="mode-tab"
          :class="{ active: bgState.mode === tab.key }"
          @click="selectBgMode(tab.key)"
        >
          <span class="mode-tab-icon">{{ tab.icon }}</span>
          <span class="mode-tab-label">{{ tab.label }}</span>
        </button>
      </div>

      <!-- 渐变预设网格 -->
      <div v-if="bgState.mode === 'gradient'" class="presets-grid">
        <button
          v-for="preset in GRADIENT_PRESETS"
          :key="preset.id"
          class="preset-thumb"
          :class="{ active: bgState.currentGradientId === preset.id }"
          @click="selectGradient(preset.id)"
        >
          <div class="thumb-bg" :style="{ background: thumbStyle(preset) }"></div>
          <div class="thumb-label">{{ preset.name }}</div>
        </button>
      </div>

      <!-- 视频预设网格 -->
      <div v-if="bgState.mode === 'video'" class="presets-grid video-grid">
        <button
          v-for="preset in VIDEO_PRESETS"
          :key="preset.id"
          class="preset-thumb video-thumb"
          :class="{ active: bgState.currentVideoId === preset.id }"
          @click="selectVideo(preset.id)"
        >
          <div class="thumb-bg video-icon-bg">
            <span class="video-icon">🎬</span>
          </div>
          <div class="thumb-label">{{ preset.name }}</div>
        </button>
      </div>

      <!-- 角色卡背景提示 -->
      <div v-if="bgState.mode === 'character'" class="character-bg-hint">
        <div class="hint-icon">🃏</div>
        <div class="hint-text">使用当前角色卡头像作为聊天背景</div>
        <div class="hint-sub">选择角色后自动显示角色图片</div>
      </div>

      <!-- 滑块区 -->
      <div class="sliders-row">
        <div class="slider-group">
          <label class="slider-label">模糊度</label>
          <input
            type="range"
            :min="0"
            :max="20"
            :step="1"
            :value="bgState.blur"
            class="tavern-slider"
            @input="setBlur(Number(($event.target as HTMLInputElement).value))"
          />
          <span class="slider-value">{{ bgState.blur }}px</span>
        </div>
        <div class="slider-group">
          <label class="slider-label">暗度</label>
          <input
            type="range"
            :min="0.1"
            :max="1.0"
            :step="0.05"
            :value="bgState.brightness"
            class="tavern-slider"
            @input="setBrightness(Number(($event.target as HTMLInputElement).value))"
          />
          <span class="slider-value">{{ Math.round((1 - bgState.brightness) * 100) }}%</span>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.background-panel {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 50;
  background: linear-gradient(180deg, var(--tavern-mid-wood), var(--tavern-dark-wood));
  border-top: 2px solid var(--tavern-gold);
  border-radius: 16px 16px 0 0;
  padding: 12px 20px 20px;
  box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.5);
  max-height: 60vh;
  overflow-y: auto;
}

/* 面板手柄 */
.panel-handle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  margin-bottom: 12px;
  padding: 4px 0;
  position: relative;
}

.handle-bar {
  width: 40px;
  height: 4px;
  border-radius: 2px;
  background: var(--tavern-amber-dark);
}

.handle-text {
  font-size: 12px;
  font-weight: 600;
  color: var(--tavern-gold);
}

.handle-close {
  position: absolute;
  right: 16px;
  font-size: 14px;
  color: var(--tavern-amber-dark);
  cursor: pointer;
}

.handle-close:hover {
  color: var(--tavern-parchment);
}

/* ── 三选一模式标签 ── */
.mode-tabs {
  display: flex;
  gap: 8px;
  margin-bottom: 14px;
  background: rgba(0, 0, 0, 0.2);
  border-radius: 10px;
  padding: 4px;
}

.mode-tab {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--tavern-amber);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.mode-tab:hover {
  background: rgba(230, 180, 34, 0.08);
  border-color: rgba(230, 180, 34, 0.15);
}

.mode-tab.active {
  background: rgba(230, 180, 34, 0.15);
  border-color: var(--tavern-gold);
  color: var(--tavern-gold);
  box-shadow: 0 0 8px rgba(230, 180, 34, 0.2);
}

.mode-tab-icon {
  font-size: 14px;
}

.mode-tab-label {
  white-space: nowrap;
}

/* ── 预设网格 ── */
.presets-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 8px;
  margin-bottom: 16px;
}

.video-grid {
  grid-template-columns: repeat(4, 1fr);
}

.preset-thumb {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  border: 2px solid transparent;
  border-radius: 8px;
  padding: 4px;
  background: transparent;
  transition: all 0.15s ease;
}

.preset-thumb:hover {
  border-color: rgba(230, 180, 34, 0.4);
  transform: scale(1.05);
}

.preset-thumb.active {
  border-color: var(--tavern-gold);
  box-shadow: 0 0 8px rgba(230, 180, 34, 0.3);
}

.thumb-bg {
  width: 100%;
  aspect-ratio: 16 / 10;
  border-radius: 6px;
}

.video-icon-bg {
  background: linear-gradient(135deg, #1a1410, #2a1e14, #3d2b1f);
  display: flex;
  align-items: center;
  justify-content: center;
}

.video-icon {
  font-size: 24px;
  opacity: 0.8;
}

.thumb-label {
  font-size: 10px;
  color: var(--tavern-amber);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

/* ── 角色卡背景提示 ── */
.character-bg-hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 24px 16px;
  margin-bottom: 16px;
  background: rgba(0, 0, 0, 0.15);
  border-radius: 12px;
  border: 1px dashed rgba(180, 140, 100, 0.25);
}

.hint-icon {
  font-size: 36px;
  opacity: 0.8;
}

.hint-text {
  font-size: 13px;
  color: var(--tavern-gold);
  font-weight: 500;
}

.hint-sub {
  font-size: 11px;
  color: var(--tavern-amber);
  opacity: 0.7;
}

/* ── 滑块行 ── */
.sliders-row {
  display: flex;
  gap: 24px;
  align-items: center;
}

.slider-group {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
}

.slider-label {
  font-size: 11px;
  color: var(--tavern-amber);
  min-width: 40px;
}

.slider-value {
  font-size: 11px;
  color: var(--tavern-parchment-dark);
  min-width: 32px;
  text-align: right;
}

/* 羊皮纸风格滑块 */
.tavern-slider {
  -webkit-appearance: none;
  appearance: none;
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: var(--tavern-parchment-dark);
  outline: none;
  cursor: pointer;
}

.tavern-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--tavern-gold);
  border: 2px solid var(--tavern-dark-wood);
  cursor: pointer;
  box-shadow: 0 0 4px rgba(230, 180, 34, 0.3);
  transition: transform 0.1s ease;
}

.tavern-slider::-webkit-slider-thumb:hover {
  transform: scale(1.15);
}

.tavern-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--tavern-gold);
  border: 2px solid var(--tavern-dark-wood);
  cursor: pointer;
  box-shadow: 0 0 4px rgba(230, 180, 34, 0.3);
}

/* 面板进入/离开动画 */
.bg-panel-enter-active {
  animation: slideInUp 0.3s ease both;
}

.bg-panel-leave-active {
  animation: slideInUp 0.2s ease reverse both;
}
</style>
