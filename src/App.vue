<script setup lang="ts">
import { onBeforeUnmount, onMounted, computed, ref } from 'vue'
import { springFestivalActive, springOffer, springPhase } from './lib/springOffer'
import { useRoute } from 'vue-router'
import Oheader from './layouts/Oheader.vue'
import { Toaster } from 'vue-sonner'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { getCurrentWindow } from '@tauri-apps/api/window'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import GlobalDialog from './components/GlobalDialog.vue'
import InstallDialog from './components/InstallDialog.vue'
import InstallExtensionDialog from './components/InstallExtensionDialog.vue'
import RepairGitDialog from './components/RepairGitDialog.vue'
import CharacterCardDialog from './components/CharacterCardDialog.vue'
import UploadCharacterCardDialog from './components/UploadCharacterCardDialog.vue'
import WorldInfoDialog from './components/WorldInfoDialog.vue'
import UploadWorldInfoDialog from './components/UploadWorldInfoDialog.vue'
import ChatDialog from './components/ChatDialog.vue'
import OneClickCapsule from './components/OneClickCapsule.vue'
import SpringFestivalSplash from './components/SpringFestivalSplash.vue'
import AppUpdateModal from './components/AppUpdateModal.vue'
import { initConsoleState, consoleStatus, stopProcess, setConsoleRouter } from './lib/consoleState'
import { checkUpdate } from './lib/updater'
import { Dialog } from './lib/useDialog'
import { installState, resetInstallState } from './lib/useInstall'
import { oneClickState, finishOneClickSetup } from './lib/useOneClick'
import { initDownloadProgressListener } from './lib/useNodeGitInstall'

const { t, locale } = useI18n()
const router = useRouter()
const route = useRoute()

// DeepTavern 全屏模式：不显示侧边栏
const isDeepTavern = computed(() => route.path === '/deep-tavern')

// 浏览器降级：非 Tauri 环境跳过原生 API
const isTauri = !!(window as any).__TAURI_INTERNALS__

let stopSpringWatch: (() => void) | undefined

// === 羊年新春特别版：迎新春首屏动画（活动至正月十五 / 2 月 20 日） ===
const showSpringSplash = ref(true)
const splashRun = ref(0)
let splashTimer: number | undefined

const playSpringSplash = (duration = 6000) => {
  if (splashTimer) window.clearTimeout(splashTimer)
  splashRun.value++
  showSpringSplash.value = true
  splashTimer = window.setTimeout(() => {
    showSpringSplash.value = false
    splashTimer = undefined
  }, duration)
}

const closeSpringSplash = () => {
  if (splashTimer) window.clearTimeout(splashTimer)
  splashTimer = undefined
  showSpringSplash.value = false
}

// 首屏「立即充值」：关闭首屏并唤起内嵌充值弹窗（无内嵌弹窗的版本打开像素酒馆）
const onSplashRecharge = () => {
  closeSpringSplash()
  const event = new Event('pt-open-recharge', { cancelable: true })
  if (!window.dispatchEvent(event)) return
  const url = 'https://chat.xstavern.com/'
  if (isTauri) {
    invoke('pt_open_web_window', { url, title: '像素酒馆', label: 'pixel-tavern-web' }).catch(console.error)
  } else window.open(url, '_blank', 'noopener')
}

onMounted(() => {
  stopSpringWatch = springOffer.watch(phase => {
    springPhase.value = phase
    if (phase === 'ended') closeSpringSplash()
  })
  if (springFestivalActive.value) playSpringSplash(6000)
})

onBeforeUnmount(() => {
  stopSpringWatch?.()
  if (splashTimer) window.clearTimeout(splashTimer)
})

onMounted(async () => {
  if (!isTauri) return
  // 全局注册 Git/Node 下载进度监听（只注册一次，页面切换不会丢失进度）
  initDownloadProgressListener().catch(console.error)

  // 注入 router 到 consoleState，供版本检查跳转使用
  setConsoleRouter(router)

  await initConsoleState()

  setTimeout(() => {
    // 检查自动更新
    checkUpdate().catch(console.error)
  }, 1500)

  // 统一拦截关闭窗口事件（原生关闭 / 标题栏 X 按钮都走这里）
  let isForceClosing = false
  const appWindow = getCurrentWindow()
  appWindow.onCloseRequested(async event => {
    if (isForceClosing) return
    const isRunning = consoleStatus.value === 1 || consoleStatus.value === 2
    const isRunningTask =
      (installState.show && ['downloading', 'extracting', 'installing', 'deleting'].includes(installState.status)) ||
      oneClickState.isActive

    if (!isRunning && !isRunningTask) return

    event.preventDefault()
    const msg = isRunning
      ? t('home.tavernIsRunningCloseApp')
      : (locale.value === 'zh-CN'
        ? '自动化流程或安装任务正在进行中。强制关闭将中断所有进度并退回初始状态，确定要关闭吗？'
        : 'Automation or installation tasks are running. Force closing will interrupt all progress and reset to the initial state. Are you sure you want to close?')
    Dialog.warning({
      title: t('home.confirmClose'),
      msg,
      showCancel: true,
      confirmText: locale.value === 'zh-CN' ? '确认关闭' : 'Force Close',
      cancelText: t('common.cancel'),
      onConfirm: async () => {
        isForceClosing = true
        try {
          await invoke('cancel_install')
        } catch (_e) {}
        resetInstallState()
        if (oneClickState.isActive) finishOneClickSetup()
        if (isRunning) {
          try {
            await stopProcess()
          } catch (_e) {}
        }
        await appWindow.destroy()
      },
    })
  })

  // 检查是否已经在运行
  try {
    const isRunning = await invoke<boolean>('check_sillytavern_status')
    if (isRunning && consoleStatus.value === 0) {
      consoleStatus.value = 2 // 假设运行中
    }
  } catch (e) {
    console.error(e)
  }

  // 桌面程序模式：监听酒馆启动成功，打开子窗口
  listen<string>('tavern-desktop-ready', event => {
    const tavernUrl = event.payload
    invoke('open_tavern_desktop_window', { url: tavernUrl }).catch(e => {
      console.error('打开桌面程序窗口失败:', e)
    })
  })
})
</script>

<template>
  <!-- DeepTavern 全屏模式：不渲染侧边栏 -->
  <template v-if="isDeepTavern">
    <router-view />
    <Toaster />
  </template>

  <Oheader v-else @spring-recharge="onSplashRecharge">
    <!-- 页面区域 -->
    <router-view />

    <!-- 弹窗/全局消息区域 -->
    <template #Modal>
      <!-- 全局确认框 -->
      <GlobalDialog />
      <!-- 安装进度框 -->
      <InstallDialog />
      <!-- 扩展安装框 -->
      <InstallExtensionDialog />
      <!-- Git 修复日志框 -->
      <RepairGitDialog />
      <CharacterCardDialog />
      <!-- 角色卡导入框 -->
      <UploadCharacterCardDialog />
      <!-- 世界书详情弹窗 -->
      <WorldInfoDialog />
      <!-- 世界书导入框 -->
      <UploadWorldInfoDialog />
      <!-- 对话历史预览弹窗 -->
      <ChatDialog />

      <!-- 一键安装悬浮球 -->
      <OneClickCapsule />
    </template>
    <Toaster />
  </Oheader>

  <!-- 羊年新春特别版：迎新春首屏动画 -->
  <SpringFestivalSplash
    v-if="springFestivalActive && showSpringSplash"
    :key="splashRun"
    :show="showSpringSplash"
    @close="closeSpringSplash"
    @recharge="onSplashRecharge"
  />
  <!-- 应用内更新弹窗 -->
  <AppUpdateModal />
</template>

<style scoped></style>
