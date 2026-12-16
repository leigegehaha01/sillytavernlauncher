<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

interface Flake {
  x: number
  y: number
  r: number
  speed: number
  swayAmp: number
  swayFreq: number
  phase: number
  alpha: number
  sparkle: boolean
}

const canvas = ref<HTMLCanvasElement | null>(null)
let ctx: CanvasRenderingContext2D | null = null
let raf = 0
let lastTs = 0
let width = 0
let height = 0
let dpr = 1
let flakes: Flake[] = []
let resizeObserver: ResizeObserver | null = null

const rand = (min: number, max: number) => min + Math.random() * (max - min)

const makeFlake = (initial = false): Flake => ({
  x: rand(0, width || window.innerWidth),
  y: initial ? rand(0, height || window.innerHeight) : rand(-40, -8),
  r: rand(1.1, 3.4),
  speed: rand(18, 55),
  swayAmp: rand(10, 34),
  swayFreq: rand(0.35, 1.1),
  phase: rand(0, Math.PI * 2),
  alpha: rand(0.35, 0.85),
  sparkle: Math.random() < 0.14,
})

const resize = () => {
  const el = canvas.value
  if (!el) return
  width = window.innerWidth
  height = window.innerHeight
  dpr = Math.min(window.devicePixelRatio || 1, 2)
  el.width = Math.round(width * dpr)
  el.height = Math.round(height * dpr)
  ctx = el.getContext('2d')
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const target = Math.max(36, Math.min(80, Math.round((width * height) / 19000)))
  if (flakes.length === 0) {
    flakes = Array.from({ length: target }, () => makeFlake(true))
  } else if (flakes.length < target) {
    flakes.push(...Array.from({ length: target - flakes.length }, () => makeFlake(true)))
  } else if (flakes.length > target) {
    flakes.length = target
  }
}

const draw = (ts: number) => {
  raf = requestAnimationFrame(draw)
  if (!ctx || document.hidden) {
    lastTs = ts
    return
  }
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016)
  lastTs = ts

  ctx.clearRect(0, 0, width, height)
  const t = ts / 1000

  for (const f of flakes) {
    f.y += f.speed * dt
    if (f.y > height + 12) {
      Object.assign(f, makeFlake(false))
      f.y = rand(-30, -6)
    }
    const x = f.x + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp
    ctx.beginPath()
    if (f.sparkle) {
      // 少量六角星雪花 / 金色微光
      const twinkle = 0.55 + 0.45 * Math.sin(t * 2.2 + f.phase)
      ctx.fillStyle = `rgba(255, 240, 200, ${(f.alpha * twinkle * 0.9).toFixed(3)})`
      ctx.arc(x, f.y, f.r * 0.95, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = `rgba(255, 246, 220, ${(f.alpha * twinkle * 0.55).toFixed(3)})`
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x - f.r * 1.9, f.y)
      ctx.lineTo(x + f.r * 1.9, f.y)
      ctx.moveTo(x, f.y - f.r * 1.9)
      ctx.lineTo(x, f.y + f.r * 1.9)
      ctx.stroke()
    } else {
      ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

const start = () => {
  if (raf) return
  lastTs = performance.now()
  raf = requestAnimationFrame(draw)
}

const stop = () => {
  if (raf) {
    cancelAnimationFrame(raf)
    raf = 0
  }
}

const onVisibility = () => {
  if (document.hidden) stop()
  else start()
}

onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  resize()
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', onVisibility)
  if (typeof ResizeObserver !== 'undefined' && canvas.value) {
    resizeObserver = new ResizeObserver(() => resize())
    resizeObserver.observe(document.documentElement)
  }
  start()
})

onBeforeUnmount(() => {
  stop()
  window.removeEventListener('resize', resize)
  document.removeEventListener('visibilitychange', onVisibility)
  resizeObserver?.disconnect()
})
</script>

<template>
  <canvas ref="canvas" class="xmas-snow-canvas" aria-hidden="true"></canvas>
</template>

<style scoped>
.xmas-snow-canvas {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 40;
}
</style>
