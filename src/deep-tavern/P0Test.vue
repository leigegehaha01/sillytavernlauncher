<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { invoke } from '@tauri-apps/api/core'

const apiConfigs = ref<any[]>([])
const characters = ref<any[]>([])
const chatGroups = ref<any[]>([])
const chatMessages = ref<any[]>([])
const streamOutput = ref('')
const streamDone = ref(false)

const selectedProvider = ref<any>(null)
const testMessage = ref('你好，介绍一下你自己')

const logs = ref<string[]>([])
const p0Unlisteners: Array<() => void> = []
onUnmounted(() => { p0Unlisteners.forEach(fn => fn()); p0Unlisteners.length = 0 })

const addLog = (msg: string) => {
  logs.value.push(`[${new Date().toLocaleTimeString()}] ${msg}`)
  if (logs.value.length > 50) logs.value.shift()
}

// Test dt_get_api_config
const testApiConfig = async () => {
  addLog('📡 读取 API 配置...')
  try {
    const configs = await invoke<any[]>('dt_get_api_config')
    apiConfigs.value = configs
    addLog(`✅ API 配置：${configs.length} 个 provider`)
    if (configs.length > 0) selectedProvider.value = configs[0]
  } catch (e: any) {
    addLog(`❌ 失败: ${e}`)
  }
}

// Test dt_list_characters
const testCharacters = async () => {
  addLog('🃏 读取角色卡...')
  try {
    const chars = await invoke<any[]>('dt_list_characters')
    characters.value = chars
    addLog(`✅ 角色卡：${chars.length} 个`)
  } catch (e: any) {
    addLog(`❌ 失败: ${e}`)
  }
}

// Test dt_list_chats
const testChats = async () => {
  addLog('💬 列出聊天记录...')
  try {
    const groups = await invoke<any[]>('dt_list_chats')
    chatGroups.value = groups
    addLog(`✅ 聊天记录：${groups.length} 个角色组`)
  } catch (e: any) {
    addLog(`❌ 失败: ${e}`)
  }
}

// Test dt_read_chat
const testReadChat = async (group: any) => {
  if (group.files.length === 0) return
  const file = group.files[0]
  addLog(`📖 读取 ${group.charName} / ${file.fileName}...`)
  try {
    const msgs = await invoke<any[]>('dt_read_chat', {
      charFolder: group.charFolder,
      fileName: file.fileName,
    })
    chatMessages.value = msgs
    addLog(`✅ ${msgs.length} 条消息`)
  } catch (e: any) {
    addLog(`❌ 失败: ${e}`)
  }
}

// Test dt_send_message (streaming)
const testSendMessage = async () => {
  if (!selectedProvider.value) {
    addLog('❌ 请先选择 API provider')
    return
  }
  addLog(`⚡ 发送消息到 ${selectedProvider.value.label}...`)
  streamOutput.value = ''
  streamDone.value = false

  try {
    // Listen for stream chunks
    const { listen } = await import('@tauri-apps/api/event')
    if (p0Unlisteners.length > 0) {
      p0Unlisteners.forEach(fn => fn())
      p0Unlisteners.length = 0
    }
    p0Unlisteners.push(await listen<{ delta: string; finish_reason: string | null }>(
      'dt-stream-chunk',
      (event) => {
        streamOutput.value += event.payload.delta
      }
    ))
    p0Unlisteners.push(await listen('dt-stream-done', () => {
      streamDone.value = true
      addLog('✅ 生成完成')
    }))
    p0Unlisteners.push(await listen<{ error: string }>('dt-stream-error', (event) => {
      streamDone.value = true
      addLog(`❌ 流式错误: ${event.payload.error}`)
    }))

    await invoke('dt_send_message', {
      endpoint: selectedProvider.value.endpoint,
      apiKey: selectedProvider.value.apiKey,
      model: selectedProvider.value.model || 'deepseek-tavern-v2-pro',
      messages: [{ role: 'user', content: testMessage.value }],
    })

    addLog('✅ 请求已发送（流式）')
  } catch (e: any) {
    addLog(`❌ 失败: ${e}`)
  }
}

// Test dt_models
const testModels = async () => {
  if (!selectedProvider.value) return
  addLog('📋 获取模型列表...')
  try {
    const models = await invoke<string[]>('dt_get_models', {
      endpoint: selectedProvider.value.endpoint,
      apiKey: selectedProvider.value.apiKey,
    })
    addLog(`✅ ${models.length} 个模型: ${models.slice(0, 5).join(', ')}...`)
  } catch (e: any) {
    addLog(`❌ 失败: ${e}`)
  }
}

const runAll = async () => {
  await testApiConfig()
  await testCharacters()
  await testChats()
}

onMounted(() => runAll())
</script>

<template>
  <div class="p-6 max-w-4xl mx-auto space-y-6 text-sm" style="color: #d4a574; background: #1a1410; min-height: 100vh;">
    <h1 class="text-2xl font-bold" style="color: #e6b422;">🧪 DeepTavern P0 后端测试</h1>

    <!-- Status -->
    <div class="grid grid-cols-3 gap-3">
      <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.6);">
        <div class="text-xs" style="color: #7a5c44;">API 配置</div>
        <div class="text-lg font-bold" style="color: #e6b422;">{{ apiConfigs.length }}</div>
      </div>
      <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.6);">
        <div class="text-xs" style="color: #7a5c44;">角色卡</div>
        <div class="text-lg font-bold" style="color: #3498db;">{{ characters.length }}</div>
      </div>
      <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.6);">
        <div class="text-xs" style="color: #7a5c44;">聊天记录组</div>
        <div class="text-lg font-bold" style="color: #27ae60;">{{ chatGroups.length }}</div>
      </div>
    </div>

    <!-- API Config -->
    <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.4);">
      <div class="font-bold mb-2" style="color: #c49a70;">📡 API 配置</div>
      <div v-for="p in apiConfigs" :key="p.key"
        class="p-2 rounded cursor-pointer mb-1 flex items-center gap-2"
        :style="{ background: selectedProvider?.key === p.key ? 'rgba(230,180,34,0.1)' : 'transparent' }"
        @click="selectedProvider = p">
        <span style="color: #27ae60;">{{ p.enabled ? '✅' : '⬜' }}</span>
        <span style="color: #c49a70;">{{ p.label }}</span>
        <span class="text-xs font-mono" style="color: #7a5c44;">{{ p.model || '无模型' }}</span>
      </div>
    </div>

    <!-- Character Cards -->
    <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.4);">
      <div class="font-bold mb-2" style="color: #c49a70;">🃏 角色卡</div>
      <div class="flex flex-wrap gap-2">
        <div v-for="c in characters.slice(0, 6)" :key="c.fileName"
          class="p-2 rounded-lg text-xs" style="background: rgba(20,14,10,0.4);">
          <img v-if="c.avatarBase64" :src="'data:image/png;base64,' + c.avatarBase64"
            class="w-12 h-12 rounded object-cover mb-1" />
          <div style="color: #c49a70;">{{ c.name }}</div>
          <div style="color: #7a5c44;">{{ c.firstMes?.slice(0, 30) || '无介绍' }}</div>
        </div>
      </div>
    </div>

    <!-- Chat Groups -->
    <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.4);">
      <div class="font-bold mb-2" style="color: #c49a70;">💬 聊天记录</div>
      <div v-for="g in chatGroups" :key="g.charFolder"
        class="flex items-center gap-2 p-1.5 rounded cursor-pointer hover:opacity-80"
        @click="testReadChat(g)">
        <span style="color: #c49a70;">{{ g.charName }}</span>
        <span class="text-xs" style="color: #7a5c44;">{{ g.files.length }} 个对话</span>
      </div>
      <!-- Read messages -->
      <div v-if="chatMessages.length" class="mt-2 max-h-40 overflow-y-auto space-y-1">
        <div v-for="(m, i) in chatMessages.slice(0, 5)" :key="i"
          class="p-1.5 rounded text-xs" :style="{ background: m.is_user ? 'rgba(52,152,219,0.1)' : 'rgba(230,180,34,0.05)' }">
          <span style="color: #c49a70;">{{ m.name || (m.is_user ? '用户' : 'AI') }}:</span>
          <span style="color: #7a5c44;">{{ m.mes?.slice(0, 80) }}</span>
        </div>
      </div>
    </div>

    <!-- Test Send Message -->
    <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.4);">
      <div class="font-bold mb-2" style="color: #c49a70;">⚡ 流式聊天测试</div>
      <div class="flex gap-2 mb-2">
        <input v-model="testMessage" class="flex-1 px-2 py-1 rounded text-xs"
          style="background: rgba(20,14,10,0.6); color: #d4a574; border: 1px solid rgba(180,140,100,0.2);" />
        <button @click="testSendMessage"
          class="px-3 py-1 rounded text-xs font-bold"
          style="background: linear-gradient(135deg, #6b4a35, #8b6914); color: #fdf4dc;">
          发送
        </button>
        <button @click="testModels"
          class="px-3 py-1 rounded text-xs"
          style="background: rgba(52,152,219,0.1); color: #3498db; border: 1px solid rgba(52,152,219,0.2);">
          模型列表
        </button>
      </div>
      <div v-if="streamOutput"
        class="p-3 rounded-lg text-sm whitespace-pre-wrap"
        style="background: rgba(20,14,10,0.6); color: #d4a574; min-height: 100px; max-height: 300px; overflow-y: auto;">
        {{ streamOutput }}
        <span v-if="!streamDone" class="animate-pulse" style="color: #e6b422;">▍</span>
      </div>
    </div>

    <!-- Logs -->
    <div class="p-3 rounded-lg" style="background: rgba(20,14,10,0.4);">
      <div class="font-bold mb-1" style="color: #c49a70;">📋 日志</div>
      <div class="text-xs font-mono space-y-0.5 max-h-48 overflow-y-auto">
        <div v-for="(l, i) in logs" :key="i" style="color: #7a5c44;">{{ l }}</div>
      </div>
    </div>
  </div>
</template>
