<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import {
  PhBeerStein,
  PhGlobe,
  PhStorefront,
  PhDownloadSimple,
  PhPlayCircle,
  PhSparkle,
  PhBookOpen,
  PhMicrophone,
  PhImage,
  PhChatCircleText,
} from '@phosphor-icons/vue'

const isTauri = !!(window as any).__TAURI_INTERNALS__
const router = useRouter()

const clientStats = ref<any>(null)

const openWeb = async (url: string, title: string, label: string) => {
  if (!isTauri) { window.open(url, '_blank'); return }
  try {
    await invoke('pt_open_web_window', { url, title, label })
  } catch (e: any) {
    toast.error('打开窗口失败: ' + String(e))
  }
}

const openPixelTavern = () => openWeb('https://chat.xstavern.com/', '像素酒馆', 'pixel-tavern-web')
const openDownload = () => openWeb('https://chat.xstavern.com/download', '像素酒馆客户端下载', 'pixel-tavern-download')
const openBili = () => openWeb('https://www.bilibili.com/video/BV1YyCDz4E2Z/', '像素酒馆介绍视频', 'pixel-tavern-bili')

onMounted(() => {
  if (isTauri) {
    invoke<any>('pt_site_info').then(info => { clientStats.value = info?.clientStats || null }).catch(() => {})
  }
})
</script>

<template>
  <div class="h-full flex flex-col gap-5 text-parchment-200">
    <!-- Hero -->
    <div class="rounded-2xl p-6 relative overflow-hidden shrink-0"
      style="background: linear-gradient(135deg, rgba(13, 16, 15, 0.95), rgba(27, 32, 28, 0.92)); border: 2px solid #4d5045; box-shadow: 5px 5px 0 rgba(5,7,6,.92);">
      <div class="absolute top-0 right-0 w-56 h-56 rounded-full opacity-10" style="background: radial-gradient(circle, #e5b65b 0%, transparent 70%);"></div>
      <div class="relative z-10 flex items-start justify-between gap-4 flex-wrap">
        <div class="flex items-center gap-4">
          <div class="w-16 h-16 rounded-xl flex items-center justify-center shrink-0"
            style="background: #1b201c; border: 2px solid #e5b65b; box-shadow: 3px 3px 0 rgba(5,7,6,.92);">
            <PhBeerStein :size="34" style="color: #e5b65b;" weight="duotone" />
          </div>
          <div>
            <h1 class="text-2xl font-bold" style="color: #e5b65b; font-family: Georgia, 'Times New Roman', serif; text-shadow: 0 0 12px rgba(229,182,91,.25);">
              像素酒馆 · Pixel Tavern
            </h1>
            <p class="text-sm mt-1" style="color: #aaa994;">
              在线酒馆聊天空间 · 海量角色卡集市 · 酒馆专属大模型 · 语音 / 生图 / 视频全能创作
            </p>
            <p class="text-xs mt-1" style="color: #74796d;">chat.xstavern.com — 注册登录即可使用，无需任何复杂配置</p>
          </div>
        </div>
        <div class="flex gap-2 flex-wrap">
          <button class="px-4 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 transition-all active:scale-95"
            style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986; box-shadow: 3px 3px 0 rgba(5,7,6,.92);"
            @click="openPixelTavern">
            <PhGlobe :size="17" /> 打开像素酒馆网页版
          </button>
          <button class="px-4 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 transition-all active:scale-95"
            style="background: #242a23; color: #eee7d5; border: 2px solid #e5b65b; box-shadow: 3px 3px 0 rgba(5,7,6,.92);"
            @click="router.push('/market')">
            <PhStorefront :size="17" style="color: #e5b65b;" /> 角色卡集市
          </button>
          <button class="px-4 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 transition-all active:scale-95"
            style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045; box-shadow: 3px 3px 0 rgba(5,7,6,.92);"
            @click="openDownload">
            <PhDownloadSimple :size="17" style="color: #e5b65b;" /> 下载客户端
          </button>
        </div>
      </div>
    </div>

    <!-- 迁移提示：自动集成已移至 API 连接 -->
    <div class="rounded-2xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap shrink-0"
      style="background: rgba(27, 32, 28, 0.86); border: 2px solid #4d5045; box-shadow: 3px 3px 0 rgba(5,7,6,.92);">
      <span class="text-xs" style="color: #aaa994;">像素酒馆账户登录、模型选择与「SillyTavern 自动集成」设置已移至「API 连接」页。</span>
      <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95"
        style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
        @click="router.push('/api-config')">
        前往 API 连接 →
      </button>
    </div>

    <!-- 功能介绍 -->
    <div class="rounded-2xl p-5 space-y-4"
      style="background: rgba(27, 32, 28, 0.86); border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <div class="flex items-center gap-2">
        <PhSparkle :size="20" style="color: #e5b65b;" weight="duotone" />
        <h2 class="text-base font-bold" style="color: #e5b65b;">像素酒馆能做什么</h2>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div class="rounded-xl p-4 space-y-1.5" style="background: #121714; border: 2px solid #3a4038;">
          <div class="flex items-center gap-2 font-bold text-sm" style="color: #e5b65b;"><PhGlobe :size="17" /> 在线网页版 · 零配置</div>
          <p class="text-xs leading-relaxed" style="color: #aaa994;">浏览器打开即用：注册登录就有酒馆专属大模型可用，不用装环境、不用配 API、不用调预设。支持手机与电脑同步。</p>
        </div>
        <div class="rounded-xl p-4 space-y-1.5" style="background: #121714; border: 2px solid #3a4038;">
          <div class="flex items-center gap-2 font-bold text-sm" style="color: #e5b65b;"><PhStorefront :size="17" /> 角色卡集市</div>
          <p class="text-xs leading-relaxed" style="color: #aaa994;">近千张原创角色卡持续更新，每张卡自带世界书、正则美化与专属预设，支持搜索、系列、标签与热度排行；启动器内可一键导入 SillyTavern。</p>
        </div>
        <div class="rounded-xl p-4 space-y-1.5" style="background: #121714; border: 2px solid #3a4038;">
          <div class="flex items-center gap-2 font-bold text-sm" style="color: #e5b65b;"><PhChatCircleText :size="17" /> 酒馆专属大模型</div>
          <p class="text-xs leading-relaxed" style="color: #aaa994;">DeepSeek Tavern V2 Pro 专为角色扮演微调（Pro / Low / XHigh / OOC 多档），1M 超长上下文，文学级文风与强角色遵循，OpenAI 兼容接口即插即用。</p>
        </div>
        <div class="rounded-xl p-4 space-y-1.5" style="background: #121714; border: 2px solid #3a4038;">
          <div class="flex items-center gap-2 font-bold text-sm" style="color: #e5b65b;"><PhMicrophone :size="17" /> 语音合成 / 声音克隆</div>
          <p class="text-xs leading-relaxed" style="color: #aaa994;">tavern-speech-2.8-turbo 秒级语音合成，支持音色混合、情绪控制与音色克隆/设计，一键接入 SillyTavern 朗读。</p>
        </div>
        <div class="rounded-xl p-4 space-y-1.5" style="background: #121714; border: 2px solid #3a4038;">
          <div class="flex items-center gap-2 font-bold text-sm" style="color: #e5b65b;"><PhImage :size="17" /> 图片 / 视频生成</div>
          <p class="text-xs leading-relaxed" style="color: #aaa994;">nano-banana-3、gpt-image-2.6、minimax-h3-image 等多款生图模型与视频模型，只需一个 Key。</p>
        </div>
        <div class="rounded-xl p-4 space-y-1.5" style="background: #121714; border: 2px solid #3a4038;">
          <div class="flex items-center gap-2 font-bold text-sm" style="color: #e5b65b;"><PhBookOpen :size="17" /> 世界书 / 正则 / 预设生态</div>
          <p class="text-xs leading-relaxed" style="color: #aaa994;">完整支持 SillyTavern 角色卡、世界书、正则美化、预设与多人群聊，交互式开场与像素风主题渲染。</p>
        </div>
      </div>
    </div>

    <!-- 视频介绍 -->
    <div class="rounded-2xl p-5 space-y-3"
      style="background: rgba(27, 32, 28, 0.86); border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <div class="flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2">
          <PhPlayCircle :size="20" style="color: #e5b65b;" weight="duotone" />
          <h2 class="text-base font-bold" style="color: #e5b65b;">像素酒馆全面介绍 · 视频</h2>
        </div>
        <button class="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="openBili">
          <PhPlayCircle :size="13" /> 在 B 站观看
        </button>
      </div>
      <div class="rounded-xl overflow-hidden" style="background: #000; border: 2px solid #4d5045;">
        <iframe
          src="https://player.bilibili.com/player.html?isOutside=true&aid=117782515556113&bvid=BV1YyCDz4E2Z&cid=44436358811&p=1"
          scrolling="no" border="0" frameborder="no" framespacing="0" allowfullscreen="true"
          class="w-full"
          style="aspect-ratio: 16 / 9; display: block;"
        ></iframe>
      </div>
      <p class="text-[11px]" style="color: #74796d;">
        视频：《像素酒馆全面介绍》B站 BV1YyCDz4E2Z — 如果内嵌播放器被浏览器安全策略拦截，请点击右上角「在 B 站观看」。
      </p>
    </div>

    <!-- 客户端下载 -->
    <div class="rounded-2xl p-5 space-y-3"
      style="background: rgba(27, 32, 28, 0.86); border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <div class="flex items-center justify-between flex-wrap gap-2">
        <div class="flex items-center gap-2">
          <PhDownloadSimple :size="20" style="color: #e5b65b;" weight="duotone" />
          <h2 class="text-base font-bold" style="color: #e5b65b;">下载像素酒馆客户端</h2>
        </div>
        <button class="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 active:scale-95"
          style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986; box-shadow: 3px 3px 0 rgba(5,7,6,.92);"
          @click="openDownload">
          <PhDownloadSimple :size="16" /> 打开客户端下载页
        </button>
      </div>
      <p class="text-xs leading-relaxed" style="color: #aaa994;">
        像素酒馆客户端支持 <b style="color:#eee7d5;">Windows / macOS / Android</b> 多端，开箱即用的原生体验：
        更流畅的聊天渲染、更省电的后台常驻、快捷键与托盘、更适合手机的沉浸式界面；也可以直接用网页版（手机浏览器即可）。
      </p>
      <div v-if="clientStats" class="text-[11px] flex flex-wrap gap-4" style="color: #74796d;">
        <span v-if="clientStats.total_downloads !== undefined">累计下载：{{ clientStats.total_downloads }}</span>
        <span v-else>客户端下载统计：由 chat.xstavern.com 提供</span>
      </div>
      <div class="flex gap-2 flex-wrap">
        <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="openPixelTavern">
          <PhSparkle :size="13" style="color: #e5b65b;" /> 直接体验网页版
        </button>
        <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="router.push('/wiki')">
          <PhBookOpen :size="13" style="color: #e5b65b;" /> 查看 SillyTavern Wiki
        </button>
      </div>
    </div>
  </div>
</template>
