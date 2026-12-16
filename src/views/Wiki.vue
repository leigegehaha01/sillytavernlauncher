<script setup lang="ts">
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'vue-sonner'
import { PhBookOpen, PhArrowSquareOut, PhArrowsClockwise } from '@phosphor-icons/vue'

const isTauri = !!(window as any).__TAURI_INTERNALS__
const WIKI_URL = 'https://sillytaverncn.com/'
const iframeKey = ref(0)
const iframeUrl = ref(WIKI_URL)

const reload = () => {
  iframeKey.value++
}

const openWindow = async () => {
  if (!isTauri) { window.open(WIKI_URL, '_blank'); return }
  try {
    await invoke('pt_open_web_window', {
      url: WIKI_URL,
      title: 'SillyTavern Wiki · 酒馆百科',
      label: 'st-wiki',
      width: 1280,
      height: 860,
    })
  } catch (e: any) {
    toast.error('打开失败: ' + String(e))
  }
}
</script>

<template>
  <div class="h-full flex flex-col gap-4">
    <div class="shrink-0 px-4 py-4 rounded-2xl flex items-center justify-between flex-wrap gap-3"
      style="background: linear-gradient(135deg, rgba(13, 16, 15, 0.95), rgba(27, 32, 28, 0.92)); border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-xl flex items-center justify-center" style="background: #1b201c; border: 2px solid #e5b65b;">
          <PhBookOpen :size="22" style="color: #e5b65b;" weight="duotone" />
        </div>
        <div>
          <h1 class="text-xl font-bold" style="color: #e5b65b; font-family: Georgia, serif;">SillyTavern Wiki · 酒馆百科</h1>
          <p class="text-xs mt-0.5" style="color: #aaa994;">sillytaverncn.com — 中文酒馆教程、角色卡制作、世界书与扩展文档</p>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button class="px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5"
          style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;" @click="reload">
          <PhArrowsClockwise :size="14" /> 刷新
        </button>
        <button class="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 active:scale-95"
          style="background: linear-gradient(180deg, #e5b65b, #c2973c); color: #14110b; border: 2px solid #ffd986;"
          @click="openWindow">
          <PhArrowSquareOut :size="15" /> 在独立窗口打开
        </button>
      </div>
    </div>

    <div class="flex-1 rounded-2xl overflow-hidden" style="background: #121714; border: 2px solid #4d5045; box-shadow: 4px 4px 0 rgba(5,7,6,.92);">
      <iframe
        :key="iframeKey"
        :src="iframeUrl"
        title="SillyTavern Wiki"
        class="w-full h-full"
        style="border: 0; display: block; background: #fff;"
      ></iframe>
    </div>
    <p class="text-[11px] shrink-0" style="color: #74796d;">
      如果内嵌页面显示空白或无法加载，请点击右上角「在独立窗口打开」，使用内置 WebView 窗口浏览 SillyTavern Wiki。
    </p>
  </div>
</template>
