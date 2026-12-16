<script setup lang="ts">
import { onMounted, onUnmounted, computed, ref } from 'vue'
import {
  configState, fetchApiConfig, selectProvider, selectModel,
  startHealthCheck, stopHealthCheck, fetchDynamicModels, fetchBalance,
  FIXED_MODEL_OPTIONS, availableModels, getModelDisplayName,
} from '../stores/configStore'
import type { ConnectionStatus } from '../stores/configStore'
import { chatState } from '../stores/chatStore'
import { characterState } from '../stores/characterStore'
import { presetPanelVisible } from '../stores/presetStore'
import {
  PhCaretDown, PhPalette, PhSignIn, PhWallet, PhArrowSquareOut,
  PhArrowsClockwise, PhListDashes, PhBook, PhSliders,
} from '@phosphor-icons/vue'
import BackgroundPanel from './BackgroundPanel.vue'
import WorldInfoPanel from './WorldInfoPanel.vue'
import PresetPanel from './PresetPanel.vue'
import { openUrl } from '@tauri-apps/plugin-opener'

const isGenerating = computed(() => chatState.isGenerating)
const connectionStatus = computed(() => configState.connectionStatus)
const hasApiKey = computed(() => configState.hasApiKey)
const useDynamicModels = computed(() => configState.useDynamicModels)

/** P2-05: 背景面板开关 */
const showBgPanel = ref(false)
/** 世界书面板开关 */
const showWiPanel = ref(false)
/** 预设面板开关已移至 presetStore.presetPanelVisible */

/** 当前角色卡是否带有内置世界书（character_book）或关联外部世界书 */
const hasCharacterBook = computed(() => {
  const full = characterState.fullCharData
  if (!full) return false
  return Boolean(full.characterBook) || Boolean(full.worldName)
})

/** 当前角色卡是否带有内置预设（extensions.deep_tavern_preset） */
const hasCharacterPreset = computed(() => {
  const ext = characterState.fullCharData?.extensions as Record<string, unknown> | undefined
  const v = ext?.deep_tavern_preset as { category?: string; fileName?: string } | undefined
  return !!(v?.category && v?.fileName)
})

/** 打开外部链接 */
async function openExternal(url: string) {
  try {
    await openUrl(url)
  } catch {
    window.open(url, '_blank')
  }
}

/** 连接状态文案和样式 */
function statusConfig(status: ConnectionStatus) {
  switch (status) {
    case 'checking':
      return {
        color: 'var(--tavern-gold)',
        glow: '0 0 6px rgba(230, 180, 34, 0.5)',
        text: '检测中...',
        animClass: 'status-checking',
      }
    case 'connected':
      return {
        color: 'var(--tavern-emerald)',
        glow: '0 0 8px rgba(39, 174, 96, 0.6)',
        text: '已连接',
        animClass: '',
      }
    case 'disconnected':
      return {
        color: 'var(--tavern-wine)',
        glow: hasApiKey.value ? '0 0 6px rgba(139, 37, 0, 0.5)' : '0 0 6px rgba(139, 37, 0, 0.3)',
        text: hasApiKey.value ? '连接失败' : '未配置 API',
        animClass: '',
      }
  }
}

/** 余额文案 */
const balanceText = computed(() => {
  if (configState.balanceLoading) return '查询中...'
  if (!configState.balance.success) return ''
  const bal = configState.balance.balance
  if (bal < 0) return '余额未知'
  return `¥${bal.toFixed(2)}`
})

/** 余额不足警告 */
const balanceLow = computed(() => {
  return configState.balance.success && configState.balance.lowBalance && configState.balance.balance >= 0
})

let isUnmounted = false
onMounted(() => {
  fetchApiConfig().then(() => {
    if (isUnmounted) return
    startHealthCheck()
    // 连接成功后自动查余额
    if (configState.hasApiKey) {
      fetchBalance()
    }
  })
})

onUnmounted(() => {
  isUnmounted = true
  stopHealthCheck()
})
</script>

<template>
  <div
    class="flex items-center px-4 gap-3"
    style="background: linear-gradient(180deg, rgba(34, 26, 20, 0.95), rgba(26, 20, 16, 0.95)); border-bottom: 1px solid rgba(180, 140, 100, 0.12);"
  >
    <!-- 品牌标识 -->
    <div class="flex items-center gap-2 shrink-0">
      <span class="text-lg">🍺</span>
      <span class="text-sm font-medium tracking-wider" style="color: var(--tavern-gold); font-family: Georgia, 'Times New Roman', serif; text-shadow: 0 0 6px rgba(230, 180, 34, 0.15);">
        DeepTavern
      </span>
    </div>

    <!-- 分隔线 -->
    <div class="w-px h-5 shrink-0" style="background: rgba(180, 140, 100, 0.2);"></div>

    <!-- Provider 选择 -->
    <div class="relative flex items-center gap-1">
      <select
        v-model="configState.selectedProviderKey"
        class="text-xs px-2 py-1 rounded-md outline-none appearance-none cursor-pointer pr-6 tavern-btn-hover"
        style="background: rgba(42, 30, 20, 0.6); border: 1px solid rgba(180, 140, 100, 0.2); color: var(--tavern-parchment);"
        @change="selectProvider(configState.selectedProviderKey)"
      >
        <option value="" disabled style="background: var(--tavern-dark-wood);">选择 API</option>
        <option
          v-for="provider in configState.providers"
          :key="provider.key"
          :value="provider.key"
          style="background: var(--tavern-dark-wood);"
        >
          {{ provider.label }}
        </option>
      </select>
      <PhCaretDown :size="12" class="absolute right-1.5 pointer-events-none" style="color: var(--tavern-amber);" />
    </div>

    <!-- 模型选择模式切换：固定 / 动态拉取 -->
    <div class="flex items-center gap-1">
      <button
        class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-all duration-200"
        :style="{
          background: !useDynamicModels ? 'rgba(230, 180, 34, 0.2)' : 'transparent',
          color: !useDynamicModels ? 'var(--tavern-gold)' : 'var(--tavern-amber)',
          border: !useDynamicModels ? '1px solid rgba(230, 180, 34, 0.3)' : '1px solid transparent',
        }"
        @click="configState.useDynamicModels = false; configState.models = FIXED_MODEL_OPTIONS.map(m => m.id); configState.selectedModel = FIXED_MODEL_OPTIONS[0].id;"
      >
        固定
      </button>
      <button
        class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-all duration-200"
        :style="{
          background: useDynamicModels ? 'rgba(230, 180, 34, 0.2)' : 'transparent',
          color: useDynamicModels ? 'var(--tavern-gold)' : 'var(--tavern-amber)',
          border: useDynamicModels ? '1px solid rgba(230, 180, 34, 0.3)' : '1px solid transparent',
        }"
        :disabled="!hasApiKey"
        @click="configState.useDynamicModels = true; fetchDynamicModels();"
      >
        <PhListDashes :size="10" />
        动态
      </button>
    </div>

    <!-- 模型下拉框 -->
    <div class="relative flex items-center gap-1">
      <select
        v-model="configState.selectedModel"
        class="text-xs px-2 py-1 rounded-md outline-none appearance-none cursor-pointer pr-6 tavern-btn-hover"
        style="background: rgba(42, 30, 20, 0.6); border: 1px solid rgba(180, 140, 100, 0.2); color: var(--tavern-parchment); max-width: 200px;"
        @change="selectModel(configState.selectedModel)"
      >
        <option
          v-for="modelId in availableModels"
          :key="modelId"
          :value="modelId"
          style="background: var(--tavern-dark-wood);"
        >
          {{ getModelDisplayName(modelId) }}
        </option>
      </select>
      <PhCaretDown :size="12" class="absolute right-1.5 pointer-events-none" style="color: var(--tavern-amber);" />
    </div>

    <!-- 弹性间距 -->
    <div class="flex-1"></div>

    <!-- 余额显示 -->
    <div v-if="hasApiKey" class="flex items-center gap-1.5 shrink-0">
      <PhWallet :size="12" style="color: var(--tavern-amber);" />
      <span
        class="text-[10px] font-medium"
        :style="{ color: balanceLow ? 'var(--tavern-wine)' : 'var(--tavern-parchment)' }"
      >
        {{ balanceText }}
      </span>
      <!-- 刷新余额 -->
      <button
        class="transition-all duration-200"
        :class="{ 'animate-spin': configState.balanceLoading }"
        style="color: var(--tavern-amber);"
        @click="fetchBalance()"
      >
        <PhArrowsClockwise :size="10" />
      </button>
      <!-- 余额不足提示 -->
      <span v-if="balanceLow" class="text-[9px] px-1 py-0.5 rounded" style="background: rgba(139, 37, 0, 0.3); color: var(--tavern-wine);">
        余额不足
      </span>
    </div>

    <!-- P2-05: 背景按钮 -->
    <button
      class="flex items-center justify-center w-7 h-7 rounded-md transition-all duration-200 tavern-btn-hover"
      style="background: rgba(42, 30, 20, 0.4); color: var(--tavern-amber); border: 1px solid rgba(180, 140, 100, 0.15);"
      @mouseenter="($event: MouseEvent) => { ($event.currentTarget as HTMLElement).style.borderColor = 'rgba(230, 180, 34, 0.4)'; ($event.currentTarget as HTMLElement).style.color = 'var(--tavern-gold)'; }"
      @mouseleave="($event: MouseEvent) => { ($event.currentTarget as HTMLElement).style.borderColor = 'rgba(180, 140, 100, 0.15)'; ($event.currentTarget as HTMLElement).style.color = 'var(--tavern-amber)'; }"
      @click="showBgPanel = !showBgPanel"
    >
      <PhPalette :size="16" />
    </button>

    <!-- 世界书按钮（带文字标签 + 内置世界书小红点） -->
    <button
      class="relative flex items-center gap-1.5 px-2.5 h-8 rounded-md transition-all duration-200 tavern-btn-hover wi-trigger-btn"
      :class="{ 'wi-trigger-active': showWiPanel, 'wi-trigger-has-book': hasCharacterBook }"
      :title="hasCharacterBook ? '世界书（角色卡带内置世界书）' : '世界书'"
      @click="showWiPanel = !showWiPanel"
    >
      <PhBook :size="16" />
      <span class="text-[11px] font-medium tracking-wide">世界书</span>
      <!-- 角色卡内置世界书小红点 -->
      <span
        v-if="hasCharacterBook"
        class="wi-dot"
        aria-label="角色卡带内置世界书"
      ></span>
    </button>

    <!-- 预设按钮（带文字标签 + 内置预设小红点） -->
    <button
      class="relative flex items-center gap-1.5 px-2.5 h-8 rounded-md transition-all duration-200 tavern-btn-hover wi-trigger-btn"
      :class="{ 'wi-trigger-active': presetPanelVisible, 'wi-trigger-has-book': hasCharacterPreset }"
      :title="hasCharacterPreset ? '预设（角色卡带内置预设）' : '预设'"
      @click="presetPanelVisible = !presetPanelVisible"
    >
      <PhSliders :size="16" />
      <span class="text-[11px] font-medium tracking-wide">预设{{ presetPanelVisible ? ' ✓' : '' }}</span>
      <span
        v-if="hasCharacterPreset"
        class="wi-dot"
        aria-label="角色卡带内置预设"
      ></span>
    </button>

    <!-- API 连接状态灯 + 提示 -->
    <div class="flex items-center gap-1.5 shrink-0">
      <div
        class="w-2.5 h-2.5 rounded-full"
        :class="statusConfig(connectionStatus).animClass"
        :style="{
          background: statusConfig(connectionStatus).color,
          boxShadow: statusConfig(connectionStatus).glow,
        }"
      ></div>
      <span class="text-[10px]" :style="{ color: statusConfig(connectionStatus).color }">
        {{ statusConfig(connectionStatus).text }}
      </span>
    </div>

    <!-- 未配置 API 时：登录按钮 → 打开 deepseektavern.com -->
    <button
      v-if="!hasApiKey"
      class="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] transition-all duration-200"
      style="background: rgba(230, 180, 34, 0.15); color: var(--tavern-gold); border: 1px solid rgba(230, 180, 34, 0.25);"
      @click="openExternal('https://deepseektavern.com')"
    >
      <PhSignIn :size="10" />
      登录获取 Key
    </button>

    <!-- 余额不足时：充值按钮 -->
    <button
      v-if="balanceLow"
      class="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] transition-all duration-200"
      style="background: rgba(139, 37, 0, 0.3); color: var(--tavern-wine); border: 1px solid rgba(139, 37, 0, 0.3);"
      @click="openExternal('https://deepseektavern.com/console/')"
    >
      <PhArrowSquareOut :size="10" />
      充值
    </button>

    <!-- 已连接时：登录查看余额 -->
    <button
      v-if="hasApiKey && !balanceLow"
      class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] transition-all duration-200"
      style="color: var(--tavern-amber);"
      @click="openExternal('https://deepseektavern.com')"
    >
      <PhSignIn :size="9" />
    </button>

    <!-- 生成状态 -->
    <div v-if="isGenerating" class="flex items-center gap-1.5 shrink-0" style="animation: pulseGold 2s ease-in-out infinite;">
      <div class="w-2 h-2 rounded-full" style="background: var(--tavern-gold);"></div>
      <span class="text-[10px]" style="color: var(--tavern-gold);">生成中</span>
    </div>

    <!-- P2-05: 背景面板 -->
    <BackgroundPanel
      :visible="showBgPanel"
      @close="showBgPanel = false"
    />

    <!-- 世界书面板 -->
    <WorldInfoPanel
      :visible="showWiPanel"
      @close="showWiPanel = false"
    />

    <!-- 预设面板 -->
    <PresetPanel
      :visible="presetPanelVisible"
      @close="presetPanelVisible = false"
    />

  </div>
</template>

<style scoped>
/* 连接检测中闪烁动画 */
.status-checking {
  animation: statusDotPulse 1.5s ease-in-out infinite;
}

/* ─── 世界书按钮：醒目的金色琥珀色调 ─── */
.wi-trigger-btn {
  background: linear-gradient(180deg, rgba(230, 180, 34, 0.18), rgba(180, 120, 30, 0.12));
  color: var(--tavern-gold);
  border: 1px solid rgba(230, 180, 34, 0.45);
  box-shadow: 0 0 8px rgba(230, 180, 34, 0.12), inset 0 0 0 1px rgba(255, 220, 120, 0.05);
  white-space: nowrap;
}
.wi-trigger-btn:hover {
  background: linear-gradient(180deg, rgba(230, 180, 34, 0.32), rgba(180, 120, 30, 0.22));
  border-color: rgba(255, 215, 90, 0.75);
  color: #FFE89A;
  box-shadow: 0 0 12px rgba(230, 180, 34, 0.32);
  transform: translateY(-1px);
}
.wi-trigger-btn.wi-trigger-active {
  background: linear-gradient(180deg, rgba(230, 180, 34, 0.45), rgba(180, 120, 30, 0.3));
  border-color: rgba(255, 215, 90, 0.9);
  color: #FFE89A;
  box-shadow: 0 0 14px rgba(230, 180, 34, 0.45), inset 0 1px 0 rgba(255, 235, 160, 0.2);
}
/* 当角色卡带内置世界书时，按钮整体加上柔和的脉冲呼吸 */
.wi-trigger-btn.wi-trigger-has-book {
  animation: wiButtonPulse 2.6s ease-in-out infinite;
}

/* 小红点：标记角色卡内置世界书 */
.wi-dot {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 30%, #ff7a7a, #d63031);
  box-shadow: 0 0 6px rgba(255, 80, 80, 0.7), 0 0 0 2px rgba(26, 20, 16, 0.95);
  animation: wiDotPulse 1.6s ease-in-out infinite;
}

@keyframes wiButtonPulse {
  0%, 100% {
    box-shadow: 0 0 8px rgba(230, 180, 34, 0.18), inset 0 0 0 1px rgba(255, 220, 120, 0.05);
  }
  50% {
    box-shadow: 0 0 14px rgba(230, 180, 34, 0.42), inset 0 0 0 1px rgba(255, 220, 120, 0.12);
  }
}
@keyframes wiDotPulse {
  0%, 100% {
    transform: scale(1);
    box-shadow: 0 0 6px rgba(255, 80, 80, 0.7), 0 0 0 2px rgba(26, 20, 16, 0.95);
  }
  50% {
    transform: scale(1.18);
    box-shadow: 0 0 10px rgba(255, 80, 80, 0.95), 0 0 0 2px rgba(26, 20, 16, 0.95);
  }
}
</style>
