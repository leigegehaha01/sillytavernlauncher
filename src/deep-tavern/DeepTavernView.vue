<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch, computed } from 'vue'
import { useRouter } from 'vue-router'
import { invoke } from '@tauri-apps/api/core'
import TavernLayout from './components/TavernLayout.vue'
import { useParticles } from './composables/useParticles'
import { bgState, bgStyle, currentPreset, currentVideo, randomVideo } from './stores/backgroundStore'
import { characterState } from './stores/characterStore'
import { configState, fetchApiConfig, startHealthCheck, stopHealthCheck } from './stores/configStore'
import { consoleStatus, startProcess } from '../lib/consoleState'
import { PhWarningCircle, PhArrowCounterClockwise, PhArrowLeft } from '@phosphor-icons/vue'
import './styles/tavern-theme.css'

/** 启动轮询定时器（卸载时清理） */
let launchTimer: ReturnType<typeof setInterval> | null = null
let extraLaunchTimer: ReturnType<typeof setInterval> | null = null
let isViewUnmounted = false

/** 启动阶段：checking → starting → ready / failed */
type LaunchPhase = 'checking' | 'starting' | 'ready' | 'failed'
const launchPhase = ref<LaunchPhase>('checking')
const isFadingOut = ref(false)
const particles = useParticles()
const particleCanvas = ref<HTMLCanvasElement | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)

/** 启动失败原因 */
const launchError = ref('')

/** 启动状态文案 */
const launchStatusText = computed(() => {
  switch (launchPhase.value) {
    case 'checking': return '正在检查 API 连接...'
    case 'starting': return '正在唤醒酒馆...'
    case 'ready': return '酒馆已就绪！'
    case 'failed': return '启动失败'
  }
})

/** 启动状态子文案 */
const launchSubText = computed(() => {
  switch (launchPhase.value) {
    case 'checking': return '验证 API Key 与网络连接'
    case 'starting': return 'SillyTavern 服务启动中，请稍候...'
    case 'ready': return ''
    case 'failed': return launchError.value
  }
})

/** 角色卡头像 URL（用于角色卡背景模式） */
const characterAvatarUrl = computed(() => {
  if (bgState.mode !== 'character') return ''
  if (!characterState.selectedCharacter) return ''
  const base64 = characterState.selectedCharacter.avatarBase64
  if (!base64) return ''
  if (base64.startsWith('data:')) return base64
  return `data:image/png;base64,${base64}`
})

/** 窗口尺寸变化时同步 canvas 大小 */
function handleResize() {
  if (particleCanvas.value) {
    particleCanvas.value.width = window.innerWidth
    particleCanvas.value.height = window.innerHeight
  }
}

/** 进入主界面（带淡出动画） */
function enterMainUI() {
  isFadingOut.value = true
  setTimeout(() => {
    launchPhase.value = 'ready'
  }, 500)
}

/** 检查酒馆是否已在运行 */
async function checkSillyTavernRunning(): Promise<boolean> {
  try {
    const available = await invoke<boolean>('dt_check_st_available')
    return available
  } catch {
    return false
  }
}

/** 启动酒馆服务并等待就绪 */
async function launchSillyTavern() {
  launchPhase.value = 'starting'
  launchError.value = ''

  try {
    // 检查酒馆是否已在运行
    const alreadyRunning = await checkSillyTavernRunning()
    if (alreadyRunning) {
      // 已在运行，直接进入
      enterMainUI()
      return
    }

    // 调用 consoleState 的 startProcess 启动酒馆
    await startProcess()

    // 等待 consoleStatus 变为 2（运行中），最多等 60 秒
    const maxWait = 60_000
    const interval = 500
    let elapsed = 0

    await new Promise<void>((resolve, reject) => {
      const fail = (msg: string) => {
        if (launchTimer) { clearInterval(launchTimer); launchTimer = null }
        if (extraLaunchTimer) { clearInterval(extraLaunchTimer); extraLaunchTimer = null }
        reject(new Error(msg))
      }
      launchTimer = setInterval(() => {
        if (isViewUnmounted) {
          if (launchTimer) { clearInterval(launchTimer); launchTimer = null }
          if (extraLaunchTimer) { clearInterval(extraLaunchTimer); extraLaunchTimer = null }
          resolve()
          return
        }
        elapsed += interval

        // 检查是否已在运行
        if (consoleStatus.value === 2) {
          if (launchTimer) { clearInterval(launchTimer); launchTimer = null }
          resolve()
          return
        }

        // 检查是否启动失败
        if (consoleStatus.value === 4) {
          fail('SillyTavern 进程异常退出，请检查控制台日志获取详情。')
          return
        }

        // 超时
        if (elapsed >= maxWait) {
          if (launchTimer) { clearInterval(launchTimer); launchTimer = null }
          // 超时但进程还在运行中（status=1），给予更多时间
          if (consoleStatus.value === 1) {
            // 再等 30 秒
            let extraElapsed = 0
            extraLaunchTimer = setInterval(() => {
              extraElapsed += interval
              if (consoleStatus.value === 2) {
                if (extraLaunchTimer) { clearInterval(extraLaunchTimer); extraLaunchTimer = null }
                resolve()
              } else if (consoleStatus.value === 4 || extraElapsed >= 30_000) {
                if (extraLaunchTimer) { clearInterval(extraLaunchTimer); extraLaunchTimer = null }
                reject(new Error('SillyTavern 启动超时，请检查控制台日志。'))
              }
            }, interval)
          } else {
            reject(new Error('SillyTavern 启动超时（60秒），请检查控制台日志。'))
          }
        }
      }, interval)
    })
    if (isViewUnmounted) return

    // 启动成功
    enterMainUI()
  } catch (err: any) {
    launchPhase.value = 'failed'
    launchError.value = String(err?.message || err)
  }
}

/** 重新尝试启动 */
async function retryLaunch() {
  launchPhase.value = 'checking'
  launchError.value = ''
  await performLaunch()
}

/** 返回主界面 */
const router = useRouter()
function goBackHome() {
  router.push('/')
}

/** 完整启动流程 */
async function performLaunch() {
  // Step 1: 检查 API 连接
  launchPhase.value = 'checking'
  try {
    await fetchApiConfig()

    if (!configState.hasApiKey) {
      launchPhase.value = 'failed'
      launchError.value = '请先在「API 连接」中配置 API Key，否则无法使用酒馆聊天。'
      return
    }

    // 快速检查 API 联通
    await startHealthCheck()
    if (configState.connectionStatus === 'disconnected') {
      launchPhase.value = 'failed'
      launchError.value = 'API 连接失败，请检查网络或 API Key 是否正确。可在「API 连接」页面重新配置。'
      return
    }
  } catch (err: any) {
    launchPhase.value = 'failed'
    launchError.value = `API 检查失败：${err?.message || err}`
    return
  }

  // Step 2: 启动酒馆
  await launchSillyTavern()
}

onMounted(() => {
  // 启动粒子系统
  if (particleCanvas.value) {
    particles.initCanvas(particleCanvas.value)
    particles.start()
  }

  window.addEventListener('resize', handleResize)

  // 首次进入随机选一个视频
  randomVideo()

  // 自动执行启动流程
  performLaunch()
})

onUnmounted(() => {
  isViewUnmounted = true
  if (launchTimer) { clearInterval(launchTimer); launchTimer = null }
  if (extraLaunchTimer) { clearInterval(extraLaunchTimer); extraLaunchTimer = null }
  stopHealthCheck()
  particles.cleanup()
  window.removeEventListener('resize', handleResize)
})

/** P2-02: 粒子主题联动 — 背景切换时自动切换粒子模式 */
watch(
  () => [bgState.mode, bgState.currentGradientId, bgState.currentVideoId],
  () => {
    particles.setTheme(currentPreset.value.particleTheme)
  },
)

/** 视频模式：当选择视频时自动播放 */
watch(
  () => bgState.currentVideoId,
  () => {
    if (videoRef.value && bgState.mode === 'video') {
      videoRef.value.load()
      videoRef.value.play().catch(() => {})
    }
  },
)

/** 视频背景可见性 */
const showVideo = computed(() => bgState.mode === 'video')
const showCharacterBg = computed(() => bgState.mode === 'character' && !!characterAvatarUrl.value)

/** 视频背景样式 */
const videoStyle = computed(() => ({
  filter: `blur(${bgState.blur}px) brightness(${bgState.brightness})`,
  transition: 'all 0.5s ease',
}))

/** 角色卡背景样式 */
const characterBgStyle = computed(() => ({
  backgroundImage: characterAvatarUrl.value ? `url(${characterAvatarUrl.value})` : 'none',
  filter: `blur(${bgState.blur}px) brightness(${bgState.brightness})`,
  transition: 'all 0.5s ease',
}))
</script>

<template>
  <div class="deep-tavern-root h-screen w-screen overflow-hidden relative">
    <!-- 渐变背景图层（始终作为 fallback） -->
    <div
      class="background-layer"
      :class="{ 'bg-hidden': bgState.mode !== 'gradient' }"
      :style="bgStyle"
    ></div>

    <!-- 视频背景层 -->
    <video
      v-show="showVideo"
      ref="videoRef"
      class="background-layer"
      :style="videoStyle"
      autoplay
      loop
      muted
      playsinline
      :src="currentVideo.src"
    ></video>

    <!-- 角色卡图片背景层 -->
    <div
      v-if="showCharacterBg"
      class="background-layer"
      :style="characterBgStyle"
    ></div>

    <!-- P1-07: 粒子背景层 -->
    <canvas
      ref="particleCanvas"
      class="fixed inset-0 pointer-events-none"
      style="z-index: 1;"
    />

    <!-- P1-06: 启动画面（多状态：checking → starting → ready / failed） -->
    <div
      v-if="launchPhase !== 'ready'"
      class="fixed inset-0 flex items-center justify-center"
      :class="{ 'loading-fade-out': isFadingOut }"
      style="z-index: 10;"
    >
      <div class="text-center">
        <!-- 烛光动画 -->
        <div class="candle-wrapper mb-6">
          <div v-if="launchPhase !== 'failed'" class="candle-flame"></div>
          <div v-else class="candle-flame-extinguished"></div>
          <div class="candle-body"></div>
        </div>

        <!-- 品牌 -->
        <div class="text-4xl mb-4" style="color: var(--tavern-gold); text-shadow: 0 0 20px rgba(230, 180, 34, 0.3);">🍺 DeepTavern</div>

        <!-- 状态文案 -->
        <div v-if="launchPhase !== 'failed'" class="text-lg" style="color: var(--tavern-amber);">
          {{ launchStatusText }}
        </div>

        <!-- 启动中：脉冲动画点 -->
        <div v-if="launchPhase === 'starting'" class="flex justify-center gap-1.5 mt-3">
          <div class="w-2 h-2 rounded-full" style="background: var(--tavern-gold); animation: launchDot 1.4s ease-in-out infinite;"></div>
          <div class="w-2 h-2 rounded-full" style="background: var(--tavern-gold); animation: launchDot 1.4s ease-in-out 0.2s infinite;"></div>
          <div class="w-2 h-2 rounded-full" style="background: var(--tavern-gold); animation: launchDot 1.4s ease-in-out 0.4s infinite;"></div>
        </div>

        <!-- 失败状态 -->
        <div v-if="launchPhase === 'failed'" class="mt-2">
          <div class="flex items-center justify-center gap-2 mb-3">
            <PhWarningCircle :size="22" style="color: var(--tavern-wine);" />
            <span class="text-lg" style="color: var(--tavern-wine);">启动失败</span>
          </div>
          <div class="text-sm max-w-sm mx-auto mb-6" style="color: var(--tavern-amber);">
            {{ launchError }}
          </div>
          <!-- 操作按钮 -->
          <div class="flex gap-3 justify-center">
            <button
              class="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200"
              style="background: rgba(42, 30, 20, 0.6); color: var(--tavern-amber); border: 1px solid rgba(180, 140, 100, 0.2);"
              @click="goBackHome"
            >
              <PhArrowLeft :size="14" />
              返回主界面
            </button>
            <button
              class="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200"
              style="background: linear-gradient(135deg, rgba(230, 180, 34, 0.2), rgba(230, 180, 34, 0.1)); color: var(--tavern-gold); border: 1px solid rgba(230, 180, 34, 0.3);"
              @click="retryLaunch"
            >
              <PhArrowCounterClockwise :size="14" />
              重试启动
            </button>
          </div>
        </div>

        <!-- 子文案（非失败状态） -->
        <div v-if="launchPhase !== 'failed' && launchSubText" class="text-xs mt-2" style="color: rgba(192, 128, 64, 0.6);">
          {{ launchSubText }}
        </div>
      </div>
    </div>

    <!-- 主界面 -->
    <div v-if="launchPhase === 'ready'" class="relative h-full" style="z-index: 2;">
      <TavernLayout />
    </div>
  </div>
</template>

<style scoped>
.deep-tavern-root {
  font-family: Georgia, 'Times New Roman', serif;
}

/* P2-01: 背景图层 */
.background-layer {
  position: fixed;
  inset: 0;
  z-index: 0;
  background-size: cover;
  background-position: center;
  pointer-events: none;
}

/* 视频/角色卡模式时，渐变层隐藏但不销毁（保持 fallback） */
.bg-hidden {
  opacity: 0;
}

/* 加载画面淡出动画 */
.loading-fade-out {
  animation: fadeOut 0.5s ease forwards;
}

/* ── 烛光组件 ── */
.candle-wrapper {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.candle-flame {
  width: 14px;
  height: 20px;
  background: linear-gradient(to top, #e6b422, #ff8c00, #ffeaa7);
  border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
  animation: candleFlicker 0.8s ease-in-out infinite;
  box-shadow:
    0 0 15px 5px rgba(230, 180, 34, 0.5),
    0 0 30px 10px rgba(255, 140, 0, 0.3);
  position: relative;
}

/* 火焰内核（更亮的中心） */
.candle-flame::before {
  content: '';
  position: absolute;
  width: 6px;
  height: 8px;
  background: linear-gradient(to top, #ffeaa7, #fff);
  border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
  bottom: 2px;
  left: 50%;
  transform: translateX(-50%);
}

/* 火焰光晕 */
.candle-flame::after {
  content: '';
  position: absolute;
  width: 30px;
  height: 30px;
  background: radial-gradient(circle, rgba(230, 180, 34, 0.15) 0%, transparent 70%);
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
}

.candle-body {
  width: 20px;
  height: 40px;
  background: linear-gradient(to right, var(--tavern-parchment-dark), var(--tavern-parchment), var(--tavern-parchment-dark));
  border-radius: 0 0 4px 4px;
  margin-top: -2px;
}

/* 火焰熄灭状态 */
.candle-flame-extinguished {
  width: 14px;
  height: 20px;
  background: linear-gradient(to top, #555, #777, #999);
  border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
  opacity: 0.4;
  position: relative;
}

.candle-flame-extinguished::before {
  content: '';
  position: absolute;
  width: 20px;
  height: 10px;
  background: radial-gradient(ellipse, rgba(150, 150, 150, 0.2) 0%, transparent 70%);
  top: -4px;
  left: 50%;
  transform: translateX(-50%);
}

/* 启动脉冲点动画 */
@keyframes launchDot {
  0%, 80%, 100% {
    opacity: 0.3;
    transform: scale(0.8);
  }
  40% {
    opacity: 1;
    transform: scale(1.2);
  }
}
</style>
