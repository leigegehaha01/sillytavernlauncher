<script setup lang="ts">
import { computed } from 'vue'
import { updateState, updateProgressInfo, startAppUpdateDownload, openUpdateWebsite, hideUpdateModal } from '../lib/updater'

const info = computed(() => updateProgressInfo())
</script>

<template>
  <div v-if="updateState.visible && updateState.info" class="fixed inset-0 z-[900] flex items-center justify-center p-5"
    style="background: rgba(5,7,6,.84); backdrop-filter: blur(6px);" @click.self="hideUpdateModal">
    <div class="w-full max-w-lg rounded-2xl overflow-hidden"
      style="background: #1b201c; border: 2px solid #e5b65b; box-shadow: 6px 6px 0 rgba(5,7,6,.92);">
      <div class="px-5 py-4 flex items-center justify-between gap-3" style="border-bottom: 2px solid #3a4038;">
        <div>
          <div class="text-lg font-bold" style="color: #e5b65b; font-family: Georgia, serif;">🎉 发现新版本 v{{ updateState.info.latestVersion }}</div>
          <div class="text-[11px] mt-0.5" style="color: #9a9484;">
            当前版本 v{{ updateState.info.currentVersion }}
            <span v-if="updateState.info.releasedAt"> · 发布于 {{ updateState.info.releasedAt }}</span>
          </div>
        </div>
        <button class="p-1.5 rounded-lg text-sm" style="background: #242a23; color: #aaa994; border: 1px solid #4d5045;"
          @click="hideUpdateModal">✕</button>
      </div>
      <div class="px-5 py-4 space-y-3">
        <div v-if="updateState.info.notes" class="rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap max-h-40 overflow-y-auto"
          style="background: #121714; border: 1px solid #2e3530; color: #cfc8b4;">{{ updateState.info.notes }}</div>

        <div v-if="updateState.downloading || updateState.phase === 'done' || updateState.phase === 'installing' || updateState.phase === 'verifying' || updateState.phase === 'downloading'"
          class="rounded-xl p-3 space-y-2" style="background: #121714; border: 1px solid #2e3530;">
          <div class="flex items-center justify-between gap-2 text-xs" style="color: #e5b65b;">
            <span>{{ info.text }}</span>
            <span class="font-mono">{{ info.pct }}%</span>
          </div>
          <div class="h-2.5 rounded-full overflow-hidden" style="background: #0c100d; border: 1px solid #303830;">
            <div class="h-full rounded-full transition-all duration-200"
              :style="{ width: Math.max(info.pct, updateState.downloading ? 2 : 0) + '%', background: 'linear-gradient(90deg,#c2973c,#ffd986)' }"></div>
          </div>
        </div>

        <div v-if="updateState.error" class="rounded-xl p-3 text-xs leading-relaxed"
          style="background: rgba(193,88,73,.1); border: 1px solid rgba(193,88,73,.45); color: #e07a6b;">
          ⚠ {{ updateState.error }}
        </div>

        <div v-if="!updateState.error" class="text-[11px] leading-relaxed" style="color: #9a9484;">
          {{ updateState.downloading ? '正在后台自动下载更新包，下载并校验完成后会自动启动安装程序。' : '更新包下载完成后将自动校验 SHA256 并启动安装程序；安装期间应用会退出并在完成后重新打开。' }}
        </div>

        <div class="flex flex-wrap gap-2 pt-1">
          <button v-if="!updateState.downloading && (updateState.error || updateState.phase === 'done')"
            class="flex-1 min-w-[180px] py-2.5 rounded-xl text-sm font-bold"
            style="background: linear-gradient(180deg,#e5b65b,#c2973c); color: #14110b; border: 2px solid #ffd986;"
            @click="startAppUpdateDownload">{{ updateState.error ? '重新自动下载更新' : '再次打开安装程序' }}</button>
          <button class="px-4 py-2.5 rounded-xl text-sm font-bold"
            style="background: rgba(101,148,189,.15); color: #8fb4d6; border: 2px solid rgba(101,148,189,.45);"
            @click="openUpdateWebsite">去官网手动下载</button>
          <button class="px-4 py-2.5 rounded-xl text-sm font-bold"
            style="background: #242a23; color: #eee7d5; border: 2px solid #4d5045;"
            @click="hideUpdateModal">稍后</button>
        </div>
      </div>
    </div>
  </div>
</template>
