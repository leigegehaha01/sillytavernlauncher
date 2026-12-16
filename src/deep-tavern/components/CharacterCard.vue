<script setup lang="ts">
import { computed } from 'vue'
import type { DtCharacter } from '../types'

const props = defineProps<{
  character: DtCharacter
  delay: number
}>()

const avatarUrl = computed(() => {
  const base64 = props.character.avatarBase64
  if (!base64) return ''
  if (base64.startsWith('data:')) return base64
  return `data:image/png;base64,${base64}`
})

const initial = computed(() => {
  return props.character.name ? props.character.name.charAt(0).toUpperCase() : '?'
})
</script>

<template>
  <div
    class="card-container"
    :style="{
      animationDelay: `${delay}ms`,
      animation: 'fadeInUp 0.4s ease both',
    }"
  >
    <div class="card-flipper">
      <!-- 卡牌正面：背景大图 + 名称 -->
      <div class="card-front">
        <!-- 角色卡背景图（铺满整张卡片） -->
        <img
          v-if="avatarUrl"
          :src="avatarUrl"
          :alt="character.name"
          class="card-front-bg"
          loading="lazy"
        />
        <div v-else class="card-front-placeholder">
          <span class="text-4xl font-bold" style="color: var(--tavern-gold);">{{ initial }}</span>
        </div>

        <!-- 底部渐变遮罩 + 名称 -->
        <div class="card-front-overlay">
          <div class="text-sm font-semibold text-center truncate w-full" style="color: var(--tavern-parchment); text-shadow: 0 1px 4px rgba(0,0,0,0.9);">
            {{ character.name }}
          </div>
          <div v-if="character.personality" class="text-[10px] text-center truncate w-full mt-0.5" style="color: var(--tavern-amber); text-shadow: 0 1px 3px rgba(0,0,0,0.9);">
            {{ character.personality }}
          </div>
        </div>
      </div>

      <!-- 卡牌背面：羊皮卷轴 + 角色简介 + 开始对话按钮 -->
      <div class="card-back">
        <div class="text-sm font-bold mb-1.5 text-center truncate w-full" style="color: var(--tavern-gold);">
          {{ character.name }}
        </div>
        <div v-if="character.personality" class="text-[11px] mb-1.5 px-1" style="color: var(--tavern-amber-dark);">
          <span class="font-semibold" style="color: var(--tavern-gold);">性格：</span>{{ character.personality }}
        </div>
        <div
          v-if="character.description"
          class="text-[10px] leading-relaxed mb-2 px-1 card-back-description"
          style="color: var(--tavern-parchment-dark);"
        >
          {{ character.description }}
        </div>
        <button class="start-chat-btn">
          🍺 开始对话
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 3D 翻转卡牌容器 ── */
.card-container {
  perspective: 800px;
  cursor: pointer;
}

.card-flipper {
  position: relative;
  width: 100%;
  height: 220px;
  transition: transform 0.6s cubic-bezier(0.4, 0, 0.2, 1);
  transform-style: preserve-3d;
  border-radius: 12px;
}

/* 悬停翻转 */
.card-container:hover .card-flipper {
  transform: rotateY(180deg);
}

/* ── 正面 / 背面公共 ── */
.card-front,
.card-back {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  overflow: hidden;
}

/* ── 正面 ── */
.card-front {
  background: rgba(42, 30, 20, 0.6);
  border: 1px solid rgba(180, 140, 100, 0.15);
  transition: box-shadow 0.3s, border-color 0.3s, transform 0.3s;
  padding: 0;
}

.card-front-bg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.card-front-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, rgba(74, 53, 36, 0.9) 0%, rgba(42, 30, 20, 0.95) 100%);
}

/* 底部信息条（金边渐变遮罩） */
.card-front-overlay {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 8px 10px 10px;
  background: linear-gradient(
    to top,
    rgba(10, 8, 6, 0.92) 0%,
    rgba(10, 8, 6, 0.7) 60%,
    rgba(10, 8, 6, 0) 100%
  );
  display: flex;
  flex-direction: column;
  align-items: center;
}

/* 悬停发光 */
.card-container:hover .card-front {
  border-color: rgba(230, 180, 34, 0.5);
  box-shadow: 0 0 14px rgba(230, 180, 34, 0.25);
}

/* ── 背面（羊皮卷轴纹理） ── */
.card-back {
  background:
    /* 半透明暗木色叠加营造旧卷轴感 */
    linear-gradient(135deg, rgba(42, 30, 20, 0.4) 0%, rgba(26, 20, 16, 0.6) 100%),
    /* 羊皮纸底色 */
    linear-gradient(180deg, rgba(212, 196, 168, 0.12) 0%, rgba(245, 230, 200, 0.08) 100%);
  border: 1px solid rgba(230, 180, 34, 0.3);
  transform: rotateY(180deg);
  overflow: hidden;
  padding: 12px;
  transition: box-shadow 0.3s;
}

/* 悬停时背面金边发光 */
.card-container:hover .card-back {
  box-shadow: 0 0 16px rgba(230, 180, 34, 0.3);
}

/* 背面描述文字溢出省略 */
.card-back-description {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  max-height: 48px;
}

/* ── "开始对话" 按钮 ── */
.start-chat-btn {
  margin-top: auto;
  padding: 4px 14px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  background: var(--tavern-gold);
  color: var(--tavern-dark-wood);
  border: none;
  cursor: pointer;
  transition: all 0.2s;
  font-family: Georgia, 'Times New Roman', serif;
}

.start-chat-btn:hover {
  box-shadow: 0 0 12px rgba(230, 180, 34, 0.5);
  transform: scale(1.05);
}
</style>
