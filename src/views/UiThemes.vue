<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import {
  PhPalette,
  PhCheckCircle,
  PhArrowsClockwise,
  PhInfo,
  PhSparkle,
  PhPaintBrush,
} from '@phosphor-icons/vue'

const isTauri = !!(window as any).__TAURI_INTERNALS__

interface ThemeVariant {
  id: string
  label: string
  themeName: string
}
interface ThemePack {
  id: string
  name: string
  preview: string
  variants: ThemeVariant[]
}
interface ThemeListResult {
  defaultPack: string
  defaultVariant: string
  activeVariant: string
  activeThemeName: string
  packs: ThemePack[]
}

const packs = ref<ThemePack[]>([])
const loading = ref(false)
const applying = ref('')
const activeVariant = ref('')
const defaultVariant = ref('xingye')
const selected = reactive<Record<string, string>>({})

function variantLabel(v: ThemeVariant) {
  return v.label || v.themeName
}
function currentVariantId(p: ThemePack) {
  const sel = selected[p.id]
  if (sel && p.variants.some(v => v.id === sel)) return sel
  const active = p.variants.find(v => v.id === activeVariant.value)
  return active?.id || p.variants[0]?.id || ''
}
function isPackActive(p: ThemePack) {
  return p.variants.some(v => v.id === activeVariant.value)
}
const load = async () => {
  if (!isTauri) return
  loading.value = true
  try {
    const res = await invoke<ThemeListResult>('ui_themes_list')
    packs.value = res.packs || []
    activeVariant.value = res.activeVariant || res.defaultVariant || 'xingye'
    defaultVariant.value = res.defaultVariant || 'xingye'
    for (const p of packs.value) {
      if (!selected[p.id]) {
        const active = p.variants.find(v => v.id === activeVariant.value)
        selected[p.id] = active?.id || p.variants[0]?.id || ''
      }
    }
  } catch (e: any) {
    toast.error('加载 UI 美化包失败: ' + (typeof e === 'string' ? e : e?.message || String(e)))
  } finally {
    loading.value = false
  }
}

const applyTheme = async (p: ThemePack, v?: ThemeVariant) => {
  if (!isTauri) return
  const vid = v?.id || currentVariantId(p)
  if (!vid) return
  selected[p.id] = vid
  applying.value = vid
  try {
    const res = await invoke<{ ok: boolean; activeVariant: string; themeName: string; message: string }>('ui_theme_apply', { variantId: vid })
    activeVariant.value = res.activeVariant
    toast.success(res.message || `已应用「${p.name}」`)
  } catch (e: any) {
    toast.error('应用主题失败: ' + (typeof e === 'string' ? e : e?.message || String(e)))
  } finally {
    applying.value = ''
  }
}

onMounted(load)
</script>

<template>
  <div class="h-full flex flex-col gap-4">
    <!-- Header -->
    <div class="shrink-0 px-4 py-5 rounded-2xl flex items-center justify-between flex-wrap gap-3"
      style="background: linear-gradient(135deg, rgba(13, 16, 15, 0.95), rgba(27, 32, 28, 0.92)); border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-xl flex items-center justify-center" style="background: #1b201c; border: 2px solid #e5b65b;">
          <PhPalette :size="24" style="color: #e5b65b;" weight="duotone" />
        </div>
        <div>
          <h1 class="text-xl font-bold" style="color: #e5b65b; font-family: Georgia, serif;">UI 美化 · 主题中心</h1>
          <p class="text-xs mt-0.5" style="color: #aaa994;">
            12 套酒馆 UI 美化包，一键切换界面风格；默认加载「像素酒馆」
          </p>
        </div>
      </div>
      <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
        style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="load">
        <PhArrowsClockwise :size="14" :class="{ 'animate-spin': loading }" /> 刷新
      </button>
    </div>

    <div class="shrink-0 rounded-xl px-4 py-3 flex items-start gap-2 text-xs"
      style="background: rgba(229, 182, 91, 0.08); border: 2px solid rgba(229, 182, 91, 0.35); color: #d4b980;">
      <PhInfo :size="15" class="mt-0.5 shrink-0" />
      <span>
        点击「应用主题」后，启动器会把主题写入当前酒馆数据目录 <code style="color:#e5b65b;">default-user/themes/</code>
        并设为当前主题；如果 SillyTavern 正在运行，请重启或刷新酒馆页面后生效。
        首次使用默认选中并加载「像素酒馆」，切换后自动记住你的选择。
      </span>
    </div>

    <div v-if="loading && packs.length === 0" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      <div v-for="i in 6" :key="i" class="rounded-xl animate-pulse" style="height: 290px; background: #1b201c;"></div>
    </div>

    <div v-else class="flex-1 overflow-y-auto pr-1">
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 pb-4">
        <div v-for="p in packs" :key="p.id" class="rounded-xl overflow-hidden flex flex-col"
          :style="{
            background: '#1b201c',
            border: isPackActive(p) ? '2px solid #e5b65b' : '2px solid #3a4038',
            boxShadow: isPackActive(p) ? '0 0 0 2px rgba(229,182,91,.18), 4px 4px 0 rgba(5,7,6,.92)' : '3px 3px 0 rgba(5,7,6,.92)',
          }">
          <div class="relative" style="aspect-ratio: 16 / 10; background: #0e120f;">
            <img v-if="p.preview" :src="p.preview" :alt="p.name" class="w-full h-full object-cover" />
            <div class="absolute top-2 left-2 flex items-center gap-1.5">
              <span v-if="p.variants.some(v => v.id === defaultVariant)"
                class="px-2 py-0.5 rounded text-[10px] font-bold"
                style="background: linear-gradient(180deg,#f6d98a,#e5b65b); color: #14110b; border: 1px solid #ffd986;">
                默认
              </span>
              <span v-if="isPackActive(p)"
                class="px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1"
                style="background: #1c3323; color: #a8d99a; border: 1px solid #74a66d;">
                <PhCheckCircle :size="11" weight="fill" /> 当前使用
              </span>
            </div>
          </div>
          <div class="p-3.5 flex flex-col gap-2.5 flex-1">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="text-base font-bold" style="color: #eee7d5;">{{ p.name }}</div>
                <div class="text-[11px] mt-0.5" style="color: #74796d;">
                  {{ p.variants.length > 1 ? `${p.variants.length} 个样式可选` : p.variants[0]?.themeName }}
                </div>
              </div>
              <PhSparkle :size="17" style="color: #e5b65b;" weight="duotone" class="mt-0.5 shrink-0" />
            </div>

            <div v-if="p.variants.length > 1" class="flex flex-wrap gap-1.5">
              <button v-for="v in p.variants" :key="v.id"
                class="px-2 py-1 rounded text-[11px] transition-all"
                :style="currentVariantId(p) === v.id
                  ? { background: '#e5b65b', color: '#14110b', border: '1px solid #ffd986', fontWeight: 700 }
                  : { background: '#121714', color: '#aaa994', border: '1px solid #3a4038' }"
                @click="selected[p.id] = v.id">
                {{ variantLabel(v) }}
              </button>
            </div>
            <div v-else class="text-xs px-2.5 py-1.5 rounded" style="background: #121714; color: #aaa994; border: 1px solid #3a4038;">
              {{ p.variants[0]?.themeName }}
            </div>

            <div class="mt-auto pt-1 flex items-center justify-between gap-2">
              <span class="text-[11px] flex items-center gap-1" style="color: #74796d;">
                <PhPaintBrush :size="13" /> 写入酒馆主题
              </span>
              <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 disabled:opacity-60"
                :disabled="applying === currentVariantId(p) || currentVariantId(p) === activeVariant"
                :style="currentVariantId(p) === activeVariant
                  ? { background: '#242a23', color: '#8aa27d', border: '2px solid #3a5a3a' }
                  : { background: 'linear-gradient(180deg, #e5b65b, #c2973c)', color: '#14110b', border: '2px solid #ffd986' }"
                @click="applyTheme(p)">
                <component :is="currentVariantId(p) === activeVariant ? PhCheckCircle : PhPaintBrush" :size="13" />
                {{ currentVariantId(p) === activeVariant ? '当前使用' : applying === currentVariantId(p) ? '应用中...' : '应用主题' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
