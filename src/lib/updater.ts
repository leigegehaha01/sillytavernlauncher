import { reactive } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { message } from '@tauri-apps/plugin-dialog'

export interface AppUpdateInfo {
  hasUpdate: boolean
  currentVersion: string
  latestVersion: string
  notes: string
  releasedAt: string
  websiteUrl: string
  releasePage: string
  downloadUrl: string
  githubUrl: string
  size: number
  sha256: string
  fileName: string
}

export const updateState = reactive({
  visible: false,
  checking: false,
  downloading: false,
  info: null as AppUpdateInfo | null,
  phase: '',
  downloaded: 0,
  total: 0,
  message: '',
  error: '',
})

const IGNORE_UPDATE_KEY = 'app_ignore_update_version'
let listenerBound = false

function ensureListener() {
  if (listenerBound) return
  listenerBound = true
  listen<any>('app-update-progress', (event) => {
    const p = event.payload || {}
    updateState.phase = p.phase || updateState.phase
    if (typeof p.downloaded === 'number') updateState.downloaded = p.downloaded
    if (typeof p.total === 'number' && p.total > 0) updateState.total = p.total
    if (p.message) updateState.message = p.message
  }).catch((e) => console.error('listen app-update-progress failed', e))
}

function fmtBytes(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB'
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB'
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB'
  return Math.round(n) + ' B'
}

export function updateProgressInfo() {
  const total = updateState.total || (updateState.info?.size || 0)
  const downloaded = updateState.downloaded || 0
  let pct = 0
  let text = '正在准备下载更新…'
  if (updateState.phase === 'downloading') {
    pct = total > 0 ? Math.min(100, Math.round((downloaded * 100) / total)) : 5
    text = total > 0
      ? `正在下载更新 ${pct}% · ${fmtBytes(downloaded)} / ${fmtBytes(total)}`
      : `正在下载更新… ${fmtBytes(downloaded)}`
  } else if (updateState.phase === 'verifying') {
    pct = 98; text = '下载完成，正在校验 SHA256…'
  } else if (updateState.phase === 'installing') {
    pct = 100; text = '校验通过，正在启动安装程序…'
  } else if (updateState.phase === 'done') {
    pct = 100; text = '更新包已下载并校验'
  } else if (updateState.message) {
    text = updateState.message
  }
  return { pct, text, downloaded, total }
}

export async function startAppUpdateDownload() {
  const info = updateState.info
  if (!info || updateState.downloading) return
  updateState.downloading = true
  updateState.error = ''
  updateState.phase = 'starting'
  updateState.downloaded = 0
  updateState.total = info.size || 0
  updateState.message = '正在连接更新服务器…'
  try {
    const res = await invoke<string>('download_and_install_update', {
      latestVersion: info.latestVersion,
      downloadUrl: info.downloadUrl || '',
      githubUrl: info.githubUrl || '',
      sha256: info.sha256 || '',
      fileName: info.fileName || '',
    })
    updateState.phase = 'done'
    updateState.message = res || '更新包已下载并校验，正在启动安装程序…'
  } catch (e: any) {
    updateState.downloading = false
    updateState.phase = 'error'
    updateState.error = typeof e === 'string' ? e : (e?.message || String(e))
    updateState.message = ''
  }
}

export async function openUpdateWebsite() {
  const info = updateState.info
  const url = info?.websiteUrl || 'https://launch.deepseektavern.com/download.html'
  try {
    await invoke('pt_open_web_window', { url, title: '下载更新 · 酒馆一键启动器', label: 'tavern-update-web' })
  } catch {
    window.open(url, '_blank')
  }
}

export function hideUpdateModal() {
  updateState.visible = false
  if (updateState.info && !updateState.downloading) {
    try { localStorage.setItem(IGNORE_UPDATE_KEY, updateState.info.latestVersion) } catch (_e) {}
  }
}

export async function checkUpdate(manual = false) {
  if (updateState.checking) return
  updateState.checking = true
  ensureListener()
  try {
    const info = await invoke<AppUpdateInfo>('check_app_update')
    if (info?.hasUpdate) {
      if (!manual) {
        let ignored = ''
        try { ignored = localStorage.getItem(IGNORE_UPDATE_KEY) || '' } catch (_e) {}
        if (ignored === info.latestVersion) return
      }
      updateState.info = info
      updateState.visible = true
      updateState.error = ''
      updateState.phase = 'starting'
      updateState.downloaded = 0
      updateState.total = info.size || 0
      updateState.message = '发现新版本，准备自动下载更新…'
      // 用户偏好：发现更新后自动下载并安装
      startAppUpdateDownload().catch(console.error)
    } else if (manual) {
      await message(`当前已是最新版本 v${info?.currentVersion || ''}，无需更新。`, { title: '检查更新', kind: 'info' })
    }
  } catch (error) {
    console.error('更新检查失败:', error)
    if (manual) {
      const errorMsg = error instanceof Error ? error.message : String(error)
      await message(`检查更新失败：${errorMsg}`, { title: '检查更新失败', kind: 'error' })
    }
  } finally {
    updateState.checking = false
  }
}
