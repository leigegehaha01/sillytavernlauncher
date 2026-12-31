<script lang="ts" setup>
import { springFestivalActive, springNotice } from '../lib/springOffer'
import { useI18n } from 'vue-i18n'
import BackgroundVideo from '../components/BackgroundVideo.vue'
import {
  PhMinus,
  PhX,
  PhPlay,
  PhList,
  PhClock,
  PhPlug,
  PhWrench,
  PhFolderOpen,
  PhTerminalWindow,
  PhGear,
  PhFlame,
  PhKey,
  PhBeerStein,
  PhStorefront,
  PhPuzzlePiece,
  PhBookOpen,
  PhSparkle,
  PhPalette,
} from '@phosphor-icons/vue'
import config from '../lib/config'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { consoleStatus } from '../lib/consoleState'
import { invoke } from '@tauri-apps/api/core'

defineEmits<{ (e: 'spring-recharge'): void }>()
const { t, locale } = useI18n()

/** 打开集成像素酒馆网页端（注册登录即可聊天） */
async function openPixelTavernWeb() {
  const url = 'https://chat.xstavern.com/'
  if (!isTauri) {
    window.open(url, '_blank')
    return
  }
  try {
    await invoke('pt_open_web_window', { url, title: '像素酒馆', label: 'pixel-tavern-web' })
  } catch (e) {
    console.error('打开像素酒馆网页端失败:', e)
  }
}

// 浏览器降级：非 Tauri 环境下提供空实现
const isTauri = !!(window as any).__TAURI_INTERNALS__
const appWindow = isTauri ? getCurrentWindow() : null

/** 打开发卡器 Build（角色卡制作）内嵌网页窗口 */
async function openCardBuilder() {
  const url = 'https://cardbuilder.xstavern.com/'
  if (!isTauri) {
    window.open(url, '_blank')
    return
  }
  try {
    await invoke('pt_open_web_window', { url, title: 'Build · 角色卡制作', label: 'pixel-tavern-build' })
  } catch (e) {
    console.error('打开角色卡制作失败:', e)
  }
}

/** 关闭按钮：交给原生 close-requested 流程，由 App.vue 统一处理确认与停止进程 */
const requestClose = async () => {
  if (!isTauri || !appWindow) return
  await appWindow.close()
}

const minimize = async () => {
  if (!isTauri || !appWindow) return
  await appWindow.minimize()
}

</script>

<template>
  <div class="flex flex-col h-screen w-screen overflow-hidden" style="background: #120c08;">
    <!-- 1. Header & Navigation - Medieval Tavern Style -->
    <header
      data-tauri-drag-region
      class="app-titlebar h-14 shrink-0 flex items-center justify-between px-5 z-60"
    >
      <div class="flex items-center gap-3 flex-1 min-w-0">
        <div class="relative w-8 h-8 shrink-0">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden shadow-md" style="box-shadow: 0 0 12px rgba(230, 180, 34, 0.2);">
            <img :src="config.appIcon" alt="Tavern Deepseek" class="w-full h-full object-cover" />
          </div>
          <!-- 新春福字 -->
          <span v-if="springFestivalActive" class="spring-fu-badge" aria-hidden="true">福</span>
        </div>
        <div class="flex flex-col leading-none min-w-0">
          <span class="text-sm tracking-wider text-parchment-200 flex items-center gap-1.5" style="font-family: Georgia, 'Times New Roman', serif; text-shadow: 0 0 8px rgba(230, 180, 34, 0.15);">
            {{ locale === 'zh-CN' ? 'Tavern Deepseek' : 'Tavern Deepseek' }}
            <span v-if="springFestivalActive" class="spring-pill">🐑 羊年新春特别版 · 三羊开泰</span>
          </span>
          <span class="text-[10px] text-parchment-600 tracking-widest" style="color: #9e7a5c;">
            {{ locale === 'zh-CN' ? '酒馆启动器 v' : 'Launcher v' }}{{ config.appVersion }}
          </span>
        </div>
      </div>

      <div class="flex items-center gap-1">
        <div class="flex items-center w-40 justify-end h-full gap-1">
          <button
            class="h-8 w-8 rounded-lg flex items-center justify-center transition-all duration-200"
            style="color: #a08060;"
            @mouseenter="(e: any) => { e.target.style.background = 'rgba(74, 53, 36, 0.5)'; e.target.style.color = '#eed4b0'; }"
            @mouseleave="(e: any) => { e.target.style.background = 'transparent'; e.target.style.color = '#a08060'; }"
            @click="minimize()"
          >
            <PhMinus class="w-4 h-4" />
          </button>
          <button
            class="h-8 w-8 rounded-lg flex items-center justify-center transition-all duration-200"
            style="color: #a08060;"
            @mouseenter="(e: any) => { e.target.style.background = 'rgba(192, 57, 43, 0.4)'; e.target.style.color = '#e0c8a0'; }"
            @mouseleave="(e: any) => { e.target.style.background = 'transparent'; e.target.style.color = '#a08060'; }"
            @click="requestClose()"
          >
            <PhX class="w-4 h-4" />
          </button>
        </div>
      </div>
      <!-- 新春挂饰 -->
      <div class="spring-garland" aria-hidden="true"></div>
    </header>

    <!-- 2. Body (Sidebar & Content) -->
    <div class="flex flex-1 overflow-hidden relative">
      <!-- Sidebar - Medieval Tavern Navigation -->
      <aside
        class="spring-sidebar w-24 shrink-0 flex flex-col justify-between py-5 z-50"
        style="background: #1a1410; border-right: 1px solid rgba(180, 140, 100, 0.12);"
      >
        <!-- Sidebar: 1-8 Top, 9-10 Bottom -->
        <div class="flex flex-col gap-2 px-3 overflow-y-auto overflow-x-hidden min-h-0 flex-1">
          <!-- 1. 酒馆大模型 -->
          <router-link to="/deepseek" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhFlame :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.deepseek') }}</span>
          </router-link>
          <!-- 像素酒馆介绍 -->
          <router-link to="/pixel-tavern" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhSparkle :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" style="color: #e5b65b;" />
            <span class="text-[11px] font-medium text-center leading-tight">像素酒馆介绍</span>
          </router-link>
          <!-- 在线酒馆 - 像素酒馆（集成网页端） -->
          <button class="nav-link nav-link-chat flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" @click="openPixelTavernWeb">
            <span class="rec-ribbon">强烈推荐</span>
            <PhBeerStein :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" style="color: #e6b422;" />
            <span class="text-[10px] font-medium text-center leading-[1.15]">在线酒馆-像素酒馆</span>
          </button>
          <!-- 2. API连接 -->
          <router-link to="/api-config" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhKey :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">API 连接</span>
          </router-link>
          <!-- 3. 一键启动 -->
          <router-link to="/" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhPlay :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.quickStart') }}</span>
          </router-link>
          <!-- 我的角色卡 -->
          <router-link to="/resources" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhFolderOpen :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">我的角色卡</span>
          </router-link>

          <!-- 角色卡集市 -->
          <router-link to="/market" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhStorefront :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">角色卡集市</span>
          </router-link>
          <!-- 角色卡制作 Build -->
          <button class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" @click="openCardBuilder">
            <PhWrench :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" style="color: #e5b65b;" />
            <span class="text-[11px] font-medium text-center leading-tight">角色卡制作</span>
          </button>
          <!-- 常用插件 -->
          <router-link to="/plugins" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhPuzzlePiece :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">常用插件</span>
          </router-link>
          <!-- UI 美化 -->
          <router-link to="/themes" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhPalette :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" style="color: #e5b65b;" />
            <span class="text-[11px] font-medium text-center leading-tight">UI 美化</span>
          </router-link>
          <!-- 5. 拓展管理 -->
          <router-link to="/extensions" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhPlug :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.extensionManagement') }}</span>
          </router-link>
          <!-- 6. 酒馆选项 -->
          <router-link to="/tavern" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhList :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.tavernOptions') }}</span>
          </router-link>
          <!-- 7. 版本管理 -->
          <router-link to="/versions" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhClock :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.versionManagement') }}</span>
          </router-link>
          <!-- 8. 教程 -->
          <router-link to="/tools" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhWrench :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">教程</span>
          </router-link>
        </div>

        <!-- Bottom Menu -->
        <div class="flex flex-col gap-2 px-3">
          <!-- 10. 控制台 -->
          <router-link to="/console"
            :active-class="
              consoleStatus === 2
                ? '!bg-emerald-900/20 !text-emerald-400'
                : '!bg-red-900/20 !text-red-400'
            "
            :class="[
              'nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group',
              consoleStatus === 2
                ? '!text-emerald-500 hover:!bg-emerald-900/25 hover:!text-emerald-400'
                : '!text-red-500 hover:!bg-red-900/25 hover:!text-red-400',
            ]"
          >
            <PhTerminalWindow :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.console') }}</span>
          </router-link>
          <!-- 酒馆 Wiki -->
          <router-link to="/wiki" class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group" active-class="nav-link-active">
            <PhBookOpen :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">酒馆 Wiki</span>
          </router-link>
          <!-- 10. 设置 -->
          <router-link
            to="/settings"
            class="nav-link flex flex-col items-center justify-center w-full aspect-square rounded-xl transition-all duration-300 group"
            active-class="nav-link-active"
          >
            <PhGear :size="24" weight="duotone" class="mb-1.5 group-hover:scale-110 transition-transform" />
            <span class="text-[11px] font-medium text-center leading-tight">{{ t('nav.settings') }}</span>
          </router-link>
        </div>
      </aside>

      <!-- 背景视频 -->
      <BackgroundVideo />

      <!-- Main Content -->
      <main class="flex-1 relative overflow-y-auto z-10" style="background: transparent;">
        <div class="max-w-6xl mx-auto px-6 py-10 pb-24 h-full relative z-10">
          <button v-if="springFestivalActive" type="button" class="spring-festive-banner"
            :aria-label="springNotice + ' 查看充值档位'" @click="$emit('spring-recharge')">
            <span class="spring-ribbon-text">
              <span class="spring-ribbon-track" aria-hidden="true">
                <span v-for="copy in 2" :key="copy">🧧 {{ springNotice }}</span>
              </span>
            </span>
            <b>查看充值档位 ›</b>
          </button>
          <slot></slot>
        </div>
      </main>

      <slot name="Modal"></slot>
    </div>

  </div>
</template>

<style scoped>
/* 强烈推荐斜飘带 */
.rec-ribbon {
  position: absolute;
  top: 8px;
  right: -10px;
  width: 56px;
  transform: rotate(45deg);
  background: linear-gradient(90deg, #e74c3c, #c0392b);
  color: #fff;
  font-size: 7px;
  font-weight: 700;
  letter-spacing: 0;
  text-align: center;
  line-height: 12px;
  z-index: 5;
  pointer-events: none;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
}
/* Titlebar - Medieval Tavern Glass */
.app-titlebar {
  -webkit-app-region: drag !important;
  background: linear-gradient(180deg, rgba(34, 26, 20, 0.95), rgba(26, 20, 16, 0.95));
  backdrop-filter: blur(20px);
  border-bottom: 1px solid rgba(180, 140, 100, 0.15);
  position: relative;
  font-family: var(--font-main) !important;
}

.app-titlebar::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(230, 180, 34, 0.1), rgba(212, 165, 116, 0.15), rgba(230, 180, 34, 0.1), transparent);
  pointer-events: none;
}

.app-titlebar button {
  -webkit-app-region: no-drag;
}

.app-titlebar a {
  -webkit-app-region: no-drag;
}

/* Navigation Links */
.nav-link {
  position: relative;
  color: #b8926a;
  font-family: var(--font-main) !important;
}

.nav-link:hover {
  background: rgba(74, 53, 36, 0.5);
  color: #eed4b0;
}

.nav-link-active {
  background: rgba(74, 53, 36, 0.6) !important;
  color: #e6b422 !important;
  box-shadow: 0 0 15px rgba(230, 180, 34, 0.12);
  border: 1px solid rgba(212, 165, 116, 0.25);
}

.nav-link-active::before {
  content: '';
  position: absolute;
  left: -8px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 60%;
  background: linear-gradient(180deg, transparent, #e6b422, transparent);
  border-radius: 2px;
  box-shadow: 0 0 8px rgba(230, 180, 34, 0.2);
}
</style>
