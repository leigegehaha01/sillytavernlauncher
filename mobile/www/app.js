(function () {
  'use strict'

  const isAndroid = !!window.AndroidBridge
  const isIOS = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tavern)
  const springOffer = window.tavernSpring2027
  const iosPending = new Map()
  let iosSeq = 1
  const androidPending = new Map()
  let androidSeq = 1

  window.__nativeResolve = function (id, payload) {
    const entry = iosPending.get(Number(id))
    if (!entry) return
    iosPending.delete(Number(id))
    try { entry(JSON.parse(payload)) } catch (e) { entry({ ok: false, error: String(e) }) }
  }
  window.__nativeAsyncResolve = function (id, payload) {
    const entry = androidPending.get(id)
    if (!entry) return
    androidPending.delete(id)
    try { entry(typeof payload === 'string' ? JSON.parse(payload) : payload) } catch (e) { entry({ ok: false, error: String(e) }) }
  }

  function callNative(method, payload) {
    const data = payload || {}
    if (isAndroid && window.AndroidBridge) {
      if (typeof window.AndroidBridge.callAsync === 'function') {
        return new Promise(resolve => {
          const id = 'a' + (androidSeq++)
          androidPending.set(id, resolve)
          try {
            window.AndroidBridge.callAsync(method, JSON.stringify(data), id)
          } catch (e) {
            androidPending.delete(id)
            resolve({ ok: false, error: String(e) })
          }
        })
      }
      try {
        const raw = window.AndroidBridge.call(method, JSON.stringify(data))
        return Promise.resolve(raw ? JSON.parse(raw) : { ok: true })
      } catch (e) { return Promise.resolve({ ok: false, error: String(e) }) }
    }
    if (isIOS) {
      return new Promise(resolve => {
        const id = iosSeq++
        iosPending.set(id, resolve)
        window.webkit.messageHandlers.tavern.postMessage({ method, payload: data, id })
      })
    }
    return Promise.resolve({ ok: false, error: '请在手机 App 中使用' })
  }

  const $ = id => document.getElementById(id)
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel))
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const fmt = n => new Intl.NumberFormat('zh-CN').format(Number(n) || 0)
  const maskKey = k => !k ? '未设置' : (k.length <= 10 ? '****' : k.slice(0, 4) + '****' + k.slice(-4))
  const TAVERN_BASE = 'https://deepseektavern.com/v1'
  const RECOMMENDED_MODELS = [
    'deepseek-tavern-v2-pro-ooc',
    'deepseek-tavern-v2-pro',
    'deepseek-tavern-v2-pro-low',
    'deepseek-tavern-v2-pro-xhigh',
    'deepseek-tavern-v2-pro-xhigh-ooc',
    'glm-tavern-pro-v2-beta'
  ]

  let toastTimer = null
  function toast(msg) {
    const t = $('toast')
    if (!t) return
    t.textContent = msg
    t.classList.add('show')
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => t.classList.remove('show'), 2800)
  }
  function setMsg(node, text, cls) {
    if (!node) return
    node.classList.remove('error', 'ok')
    if (cls) node.classList.add(cls)
    node.innerHTML = text
  }
  function showModal(id) { const m = $(id); if (m) m.classList.add('open') }
  function hideModal(id) { const m = $(id); if (m) m.classList.remove('open') }

  const state = {
    tab: 'launch',
    platform: '',
    isAndroidUi: isAndroid,
    status: null,
    account: null,
    loggedIn: false,
    providers: { providers: [], activeId: '' },
    importedMap: {},
    existingNames: [],
    coverCache: new Map(),
    fullCardCache: {},
    market: {
      origin: 'original', page: 1, totalPages: 1, total: 0, sort: 'popular',
      category: '', series: '', tag: '', nsfw: false, cards: [],
      metaLoadedFor: '', loading: false, detail: null, lastImport: null
    },
    tavernModels: [],
    versions: { activeVersion: '1.19.1', list: [], importing: false, pendingDelete: '', deleteTimer: null, online: [], onlineLoading: false, downloadingId: '', onlineProgress: null, pendingReplace: null },
    update: { checking: false, downloading: false, info: null },
    balancePrompt: null,
    resources: { subtab: 'my', data: null, plugins: [], loading: false, pluginLoading: false, pendingRemove: '', removeTimer: null, pendingUnimport: null },
    themes: { packs: [], activeVariant: '', activeName: '', defaultVariant: 'xingye', loading: false, applying: '', selected: {} }
  }

  // ───────────────────────── Tabs ─────────────────────────
  function switchTab(tab) {
    if (!tab) return
    state.tab = tab
    $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tab))
    $$('#bottomNav .nav-item').forEach(b => b.classList.toggle('active', b.getAttribute('data-tab') === tab))
    window.scrollTo(0, 0)
    if (tab === 'market' && state.isAndroidUi) {
      if (!state.market.metaLoadedFor) initMarket()
      else updateMarketLoginBar()
    }
    if (tab === 'api' && state.isAndroidUi) {
      if (!state.providers.providers.length) refreshProviders()
      refreshSession()
    }
    if (tab === 'versions' && state.isAndroidUi) { loadVersions(); loadOnlineVersions(true) }
    if (tab === 'resources' && state.isAndroidUi) loadResources()
    if (tab === 'themes') loadUiThemes()
    if (tab === 'launch') refreshStatus()
  }

  // ───────────────────────── Local SillyTavern ─────────────────────────
  const launchEls = {
    badge: $('statusBadge'), progressWrap: $('progressWrap'), progressText: $('progressText'),
    progressPct: $('progressPct'), progressFill: $('progressFill'), statusMessage: $('statusMessage'),
    btnStart: $('btnStart'), btnStartText: $('btnStartText'), btnOpenInApp: $('btnOpenInApp'),
    btnOpenBrowser: $('btnOpenBrowser'), btnRefresh: $('btnRefresh'), localUrl: $('localUrl'),
    dataDir: $('dataDir'), runInfo: $('runInfo'), logBox: $('logBox'),
    stopRow: $('stopRow'), btnStop: $('btnStop'), btnStopText: $('btnStopText'),
    topbar: $('topbar'), brandLogoWrap: $('brandLogoWrap'), stRunningPill: $('stRunningPill')
  }
  let lastState = null
  let stopping = false
  let pollTimer = null
  let statusEpoch = 0
  let startPending = false

  function setBadge(text, cls) {
    if (!launchEls.badge) return
    launchEls.badge.textContent = text
    launchEls.badge.className = 'badge ' + cls
  }

  function renderLaunch(stateObj) {
    if (!stateObj) return
    const prev = lastState
    lastState = stateObj
    const extracting = !!stateObj.extracting
    const starting = !!stateObj.starting
    const ready = !!stateObj.ready
    const running = !!stateObj.running
    const error = stateObj.error || ''
    const active = ready || running || starting || extracting

    if (launchEls.topbar) launchEls.topbar.classList.toggle('running', ready)
    if (launchEls.brandLogoWrap) launchEls.brandLogoWrap.classList.toggle('running', ready)
    if (launchEls.stRunningPill) launchEls.stRunningPill.classList.toggle('hidden', !ready)
    if (launchEls.stopRow) {
      launchEls.stopRow.classList.toggle('hidden', !(active || stopping))
      if (launchEls.btnStop) launchEls.btnStop.disabled = stopping
      if (launchEls.btnStopText) launchEls.btnStopText.textContent = stopping ? '正在关闭 SillyTavern…' : '关闭 SillyTavern'
    }

    if (stateObj.port) launchEls.localUrl.textContent = `http://127.0.0.1:${stateObj.port}/`
    if (stateObj.dataDir) launchEls.dataDir.textContent = stateObj.dataDir
    if (stateObj.logTail) launchEls.logBox.textContent = stateObj.logTail

    const pct = Math.max(0, Math.min(100, Number(stateObj.progress) || 0))
    if (extracting) {
      launchEls.progressWrap.classList.remove('hidden')
      launchEls.progressText.textContent = stateObj.progressText || '正在解压 SillyTavern 资源…'
      launchEls.progressPct.textContent = pct + '%'
      launchEls.progressFill.style.width = pct + '%'
    } else if (starting) {
      launchEls.progressWrap.classList.remove('hidden')
      launchEls.progressText.textContent = stateObj.progressText || '正在启动 SillyTavern…'
      launchEls.progressPct.textContent = pct > 0 ? pct + '%' : ''
      launchEls.progressFill.style.width = (pct > 0 ? pct : 12) + '%'
    } else {
      launchEls.progressWrap.classList.add('hidden')
    }

    launchEls.statusMessage.classList.remove('error', 'ok')
    if (error) {
      setBadge('出错', 'badge-error')
      launchEls.statusMessage.textContent = error
      launchEls.statusMessage.classList.add('error')
      launchEls.btnStart.disabled = false
      launchEls.btnStartText.textContent = '重试启动本地 SillyTavern'
      launchEls.runInfo.textContent = '服务异常'
      launchEls.btnOpenInApp.disabled = true
      launchEls.btnOpenBrowser.disabled = true
    } else if (ready) {
      setBadge('运行中', 'badge-ready')
      launchEls.statusMessage.textContent = `SillyTavern 已就绪：http://127.0.0.1:${stateObj.port || 11451}/ 。推荐点击「应用内打开 SillyTavern」开始聊天。`
      launchEls.statusMessage.classList.add('ok')
      launchEls.btnStart.disabled = true
      launchEls.btnStartText.textContent = 'SillyTavern 运行中'
      launchEls.btnOpenInApp.disabled = false
      launchEls.btnOpenBrowser.disabled = false
      launchEls.runInfo.textContent = `运行中 · 端口 ${stateObj.port || 11451}`
      if (prev && !prev.ready) toast('SillyTavern 已就绪，请点击「应用内打开」')
    } else if (extracting || starting) {
      setBadge(extracting ? '解压中' : '启动中', 'badge-busy')
      launchEls.statusMessage.textContent = extracting
        ? '首次启动正在解压内置 SillyTavern 资源，请保持应用在前台并耐心等待…'
        : (stateObj.progressText || '正在启动 SillyTavern（首次会编译前端依赖，可能需要几十秒）…')
      launchEls.btnStart.disabled = true
      launchEls.btnStartText.textContent = extracting ? '正在解压资源…' : '正在启动 SillyTavern…'
      launchEls.btnOpenInApp.disabled = true
      launchEls.btnOpenBrowser.disabled = true
      launchEls.runInfo.textContent = extracting ? '解压资源中' : '启动中'
    } else {
      setBadge('未启动', 'badge-idle')
      launchEls.statusMessage.textContent = '点击下方按钮启动内置 SillyTavern。'
      launchEls.btnStart.disabled = false
      launchEls.btnStartText.textContent = running ? '继续启动本地 SillyTavern' : '启动本地 SillyTavern'
      launchEls.btnOpenInApp.disabled = !running
      launchEls.btnOpenBrowser.disabled = !running
      launchEls.runInfo.textContent = running ? '运行中（等待就绪）' : '未启动'
    }

    if (stopping) {
      launchEls.btnStart.disabled = true
      launchEls.btnOpenInApp.disabled = true
      launchEls.btnOpenBrowser.disabled = true
    }
    const apiOpen = $('btnOpenInAppFromApi')
    if (apiOpen) apiOpen.disabled = !ready || stopping
    stopPolling()
    if (stopping || document.hidden) return
    // Re-check the service while this page is visible. A recovered HTTP
    // probe or an Android service exit must both be reflected without a tap.
    if (extracting || starting || stateObj.busy) schedulePoll(700)
    else if (running && !ready) schedulePoll(2500)
    else if (ready && isAndroid) schedulePoll(8000)
  }

  async function stopLocalTavern() {
    if (stopping || startPending) return
    stopping = true
    statusEpoch++
    if (lastState) renderLaunch(lastState)
    $('statusMessage').classList.remove('error', 'ok')
    $('statusMessage').textContent = '正在关闭 SillyTavern…'
    const res = await callNative('stopTavern', {})
    stopping = false
    if (res && res.ok === false) {
      toast(res.error || '关闭 SillyTavern 失败')
      refreshStatus()
      return
    }
    toast('已关闭 SillyTavern')
    if (res && res.state) renderLaunch(res.state)
    else refreshStatus()
  }

  function stopPolling() {
    clearTimeout(pollTimer)
    pollTimer = null
  }
  function schedulePoll(delay) {
    stopPolling()
    if (!document.hidden) pollTimer = setTimeout(refreshStatus, delay)
  }
  async function refreshStatus() {
    if (stopping || startPending) return
    stopPolling()
    const epoch = ++statusEpoch
    const st = await callNative('getStatus', {})
    if (epoch !== statusEpoch) return
    if (st && st.ok !== false) {
      const s = st.state || st
      applyPlatform(s.platform || '')
      renderLaunch(s)
    } else {
      toast(st && st.error ? st.error : '无法连接原生桥接')
      if (lastState && (lastState.running || lastState.busy)) schedulePoll(2500)
    }
  }

  function applyPlatform(platform) {
    if (!platform || state.platform === platform) return
    state.platform = platform
    if (platform === 'ios') {
      state.isAndroidUi = false
      $('iosMarketNotice').classList.remove('hidden')
      $('marketApp').classList.add('hidden')
      $('accountCard').classList.add('hidden')
      $('tavernModelCard').classList.add('hidden')
      $('providersCard').classList.add('hidden')
      $('iosApiNotice').classList.remove('hidden')
      $('iosApiFallback').classList.remove('hidden')
      $('iosVersionNotice').classList.remove('hidden')
      $('versionApp').classList.add('hidden')
      $('iosResourcesNotice').classList.remove('hidden')
      $('resourcesApp').classList.add('hidden')
    } else {
      state.isAndroidUi = isAndroid || platform === 'android'
    }
  }

  // ───────────────────────── Account & API ─────────────────────────
  function syncTavernFromAccount() {
    const prow = state.providers.providers.find(p => p.id === 'deepseek_tavern')
    const ready = state.loggedIn && state.account?.has_api_key
    if (ready && prow) {
      $('tavernLocked').classList.add('hidden')
      $('tavernUnlocked').classList.remove('hidden')
      $('tavernBadge').textContent = '已登录'
      $('tavernBadge').className = 'badge badge-ready'
    } else {
      $('tavernLocked').classList.remove('hidden')
      $('tavernUnlocked').classList.add('hidden')
      $('tavernLocked').textContent = state.loggedIn
        ? '未获取当前账号的聊天密钥，请退出后重新登录。也可以在下方使用自备 API。'
        : '请先在上方登录像素酒馆，再选择模型并应用到 SillyTavern。'
      $('tavernBadge').textContent = state.loggedIn ? '等待密钥' : '未登录'
      $('tavernBadge').className = 'badge badge-idle'
    }
    $('launchApiHint').textContent = ready ? '已登录像素酒馆，可直接选择模型并应用到 SillyTavern' : '登录像素酒馆自动配置，或添加多个 API 供应商'
    updateMarketLoginBar()
  }

  function renderAccount() {
    const acc = state.account || {}
    const logged = !!state.loggedIn
    $('accountBadge').textContent = logged ? '已登录' : '未登录'
    $('accountBadge').className = 'badge ' + (logged ? 'badge-ready' : 'badge-idle')
    $('loginForm').classList.toggle('hidden', logged)
    $('accountInfo').classList.toggle('hidden', !logged)
    if (logged) {
      $('acctName').textContent = acc.display_name || acc.username || '已登录'
      const parts = []
      if (acc.username) parts.push('@' + acc.username)
      if (acc.balance_usd !== undefined) parts.push('余额 $' + Number(acc.balance_usd).toFixed(2))
      $('acctSub').textContent = parts.join(' · ') || '像素酒馆账号'
      $('acctKey').textContent = acc.api_key_masked || '未获取'
    }
    syncTavernFromAccount()
  }

  let sessionRequest = 0
  async function refreshSession(showMsg) {
    if (!state.isAndroidUi) return
    const request = ++sessionRequest
    const res = await callNative('ptSessionStatus', {})
    if (request === sessionRequest && res && res.ok) {
      state.account = res.account || {}
      state.loggedIn = !!state.account.logged_in
      renderAccount()
      if (state.loggedIn && state.account.has_api_key && !state.tavernModels.length) loadTavernModels(false)
      if (showMsg && !state.loggedIn) toast('请先登录像素酒馆账号')
    }
  }

  async function doLogin() {
    const username = ($('ptUsername').value || '').trim()
    const password = $('ptPassword').value || ''
    if (!username || !password) { toast('请输入像素酒馆账号和密码'); return }
    const btn = $('btnPtLogin')
    btn.disabled = true
    setMsg($('ptLoginMsg'), '<span class="spinner"></span>正在登录像素酒馆并获取 API 密钥…')
    const res = await callNative('ptLogin', { username, password })
    btn.disabled = false
    if (!res || res.ok === false) {
      setMsg($('ptLoginMsg'), esc((res && res.error) || '登录失败'), 'error')
      toast((res && res.error) || '登录失败')
      return
    }
    sessionRequest++
    $('ptPassword').value = ''
    state.tavernModels = []
    state.account = res.account || {}
    state.loggedIn = !!state.account.logged_in
    renderAccount()
    await refreshProviders()
    if (!state.loggedIn || !state.account.has_api_key) {
      const error = res.message || '未取得本次登录的聊天密钥，请重新登录。'
      setMsg($(state.loggedIn ? 'ptAcctMsg' : 'ptLoginMsg'), esc(error), 'error')
      toast(error)
      return
    }
    setMsg($('ptAcctMsg'), '已登录，正在获取当前账号可用的聊天模型…')
    toast('登录成功')
    if (await loadTavernModels(true)) await applyTavernModel(true)
    else setMsg($('ptAcctMsg'), '已登录，尚未应用模型。请查看下方的模型列表提示。')
  }

  async function doLogout() {
    await callNative('ptLogout', {})
    sessionRequest++
    modelRequest++
    state.account = null
    state.loggedIn = false
    state.tavernModels = []
    fillModelSelect([])
    setMsg($('ptAcctMsg'), '')
    setMsg($('ptLoginMsg'), '')
    $('btnOpenInAppFromApi').classList.add('hidden')
    renderAccount()
    toast('已退出像素酒馆账号')
  }

  function fillModelSelect(models) {
    const sel = $('tavernModelSelect')
    if (!sel) return
    const prow = state.providers.providers.find(p => p.id === 'deepseek_tavern')
    const currentModel = (prow && prow.model) || 'deepseek-tavern-v2-pro-ooc'
    const ordered = []
    const push = m => { if (m && !ordered.includes(m)) ordered.push(m) }
    RECOMMENDED_MODELS.filter(m => models.includes(m)).forEach(push)
    ;(models || []).forEach(push)
    sel.innerHTML = ordered.map(m => {
      const label = m === 'deepseek-tavern-v2-pro-ooc' ? m + '（推荐 · OOC 破限）'
        : m === 'glm-tavern-pro-v2-beta' ? m + '（GLM Tavern Beta）' : m
      return `<option value="${esc(m)}">${esc(label)}</option>`
    }).join('')
    if (ordered.includes(currentModel)) sel.value = currentModel
    else if (ordered.length) sel.value = ordered[0]
  }

  let modelRequest = 0
  async function loadTavernModels(force) {
    if (!state.isAndroidUi || !state.loggedIn || !state.account?.has_api_key) return false
    const request = ++modelRequest
    if (force || !state.tavernModels.length) {
      $('btnApplyTavern').disabled = true
      $('tavernApplyMsg').innerHTML = '<span class="spinner"></span>正在获取酒馆专属大模型列表…'
      const res = await callNative('ptFetchProviderModels', { id: 'deepseek_tavern' })
      if (request !== modelRequest || !state.loggedIn) return false
      state.tavernModels = res?.ok && Array.isArray(res.models) ? res.models.filter(Boolean) : []
      fillModelSelect(state.tavernModels)
      if (!state.tavernModels.length) {
        setMsg($('tavernApplyMsg'), esc(res?.error || '未获取到模型') + '。请刷新模型列表后重试，现有酒馆配置已保留。', 'error')
        return false
      }
      $('btnApplyTavern').disabled = false
    }
    const previous = state.providers.providers.find(p => p.id === 'deepseek_tavern')?.model
    if (previous && !state.tavernModels.includes(previous)) {
      setMsg($('tavernApplyMsg'), '原模型 ' + esc(previous) + ' 不在可用列表中，请选择模型后手动应用。', 'error')
      return false
    }
    setMsg($('tavernApplyMsg'), '已获取 ' + state.tavernModels.length + ' 个模型。选择模型后点击「应用此模型到 SillyTavern」。')
    return true
  }

  async function applyTavernModel(silent) {
    if (!state.loggedIn || !state.account?.has_api_key) { toast('请重新登录像素酒馆获取聊天密钥'); return }
    const model = $('tavernModelSelect').value
    if (!model || !state.tavernModels.includes(model)) { toast('请先刷新模型列表并选择模型'); return }
    const prow = state.providers.providers.find(p => p.id === 'deepseek_tavern')
    if (!prow) { toast('未找到酒馆专属大模型供应商，请重新登录'); return }
    const btn = $('btnApplyTavern')
    btn.disabled = true
    if (!silent) setMsg($('tavernApplyMsg'), '<span class="spinner"></span>正在写入 SillyTavern 配置…')
    const updated = Object.assign({}, prow, { model, format: 'openai', baseUrl: prow.baseUrl || TAVERN_BASE, name: prow.name || '酒馆专属大模型' })
    const saveRes = await callNative('ptSaveProvider', { provider: updated })
    if (!saveRes || saveRes.ok === false) {
      btn.disabled = false
      setMsg($('tavernApplyMsg'), esc((saveRes && saveRes.error) || '保存供应商失败'), 'error')
      if (!silent) toast((saveRes && saveRes.error) || '保存失败')
      return
    }
    const res = await callNative('ptApplyProvider', { id: 'deepseek_tavern' })
    btn.disabled = false
    if (res && res.ok) {
      const msg = res.message || ('已应用模型 ' + model + ' 到 SillyTavern。已打开的酒馆页面请先刷新，再发送消息。')
      setMsg($('tavernApplyMsg'), esc(msg), 'ok')
      const openBtn = $('btnOpenInAppFromApi')
      openBtn.classList.remove('hidden')
      openBtn.disabled = !(lastState && lastState.ready)
      $('ptAcctMsg').textContent = '当前模型：' + model + ' 已写入 SillyTavern'
      $('ptAcctMsg').className = 'status-message ok'
      await refreshProviders()
      if (!silent) toast('已应用到 SillyTavern')
    } else {
      const err = (res && res.error) || '应用失败'
      setMsg($('ptAcctMsg'), '应用模型失败，请查看下方提示。', 'error')
      setMsg($('tavernApplyMsg'), esc(err) + (err.indexOf('尚未初始化') >= 0 ? '。请先到「启动」页启动一次本地 SillyTavern，然后回来点击应用。' : ''), 'error')
      if (!silent) toast(err)
    }
  }

  function formatLabel(f) {
    return ({ openai: 'OpenAI Chat', responses: 'OpenAI Responses', anthropic: 'Anthropic', google: 'Google Gemini' })[f] || f || 'OpenAI'
  }

  async function refreshProviders() {
    if (!state.isAndroidUi) return
    const res = await callNative('ptListProviders', {})
    if (res && Array.isArray(res.providers)) {
      state.providers = { providers: res.providers, activeId: res.activeId || '' }
      renderProviders()
      syncTavernFromAccount()
      if (state.loggedIn) fillModelSelect(state.tavernModels)
    }
  }

  function renderProviders() {
    const list = $('providerList')
    if (!list) return
    const arr = state.providers.providers || []
    if (!arr.length) {
      list.innerHTML = '<div class="status-message">还没有配置供应商，点击下方按钮添加。</div>'
      return
    }
    list.innerHTML = arr.map(p => {
      const active = p.id === state.providers.activeId
      return `<div class="provider-item ${active ? 'active' : ''}" data-pid="${esc(p.id)}">
        <div class="provider-top">
          <b>${esc(p.name || p.id)}</b>
          <span class="fmt-badge">${esc(formatLabel(p.format))}</span>
          ${active ? '<span class="active-badge">当前使用</span>' : ''}
        </div>
        <div class="provider-meta"><b>URL：</b>${esc(p.baseUrl || '-')}</div>
        <div class="provider-meta"><b>模型：</b>${esc(p.model || '-')}</div>
        <div class="provider-meta"><b>Key：</b>${esc(maskKey(p.apiKey || ''))}</div>
        <div class="provider-actions">
          ${active ? '' : `<button class="btn btn-ghost btn-xs" data-pact="active" data-pid="${esc(p.id)}">设为当前</button>`}
          <button class="btn btn-gold btn-xs" data-pact="apply" data-pid="${esc(p.id)}">应用到 SillyTavern</button>
          <button class="btn btn-ghost btn-xs" data-pact="edit" data-pid="${esc(p.id)}">编辑</button>
          ${p.id === 'deepseek_tavern' ? '' : `<button class="btn btn-danger-ghost btn-xs" data-pact="delete" data-pid="${esc(p.id)}">删除</button>`}
        </div>
      </div>`
    }).join('')
  }

  async function onProviderAction(act, id) {
    const p = state.providers.providers.find(x => x.id === id)
    if (!p) return
    if (act === 'active') {
      const res = await callNative('ptSetActiveProvider', { id })
      if (res && res.ok) { await refreshProviders(); setMsg($('providerMsg'), '已将「' + esc(p.name) + '」设为当前供应商。可点击「应用到 SillyTavern」写入配置。', 'ok'); toast('已设为当前供应商') }
      else toast((res && res.error) || '切换失败')
    } else if (act === 'apply') {
      setMsg($('providerMsg'), '<span class="spinner"></span>正在应用「' + esc(p.name) + '」到 SillyTavern…')
      const res = await callNative('ptApplyProvider', { id })
      if (res && res.ok) {
        setMsg($('providerMsg'), esc(res.message || '已应用。请刷新已打开的酒馆页面，再发送消息。'), 'ok')
        toast('已应用到 SillyTavern')
        const openBtn = $('btnOpenInAppFromApi')
        if (openBtn) { openBtn.classList.remove('hidden'); openBtn.disabled = !(lastState && lastState.ready) }
        await refreshProviders()
      } else {
        let msg = (res && res.error) || '应用失败'
        if (msg.indexOf('尚未初始化') >= 0) msg += '。请先到「启动」页启动一次本地 SillyTavern。'
        setMsg($('providerMsg'), esc(msg), 'error')
        toast('应用失败')
      }
    } else if (act === 'edit') {
      openProviderModal(p)
    } else if (act === 'delete') {
      const res = await callNative('ptDeleteProvider', { id })
      if (res && res.ok) { await refreshProviders(); toast('已删除供应商') }
      else toast((res && res.error) || '删除失败')
    }
  }

  let editingProviderId = ''
  function openProviderModal(p) {
    editingProviderId = p ? p.id : ''
    $('providerModalTitle').textContent = p ? '编辑 API 供应商' : '添加 API 供应商'
    $('providerId').value = p ? p.id : ''
    $('providerName').value = p ? (p.name || '') : ''
    $('providerFormat').value = p ? (p.format || 'openai') : 'openai'
    $('providerBaseUrl').value = p ? (p.baseUrl || '') : 'https://'
    $('providerApiKey').value = ''
    $('providerApiKey').placeholder = p ? '已保存（留空保持不变）' : 'sk-...'
    $('providerModel').value = p ? (p.model || '') : ''
    $('providerModelOptions').innerHTML = ''
    setMsg($('providerFormMsg'), p ? '留空 API Key 将保留已保存的密钥。点击「测试连接 / 获取模型」可验证并获取模型列表。' : '支持 OpenAI Chat Completions / Responses / Anthropic / Google Gemini。填写完成后可先测试连接。', '')
    showModal('providerModal')
  }

  function readProviderForm() {
    return {
      id: $('providerId').value || '',
      name: ($('providerName').value || '').trim(),
      format: $('providerFormat').value || 'openai',
      baseUrl: ($('providerBaseUrl').value || '').trim(),
      apiKey: ($('providerApiKey').value || '').trim(),
      model: ($('providerModel').value || '').trim()
    }
  }

  async function providerFetchModels() {
    const f = readProviderForm()
    if (!f.baseUrl || f.baseUrl === 'https://') { toast('请填写 API 地址'); return }
    let payload
    if (f.id && !f.apiKey) payload = { id: f.id }
    else payload = { provider: { name: f.name || 'test', format: f.format, baseUrl: f.baseUrl, apiKey: f.apiKey, model: f.model } }
    setMsg($('providerFormMsg'), '<span class="spinner"></span>正在连接并获取模型列表…')
    const res = await callNative('ptFetchProviderModels', payload)
    if (res && res.ok) {
      const models = res.models || []
      $('providerModelOptions').innerHTML = models.map(m => `<option value="${esc(m)}"></option>`).join('')
      if (!f.model && models.length) $('providerModel').value = models[0]
      setMsg($('providerFormMsg'), `已获取 ${models.length} 个模型。应用后请在酒馆中发送消息，验证模型能否回复。`, 'ok')
      toast('已获取模型列表')
    } else {
      setMsg($('providerFormMsg'), esc((res && res.error) || '连接失败'), 'error')
      toast((res && res.error) || '连接失败')
    }
  }

  async function providerSave() {
    const f = readProviderForm()
    if (!f.name) { toast('请填写供应商名称'); return }
    if (!f.baseUrl || f.baseUrl === 'https://') { toast('请填写 API 地址'); return }
    if (!f.model) { toast('请填写模型名称'); return }
    const provider = Object.assign({}, f, { keepKey: !!editingProviderId })
    if (!provider.id) delete provider.id
    const res = await callNative('ptSaveProvider', { provider })
    if (res && res.ok) {
      hideModal('providerModal')
      await refreshProviders()
      toast('供应商已保存')
      setMsg($('providerMsg'), '供应商「' + esc(f.name) + '」已保存。可点击「应用到 SillyTavern」，应用后建议使用「应用内打开」查看效果。', 'ok')
    } else {
      setMsg($('providerFormMsg'), esc((res && res.error) || '保存失败'), 'error')
      toast((res && res.error) || '保存失败')
    }
  }

  async function iosSaveApi() {
    const baseUrl = ($('iosApiBase').value || '').trim()
    const apiKey = ($('iosApiKey').value || '').trim()
    const model = ($('iosApiModel').value || '').trim()
    if (!baseUrl || !apiKey) { toast('请填写 API 地址和 API Key'); return }
    setMsg($('iosApiMsg'), '正在写入本地 SillyTavern 配置…')
    const res = await callNative('configureApi', { baseUrl, apiKey, model })
    if (res && res.ok) { setMsg($('iosApiMsg'), esc(res.message || '已写入'), 'ok'); toast('API 配置已写入') }
    else { setMsg($('iosApiMsg'), esc((res && res.error) || '写入失败'), 'error'); toast((res && res.error) || '写入失败') }
  }

  // ───────────────────────── Balance guard ─────────────────────────
  function parseBalanceError(err) {
    const s = String(err || '')
    const m = s.match(/BALANCE_LOW\|([\d.]+)\|([\d.]+)/)
    if (!m) return null
    return { balance: Number(m[1]) || 0, required: Number(m[2]) || 3 }
  }

  function marketErrorText(err) {
    const b = parseBalanceError(err)
    if (b) {
      return `像素酒馆账户余额需大于 ${b.required} 元才能下载或导入角色卡（当前余额 ${b.balance.toFixed(2)} 元）。角色卡本身不收费，充值金额仅用于 Token 消耗，请前往像素酒馆充值后再试。`
    }
    return err || '操作失败'
  }

  function showBalancePrompt(err, retry) {
    const b = parseBalanceError(err)
    if (!b) return false
    state.balancePrompt = { balance: b.balance, required: b.required, retry: typeof retry === 'function' ? retry : null }
    $('balanceModalText').innerHTML = `当前像素酒馆账户余额为 <b>${b.balance.toFixed(2)} 元</b>，下载和导入角色卡需要账户余额<b>大于 ${b.required} 元</b>。`
    showModal('balanceModal')
    return true
  }

  async function openBalanceRecharge() {
    const res = await callNative('openPixelTavern', { mode: 'inapp' })
    if (res && res.ok === false) toast(res.error || '打开像素酒馆失败')
  }

  async function recheckBalance() {
    const p = state.balancePrompt
    if (!p) return
    await refreshSession(false)
    const bal = Number((state.account && state.account.balance_usd) || 0)
    if (bal > p.required) {
      state.balancePrompt = null
      hideModal('balanceModal')
      toast(`余额已满足（当前 ${bal.toFixed(2)} 元），继续操作`)
      if (p.retry) p.retry()
      else toast('请重新点击下载或导入按钮')
    } else {
      p.balance = bal
      $('balanceModalText').innerHTML = `当前像素酒馆账户余额为 <b>${bal.toFixed(2)} 元</b>，下载和导入角色卡需要账户余额<b>大于 ${p.required} 元</b>。`
      toast(`余额仍不足：当前 ${bal.toFixed(2)} 元，需大于 ${p.required} 元才能下载或导入角色卡`)
    }
  }

  // ───────────────────────── Market ─────────────────────────
  function updateMarketLoginBar() {
    const bar = $('marketLoginBar')
    if (!bar) return
    if (state.loggedIn) {
      bar.classList.add('online')
      $('marketLoginText').textContent = '已登录：' + ((state.account && (state.account.display_name || state.account.username)) || '像素酒馆账号') + '，可浏览并一键导入角色卡'
      $('btnMarketGoLogin').classList.add('hidden')
    } else {
      bar.classList.remove('online')
      $('marketLoginText').textContent = '未登录像素酒馆账号：可先浏览，导入角色卡前请先登录。'
      $('btnMarketGoLogin').classList.remove('hidden')
    }
  }

  function normName(s) {
    return String(s || '').toLowerCase().replace(/[\s·・.,，。:：;；!！?？'"“”‘’()（）\[\]【】_\-—~]/g, '')
  }
  function isCardImported(card) {
    if (!card) return false
    if (state.importedMap && state.importedMap[card.slug]) return true
    const n = normName(card.name)
    if (!n) return false
    return (state.existingNames || []).some(x => { const nx = normName(x); return nx === n || nx === n + 'characterbook' })
  }

  async function loadImported() {
    if (!state.isAndroidUi) return
    const res = await callNative('ptMarketImportedMap', {})
    if (res && res.ok) state.importedMap = res.map || {}
    const res2 = await callNative('ptMarketExistingCharacters', {})
    if (res2 && res2.ok) state.existingNames = res2.characters || []
  }

  async function loadMeta() {
    if (!state.isAndroidUi) return
    const origin = state.market.origin
    const nsfw = state.market.nsfw
    state.market.metaLoadedFor = origin + '|' + (nsfw ? '1' : '0')
    const fill = (sel, items, placeholder) => {
      const node = $(sel)
      if (!node) return
      const cur = node.value
      node.innerHTML = `<option value="">${esc(placeholder)}</option>` + (items || []).map(it => `<option value="${esc(it.name)}">${esc(it.name)}${it.count != null ? ' (' + it.count + ')' : ''}</option>`).join('')
      if (Array.from(node.options).some(o => o.value === cur)) node.value = cur
      else node.value = ''
    }
    try {
      const [cat, ser, tag] = await Promise.all([
        callNative('ptMarketMeta', { kind: 'categories', origin, nsfw }),
        callNative('ptMarketMeta', { kind: 'series', origin, nsfw }),
        callNative('ptMarketMeta', { kind: 'tags', origin, nsfw })
      ])
      fill('marketCategory', cat && cat.categories ? cat.categories : [], '全部分类')
      fill('marketSeries', ser && ser.series ? ser.series : [], '全部系列')
      fill('marketTag', tag && tag.tags ? (tag.tags || []).slice(0, 60) : [], '全部标签')
    } catch (e) {}
  }

  async function initMarket() {
    if (!state.isAndroidUi) return
    updateMarketLoginBar()
    await loadImported()
    await loadMeta()
    await loadMarket(1)
  }

  async function loadMarket(page) {
    if (!state.isAndroidUi) return
    const m = state.market
    m.loading = true
    const status = $('marketStatus')
    status.className = 'status-message'
    status.innerHTML = '<span class="spinner"></span>正在加载角色卡集市…'
    const res = await callNative('ptMarketList', {
      page: page || 1, origin: m.origin, sort: m.sort, category: m.category || '',
      tag: m.tag || '', series: m.series || '', nsfw: m.nsfw
    })
    m.loading = false
    if (!res || res.error || res.success === false) {
      status.className = 'status-message error'
      status.textContent = (res && (res.error || res.message)) || '加载角色卡集市失败，请检查网络后重试'
      $('marketGrid').innerHTML = ''
      return
    }
    m.cards = Array.isArray(res.cards) ? res.cards : []
    m.page = res.page || page || 1
    m.total = res.total || 0
    m.totalPages = res.total_pages || 1
    renderMarket()
  }

  function renderMarket() {
    const m = state.market
    const importedOnly = !!m.importedOnly
    const q = ($('marketSearch').value || '').trim().toLowerCase()
    const source = importedOnly ? (m.importedCards || []) : m.cards
    const cards = source.filter(c => {
      if (!q) return true
      return (c.name || '').toLowerCase().includes(q) || (c.author || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        (Array.isArray(c.tags) && c.tags.some(t => String(t).toLowerCase().includes(q)))
    })
    const grid = $('marketGrid')
    const status = $('marketStatus')
    if (!cards.length) {
      grid.innerHTML = ''
      status.className = 'status-message'
      if (importedOnly) {
        status.textContent = (m.importedCards || []).length ? '已导入角色卡中没有匹配搜索条件的卡片。' : '还没有已导入的角色卡。取消勾选「已导入」回到集市浏览并导入角色卡。'
      } else {
        status.textContent = q ? '当前页没有匹配「' + q + '」的角色卡，可尝试清空搜索或翻页。' : '没有找到角色卡'
      }
    } else {
      status.className = 'status-message ok'
      if (importedOnly) {
        status.textContent = `已导入角色卡 ${cards.length} 张` + (q ? `（搜索匹配 ${cards.length} 张）` : '') + ' · 点击卡片查看，或直接取消导入'
      } else {
        status.textContent = `共 ${fmt(m.total)} 张${m.origin === 'public' ? '公开' : '原创'}角色卡 · 第 ${m.page} / ${m.totalPages} 页` + (q ? ` · 当前页筛选 ${cards.length} 张` : '')
      }
      grid.innerHTML = cards.map(c => {
        const imported = importedOnly || isCardImported(c)
        const blur = c.nsfw && !m.nsfw
        const tags = (c.tags || []).slice(0, 3).map(t => `<span>${esc(t)}</span>`).join('')
        const cover = state.coverCache.get(c.preview_url) || ''
        return `<article class="m-card-item" data-slug="${esc(c.slug)}">
          <div class="m-cover ${blur ? 'blur' : ''}">
            <div class="cover-emoji">🃏</div>
            <img data-cover="${esc(c.preview_url || '')}" data-slug="${esc(c.slug)}" class="${cover ? 'loaded' : ''}" ${cover ? `src="${cover}"` : ''} alt="${esc(c.name)}" />
            ${imported ? '<span class="m-flag imported">已导入</span>' : ''}
            ${c.nsfw ? '<span class="m-nsfw">NSFW</span>' : ''}
          </div>
          <div class="m-info">
            <h4>${esc(c.name || c.slug)}</h4>
            <p class="m-author">${esc(c.author || '匿名')} · ↓ ${fmt(c.download_count || 0)}</p>
            <div class="m-tags">${tags}</div>
            <p class="m-desc">${esc(c.description || '')}</p>
            ${importedOnly ? `<button class="m-quick-cancel" data-quick-cancel="${esc(c.slug)}">取消导入</button>` : ''}
          </div>
        </article>`
      }).join('')
      loadCovers()
    }
    if (importedOnly) {
      $('marketPageInfo').textContent = '已导入筛选'
      $('marketPrev').disabled = true
      $('marketNext').disabled = true
    } else {
      $('marketPageInfo').textContent = `第 ${m.page} / ${m.totalPages} 页`
      $('marketPrev').disabled = m.page <= 1
      $('marketNext').disabled = m.page >= m.totalPages
    }
    bindCoverClicks(grid)
  }

  // image cover queue with limited concurrency
  let coverJobs = []
  let coverRunning = 0
  let coverBound = false
  function bindCoverClicks(grid) {
    if (coverBound) return
    coverBound = true
    grid.addEventListener('click', e => {
      const cancelBtn = e.target.closest('[data-quick-cancel]')
      if (cancelBtn) {
        e.stopPropagation()
        const slug = cancelBtn.getAttribute('data-quick-cancel')
        const card = (state.market.importedCards || []).find(c => c.slug === slug)
        if (card) promptUnimport(card.slug, card.name || card.slug, 'market')
        return
      }
      const item = e.target.closest('.m-card-item')
      if (!item) return
      const slug = item.getAttribute('data-slug')
      const card = (state.market.importedOnly ? (state.market.importedCards || []) : state.market.cards).find(c => c.slug === slug) || (state.market.cards.find(c => c.slug === slug))
      if (card) openCardDetail(card)
    })
  }
  function loadCovers() {
    $$('#marketGrid img[data-cover]').forEach(img => {
      const url = img.getAttribute('data-cover')
      if (!url) return
      const cached = state.coverCache.get(url)
      if (cached) { img.src = cached; img.classList.add('loaded'); img.removeAttribute('data-cover'); return }
      if (img.getAttribute('data-queued')) return
      img.setAttribute('data-queued', '1')
      coverJobs.push({ img, url })
    })
    pumpCovers()
  }
  function pumpCovers() {
    while (coverRunning < 3 && coverJobs.length) {
      const job = coverJobs.shift()
      coverRunning++
      const run = async () => {
        const res = await callNative('ptFetchImage', { url: job.url })
        if (res && res.ok && res.dataUrl) {
          state.coverCache.set(job.url, res.dataUrl)
          job.img.src = res.dataUrl
          job.img.classList.add('loaded')
        }
        job.img.removeAttribute('data-cover')
      }
      run().catch(() => {}).finally(() => { coverRunning--; pumpCovers() })
    }
  }

  function getCoverInto(imgEl, url) {
    if (!imgEl || !url) return
    const cached = state.coverCache.get(url)
    if (cached) { imgEl.src = cached; imgEl.classList.add('loaded'); return }
    callNative('ptFetchImage', { url }).then(res => {
      if (res && res.ok && res.dataUrl) { state.coverCache.set(url, res.dataUrl); imgEl.src = res.dataUrl; imgEl.classList.add('loaded') }
    }).catch(() => {})
  }

  async function openCardDetail(card) {
    state.market.detail = { card, data: null, loading: true, error: '', importing: false, unimporting: false, downloading: false, imported: isCardImported(card) }
    state.market.lastImport = null
    showModal('detailModal')
    renderDetail()
    const res = await callNative('ptMarketDetail', { slug: card.slug, nsfw: state.market.nsfw || !!card.nsfw })
    const d = state.market.detail
    if (!d || !d.card || d.card.slug !== card.slug) return
    if (res && res.card) { d.data = res.card; d.loading = false }
    else { d.loading = false; d.error = (res && (res.error || res.message)) || '读取详情失败' }
    renderDetail()
  }

  function renderDetail() {
    const d = state.market.detail
    const wrap = $('detailContent')
    if (!d) { wrap.innerHTML = ''; return }
    const c = d.card
    const info = d.data || c
    const counts = (d.data && d.data.resource_counts) || c.resource_counts || null
    const imported = d.imported || isCardImported(c)
    const nsfw = d.nsfw || c.nsfw || state.market.nsfw
    const coverCached = state.coverCache.get(c.preview_url) || ''
    let chips = ''
    if (counts) {
      const parts = []
      if (counts.worldbook) parts.push(`📖 世界书 ${counts.worldbook}`)
      if (counts.regex) parts.push(`🧩 正则 ${counts.regex}`)
      if (counts.preset) parts.push(`🎛️ 预设 ${counts.preset}`)
      if (parts.length) chips = `<div class="resource-chips">${parts.map(p => `<span>${esc(p)}</span>`).join('')}</div>`
    }
    let resultHtml = ''
    if (d.error) resultHtml = `<div class="status-message error">${esc(d.error)}</div>`
    if (state.market.lastImport && state.market.lastImport.slug === c.slug) {
      const li = state.market.lastImport
      const warnings = (li.warnings || []).join('；')
      resultHtml = `<div class="status-message ok">${esc(li.message || '导入成功')}${warnings ? '<br>提示：' + esc(warnings) : ''}</div>
        ${lastState && lastState.ready ? '<button class="btn btn-primary btn-main" id="detailOpenStBtn">📱 应用内打开 SillyTavern 查看角色卡</button>' : ''}`
    }
    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <span class="badge ${imported ? 'badge-ready' : 'badge-idle'}">${imported ? '已导入' : '未导入'}</span>
        <button class="sheet-close" data-close="detailModal">✕</button>
      </div>
      <div class="detail-hero">
        <div class="detail-cover"><img id="detailCoverImg" alt="${esc(c.name)}" class="${coverCached ? 'loaded' : ''}" ${coverCached ? `src="${coverCached}"` : ''} /></div>
        <div>
          <div class="detail-title">${esc(c.name || c.slug)}</div>
          <div class="detail-sub">
            作者：${esc(c.author || '匿名')}<br/>
            来源：${c.origin === 'public' ? '公开角色卡' : '原创角色卡'}${c.series ? ' · 系列：' + esc(c.series) : ''}<br/>
            下载：${fmt(c.download_count || 0)}${c.avg_rating ? ' · 评分：' + Number(c.avg_rating).toFixed(1) : ''}${c.nsfw ? ' · NSFW' : ''}
          </div>
          <div class="m-tags" style="margin-top:6px;">${(c.tags || []).map(t => `<span>${esc(t)}</span>`).join('')}</div>
        </div>
      </div>
      ${chips}
      <div class="detail-desc">${esc(c.description || info.description || '暂无简介')}</div>
      ${d.loading ? '<div class="status-message"><span class="spinner"></span>正在读取角色卡详情…</div>' : ''}
      ${imported ? '' : `<div class="import-opts">
        <label><input type="checkbox" id="impCard" checked /> 角色卡 PNG</label>
        <label><input type="checkbox" id="impWorld" checked /> 世界书</label>
        <label><input type="checkbox" id="impRegex" checked /> 正则</label>
        <label><input type="checkbox" id="impPreset" checked /> 预设</label>
      </div>`}
      <div class="detail-actions">
        ${imported
          ? `<div class="btn-row two">
               <button class="btn btn-danger-ghost" id="detailUnimportBtn" ${d.unimporting ? 'disabled' : ''}>${d.unimporting ? '处理中…' : '取消导入'}</button>
               <button class="btn btn-ghost" id="detailFullBtn">查看全部介绍</button>
             </div>`
          : `<button class="btn btn-primary btn-main" id="detailImportBtn" ${d.importing || d.loading ? 'disabled' : ''}>${d.importing ? '正在导入…' : '⬇ 一键导入到 SillyTavern'}</button>
             <div class="btn-row two">
               <button class="btn btn-ghost" id="detailFullBtn" ${d.loading ? 'disabled' : ''}>查看全部介绍</button>
               <button class="btn btn-ghost" id="detailDownloadBtn" ${d.downloading ? 'disabled' : ''}>${d.downloading ? '下载中…' : '下载 PNG + JSON'}</button>
             </div>`}
        ${imported ? `<button class="btn btn-ghost btn-sm" id="detailDownloadBtn" ${d.downloading ? 'disabled' : ''}>${d.downloading ? '下载中…' : '下载 PNG + JSON'}</button>` : ''}
      </div>
      <div class="detail-result" id="detailResult">${resultHtml}</div>
      ${imported ? '' : `<div class="open-hint" style="margin-top:10px;">导入后需要在 SillyTavern 中刷新前端（在应用内打开后下拉刷新页面）才能看到新的角色卡。</div>`}
    `
    const coverImg = $('detailCoverImg')
    if (coverImg && !coverCached && c.preview_url) getCoverInto(coverImg, c.preview_url)
    const imp = $('detailImportBtn')
    if (imp) imp.onclick = () => doMarketImport()
    const uni = $('detailUnimportBtn')
    if (uni) uni.onclick = () => promptUnimport(d.card.slug, d.card.name || d.card.slug, 'detail')
    const full = $('detailFullBtn')
    if (full) full.onclick = () => openFullIntro()
    const dl = $('detailDownloadBtn')
    if (dl) dl.onclick = () => doMarketDownload()
    const ost = $('detailOpenStBtn')
    if (ost) ost.onclick = () => openTavernInApp()
  }

  async function doMarketImport() {
    const d = state.market.detail
    if (!d) return
    if (!state.loggedIn) {
      setMsg($('detailResult'), '导入角色卡前需要先登录像素酒馆账号。<br/><button class="btn btn-gold btn-sm" id="detailLoginBtn" style="margin-top:6px;">去登录</button>', 'error')
      const lb = $('detailLoginBtn')
      if (lb) lb.onclick = () => { hideModal('detailModal'); switchTab('api') }
      return
    }
    const opts = {
      card: $('impCard') ? $('impCard').checked : true,
      worldbook: $('impWorld') ? $('impWorld').checked : true,
      regex: $('impRegex') ? $('impRegex').checked : true,
      preset: $('impPreset') ? $('impPreset').checked : true
    }
    d.importing = true
    renderDetail()
    setMsg($('detailResult'), '<span class="spinner"></span>正在下载角色卡并导入 SillyTavern（角色卡 / 世界书 / 正则 / 预设）…')
    const res = await callNative('ptMarketImport', { slug: d.card.slug, nsfw: state.market.nsfw || !!d.card.nsfw, options: opts })
    d.importing = false
    if (res && res.ok) {
      state.market.lastImport = Object.assign({ slug: d.card.slug }, res)
      d.error = ''
      d.imported = true
      await loadImported()
      d.imported = true
      renderDetail()
      // refresh list badge
      if (state.market.importedOnly) await loadImportedMarketCards()
      else renderMarket()
      if (state.resources.data) loadResources(true)
      toast('已导入角色卡：' + (res.cardName || d.card.name))
    } else {
      const err = (res && res.error) || '导入失败'
      if (parseBalanceError(err)) {
        d.error = ''
        renderDetail()
        showBalancePrompt(err, () => doMarketImport())
        return
      }
      d.error = err
      renderDetail()
      if (err.indexOf('登录') >= 0) {
        setMsg($('detailResult'), esc(err) + '<br/><button class="btn btn-gold btn-sm" id="detailLoginBtn" style="margin-top:6px;">去登录</button>', 'error')
        const lb = $('detailLoginBtn')
        if (lb) lb.onclick = () => { hideModal('detailModal'); switchTab('api') }
      } else if (err.indexOf('已导入') >= 0) {
        setMsg($('detailResult'), esc(err), 'error')
        await loadImported()
        d.imported = true
        renderDetail()
      } else {
        setMsg($('detailResult'), esc(err), 'error')
      }
      toast(err)
    }
  }

  async function doMarketUnimport() {
    const d = state.market.detail
    if (!d) return
    d.unimporting = true
    renderDetail()
    const res = await callNative('ptMarketUnimport', { slug: d.card.slug, cardName: d.card.name || '' })
    d.unimporting = false
    if (res && res.ok) {
      const removed = (res.removed || []).join('；')
      state.market.lastImport = null
      await loadImported()
      d.imported = isCardImported(d.card)
      d.error = ''
      renderDetail()
      if (removed) setMsg($('detailResult'), '已取消导入并清理：' + esc(removed), 'ok')
      renderMarket()
      toast('已取消导入')
    } else {
      d.error = (res && res.error) || '取消导入失败'
      renderDetail()
      toast(d.error)
    }
  }

  async function doMarketDownload() {
    const d = state.market.detail
    if (!d) return
    d.downloading = true
    renderDetail()
    const res = await callNative('ptMarketDownloadCard', { slug: d.card.slug, nsfw: state.market.nsfw || !!d.card.nsfw })
    d.downloading = false
    renderDetail()
    if (res && res.ok) {
      setMsg($('detailResult'), `下载完成：<br/>PNG：<code>${esc(res.pngPath || '')}</code><br/>JSON：<code>${esc(res.jsonPath || '')}</code>`, 'ok')
      toast('已下载 PNG + JSON')
    } else {
      const err = (res && res.error) || '下载失败'
      if (parseBalanceError(err)) {
        setMsg($('detailResult'), esc(marketErrorText(err)), 'error')
        showBalancePrompt(err, () => doMarketDownload())
      } else {
        setMsg($('detailResult'), esc(err), 'error')
        toast(err)
      }
    }
  }

  async function openFullIntro() {
    const d = state.market.detail
    if (!d) return
    const slug = d.card.slug
    $('introTitle').textContent = '全部介绍 · ' + (d.card.name || '')
    showModal('introModal')
    $('introContent').innerHTML = '<div class="status-message"><span class="spinner"></span>正在读取完整角色卡…</div>'
    let card = state.fullCardCache[slug]
    if (!card) {
      const res = await callNative('ptMarketFullCard', { slug, nsfw: state.market.nsfw || !!d.card.nsfw })
      if (!res || res.error) {
        const err = (res && res.error) || '读取完整角色卡失败'
        $('introContent').innerHTML = `<div class="status-message error">${esc(marketErrorText(err))}</div>`
        if (parseBalanceError(err)) showBalancePrompt(err, () => { hideModal('introModal'); openFullIntro(); })
        return
      }
      card = res
      state.fullCardCache[slug] = card
    }
    renderFullIntro(card)
  }

  function renderFullIntro(card) {
    const data = card.data || card
    const sections = []
    const addText = (title, val) => {
      if (val === undefined || val === null || val === '') return
      const text = typeof val === 'string' ? val : JSON.stringify(val, null, 2)
      if (!String(text).trim()) return
      sections.push(`<div class="intro-section"><h4>${esc(title)}</h4><p>${esc(text)}</p></div>`)
    }
    addText('角色名称', data.name || card.name)
    addText('角色描述', data.description)
    addText('性格', data.personality)
    addText('场景', data.scenario)
    addText('开场白', data.first_mes)
    if (Array.isArray(data.alternate_greetings) && data.alternate_greetings.length) {
      sections.push(`<div class="intro-section"><h4>备选开场白（${data.alternate_greetings.length}）</h4>${data.alternate_greetings.map((g, i) => `<div class="intro-card-box"><b>备选 ${i + 1}</b><br/>${esc(g)}</div>`).join('')}</div>`)
    }
    addText('对话示例', data.mes_example)
    addText('系统提示词', data.system_prompt)
    addText('历史后指令', data.post_history_instructions)
    addText('作者备注', data.creator_notes)
    if (Array.isArray(data.tags) && data.tags.length) addText('标签', data.tags.join('、'))

    const book = data.character_book
    if (book && Array.isArray(book.entries) && book.entries.length) {
      sections.push(`<div class="intro-section"><h4>世界书（${book.entries.length} 条）</h4>${book.entries.map((e, i) => {
        const keys = Array.isArray(e.keys) ? e.keys.join('、') : (e.key || '')
        const name = e.name || e.comment || ('条目 ' + (i + 1))
        return `<div class="intro-card-box"><b>${esc(name)}</b>${keys ? `<br/><span style="color:#8f8f7e">关键词：${esc(keys)}</span>` : ''}<br/>${esc(e.content || '')}</div>`
      }).join('')}</div>`)
    }

    const ext = data.extensions || {}
    if (Array.isArray(ext.regex_scripts) && ext.regex_scripts.length) {
      sections.push(`<div class="intro-section"><h4>正则脚本（${ext.regex_scripts.length} 条）</h4>${ext.regex_scripts.map((r, i) => {
        const name = r.scriptName || ('正则 ' + (i + 1))
        const kw = Array.isArray(r.keywords) ? r.keywords.join('、') : ''
        return `<div class="intro-card-box"><b>${esc(name)}</b>${kw ? `<br/><span style="color:#8f8f7e">关键词：${esc(kw)}</span>` : ''}${r.findRegex ? `<br/><span style="color:#8f8f7e">查找：</span><code>${esc(r.findRegex)}</code>` : ''}${r.replaceString ? `<br/><span style="color:#8f8f7e">替换：</span><code>${esc(r.replaceString)}</code>` : ''}</div>`
      }).join('')}</div>`)
    }
    if (Array.isArray(ext.pixel_tavern_presets) && ext.pixel_tavern_presets.length) {
      sections.push(`<div class="intro-section"><h4>预设（${ext.pixel_tavern_presets.length} 个）</h4>${ext.pixel_tavern_presets.map((p, i) => {
        const prompts = Array.isArray(p.prompts) ? p.prompts.length : 0
        return `<div class="intro-card-box"><b>${esc(p.name || ('预设 ' + (i + 1)))}</b><br/><span style="color:#8f8f7e">温度 ${esc(p.temperature)} · top_p ${esc(p.top_p)} · 提示词 ${prompts} 条</span>${p.system_prompt ? `<br/>${esc(String(p.system_prompt).slice(0, 300))}` : ''}</div>`
      }).join('')}</div>`)
    }
    sections.push(`<div class="intro-section"><details class="raw-details"><summary>查看原始 JSON</summary><pre>${esc(JSON.stringify(card, null, 2))}</pre></details></div>`)
    $('introContent').innerHTML = sections.join('')
  }

  async function openTavernInApp() {
    const status = await callNative('getStatus', {})
    if (status && status.ok !== false && !(status.state || status).ready) {
      toast('SillyTavern 尚未就绪，请先到「启动」页启动并等待完成')
      return
    }
    const res = await callNative('openTavernInApp', {})
    if (res && res.ok === false) toast(res.error || '打开失败')
  }

  // ───────────────────────── Versions ─────────────────────────
  async function loadVersions(silent) {
    if (!state.isAndroidUi) return
    const msg = $('versionMsg')
    if (!silent) setMsg(msg, '<span class="spinner"></span>正在读取已安装版本…')
    const res = await callNative('getTavernVersions', {})
    if (res && res.ok) {
      state.versions.activeVersion = res.activeVersion || '1.19.1'
      state.versions.list = res.versions || []
      state.versions.pendingDelete = ''
      renderVersions()
      if (!silent) setMsg(msg, '内置 SillyTavern 1.19.1 始终可用。可导入包含 server.js / package.json / node_modules 的完整版本 ZIP；切换版本后重新启动本地 SillyTavern 生效。', '')
    } else {
      setMsg(msg, esc((res && res.error) || '读取版本列表失败'), 'error')
    }
  }

  function renderVersions() {
    const active = state.versions.activeVersion
    $('versionActiveInfo').textContent = '当前使用：' + (active === '1.19.1' ? '内置 SillyTavern 1.19.1' : 'SillyTavern ' + active)
    const list = $('versionList')
    const items = state.versions.list || []
    if (!items.length) { list.innerHTML = '<div class="status-message">暂无版本信息</div>'; return }
    list.innerHTML = items.map(v => {
      const isActive = v.active || v.id === active
      const meta = []
      meta.push(v.builtin ? '内置版本 · 随 App 提供' : '本地导入版本')
      meta.push(v.installed ? '已解压' : '未解压（首次启动自动解压）')
      if (v.builtin && !v.installed) meta.push('约 340MB')
      else if (!v.hasNodeModules) meta.push('缺少 node_modules')
      else meta.push('依赖就绪')
      const pending = state.versions.pendingDelete === v.id
      return `<div class="version-item ${isActive ? 'active' : ''}">
        <div class="version-top">
          <b>SillyTavern ${esc(v.version || v.id)}</b>
          ${v.builtin ? '<span class="fmt-badge">内置</span>' : '<span class="fmt-badge">本地导入</span>'}
          ${isActive ? '<span class="active-badge">当前使用</span>' : ''}
        </div>
        <div class="version-meta">${esc(meta.join(' · '))}${v.path ? '<br/><span style="color:#6d7265">' + esc(v.path) + '</span>' : ''}</div>
        <div class="version-actions">
          ${isActive ? '' : `<button class="btn btn-gold btn-xs" data-vact="use" data-vid="${esc(v.id)}">使用此版本</button>`}
          ${v.builtin ? '' : `<button class="btn btn-danger-ghost btn-xs" data-vact="delete" data-vid="${esc(v.id)}">${pending ? '确认删除？' : '删除'}</button>`}
        </div>
      </div>`
    }).join('')
  }

  async function onVersionAction(act, id) {
    const msg = $('versionMsg')
    if (act === 'use') {
      setMsg(msg, '<span class="spinner"></span>正在切换版本…')
      const res = await callNative('setTavernVersion', { version: id })
      if (res && res.ok) {
        state.versions.activeVersion = res.activeVersion || id
        await loadVersions()
        setMsg(msg, esc(res.message || ('已切换到版本 ' + id)), 'ok')
        toast('已切换到版本 ' + id)
      } else {
        let err = (res && res.error) || '切换版本失败'
        setMsg(msg, esc(err), 'error')
        toast(err)
        state.versions.pendingDelete = ''
        renderVersions()
      }
    } else if (act === 'delete') {
      if (state.versions.pendingDelete !== id) {
        state.versions.pendingDelete = id
        renderVersions()
        if (state.versions.deleteTimer) clearTimeout(state.versions.deleteTimer)
        state.versions.deleteTimer = setTimeout(() => {
          if (state.versions.pendingDelete === id) { state.versions.pendingDelete = ''; renderVersions() }
        }, 3000)
        return
      }
      state.versions.pendingDelete = ''
      const res = await callNative('deleteTavernVersion', { version: id })
      if (res && res.ok) {
        await loadVersions()
        setMsg(msg, esc(res.message || ('已删除版本 ' + id)), 'ok')
        toast('已删除版本 ' + id)
      } else {
        setMsg(msg, esc((res && res.error) || '删除版本失败'), 'error')
        toast((res && res.error) || '删除版本失败')
        renderVersions()
      }
    }
  }

  async function pickVersionZip() {
    if (state.versions.importing) return
    if (!state.isAndroidUi) { toast('当前平台不支持导入版本'); return }
    state.versions.importing = true
    const btn = $('btnVersionImport')
    btn.disabled = true
    setMsg($('versionMsg'), '<span class="spinner"></span>请选择包含完整 node_modules 的 SillyTavern ZIP 文件…')
    const res = await callNative('pickTavernVersionZip', {})
    if (!res || res.ok === false) {
      state.versions.importing = false
      btn.disabled = false
      setMsg($('versionMsg'), esc((res && res.error) || '无法打开文件选择器'), 'error')
      toast((res && res.error) || '无法选择文件')
    } else {
      setMsg($('versionMsg'), '<span class="spinner"></span>已打开文件选择器，请选择 SillyTavern 版本 ZIP 文件…')
    }
  }

  window.__versionImportResult = function (payload) {
    let res = payload
    if (typeof payload === 'string') { try { res = JSON.parse(payload) } catch (e) { res = { ok: false, error: String(e) } } }
    state.versions.importing = false
    const btn = $('btnVersionImport')
    if (btn) btn.disabled = false
    const msg = $('versionMsg')
    if (res && res.ok) {
      setMsg(msg, esc(res.message || ('已导入版本 ' + res.id)), 'ok')
      toast('已导入版本 ' + res.id)
      loadVersions(true)
    } else {
      const err = (res && res.error) || '导入版本失败'
      setMsg(msg, esc(err), err === '已取消选择文件' ? '' : 'error')
      if (err !== '已取消选择文件') toast(err)
    }
  }

  // ───────────────────────── Online SillyTavern versions ─────────────────────────
  function fmtMb(bytes) {
    const n = Number(bytes) || 0
    if (n <= 0) return ''
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1) + ' MB'
    return Math.max(1, Math.round(n / 1024)) + ' KB'
  }

  async function loadOnlineVersions(silent) {
    if (!state.isAndroidUi) return
    const listEl = $('onlineVersionList')
    const msg = $('onlineVersionMsg')
    if (!listEl) return
    if (state.versions.onlineLoading) return
    state.versions.onlineLoading = true
    if (!silent) setMsg(msg, '<span class="spinner"></span>正在获取在线 SillyTavern 版本列表…')
    else if (!state.versions.online.length) setMsg(msg, '<span class="spinner"></span>正在获取在线 SillyTavern 版本列表…')
    const res = await callNative('listOnlineTavernVersions', {})
    state.versions.onlineLoading = false
    if (res && res.ok) {
      state.versions.online = res.versions || []
      renderOnlineVersions()
      if (res.fromNetwork === false) setMsg(msg, esc(res.warning || '在线列表获取失败，已显示内置版本列表'), 'error')
      else setMsg(msg, '在线版本来自 GitHub（在线拉取的是已适配手机本机运行的完整版本包，含 node_modules）。拉取后会询问是否替换本地 SillyTavern；各版本可随时切换。', 'ok')
    } else {
      listEl.innerHTML = '<div class="res-empty">在线版本列表获取失败，请检查网络后点击右上角刷新重试。</div>'
      setMsg(msg, esc((res && res.error) || '获取在线版本列表失败'), 'error')
    }
  }

  function updateOnlineProgressDom() {
    const p = state.versions.onlineProgress || {}
    const total = Number(p.total) || 0
    const downloaded = Number(p.downloaded) || 0
    const pct = total > 0 ? Math.min(100, Math.round(downloaded * 100 / total)) : (p.phase === 'extracting' ? 100 : 0)
    let text = '正在准备下载…'
    if (p.phase === 'downloading') text = `正在下载 ${pct}%` + (total > 0 ? ` · ${fmtMb(downloaded)} / ${fmtMb(total)}` : downloaded > 0 ? ` · ${fmtMb(downloaded)}` : '')
    else if (p.phase === 'verifying') text = '下载完成，正在校验 SHA256…'
    else if (p.phase === 'extracting') text = '正在解压版本文件… ' + (downloaded > 0 ? fmtMb(downloaded) : '')
    else if (p.phase === 'done') text = '安装完成'
    $$('[data-oprog-bar]').forEach(e => { e.style.width = Math.max(p.phase === 'downloading' ? 3 : 0, pct) + '%' })
    $$('[data-oprog-text]').forEach(e => { e.textContent = text })
    const msg = $('onlineVersionMsg')
    if (msg && state.versions.downloadingId) setMsg(msg, '<span class="spinner"></span>' + esc(text))
  }

  function renderOnlineVersions() {
    const listEl = $('onlineVersionList')
    if (!listEl) return
    const items = state.versions.online || []
    if (!items.length) {
      listEl.innerHTML = '<div class="res-empty">暂无在线版本信息，请点击刷新。</div>'
      return
    }
    listEl.innerHTML = items.map(v => {
      const ver = v.version || v.id
      const active = !!v.active
      const installed = !!v.installed || !!v.builtin
      const downloading = state.versions.downloadingId === ver
      const badge = v.builtin ? '<span class="fmt-badge">内置</span>' : (installed ? '<span class="fmt-badge">已安装</span>' : '<span class="fmt-badge">在线</span>')
      const meta = []
      if (v.date) meta.push('发布日期：' + v.date)
      if (v.size) meta.push('约 ' + fmtMb(v.size))
      meta.push(installed ? '已安装' : '未安装')
      let actions = ''
      if (active) actions += '<span class="active-badge">当前使用</span>'
      else if (installed) actions += `<button class="btn btn-gold btn-xs" data-oact="use" data-vid="${esc(ver)}">使用此版本</button>`
      else actions += `<button class="btn btn-gold btn-xs" data-oact="download" data-vid="${esc(ver)}" ${state.versions.downloadingId ? 'disabled' : ''}>${downloading ? '正在拉取…' : '在线拉取'}</button>`
      return `<div class="version-item ${active ? 'active' : ''}">
        <div class="version-top">
          <b>SillyTavern ${esc(ver)}</b>
          ${badge}
          ${active ? '<span class="active-badge">当前使用</span>' : ''}
        </div>
        <div class="version-meta">${esc(meta.join(' · '))}</div>
        ${v.notes ? `<div class="version-notes">${esc(v.notes)}</div>` : ''}
        ${downloading ? '<div class="online-version-downloading" data-oprog-text>正在准备下载…</div><div class="mini-progress"><i data-oprog-bar></i></div>' : ''}
        <div class="version-actions">${actions}</div>
      </div>`
    }).join('')
    if (state.versions.downloadingId) {
      state.versions.onlineProgress = state.versions.onlineProgress || { phase: 'starting', downloaded: 0, total: 0 }
      updateOnlineProgressDom()
    }
  }

  async function downloadOnlineVersion(id) {
    if (!state.isAndroidUi) return
    if (state.versions.downloadingId) { toast('已有版本正在拉取，请稍候'); return }
    const item = (state.versions.online || []).find(v => (v.version || v.id) === id)
    if (!item) return
    if (item.installed || item.builtin) { await onVersionAction('use', id); return }
    state.versions.downloadingId = id
    state.versions.onlineProgress = { phase: 'starting', downloaded: 0, total: item.size || 0 }
    renderOnlineVersions()
    setMsg($('onlineVersionMsg'), `<span class="spinner"></span>正在下载 SillyTavern ${esc(id)}，请保持网络畅通…`)
    const poll = setInterval(async () => {
      const pr = await callNative('getVersionDownloadProgress', {})
      if (pr && pr.ok) { state.versions.onlineProgress = pr; updateOnlineProgressDom() }
    }, 500)
    const res = await callNative('downloadTavernVersion', {
      version: item.version || id,
      url: item.url || '',
      sha256: item.sha256 || '',
      size: item.size || 0
    })
    clearInterval(poll)
    state.versions.downloadingId = ''
    state.versions.onlineProgress = null
    if (res && res.ok) {
      setMsg($('onlineVersionMsg'), `已拉取 SillyTavern ${esc(res.version || id)}，已添加到已安装版本列表。`, 'ok')
      await loadVersions(true)
      await loadOnlineVersions(true)
      askReplaceVersion(res, item)
    } else {
      const err = (res && res.error) || '在线拉取版本失败'
      setMsg($('onlineVersionMsg'), esc(err), 'error')
      toast(err)
      renderOnlineVersions()
    }
  }

  function askReplaceVersion(res, item) {
    const id = res.id || res.version || (item && (item.version || item.id))
    state.versions.pendingReplace = { id, version: res.version || id, name: res.name || '' }
    $('replaceVersionTitle').textContent = 'SillyTavern ' + (res.version || id)
    $('replaceVersionText').innerHTML = `已成功在线拉取并解压 <b>SillyTavern ${esc(res.version || id)}</b>。<br/>是否用它<b>替换当前本地 SillyTavern</b>？`
    showModal('replaceVersionModal')
  }

  async function replaceLocalWithVersion(id) {
    const msg = $('onlineVersionMsg')
    setMsg(msg, '<span class="spinner"></span>正在检查并切换版本…')
    const st = await callNative('getStatus', {})
    const s = (st && st.ok !== false) ? (st.state || st) : {}
    if (s.ready || s.running || s.starting || s.extracting) {
      setMsg(msg, '<span class="spinner"></span>正在关闭 SillyTavern 并切换版本…')
      await callNative('stopTavern', {})
      for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 300))
        const st2 = await callNative('getStatus', {})
        const s2 = (st2 && st2.ok !== false) ? (st2.state || st2) : {}
        if (!(s2.ready || s2.running || s2.starting || s2.extracting)) break
      }
      refreshStatus()
    }
    const res = await callNative('setTavernVersion', { version: id })
    if (res && res.ok) {
      state.versions.activeVersion = res.activeVersion || id
      await loadVersions(true)
      await loadOnlineVersions(true)
      setMsg(msg, esc(res.message || ('已切换到 SillyTavern ' + id)), 'ok')
      setMsg($('versionMsg'), esc(res.message || ('已切换到 SillyTavern ' + id)), 'ok')
      toast('已替换本地 SillyTavern 为 ' + id + '，请重新启动本地 SillyTavern')
    } else {
      const err = (res && res.error) || '切换版本失败'
      setMsg(msg, esc(err), 'error')
      setMsg($('versionMsg'), esc(err), 'error')
      toast(err)
    }
  }

  // ───────────────────────── In-app update (Android) ─────────────────────────
  function updatePctText(pr) {
    const total = Number((pr && pr.total) || 0)
    const downloaded = Number((pr && pr.downloaded) || 0)
    const phase = (pr && pr.phase) || ''
    if (phase === 'downloading' && total > 0) return { pct: Math.min(100, Math.round(downloaded * 100 / total)), text: `正在下载更新 ${Math.min(100, Math.round(downloaded * 100 / total))}% · ${fmtMb(downloaded)} / ${fmtMb(total)}` }
    if (phase === 'downloading') return { pct: 5, text: '正在下载更新…' + (downloaded > 0 ? ' ' + fmtMb(downloaded) : '') }
    if (phase === 'verifying') return { pct: 98, text: '下载完成，正在校验 SHA256…' }
    if (phase === 'installing') return { pct: 100, text: '校验通过，正在打开系统安装界面…' }
    if (phase === 'done') return { pct: 100, text: '更新包已下载完成' }
    if (phase === 'starting') return { pct: 2, text: '正在准备下载更新…' }
    return { pct: 0, text: '正在准备下载更新…' }
  }

  function renderUpdateProgress(pr) {
    const { pct, text } = updatePctText(pr)
    $('updateProgressWrap').classList.remove('hidden')
    $('updateProgressText').textContent = text
    $('updateProgressPct').textContent = pct > 0 ? pct + '%' : ''
    $('updateProgressFill').style.width = pct + '%'
  }

  async function autoDownloadUpdate() {
    const info = state.update.info
    if (!info || state.update.downloading) return
    state.update.downloading = true
    $('btnUpdateAuto').disabled = true
    $('btnUpdateAuto').textContent = '正在自动下载更新…'
    setMsg($('updateMsg'), '<span class="spinner"></span>发现新版本，正在自动下载更新包…')
    renderUpdateProgress({ phase: 'starting', downloaded: 0, total: info.size || 0 })
    const poll = setInterval(async () => {
      const pr = await callNative('getAppUpdateProgress', {})
      if (pr && pr.ok) renderUpdateProgress(pr)
    }, 500)
    const res = await callNative('downloadAppUpdate', {
      latestVersion: info.latestVersion,
      downloadUrl: info.downloadUrl || '',
      githubUrl: info.githubUrl || '',
      sha256: info.sha256 || '',
      size: info.size || 0,
      fileName: info.fileName || ''
    })
    clearInterval(poll)
    state.update.downloading = false
    $('btnUpdateAuto').disabled = false
    if (res && res.ok) {
      renderUpdateProgress({ phase: 'done', downloaded: info.size || 0, total: info.size || 0 })
      setMsg($('updateMsg'), esc(res.message || '更新包已下载并校验，正在打开系统安装界面…'), 'ok')
      $('btnUpdateAuto').textContent = '再次打开系统安装界面'
      toast('更新包已下载，请在系统安装界面完成安装')
    } else {
      const err = (res && res.error) || '下载更新失败'
      setMsg($('updateMsg'), esc(err), 'error')
      $('btnUpdateAuto').textContent = '重新自动下载更新'
      toast(err)
    }
  }

  function showUpdateModal() {
    const info = state.update.info
    if (!info) return
    $('updateTitle').textContent = `发现新版本 v${info.latestVersion}`
    $('updateText').innerHTML = `当前版本 v${esc(info.currentVersion || '')} → 最新版本 <b>v${esc(info.latestVersion)}</b>${info.releasedAt ? '（' + esc(info.releasedAt) + '）' : ''}<br/><span class="update-notes">${esc(info.notes || '')}</span>`
    setMsg($('updateMsg'), '<span class="spinner"></span>发现新版本，准备自动下载更新…')
    $('updateProgressWrap').classList.add('hidden')
    $('btnUpdateAuto').disabled = false
    $('btnUpdateAuto').textContent = '立即自动更新'
    showModal('updateModal')
  }

  async function checkAppUpdate(manual) {
    if (!state.isAndroidUi) return
    if (state.update.checking) return
    state.update.checking = true
    if (manual) toast('正在检查应用更新…')
    const res = await callNative('checkAppUpdate', {})
    state.update.checking = false
    if (!res || res.ok === false) {
      const err = (res && res.error) || '检查更新失败'
      if (manual) toast(err)
      return
    }
    if (!res.hasUpdate) {
      if (manual) toast('当前已是最新版本 v' + (res.currentVersion || '3.2.14'))
      return
    }
    try {
      const dismissed = localStorage.getItem('tavern_update_dismissed')
      if (!manual && dismissed === res.latestVersion) return
    } catch (e) {}
    state.update.info = res
    showUpdateModal()
    autoDownloadUpdate()
  }

  // ───────────────────────── My Resources ─────────────────────────
  function syncResourceSegUi() {
    $$('#resourceSeg .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-rseg') === state.resources.subtab))
    $('resourcePaneMy').classList.toggle('hidden', state.resources.subtab !== 'my')
    $('resourcePanePlugins').classList.toggle('hidden', state.resources.subtab !== 'plugins')
  }

  function setResourceSubtab(sub) {
    state.resources.subtab = sub === 'plugins' ? 'plugins' : 'my'
    syncResourceSegUi()
    if (!state.isAndroidUi) return
    if (state.resources.subtab === 'plugins') loadPlugins()
    else loadResources()
  }

  async function loadResources(silent) {
    if (!state.isAndroidUi) return
    if (state.resources.subtab === 'plugins') { loadPlugins(); return }
    if (!silent) setMsg($('resourcesStatus'), '<span class="spinner"></span>正在读取本地 SillyTavern 资源…')
    const res = await callNative('ptMyResources', {})
    if (!res || res.ok === false) {
      setMsg($('resourcesStatus'), esc((res && res.error) || '读取资源失败'), 'error')
      return
    }
    state.resources.data = res
    renderMyResources()
    const cardN = (res.cards || []).length, wN = (res.worldbooks || []).length, rN = (res.regexes || []).length, pN = (res.presets || []).length
    setMsg($('resourcesStatus'), `本地 SillyTavern：角色卡 ${cardN} · 世界书 ${wN} · 正则 ${rN} · 预设 ${pN}` + (res.stDataReady ? '' : '（SillyTavern 尚未初始化，请先启动一次）'), res.stDataReady ? 'ok' : '')
  }

  function renderMyResources() {
    const d = state.resources.data || {}
    const cards = d.cards || []
    const worlds = d.worldbooks || []
    const regexes = d.regexes || []
    const presets = d.presets || []
    $('resCardsCount').textContent = cards.length
    $('resWorldCount').textContent = worlds.length
    $('resRegexCount').textContent = regexes.length
    $('resPresetCount').textContent = presets.length

    $('resCardsList').innerHTML = cards.length ? cards.map(r => {
      const tags = []
      if (r.worldExists || r.worldName) tags.push(`<span class="res-tag ${r.worldExists ? 'managed' : 'off'}">📖 ${r.worldExists ? '世界书：' + esc(r.worldName || '') : '世界书缺失'}</span>`)
      if (r.regexCount > 0) tags.push(`<span class="res-tag managed">🧩 正则 ${r.regexCount} 条</span>`)
      if (r.presetExists || r.presetName) tags.push(`<span class="res-tag ${r.presetExists ? 'managed' : 'off'}">🎛️ ${r.presetExists ? '预设：' + esc(r.presetName || '') : '预设缺失'}</span>`)
      if (!r.cardExists) tags.push('<span class="res-tag off">角色卡文件缺失</span>')
      const ts = Number(r.importedAt) || 0
      const timeText = ts > 0 ? new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false }) : '-'
      return `<div class="res-item">
        <div class="res-item-top">
          <div class="res-item-name">🃏 ${esc(r.cardName || r.slug)}</div>
          <button class="btn btn-danger-ghost btn-xs" data-res-unimport="${esc(r.slug)}" data-card-name="${esc(r.cardName || '')}">取消导入</button>
        </div>
        <div class="res-item-meta">导入时间：${esc(timeText)} · 文件：${esc(r.cardPath || '-')}</div>
        <div class="res-tags">${tags.join('')}</div>
      </div>`
    }).join('') : '<div class="res-empty">还没有通过集市导入的角色卡。去「角色卡集市」导入一张角色卡后，会连同世界书、正则和预设一起显示在这里。</div>'

    $('resWorldList').innerHTML = worlds.length ? worlds.map(w => `<div class="res-item">
      <div class="res-item-name">📖 ${esc(w.name || '')}</div>
      <div class="res-item-meta">${Math.max(1, Math.round((Number(w.size) || 0) / 1024))} KB · ${esc(w.path || '')}</div>
      <div class="res-tags">${w.managed ? '<span class="res-tag managed">随角色卡导入</span>' : '<span class="res-tag">SillyTavern 本地世界书</span>'}</div>
    </div>`).join('') : '<div class="res-empty">暂无世界书文件（worlds 目录为空）。</div>'

    $('resRegexList').innerHTML = regexes.length ? regexes.map(r => `<div class="res-item">
      <div class="res-item-name">🧩 ${esc(r.scriptName || r.id || '未命名正则')}</div>
      <div class="res-item-meta">ID：${esc(r.id || '-')}${r.disabled ? ' · 已禁用' : ''}</div>
      ${r.findRegex ? `<div class="res-preview">${esc(String(r.findRegex).slice(0, 140))}</div>` : ''}
    </div>`).join('') : '<div class="res-empty">暂无正则脚本。导入带正则的角色卡后会自动出现在这里。</div>'

    $('resPresetList').innerHTML = presets.length ? presets.map(p => `<div class="res-item">
      <div class="res-item-name">🎛️ ${esc(p.name || p.file || '')}</div>
      <div class="res-item-meta">${Math.max(1, Math.round((Number(p.size) || 0) / 1024))} KB · ${esc(p.file || '')}</div>
    </div>`).join('') : '<div class="res-empty">暂无预设文件（OpenAI Settings 目录为空）。</div>'
  }

  function promptUnimport(slug, cardName, source) {
    state.resources.pendingUnimport = { slug, cardName, source: source || 'detail' }
    $('unimportCardName').textContent = '「' + (cardName || slug) + '」'
    showModal('unimportModal')
  }

  async function confirmUnimport(removeAll) {
    const p = state.resources.pendingUnimport
    state.resources.pendingUnimport = null
    hideModal('unimportModal')
    if (!p) return
    toast(removeAll ? '正在取消导入角色卡及关联资源…' : '正在取消导入角色卡…')
    const res = await callNative('ptMarketUnimport', {
      slug: p.slug, cardName: p.cardName || '',
      removeWorldbook: !!removeAll, removeRegex: !!removeAll, removePreset: !!removeAll
    })
    if (!res || res.ok === false) {
      toast((res && res.error) || '取消导入失败')
      return
    }
    const removed = (res.removed || []).join('；')
    toast(removeAll ? '已取消导入角色卡 + 关联的世界书/正则/预设' : '已取消导入角色卡（保留世界书/正则/预设）')
    await loadImported()
    if (state.market.detail && state.market.detail.card && state.market.detail.card.slug === p.slug) {
      state.market.detail.imported = false
      state.market.detail.error = ''
      state.market.lastImport = null
      if (p.source === 'detail') renderDetail()
    }
    if (state.market.importedOnly) await loadImportedMarketCards()
    else if (state.market.cards.length) renderMarket()
    if (state.resources.data || state.tab === 'resources') await loadResources(true)
    if (removed) console.log('[unimport]', removed)
  }

  // ───────────────────────── Plugins ─────────────────────────
  async function loadPlugins() {
    if (!state.isAndroidUi) return
    setMsg($('pluginStatus'), '<span class="spinner"></span>正在加载插件列表…')
    const res = await callNative('ptListPlugins', {})
    if (res && res.ok) {
      state.resources.plugins = res.plugins || []
      renderPlugins()
      const inst = state.resources.plugins.filter(p => p.installed).length
      setMsg($('pluginStatus'), `共 ${state.resources.plugins.length} 个常用插件，已安装 ${inst} 个。安装后请刷新 SillyTavern 前端并在「扩展」中启用。`, 'ok')
    } else {
      setMsg($('pluginStatus'), esc((res && res.error) || '读取插件列表失败'), 'error')
    }
  }

  function renderPlugins() {
    const list = state.resources.plugins || []
    const installing = state.resources.installing || {}
    $('pluginList').innerHTML = list.length ? list.map(p => {
      const isInst = p.installed
      const pending = state.resources.pendingRemove === p.id
      const busy = !!installing[p.id]
      return `<div class="plugin-item ${isInst ? 'installed' : ''}">
        <div class="plugin-head">
          <div>
            <div class="plugin-name">🧩 ${esc(p.displayName || p.name)}</div>
            <div class="plugin-sub">${esc(p.category || '')} · ⭐ ${p.stars || 0} · ${esc(p.repo || '')}</div>
          </div>
          <span class="badge ${isInst ? 'badge-ready' : 'badge-idle'}">${isInst ? (p.scope === 'global' ? '已装·全局' : '已安装') : '未安装'}</span>
        </div>
        <div class="plugin-desc">${esc(p.description || '')}</div>
        <div class="plugin-actions">
          ${isInst
            ? `<button class="btn btn-danger-ghost btn-xs" data-plugin-act="remove" data-pid="${esc(p.id)}" data-scope="${esc(p.scope || '')}">${pending ? '确认移除？' : '移除插件'}</button>`
            : `<button class="btn btn-gold btn-xs" data-plugin-act="install" data-pid="${esc(p.id)}" ${busy ? 'disabled' : ''}>${busy ? '正在下载安装…' : '一键安装'}</button>`}
          <span class="plugin-folder">${esc(p.folder || '')}</span>
        </div>
      </div>`
    }).join('') : '<div class="res-empty">暂无插件信息</div>'
  }

  async function onPluginAction(act, id, scope) {
    if (act === 'install') {
      if (state.resources.installing && state.resources.installing[id]) return
      if (!state.resources.installing) state.resources.installing = {}
      state.resources.installing[id] = true
      renderPlugins()
      const global = $('pluginInstallGlobal').checked
      setMsg($('pluginStatus'), '<span class="spinner"></span>正在从 GitHub 下载并安装插件…下载完成后会部署到 SillyTavern。')
      const res = await callNative('ptInstallPlugin', { id, global })
      delete state.resources.installing[id]
      if (res && res.ok) {
        toast('插件安装成功，请刷新 SillyTavern 前端')
        await loadPlugins()
        setMsg($('pluginStatus'), esc(res.message || '插件安装成功。请刷新 SillyTavern 前端并在扩展中启用。'), 'ok')
      } else {
        renderPlugins()
        setMsg($('pluginStatus'), esc((res && res.error) || '插件安装失败'), 'error')
        toast((res && res.error) || '插件安装失败')
      }
      return
    }
    if (act === 'remove') {
      if (state.resources.pendingRemove !== id) {
        state.resources.pendingRemove = id
        renderPlugins()
        if (state.resources.removeTimer) clearTimeout(state.resources.removeTimer)
        state.resources.removeTimer = setTimeout(() => {
          if (state.resources.pendingRemove === id) { state.resources.pendingRemove = ''; renderPlugins() }
        }, 3000)
        return
      }
      state.resources.pendingRemove = ''
      const res = await callNative('ptRemovePlugin', { id, scope: scope || '' })
      if (res && res.ok) {
        toast('已移除插件，请刷新 SillyTavern 前端')
        await loadPlugins()
        setMsg($('pluginStatus'), esc(res.message || '已移除插件。请刷新 SillyTavern 前端。'), 'ok')
      } else {
        renderPlugins()
        setMsg($('pluginStatus'), esc((res && res.error) || '移除插件失败'), 'error')
        toast((res && res.error) || '移除插件失败')
      }
    }
  }

  // ───────────────────────── Market imported filter ─────────────────────────
  async function loadImportedMarketCards() {
    const m = state.market
    m.loading = true
    const status = $('marketStatus')
    status.className = 'status-message'
    status.innerHTML = '<span class="spinner"></span>正在筛选已导入的角色卡…'
    await loadImported()
    const records = Object.values(state.importedMap || {})
    if (!records.length) {
      m.importedCards = []
      m.loading = false
      renderMarket()
      return
    }
    const cards = await Promise.all(records.map(async rec => {
      let card = null
      try {
        const d = await callNative('ptMarketDetail', { slug: rec.slug, nsfw: !!rec.nsfw })
        if (d && d.card) card = Object.assign({}, d.card)
      } catch (e) {}
      if (!card) {
        card = { slug: rec.slug, name: rec.cardName || rec.slug, author: '', description: '离线缓存信息', tags: [], origin: 'original', download_count: 0, nsfw: !!rec.nsfw }
      }
      card.slug = rec.slug
      card.imported = true
      if (card.nsfw === undefined) card.nsfw = !!rec.nsfw
      card._record = rec
      return card
    }))
    m.importedCards = cards
    m.loading = false
    renderMarket()
  }

  // ───────────────────────── UI 美化 ─────────────────────────
  function normUiThemePreview(p) {
    if (!p) return ''
    return p
  }
  function findUiThemePackByVariant(vid) {
    for (const p of state.themes.packs) {
      if (p.variants && p.variants.some(v => v.id === vid)) return p
    }
    return null
  }
  function findUiThemeVariantLabel(vid) {
    const p = findUiThemePackByVariant(vid)
    if (!p) return ''
    const v = (p.variants || []).find(x => x.id === vid)
    return v ? (v.label || v.themeName || '') : ''
  }
  function selectedUiVariant(p) {
    const sel = state.themes.selected[p.id]
    if (sel && (p.variants || []).some(v => v.id === sel)) return sel
    const active = (p.variants || []).find(v => v.id === state.themes.activeVariant)
    return active ? active.id : ((p.variants || [])[0] || {}).id || ''
  }
  function renderUiThemes() {
    const grid = $('themeGrid')
    const status = $('themeStatus')
    if (!grid || !status) return
    const th = state.themes
    const activeLabel = findUiThemeVariantLabel(th.activeVariant)
    const packName = (findUiThemePackByVariant(th.activeVariant) || {}).name || ''
    if ($('themeActiveName')) $('themeActiveName').textContent = packName ? `${packName}${activeLabel && activeLabel !== packName ? ' · ' + activeLabel : ''}` : '星夜漫游'
    if (th.loading && !th.packs.length) {
      status.textContent = '正在加载 UI 美化包…'
      status.classList.remove('hidden')
      grid.innerHTML = ''
      return
    }
    if (!th.packs.length) {
      status.textContent = '暂无 UI 美化包'
      status.classList.remove('hidden')
      grid.innerHTML = ''
      return
    }
    status.classList.add('hidden')
    grid.innerHTML = th.packs.map(p => {
      const active = (p.variants || []).some(v => v.id === th.activeVariant)
      const sel = selectedUiVariant(p)
      const def = (p.variants || []).some(v => v.id === th.defaultVariant)
      const cur = sel === th.activeVariant
      const applying = th.applying === sel
      const single = (p.variants || []).length === 1
      const singleName = single ? ((p.variants[0].label || p.variants[0].themeName || '')) : ''
      const sub = single ? (p.variants[0].themeName || '') : `${(p.variants || []).length} 个样式可选`
      return `<div class="theme-card${active ? ' active' : ''}" data-pack="${esc(p.id)}">
        <div class="theme-preview-wrap">
          ${p.preview ? `<img src="${esc(p.preview)}" alt="${esc(p.name)}" loading="lazy" />` : ''}
          <div class="theme-badges">
            ${def ? '<span class="theme-badge-default">默认</span>' : ''}
            ${active ? '<span class="theme-badge-active">✓ 当前使用</span>' : ''}
          </div>
        </div>
        <div class="theme-card-body">
          <div class="theme-card-name">${esc(p.name)}</div>
          <div class="theme-card-sub">${esc(sub)}</div>
          ${single
            ? `<div class="theme-select-hint">${esc(singleName)}</div>`
            : `<select class="theme-variant-select" data-theme-variant="${esc(p.id)}">${(p.variants || []).map(v => `<option value="${esc(v.id)}"${v.id === sel ? ' selected' : ''}>${esc(v.label || v.themeName || v.id)}</option>`).join('')}</select>`}
          <button class="btn btn-gold theme-apply-btn${cur ? ' current' : ''}" data-theme-apply="${esc(sel)}" ${cur || applying ? 'disabled' : ''}>${cur ? '✓ 当前使用' : (applying ? '应用中…' : '应用主题')}</button>
        </div>
      </div>`
    }).join('')
  }
  async function loadUiThemes(force) {
    if (!state.isAndroidUi) {
      $('iosThemesNotice').classList.remove('hidden')
      $('themesApp').classList.add('hidden')
      return
    }
    $('iosThemesNotice').classList.add('hidden')
    $('themesApp').classList.remove('hidden')
    if (state.themes.loading) return
    state.themes.loading = true
    if (!state.themes.packs.length) renderUiThemes()
    const res = await callNative('listUiThemes', {})
    state.themes.loading = false
    if (!res || res.ok === false) {
      const st = $('themeStatus')
      if (st) { st.classList.remove('hidden'); st.textContent = '加载 UI 美化包失败：' + ((res && res.error) || '未知错误') }
      renderUiThemes()
      return
    }
    state.themes.packs = res.packs || []
    state.themes.activeVariant = res.activeVariant || res.defaultVariant || 'xingye'
    state.themes.defaultVariant = res.defaultVariant || 'xingye'
    state.themes.activeName = res.activeThemeName || ''
    for (const p of state.themes.packs) {
      if (!state.themes.selected[p.id]) {
        const av = (p.variants || []).find(v => v.id === state.themes.activeVariant)
        state.themes.selected[p.id] = av ? av.id : (((p.variants || [])[0] || {}).id || '')
      }
    }
    renderUiThemes()
  }
  async function applyUiTheme(variantId) {
    if (!variantId || state.themes.applying) return
    const pack = findUiThemePackByVariant(variantId)
    if (pack) state.themes.selected[pack.id] = variantId
    state.themes.applying = variantId
    renderUiThemes()
    const res = await callNative('applyUiTheme', { variantId })
    state.themes.applying = ''
    if (!res || res.ok === false) {
      renderUiThemes()
      toast('应用主题失败：' + ((res && res.error) || '未知错误'))
      return
    }
    state.themes.activeVariant = res.activeVariant || variantId
    state.themes.activeName = res.themeName || ''
    for (const p of state.themes.packs) {
      if ((p.variants || []).some(v => v.id === state.themes.activeVariant)) state.themes.selected[p.id] = state.themes.activeVariant
    }
    renderUiThemes()
    toast(res.message || '主题已应用，重启或刷新 SillyTavern 后生效')
  }

  // ───────────────────────── Event binding ─────────────────────────
  function bindEvents() {
    // bottom nav + quick cards
    $$('#bottomNav .nav-item').forEach(b => b.addEventListener('click', () => switchTab(b.getAttribute('data-tab'))))
    $$('[data-goto]').forEach(b => b.addEventListener('click', () => {
      const rseg = b.getAttribute('data-rseg')
      if (rseg) { state.resources.subtab = rseg === 'plugins' ? 'plugins' : 'my'; syncResourceSegUi(); }
      switchTab(b.getAttribute('data-goto'))
    }))
    const marquee = $('marqueeBar')
    const splash = $('springSplash')
    let dismissSpring = () => { if (splash) splash.remove() }
    if (springOffer) springOffer.watch(phase => {
      const ended = phase === 'ended'
      const text = springOffer.message(phase)
      document.querySelectorAll('.spring-pill, .spring-edition').forEach(el => el.classList.toggle('hidden', ended))
      if (marquee) {
        marquee.classList.toggle('hidden', ended)
        marquee.setAttribute('aria-label', text + ' 查看充值档位')
        marquee.querySelectorAll('.marquee-track > span').forEach(el => { el.textContent = '🧧 ' + text + ' · 查看充值档位 ›' })
      }
      if (ended) dismissSpring()
      else if (splash && splash.isConnected) {
        splash.classList.remove('hidden')
        $('springSplashCanvas').setAttribute('aria-label', '酒馆启动器，三羊开泰。' + text)
      }
    })
    if (marquee) marquee.addEventListener('click', openBalanceRecharge)
    // Splash
    if (splash && splash.isConnected && springOffer) {
      let splashClosed = false
      let splashApi = null
      const closeSplash = () => {
        if (splashClosed) return
        splashClosed = true
        if (splashApi) splashApi.stop()
        splash.classList.add('sf-leave')
        setTimeout(() => { if (splash.parentNode) splash.parentNode.removeChild(splash) }, 420)
      }
      dismissSpring = closeSplash
      // 首屏初始化必须容错：任何异常都不能影响后续按钮绑定与自动关闭
      try {
        if (typeof window.startSpringSplash === 'function') {
          splashApi = window.startSpringSplash({
            canvas: $('springSplashCanvas'),
            go: $('btnSpringRecharge'),
            skip: $('btnSkipSplash'),
            onRecharge: () => {
              closeSplash()
              openBalanceRecharge()
            },
            onSkip: closeSplash,
          })
        } else {
          splash.addEventListener('click', closeSplash)
        }
      } catch (err) {
        console.warn('splash init failed', err)
        splash.addEventListener('click', closeSplash)
      }
      setTimeout(closeSplash, 6000)
    }

    // launch
    $('btnStart').addEventListener('click', async () => {
      if (startPending || stopping) return
      startPending = true
      statusEpoch++
      stopPolling()
      $('btnStart').disabled = true
      $('statusMessage').classList.remove('error', 'ok')
      $('statusMessage').textContent = '正在启动本地 SillyTavern…'
      const res = await callNative('startTavern', {})
      startPending = false
      if (res && res.ok === false) {
        $('statusMessage').textContent = res.error || '启动失败，请重试。'
        $('statusMessage').classList.add('error')
        $('btnStart').disabled = false
        return
      }
      if (res && res.state) renderLaunch(res.state)
      else schedulePoll(700)
    })
    $('btnStop').addEventListener('click', () => stopLocalTavern())
    $('btnOpenInApp').addEventListener('click', async () => {
      const res = await callNative('openTavernInApp', {})
      if (res && res.ok === false) { toast(res.error || '打开失败'); refreshStatus() }
    })
    $('btnOpenBrowser').addEventListener('click', async () => {
      const res = await callNative('openTavernBrowser', {})
      if (res && res.ok === false) { toast(res.error || '打开浏览器失败'); refreshStatus() }
    })
    $('btnRefresh').addEventListener('click', () => { refreshStatus().then(() => toast('状态已刷新')) })

    // online
    $('btnPixelTavern').addEventListener('click', async () => {
      const res = await callNative('openPixelTavern', { mode: 'inapp' })
      if (res && res.ok === false) toast(res.error || '打开失败')
    })
    $('btnPixelBrowser').addEventListener('click', async () => {
      const res = await callNative('openPixelTavern', { mode: 'external' })
      if (res && res.ok === false) toast(res.error || '打开浏览器失败')
    })
    $('btnPixelNewPage').addEventListener('click', async () => {
      const res = await callNative('openPixelTavern', { mode: 'inapp' })
      if (res && res.ok === false) toast(res.error || '打开失败')
    })
    $('btnExit').addEventListener('click', async () => {
      const res = await callNative('exitApp', {})
      if (res && res.ok === false) toast(res.error || '退出失败')
    })

    // account
    $('btnPtLogin').addEventListener('click', doLogin)
    $('btnPtLogout').addEventListener('click', doLogout)
    $('btnPtRegister').addEventListener('click', async () => {
      const res = await callNative('openPixelTavern', { mode: 'inapp' })
      if (res && res.ok === false) toast(res.error || '打开失败')
    })
    $('btnApplyTavern').addEventListener('click', () => applyTavernModel(false))
    $('btnFetchTavernModels').addEventListener('click', () => loadTavernModels(true))
    $('btnOpenInAppFromApi').addEventListener('click', openTavernInApp)

    // providers
    $('btnAddProvider').addEventListener('click', () => openProviderModal(null))
    $('providerList').addEventListener('click', e => {
      const btn = e.target.closest('[data-pact]')
      if (!btn) return
      onProviderAction(btn.getAttribute('data-pact'), btn.getAttribute('data-pid'))
    })
    $('btnProviderFetchModels').addEventListener('click', providerFetchModels)
    $('btnProviderSave').addEventListener('click', providerSave)
    $('iosBtnSaveApi').addEventListener('click', iosSaveApi)

    // market
    $('btnMarketGoLogin').addEventListener('click', () => switchTab('api'))
    $('btnMarketRefresh').addEventListener('click', async () => {
      await loadImported()
      if (state.market.importedOnly) await loadImportedMarketCards()
      else { await loadMeta(); await loadMarket(state.market.page || 1) }
      toast('集市已刷新')
    })
    $$('#marketOriginSeg .seg-btn').forEach(btn => btn.addEventListener('click', async () => {
      $$('#marketOriginSeg .seg-btn').forEach(b => b.classList.toggle('active', b === btn))
      state.market.origin = btn.getAttribute('data-origin')
      state.market.category = ''; state.market.series = ''; state.market.tag = ''
      if (state.market.importedOnly) { await loadImportedMarketCards(); return; }
      await loadMeta()
      await loadMarket(1)
    }))
    $('marketImportedOnly').addEventListener('change', async () => {
      state.market.importedOnly = $('marketImportedOnly').checked
      if (state.market.importedOnly) await loadImportedMarketCards()
      else await loadMarket(1)
    })
    $('marketSort').addEventListener('change', () => { state.market.sort = $('marketSort').value; if (state.market.importedOnly) return; loadMarket(1) })
    $('marketCategory').addEventListener('change', () => { state.market.category = $('marketCategory').value; if (!state.market.importedOnly) loadMarket(1) })
    $('marketSeries').addEventListener('change', () => { state.market.series = $('marketSeries').value; if (!state.market.importedOnly) loadMarket(1) })
    $('marketTag').addEventListener('change', () => { state.market.tag = $('marketTag').value; if (!state.market.importedOnly) loadMarket(1) })
    $('marketNsfw').addEventListener('change', async () => {
      state.market.nsfw = $('marketNsfw').checked
      if (state.market.importedOnly) { await loadImportedMarketCards(); return; }
      await loadMeta()
      await loadMarket(1)
    })
    let searchTimer = null
    $('marketSearch').addEventListener('input', () => {
      if (searchTimer) clearTimeout(searchTimer)
      searchTimer = setTimeout(renderMarket, 200)
    })
    $('marketPrev').addEventListener('click', () => { if (state.market.page > 1) loadMarket(state.market.page - 1) })
    $('marketNext').addEventListener('click', () => { if (state.market.page < state.market.totalPages) loadMarket(state.market.page + 1) })

    // versions
    $('btnVersionRefresh').addEventListener('click', () => { loadVersions(); loadOnlineVersions(false).then(() => toast('版本列表已刷新')) })
    $('btnOnlineVersionRefresh').addEventListener('click', () => loadOnlineVersions(false))
    $('onlineVersionList').addEventListener('click', e => {
      const btn = e.target.closest('[data-oact]')
      if (!btn) return
      const act = btn.getAttribute('data-oact')
      const vid = btn.getAttribute('data-vid')
      if (act === 'download') downloadOnlineVersion(vid)
      else if (act === 'use') onVersionAction('use', vid)
    })
    $('btnReplaceYes').addEventListener('click', async () => {
      const pr = state.versions.pendingReplace
      state.versions.pendingReplace = null
      hideModal('replaceVersionModal')
      if (pr && pr.id) await replaceLocalWithVersion(pr.id)
    })
    $('btnReplaceNo').addEventListener('click', () => {
      state.versions.pendingReplace = null
      hideModal('replaceVersionModal')
      toast('已保留版本，可在「已安装版本」中点击「使用此版本」切换')
      loadVersions(true)
    })
    // in-app update modal
    $('btnUpdateAuto').addEventListener('click', () => autoDownloadUpdate())
    $('btnUpdateWebsite').addEventListener('click', async () => {
      const url = (state.update.info && state.update.info.websiteUrl) || 'https://launch.deepseektavern.com/download.html'
      const res = await callNative('openUrl', { url, mode: 'external' })
      if (res && res.ok === false) toast(res.error || '打开官网失败')
    })
    $('btnCheckAppUpdate').addEventListener('click', () => checkAppUpdate(true))
    $('updateModal').addEventListener('click', e => {
      if (e.target.closest('[data-close="updateModal"]') || e.target === $('updateModal')) {
        if (state.update.info) { try { localStorage.setItem('tavern_update_dismissed', state.update.info.latestVersion) } catch (err) {} }
      }
    })
    $('btnVersionImport').addEventListener('click', pickVersionZip)
    $('versionList').addEventListener('click', e => {
      const btn = e.target.closest('[data-vact]')
      if (!btn) return
      onVersionAction(btn.getAttribute('data-vact'), btn.getAttribute('data-vid'))
    })

    // UI 美化
    const btnThemesRefresh = $('btnThemesRefresh')
    if (btnThemesRefresh) btnThemesRefresh.addEventListener('click', () => loadUiThemes(true))
    const themeGrid = $('themeGrid')
    if (themeGrid) {
      themeGrid.addEventListener('change', e => {
        const sel = e.target.closest('[data-theme-variant]')
        if (!sel) return
        state.themes.selected[sel.getAttribute('data-theme-variant')] = sel.value
        renderUiThemes()
      })
      themeGrid.addEventListener('click', e => {
        const btn = e.target.closest('[data-theme-apply]')
        if (!btn) return
        applyUiTheme(btn.getAttribute('data-theme-apply'))
      })
    }

    // resources & plugins
    $$('#resourceSeg .seg-btn').forEach(b => b.addEventListener('click', () => setResourceSubtab(b.getAttribute('data-rseg'))))
    $('btnResourcesRefresh').addEventListener('click', () => {
      if (state.resources.subtab === 'plugins') loadPlugins().then(() => toast('插件列表已刷新'))
      else loadResources().then(() => toast('资源列表已刷新'))
    })
    $('resCardsList').addEventListener('click', e => {
      const btn = e.target.closest('[data-res-unimport]')
      if (!btn) return
      promptUnimport(btn.getAttribute('data-res-unimport'), btn.getAttribute('data-card-name') || '', 'resources')
    })
    $('pluginList').addEventListener('click', e => {
      const btn = e.target.closest('[data-plugin-act]')
      if (!btn) return
      onPluginAction(btn.getAttribute('data-plugin-act'), btn.getAttribute('data-pid'), btn.getAttribute('data-scope') || '')
    })
    // unimport prompt
    $('btnUnimportYes').addEventListener('click', () => confirmUnimport(true))
    $('btnUnimportNo').addEventListener('click', () => confirmUnimport(false))
    $('btnUnimportCancel').addEventListener('click', () => { state.resources.pendingUnimport = null; hideModal('unimportModal') })
    // balance modal
    $('btnBalanceRecharge').addEventListener('click', () => openBalanceRecharge())
    $('btnBalanceRecheck').addEventListener('click', () => recheckBalance())

    // modal close handlers
    document.addEventListener('click', e => {
      const close = e.target.closest('[data-close]')
      if (close) { hideModal(close.getAttribute('data-close')); return }
      if (e.target && e.target.classList && e.target.classList.contains('modal-backdrop')) hideModal(e.target.id)
    })
  }

  // init
  function init() {
    bindEvents()
    refreshStatus()
    refreshSession(false)
    refreshProviders()
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopPolling()
      else refreshStatus()
    })
    setTimeout(() => { if (state.isAndroidUi) checkAppUpdate(false) }, 4200)
  }
  init()
})()
