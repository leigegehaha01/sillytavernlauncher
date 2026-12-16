import { ref } from 'vue'

/** 单个粒子数据 */
interface Particle {
  x: number
  y: number
  size: number
  speed: number
  opacity: number
  color: string
}

/** 粒子系统主题配置 */
export interface ParticleTheme {
  colors: string[]
  count: number
  speed: number
  direction: 'up' | 'down'
}

/**
 * Canvas 粒子系统 composable。
 * 用于生成暖色火星飘浮效果，营造酒馆壁炉氛围。
 */
export function useParticles() {
  const canvasRef = ref<HTMLCanvasElement | null>(null)
  const ctxRef = ref<CanvasRenderingContext2D | null>(null)
  const particles = ref<Particle[]>([])
  const animationId = ref<number>(0)
  const theme = ref<ParticleTheme>({
    colors: ['#e6b422', '#c49a70', '#f5e6c8', '#ff8c00'],
    count: 60,
    speed: 0.5,
    direction: 'up',
  })

  function initCanvas(canvas: HTMLCanvasElement) {
    canvasRef.value = canvas
    ctxRef.value = canvas.getContext('2d')
    resizeCanvas()
  }

  function resizeCanvas() {
    if (!canvasRef.value) return
    canvasRef.value.width = window.innerWidth
    canvasRef.value.height = window.innerHeight
  }

  function createParticles() {
    const p: Particle[] = []
    for (let i = 0; i < theme.value.count; i++) {
      p.push({
        x: Math.random() * (canvasRef.value?.width || window.innerWidth),
        y: Math.random() * (canvasRef.value?.height || window.innerHeight),
        size: Math.random() * 3 + 1,
        speed: Math.random() * theme.value.speed + 0.2,
        opacity: Math.random() * 0.6 + 0.2,
        color: theme.value.colors[Math.floor(Math.random() * theme.value.colors.length)],
      })
    }
    particles.value = p
  }

  function animate() {
    if (!ctxRef.value || !canvasRef.value) return
    const ctx = ctxRef.value
    const canvas = canvasRef.value

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    for (const p of particles.value) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fillStyle = p.color
      ctx.globalAlpha = p.opacity
      ctx.shadowBlur = p.size * 4
      ctx.shadowColor = p.color
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.shadowBlur = 0

      // 更新位置
      if (theme.value.direction === 'up') {
        p.y -= p.speed
      } else {
        p.y += p.speed
      }
      // 轻微左右摇摆
      p.x += Math.sin(p.y * 0.01) * 0.3

      // 重置超出边界的粒子
      if (theme.value.direction === 'up' && p.y < -10) {
        p.y = canvas.height + 10
        p.x = Math.random() * canvas.width
      } else if (theme.value.direction === 'down' && p.y > canvas.height + 10) {
        p.y = -10
        p.x = Math.random() * canvas.width
      }
    }

    animationId.value = requestAnimationFrame(animate)
  }

  function start() {
    createParticles()
    animate()
  }

  function stop() {
    if (animationId.value) {
      cancelAnimationFrame(animationId.value)
      animationId.value = 0
    }
  }

  function setTheme(newTheme: ParticleTheme) {
    theme.value = newTheme
    createParticles()
  }

  function cleanup() {
    stop()
    canvasRef.value = null
    ctxRef.value = null
    particles.value = []
  }

  // 注意：cleanup 由调用方在 onUnmounted 中负责，不在 composable 内注册
  // 避免与调用方的 cleanup 构成冗余双重清理

  return {
    initCanvas,
    start,
    stop,
    setTheme,
    cleanup,
  }
}
