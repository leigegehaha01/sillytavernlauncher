<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import {
  PhPuzzlePiece,
  PhDownloadSimple,
  PhCheckCircle,
  PhStar,
  PhArrowsClockwise,
  PhInfo,
} from '@phosphor-icons/vue'

const isTauri = !!(window as any).__TAURI_INTERNALS__

interface FeaturedPlugin {
  id: string
  name: string
  repo: string
  branch: string
  description: string
  category: string
  stars: number
  installed: boolean
  folder: string
}

const plugins = ref<FeaturedPlugin[]>([])
const loading = ref(false)
const installing = reactive<Record<string, boolean>>({})
const installGlobal = ref(false)

const load = async () => {
  if (!isTauri) return
  loading.value = true
  try {
    plugins.value = await invoke<FeaturedPlugin[]>('pt_list_featured_plugins')
  } catch (e: any) {
    toast.error('加载插件列表失败: ' + String(e))
  } finally {
    loading.value = false
  }
}

const install = async (p: FeaturedPlugin) => {
  if (!isTauri) return
  installing[p.id] = true
  try {
    await invoke<string>('pt_install_featured_plugin', { id: p.id, global: installGlobal.value })
    toast.success(`插件「${p.name}」安装成功，重启/刷新 SillyTavern 后生效`)
    await load()
  } catch (e: any) {
    toast.error('安装失败: ' + (typeof e === 'string' ? e : e?.message || String(e)))
  } finally {
    installing[p.id] = false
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
          <PhPuzzlePiece :size="22" style="color: #e5b65b;" weight="duotone" />
        </div>
        <div>
          <h1 class="text-xl font-bold" style="color: #e5b65b; font-family: Georgia, serif;">常用插件推荐 · 一键安装</h1>
          <p class="text-xs mt-0.5" style="color: #aaa994;">
            精选 11 个高人气 SillyTavern 扩展，一键下载并安装到当前选中酒馆版本中（「酒馆助手」「语音输入」「语音通话」随启动器内置、默认安装）
          </p>
        </div>
      </div>
      <div class="flex items-center gap-3">
        <label class="flex items-center gap-1.5 text-xs cursor-pointer" style="color: #aaa994;" title="全局扩展安装到 <酒馆目录>/public/scripts/extensions/third-party，用户扩展安装到数据目录 default-user/extensions">
          <input type="checkbox" v-model="installGlobal" /> 安装为全局扩展
        </label>
        <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="load">
          <PhArrowsClockwise :size="14" :class="{ 'animate-spin': loading }" /> 刷新
        </button>
      </div>
    </div>

    <div class="shrink-0 rounded-xl px-4 py-3 flex items-start gap-2 text-xs"
      style="background: rgba(101, 148, 189, 0.08); border: 2px solid rgba(101, 148, 189, 0.3); color: #8fb4d6;">
      <PhInfo :size="15" class="mt-0.5 shrink-0" />
      <span>
        安装位置跟随「版本管理」中当前选中的 SillyTavern 版本：默认安装到数据目录的
        <code style="color:#e5b65b;">default-user/extensions/</code>（用户扩展，任意版本共享数据时都生效）；
        勾选「全局扩展」则安装到该版本目录的 <code style="color:#e5b65b;">public/scripts/extensions/third-party/</code>。
        安装后到 SillyTavern 的「扩展 (Extensions)」面板启用即可。
      </span>
    </div>

    <div v-if="loading && plugins.length === 0" class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div v-for="i in 6" :key="i" class="rounded-xl animate-pulse" style="height: 130px; background: #1b201c;"></div>
    </div>

    <div v-else class="flex-1 overflow-y-auto pr-1">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div v-for="p in plugins" :key="p.id" class="rounded-xl p-4 flex flex-col gap-2"
          style="background: #1b201c; border: 2px solid #3a4038; box-shadow: 3px 3px 0 rgba(5,7,6,.92);">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="text-sm font-bold truncate" style="color: #eee7d5;">{{ p.name }}</div>
              <div class="text-[11px] truncate flex items-center gap-2" style="color: #74796d;">
                <span>{{ p.repo }}</span>
                <span class="flex items-center gap-0.5" style="color: #e5b65b;"><PhStar :size="11" weight="fill" /> {{ p.stars }}</span>
              </div>
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] shrink-0" style="background: #121714; color: #aaa994; border: 1px solid #3a4038;">{{ p.category }}</span>
          </div>
          <p class="text-xs leading-relaxed flex-1" style="color: #aaa994;">{{ p.description }}</p>
          <div class="flex items-center justify-between pt-1">
            <span v-if="p.installed" class="text-xs font-bold flex items-center gap-1.5" style="color: #74a66d;">
              <PhCheckCircle :size="14" /> 已安装（{{ p.folder }}）
            </span>
            <span v-else class="text-[11px]" style="color: #74796d;">未安装</span>
            <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
              :disabled="p.installed || installing[p.id]"
              :style="p.installed
                ? { background: '#242a23', color: '#74796d', border: '2px solid #3a4038' }
                : { background: 'linear-gradient(180deg, #e5b65b, #c2973c)', color: '#14110b', border: '2px solid #ffd986' }"
              @click="install(p)">
              <component :is="p.installed ? PhCheckCircle : PhDownloadSimple" :size="13" />
              {{ p.installed ? '已安装' : installing[p.id] ? '下载安装中...' : '一键安装' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
