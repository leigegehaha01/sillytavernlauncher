import { reactive, computed } from 'vue'
import type { ParticleTheme } from '../composables/useParticles'

// ─────────────────────────────────────────────────────────────────────────────
// 背景类型定义
// ─────────────────────────────────────────────────────────────────────────────

/** 背景模式：纯色渐变 | 动态视频 | 角色卡图片 */
export type BgMode = 'gradient' | 'video' | 'character'

/** 单个渐变预设 */
export interface GradientPreset {
  id: string
  name: string
  gradient: string
  particleTheme: ParticleTheme
}

/** 单个视频预设 */
export interface VideoPreset {
  id: string
  name: string
  src: string
  particleTheme: ParticleTheme
}

/** 背景状态 */
export interface BackgroundState {
  /** 当前背景模式 */
  mode: BgMode
  /** 渐变模式：当前选中的渐变 ID */
  currentGradientId: string
  /** 视频模式：当前选中的视频 ID */
  currentVideoId: string
  /** 角色卡模式：是否使用当前角色卡头像作为背景 */
  useCharacterAvatar: boolean
  blur: number
  brightness: number
}

// ─────────────────────────────────────────────────────────────────────────────
// 渐变预设（原 16 个保留）
// ─────────────────────────────────────────────────────────────────────────────

export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'tavern-interior',
    name: '酒馆内部',
    gradient: 'linear-gradient(135deg, #1a1410 0%, #2a1e14 40%, #3d2b1f 70%, #1a1410 100%)',
    particleTheme: { colors: ['#e6b422', '#c49a70', '#f5e6c8', '#ff8c00'], count: 60, speed: 0.5, direction: 'up' },
  },
  {
    id: 'castle-hall',
    name: '城堡大厅',
    gradient: 'linear-gradient(135deg, #1a1a2e 0%, #2d2d44 40%, #3d3d5c 70%, #1a1a2e 100%)',
    particleTheme: { colors: ['#c49a70', '#d4c4a8', '#f5e6c8'], count: 30, speed: 0.3, direction: 'down' },
  },
  {
    id: 'forest-path',
    name: '森林小径',
    gradient: 'linear-gradient(135deg, #0d1f0d 0%, #1a3a1a 40%, #2d5a2d 70%, #0d1f0d 100%)',
    particleTheme: { colors: ['#27ae60', '#f5e6c8', '#e6b422'], count: 20, speed: 0.2, direction: 'up' },
  },
  {
    id: 'dungeon',
    name: '地牢',
    gradient: 'linear-gradient(135deg, #0a0a0f 0%, #1a1a25 40%, #2a2a35 70%, #0a0a0f 100%)',
    particleTheme: { colors: ['#4a4a6a', '#6a6a8a', '#3a3a5a'], count: 10, speed: 0.15, direction: 'up' },
  },
  {
    id: 'marketplace',
    name: '集市广场',
    gradient: 'linear-gradient(135deg, #2a1e14 0%, #4a3520 40%, #5a4530 70%, #2a1e14 100%)',
    particleTheme: { colors: ['#e6b422', '#f5e6c8', '#ff8c00'], count: 40, speed: 0.6, direction: 'up' },
  },
  {
    id: 'cathedral',
    name: '大教堂',
    gradient: 'linear-gradient(135deg, #1a1a2e 0%, #2e2e4a 40%, #3a3a5e 70%, #1a1a2e 100%)',
    particleTheme: { colors: ['#f5e6c8', '#e6b422', '#c49a70'], count: 25, speed: 0.2, direction: 'up' },
  },
  {
    id: 'library',
    name: '图书馆',
    gradient: 'linear-gradient(135deg, #1e1410 0%, #2e1e14 40%, #3e2e1e 70%, #1e1410 100%)',
    particleTheme: { colors: ['#c49a70', '#d4c4a8', '#e6b422'], count: 15, speed: 0.15, direction: 'down' },
  },
  {
    id: 'bridge',
    name: '古桥',
    gradient: 'linear-gradient(135deg, #1a2030 0%, #2a3040 40%, #3a4050 70%, #1a2030 100%)',
    particleTheme: { colors: ['#c49a70', '#f5e6c8', '#d4c4a8'], count: 20, speed: 0.3, direction: 'up' },
  },
  {
    id: 'battlefield',
    name: '战场',
    gradient: 'linear-gradient(135deg, #1a1010 0%, #2a1a1a 40%, #3a2a2a 70%, #1a1010 100%)',
    particleTheme: { colors: ['#8b2500', '#e6b422', '#ff8c00'], count: 35, speed: 0.4, direction: 'up' },
  },
  {
    id: 'cave',
    name: '洞穴',
    gradient: 'linear-gradient(135deg, #0a0f15 0%, #152030 40%, #1a2a3a 70%, #0a0f15 100%)',
    particleTheme: { colors: ['#3498db', '#c49a70', '#f5e6c8'], count: 15, speed: 0.1, direction: 'up' },
  },
  {
    id: 'harbor',
    name: '港口',
    gradient: 'linear-gradient(135deg, #0a1a2a 0%, #1a2a3a 40%, #2a3a4a 70%, #0a1a2a 100%)',
    particleTheme: { colors: ['#3498db', '#c49a70', '#e6b422'], count: 25, speed: 0.3, direction: 'up' },
  },
  {
    id: 'tavern-night',
    name: '酒馆之夜',
    gradient: 'linear-gradient(135deg, #0a0a14 0%, #1a1a28 40%, #2a2a3c 70%, #0a0a14 100%)',
    particleTheme: { colors: ['#e6b422', '#ff8c00', '#f5e6c8'], count: 50, speed: 0.4, direction: 'up' },
  },
  {
    id: 'mountain-peak',
    name: '山巅',
    gradient: 'linear-gradient(135deg, #1a2030 0%, #2a3045 40%, #4a5060 70%, #1a2030 100%)',
    particleTheme: { colors: ['#f5e6c8', '#c49a70', '#d4c4a8'], count: 20, speed: 0.25, direction: 'down' },
  },
  {
    id: 'swamp',
    name: '沼泽',
    gradient: 'linear-gradient(135deg, #0a1a0a 0%, #1a2a1a 40%, #2a3a2a 70%, #0a1a0a 100%)',
    particleTheme: { colors: ['#27ae60', '#c49a70', '#f5e6c8'], count: 18, speed: 0.15, direction: 'up' },
  },
  {
    id: 'throne-room',
    name: '王座厅',
    gradient: 'linear-gradient(135deg, #1a1020 0%, #2a1a3a 40%, #3a2a4a 70%, #1a1020 100%)',
    particleTheme: { colors: ['#e6b422', '#c49a70', '#f5e6c8', '#ff8c00'], count: 45, speed: 0.35, direction: 'up' },
  },
  {
    id: 'ruins',
    name: '废墟',
    gradient: 'linear-gradient(135deg, #141410 0%, #24241e 40%, #34342c 70%, #141410 100%)',
    particleTheme: { colors: ['#c49a70', '#d4c4a8', '#8b6914'], count: 22, speed: 0.2, direction: 'down' },
  },
]

// ─────────────────────────────────────────────────────────────────────────────
// 视频预设（使用 public/videos/ 下的背景视频）
// ─────────────────────────────────────────────────────────────────────────────

export const VIDEO_PRESETS: VideoPreset[] = [
  {
    id: 'bg-hero',
    name: '英雄殿',
    src: '/videos/bg-hero.mp4',
    particleTheme: { colors: ['#e6b422', '#ff8c00', '#f5e6c8'], count: 40, speed: 0.4, direction: 'up' },
  },
  {
    id: 'bg-interior',
    name: '内堂',
    src: '/videos/bg-interior.mp4',
    particleTheme: { colors: ['#c49a70', '#f5e6c8', '#e6b422'], count: 30, speed: 0.3, direction: 'up' },
  },
  {
    id: 'bg-library',
    name: '藏书房',
    src: '/videos/bg-library.mp4',
    particleTheme: { colors: ['#c49a70', '#d4c4a8', '#e6b422'], count: 15, speed: 0.2, direction: 'down' },
  },
  {
    id: 'bg-testimonial',
    name: '见证室',
    src: '/videos/bg-testimonial.mp4',
    particleTheme: { colors: ['#e6b422', '#ff8c00'], count: 25, speed: 0.35, direction: 'up' },
  },
]

// ─────────────────────────────────────────────────────────────────────────────
// 状态 + 计算属性
// ─────────────────────────────────────────────────────────────────────────────

export const bgState = reactive<BackgroundState>({
  mode: 'video', // 默认视频背景
  currentGradientId: 'tavern-interior',
  currentVideoId: 'bg-hero',
  useCharacterAvatar: false,
  blur: 0,
  brightness: 0.85, // 视频背景默认亮度（0.6 太暗，切换无感知）
})

export const currentGradient = computed<GradientPreset>(() => {
  return GRADIENT_PRESETS.find(p => p.id === bgState.currentGradientId) || GRADIENT_PRESETS[0]
})

export const currentVideo = computed<VideoPreset>(() => {
  return VIDEO_PRESETS.find(p => p.id === bgState.currentVideoId) || VIDEO_PRESETS[0]
})

/** 当前应该使用的粒子主题（根据模式自动切换） */
export const currentPreset = computed(() => {
  switch (bgState.mode) {
    case 'gradient':
      return currentGradient.value
    case 'video':
      return currentVideo.value
    case 'character':
      return currentGradient.value // 角色卡模式使用当前渐变的粒子主题
    default:
      return GRADIENT_PRESETS[0]
  }
})

/** 背景层 style（渐变模式专用） */
export const bgStyle = computed(() => {
  if (bgState.mode === 'gradient') {
    return {
      backgroundImage: currentGradient.value.gradient,
      filter: `blur(${bgState.blur}px) brightness(${bgState.brightness})`,
      transition: 'all 0.5s ease',
    }
  }
  // 视频/角色卡模式下，渐变层由 .bg-hidden class 控制隐藏（不再在 style 中设 opacity:0，避免双重隐藏）
  return {
    backgroundImage: currentGradient.value.gradient,
    filter: `blur(${bgState.blur}px) brightness(${bgState.brightness})`,
    transition: 'all 0.5s ease',
  }
})

/** 随机选择一个视频背景 */
export function randomVideo() {
  const idx = Math.floor(Math.random() * VIDEO_PRESETS.length)
  bgState.currentVideoId = VIDEO_PRESETS[idx].id
}

export function selectBgMode(mode: BgMode) {
  bgState.mode = mode
  // 不再限制亮度上限，让用户通过滑块自由调节
}

export function selectGradient(id: string) {
  bgState.currentGradientId = id
}

export function selectVideo(id: string) {
  bgState.currentVideoId = id
}

export function setBlur(val: number) {
  bgState.blur = Math.max(0, Math.min(20, val))
}

export function setBrightness(val: number) {
  bgState.brightness = Math.max(0.1, Math.min(1.0, val))
}

// ── 向后兼容别名 ──
export const BACKGROUND_PRESETS = GRADIENT_PRESETS
export const selectBackground = selectGradient
