(function () {
  'use strict'

  const isAndroid = !!window.AndroidBridge
  const isIOS = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tavern)
  const iosPending = new Map()
  let iosSeq = 1

  window.__nativeResolve = function (id, payload) {
    const entry = iosPending.get(Number(id))
    if (!entry) return
    iosPending.delete(Number(id))
    try {
      entry(JSON.parse(payload))
    } catch (e) {
      entry({ ok: false, error: String(e) })
    }
  }

  function callNative(method, payload) {
    const data = payload || {}
    if (isAndroid && window.AndroidBridge && typeof window.AndroidBridge.call === 'function') {
      try {
        const raw = window.AndroidBridge.call(method, JSON.stringify(data))
        return Promise.resolve(raw ? JSON.parse(raw) : { ok: true })
      } catch (e) {
        return Promise.resolve({ ok: false, error: String(e) })
      }
    }
    if (isIOS) {
      return new Promise(resolve => {
        const id = iosSeq++
        iosPending.set(id, resolve)
        window.webkit.messageHandlers.tavern.postMessage({ method, payload: data, id })
      })
    }
    // 浏览器预览模式
    return Promise.resolve({ ok: false, error: '请在手机 App 中使用' })
  }

  const $ = id => document.getElementById(id)
  const els = {
    badge: $('statusBadge'),
    progressWrap: $('progressWrap'),
    progressText: $('progressText'),
    progressPct: $('progressPct'),
    progressFill: $('progressFill'),
    statusMessage: $('statusMessage'),
    btnStart: $('btnStart'),
    btnStartText: $('btnStartText'),
    btnOpenBrowser: $('btnOpenBrowser'),
    btnOpenInApp: $('btnOpenInApp'),
    btnRefresh: $('btnRefresh'),
    localUrl: $('localUrl'),
    dataDir: $('dataDir'),
    runInfo: $('runInfo'),
    logBox: $('logBox'),
    btnPixelTavern: $('btnPixelTavern'),
    btnPixelBrowser: $('btnPixelBrowser'),
    btnPixelNewPage: $('btnPixelNewPage'),
    apiBase: $('apiBase'),
    apiKey: $('apiKey'),
    apiModel: $('apiModel'),
    btnSaveApi: $('btnSaveApi'),
    btnGetKey: $('btnGetKey'),
    apiMsg: $('apiMsg'),
    btnExit: $('btnExit'),
    toast: $('toast')
  }

  let toastTimer = null
  function toast(msg) {
    els.toast.textContent = msg
    els.toast.classList.add('show')
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600)
  }

  let lastState = null
  let pollTimer = null
  let busyPoll = false

  function setBadge(text, cls) {
    els.badge.textContent = text
    els.badge.className = 'badge ' + cls
  }

  function render(state) {
    if (!state) return
    const prev = lastState
    lastState = state

    const extracting = !!state.extracting
    const starting = !!state.starting
    const ready = !!state.ready
    const running = !!state.running
    const error = state.error || ''

    if (state.port) els.localUrl.textContent = `http://127.0.0.1:${state.port}/`
    if (state.dataDir) els.dataDir.textContent = state.dataDir
    if (state.logTail) els.logBox.textContent = state.logTail

    const pct = Math.max(0, Math.min(100, Number(state.progress) || 0))
    if (extracting) {
      els.progressWrap.classList.remove('hidden')
      els.progressText.textContent = state.progressText || '正在解压 SillyTavern 资源…'
      els.progressPct.textContent = pct + '%'
      els.progressFill.style.width = pct + '%'
    } else if (starting) {
      els.progressWrap.classList.remove('hidden')
      els.progressText.textContent = state.progressText || '正在启动 SillyTavern…'
      els.progressPct.textContent = pct > 0 ? pct + '%' : ''
      els.progressFill.style.width = (pct > 0 ? pct : 12) + '%'
    } else {
      els.progressWrap.classList.add('hidden')
    }

    els.statusMessage.classList.remove('error', 'ok')
    if (error) {
      setBadge('出错', 'badge-error')
      els.statusMessage.textContent = error
      els.statusMessage.classList.add('error')
      els.btnStart.disabled = false
      els.btnStartText.textContent = '重试启动本地 SillyTavern'
      els.btnOpenBrowser.disabled = true
      els.btnOpenInApp.disabled = true
    } else if (ready) {
      setBadge('运行中', 'badge-ready')
      els.statusMessage.textContent = `SillyTavern 已就绪：http://127.0.0.1:${state.port || 11451}/ ，可以打开浏览器开始聊天。`
      els.statusMessage.classList.add('ok')
      els.btnStart.disabled = true
      els.btnStartText.textContent = 'SillyTavern 运行中'
      els.btnOpenBrowser.disabled = false
      els.btnOpenInApp.disabled = false
      els.runInfo.textContent = `运行中 · 端口 ${state.port || 11451}`
      if (prev && !prev.ready) {
        toast('SillyTavern 已就绪，可以打开了！')
      }
    } else if (extracting || starting) {
      setBadge(extracting ? '解压中' : '启动中', 'badge-busy')
      els.statusMessage.textContent = extracting
        ? '首次启动正在解压内置 SillyTavern 资源，请保持应用在前台并耐心等待…'
        : (state.progressText || '正在启动 SillyTavern（首次会编译前端依赖，可能需要几十秒）…')
      els.btnStart.disabled = true
      els.btnStartText.textContent = extracting ? '正在解压资源…' : '正在启动 SillyTavern…'
      els.btnOpenBrowser.disabled = true
      els.btnOpenInApp.disabled = true
      els.runInfo.textContent = extracting ? '解压资源中' : '启动中'
    } else {
      setBadge('未启动', 'badge-idle')
      if (!prev || prev.ready || prev.error) {
        els.statusMessage.textContent = '点击下方按钮启动内置 SillyTavern。'
      } else if (!els.statusMessage.textContent) {
        els.statusMessage.textContent = '点击下方按钮启动内置 SillyTavern。'
      }
      els.btnStart.disabled = false
      els.btnStartText.textContent = running ? '继续启动本地 SillyTavern' : '启动本地 SillyTavern'
      els.btnOpenBrowser.disabled = !running
      els.btnOpenInApp.disabled = !running
      els.runInfo.textContent = running ? '运行中（等待就绪）' : '未启动'
    }

    if (!state.busy && !extracting && !starting) {
      // 保持轻量轮询：就绪后放慢，未启动/出错时停止高频轮询
      if (ready || !running) stopPolling()
      else scheduleSlowPoll()
    }
  }

  async function pollStatus() {
    if (busyPoll) return
    busyPoll = true
    try {
      const st = await callNative('getStatus', {})
      if (st && st.ok !== false) render(st.state || st)
    } catch (e) {
      // ignore transient errors
    } finally {
      busyPoll = false
    }
  }

  function startPolling(interval) {
    stopPolling()
    pollTimer = setInterval(pollStatus, interval || 700)
  }
  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }
  let slowTimer = null
  function scheduleSlowPoll() {
    if (slowTimer) return
    slowTimer = setTimeout(() => {
      slowTimer = null
      pollStatus()
      if (lastState && lastState.running && !lastState.ready) scheduleSlowPoll()
    }, 2500)
  }

  async function refresh() {
    const st = await callNative('getStatus', {})
    if (st && st.ok !== false) {
      const state = st.state || st
      render(state)
      if (state.busy || state.extracting || state.starting) startPolling(700)
    } else {
      toast(st && st.error ? st.error : '无法连接原生桥接')
    }
  }

  els.btnStart.addEventListener('click', async () => {
    els.btnStart.disabled = true
    els.statusMessage.classList.remove('error', 'ok')
    els.statusMessage.textContent = '正在启动本地 SillyTavern…'
    const res = await callNative('startTavern', {})
    if (res && res.ok === false) {
      toast(res.error || '启动失败')
      els.btnStart.disabled = false
      return
    }
    if (res && res.state) render(res.state)
    startPolling(700)
    setTimeout(refresh, 900)
  })

  els.btnOpenBrowser.addEventListener('click', async () => {
    const res = await callNative('openTavernBrowser', {})
    if (res && res.ok === false) toast(res.error || '打开浏览器失败')
  })
  els.btnOpenInApp.addEventListener('click', async () => {
    const res = await callNative('openTavernInApp', {})
    if (res && res.ok === false) toast(res.error || '打开失败')
  })
  els.btnRefresh.addEventListener('click', () => {
    refresh().then(() => toast('状态已刷新'))
  })

  els.btnPixelTavern.addEventListener('click', async () => {
    const res = await callNative('openPixelTavern', { mode: 'inapp' })
    if (res && res.ok === false) toast(res.error || '打开失败')
  })
  els.btnPixelBrowser.addEventListener('click', async () => {
    const res = await callNative('openPixelTavern', { mode: 'external' })
    if (res && res.ok === false) toast(res.error || '打开浏览器失败')
  })
  els.btnPixelNewPage.addEventListener('click', async () => {
    const res = await callNative('openPixelTavern', { mode: 'inapp' })
    if (res && res.ok === false) toast(res.error || '打开失败')
  })

  els.btnSaveApi.addEventListener('click', async () => {
    const baseUrl = (els.apiBase.value || '').trim()
    const apiKey = (els.apiKey.value || '').trim()
    const model = (els.apiModel.value || '').trim()
    if (!baseUrl || !apiKey) {
      toast('请填写 API 地址和 API Key')
      return
    }
    els.apiMsg.classList.remove('error', 'ok')
    els.apiMsg.textContent = '正在写入本地 SillyTavern 配置…'
    const res = await callNative('configureApi', { baseUrl, apiKey, model })
    if (res && res.ok) {
      els.apiMsg.classList.add('ok')
      els.apiMsg.textContent = res.message || '已写入本地 SillyTavern，重启或刷新 SillyTavern 后生效。'
      toast('API 配置已写入')
    } else {
      els.apiMsg.classList.add('error')
      els.apiMsg.textContent = (res && res.error) || '写入失败'
      toast((res && res.error) || '写入失败')
    }
  })
  els.btnGetKey.addEventListener('click', async () => {
    const res = await callNative('openPixelTavern', { mode: 'inapp' })
    if (res && res.ok === false) toast(res.error || '打开失败')
  })

  els.btnExit.addEventListener('click', async () => {
    const res = await callNative('exitApp', {})
    if (res && res.ok === false) toast(res.error || '退出失败')
  })

  // 初始加载
  refresh()
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh()
  })
})()
