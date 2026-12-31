<div align="center">

# 📞 语音通话 · Realtime Voice Call

**微信通话式 SillyTavern 实时语音对话扩展（SillyTavern Realtime Voice Chat Plugin）**：点击悬浮按钮接通电话，**按住说话、松开自动发送**，角色用 **Tavern Breeze 实时语音**边生成边回答。  
悬浮按钮可拖动并记住位置。支持实时字幕、通话计时、按压打断与字幕框拖动放大。默认 ASR = `tavern-asr`，默认 TTS = `tavern-tts-breeze`。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![SillyTavern](https://img.shields.io/badge/SillyTavern-1.19.x-7c3aed)](https://github.com/SillyTavern/SillyTavern)
[![Version](https://img.shields.io/badge/version-1.3.0-e5b65b)](https://github.com/leigegehaha01/tavern-realtime-voice-chat/releases)
[![Tavern Launcher](https://img.shields.io/badge/酒馆一键启动器-官网-e5b65b)](https://launch.deepseektavern.com/)
[![Pixel Tavern](https://img.shields.io/badge/像素酒馆-在线注册-07c160)](https://chat.xstavern.com/)
[![Tavern API](https://img.shields.io/badge/酒馆专属大模型-deepseektavern.com-2563eb)](https://deepseektavern.com/)

[酒馆一键启动器](https://launch.deepseektavern.com/) · [启动器下载](https://launch.deepseektavern.com/download.html) · [像素酒馆在线注册](https://chat.xstavern.com/) · [酒馆专属大模型](https://deepseektavern.com/) · [语音输入插件](https://github.com/leigegehaha01/tavern-voice-input)

</div>

---

## ✨ 这个插件是什么

**语音通话（Realtime Voice Call）** 是一个开源的 SillyTavern 扩展，把和角色的对话变成**类似微信电话的实时语音通话体验**：

- 点击「📞 语音通话」悬浮按钮（默认在右下角）→ 进入微信电话式全屏通话界面
- **按住绿色大按钮说话，松开即发送**，角色用语音实时回答
- 回答过程中可以再次按住按钮**打断角色**，直接说下一句
- 角色回复文字同时保存到酒馆聊天记录，并在通话界面实时显示字幕
- 适合和角色像真人电话 / 对讲机一样自然聊天，也适合沉浸式角色扮演

> 💡 推荐搭配 **[酒馆一键启动器 Tavern Launcher](https://launch.deepseektavern.com/) v3.2.4+** 使用：启动器已**内置本插件并默认安装**，同时自动为内置酒馆补齐 ASR / Breeze 实时会话服务端代理，登录 **[像素酒馆](https://chat.xstavern.com/)** 账号即可开箱使用，无需手动配置 API Key。
>
> 🧩 **独立安装 / 自己配置 ASR 模型**：本插件开源独立，不强制使用像素酒馆默认模型。在插件 **⚙ 语音设置** → 「ASR 来源（可自定义模型）」中可以切换到「**自定义 OpenAI 兼容 ASR**」，填写你自己的接口地址 Base URL、API Key 与模型名（任意 OpenAI 兼容 `/audio/transcriptions` 服务，如 whisper-1、whisper-large-v3、SenseVoice、自建 faster-whisper / FunASR 等）；也可以选择「酒馆本地 Whisper」使用酒馆服务端本地模型。使用自定义 ASR 不需要像素酒馆账号或启动器。

---

## 🖼️ 界面预览

![语音通话桌面端界面](docs/call-desktop.png)

<p align="center">
  <img src="docs/call-mobile.png" width="300" alt="语音通话手机端界面" />
</p>

---

## 🚀 核心功能

- 📱 **微信电话式全屏界面**：角色头像、角色名、通话计时、状态提示、声波、实时字幕
- 🎙 **按住说话（Push-to-Talk）**：按住按钮录音，松开自动识别并发送；支持鼠标、触摸与空格键
- ✋ **按压打断（Barge-in）**：角色正在朗读时可以再次按住按钮打断并开始说下一句
- 🧠 **默认酒馆专属大模型 ASR**：`tavern-asr`，中文识别准确，经酒馆服务端代理调用，前端不暴露密钥
- ⚡ **Breeze 实时流式语音**：默认 `tavern-tts-breeze`，通过 WebSocket 实时合成 PCM 音频（24kHz），边生成边朗读
- 🔥 **首句快速开口**：接通电话时即预热 Breeze 实时会话；监听酒馆流式输出，按短句送入合成，第一句带标点就开口
- 🔁 **自动回退**：实时 WebSocket 不可用时自动回退 Breeze HTTP 同步语音
- 📝 **实时字幕 + 可拖动文本框**：角色回复与用户语音同时显示字幕；下方把手可上下拖动放大文本框，手机上轻点把手可展开 / 收起
- 🎛 **设置面板**：麦克风设备选择、识别语言、Breeze 音色 ID、语速、备用 API Key
- 🧩 **自适应移动端**：已适配 Android / 手机浏览器，解决酒馆移动端布局下的定位问题
- 🎨 **跟随主题**：自动适配酒馆当前主题（包括像素酒馆主题）

---

## 📥 安装方法

### 方式一：通过酒馆一键启动器使用（推荐，零配置）

1. 前往 **[酒馆一键启动器官网](https://launch.deepseektavern.com/)** 下载桌面端（Windows / macOS）或 Android 手机版
2. 启动器 **v3.2.4 及以上版本** 已内置 `tavern-realtime-voice-chat` 和 `tavern-voice-input`，首次启动自动安装到用户扩展目录
3. 在 **[像素酒馆](https://chat.xstavern.com/)** 注册 / 登录账号（同一账号也可登录 **[酒馆专属大模型网站](https://deepseektavern.com/)**）
4. 启动酒馆并在角色聊天页刷新，右下角会出现「📞 语音通话」按钮
5. 点击接通 → 按住说话即可

> 没有账号？前往 **[chat.xstavern.com](https://chat.xstavern.com/)** 注册像素酒馆；或到 **[deepseektavern.com](https://deepseektavern.com/)** 注册 / 登录并创建 API Key。

### 方式二：在 SillyTavern 中通过 Git 安装

1. 打开 SillyTavern → **Extensions（扩展）** → **Install Extension（安装扩展）**
2. 粘贴本仓库地址：
   ```text
   https://github.com/leigegehaha01/tavern-realtime-voice-chat
   ```
3. 刷新酒馆页面后生效

> ⚠️ **独立安装说明**：如果你没有使用酒馆一键启动器、也没有像素酒馆账号，可以直接使用**你自己的 ASR 模型**：打开插件 ⚙ 设置 → ASR 来源选择「自定义 OpenAI 兼容 ASR」→ 填自己的 Base URL / API Key / 模型名即可（或选择酒馆本地 Whisper）。若想使用默认酒馆专属大模型 `tavern-asr` 与 `tavern-tts-breeze`，则可在 [deepseektavern.com](https://deepseektavern.com/) 获取 API Key 填入「API Key（备用）」，或使用 [酒馆一键启动器](https://launch.deepseektavern.com/) 自动获得服务端代理。

### 方式三：手动安装

将本仓库文件复制到：

```text
<SillyTavern 数据目录>/default-user/extensions/tavern-realtime-voice-chat/
├── manifest.json
├── index.js
├── lib.js
├── style.css
├── LICENSE
├── README.md
└── docs/
```

刷新 SillyTavern 页面即可。

---

## 🎯 使用方法

1. 在酒馆打开任意角色聊天
2. 轻点 **📞 语音通话** 悬浮按钮（初始位置在右下角）
3. 在接通页点击绿色 **开始通话**（会开始计时并预热 Breeze 实时语音会话）
4. **按住**下方绿色大按钮说话，**松开**自动识别并发送
5. 角色文字回复会实时显示在字幕框，同时角色语音开始朗读
6. 回答期间再次按住按钮可以**打断并说下一句**
7. 点击红色 **挂断** 结束通话；文字记录已自动保存在酒馆聊天中

### 移动语音通话按钮

从 v1.3.0 起，用手指按住按钮滑动，或用鼠标左键拖到顺手的位置。松开后按钮会停在原地，拖动不会发起通话。轻点仍然打开通话界面。

- 当前浏览器在本地记住位置。刷新页面后自动恢复，切换横竖屏或调整窗口时会保持在可见区域。应用内页面和外部浏览器可各自摆放。
- 想放回右下角，可在通话中的「设置」里点击「恢复通话按钮到右下角」。
- 键盘用户可按 Tab 聚焦按钮，使用方向键移动，Home 复位，Enter 或空格打开通话界面。

### 通话界面说明

| 元素 | 说明 |
|---|---|
| 顶部「语音通话」与收起按钮 `⌄` | 收起 / 结束界面 |
| 角色头像 + 声波 | 角色说话 / 用户说话时显示动态涟漪与声波 |
| 状态文案 | 按住说话 / 正在聆听 / 正在识别 / 对方正在思考 / 对方正在说话 / 按住可打断 |
| 通话计时 `00:00` | 通话时长 |
| 字幕框 | 显示用户与角色的实时文字；下方把手可拖动调整高度，轻点把手可展开 / 收起 |
| 绿色大按钮 | 按住说话，松开自动发送；朗读中按住可打断 |
| ⚙ 设置 | 麦克风设备、语言、Breeze 音色与语速、备用 API Key |
| 红色挂断 | 结束通话 |

---

## ⚡ 实时语音工作原理

本插件针对「等整段回复生成完再朗读」的延迟问题做了完整优化：

```text
按住说话
  │  MediaRecorder 录音（16k 单声道 WAV）
  ▼
POST /api/speech/tavern-transcribe（酒馆服务端代理 → deepseektavern.com）
  │  模型：tavern-asr
  ▼
识别文字 → 发送到酒馆聊天
  │
  ▼
监听酒馆流式 token（STREAM_TOKEN_RECEIVED）
  │  按短句切分（首句遇到标点即发送）
  ▼
POST /api/speech/tavern-breeze-session（创建 Breeze 实时会话）
  │  返回 wss://deepseektavern.com/v1/tts-breeze-ws?sid=...
  ▼
WebSocket：turn.start → text.append → text.flush → turn.end
  │  二进制 PCM 24kHz 音频帧 → WebAudio 排队播放
  ▼
角色语音回答（可随时按压打断）
```

### 延迟优化点

1. **接通即预热**：点击「开始通话」时提前创建 Breeze 实时 WebSocket 会话，首次回复不再等待数秒建联
2. **流式朗读**：角色还在生成文字时，按短句逐步送入实时合成，第一句标点到达就开口
3. **无阻塞播放**：PCM 音频帧到达即排队播放，不等待整段音频生成完毕
4. **自动回退**：实时 WebSocket 失败时回退 `/api/openai/custom/generate-voice` 同步 Breeze 语音

> 所有酒馆专属大模型请求只发往 `https://deepseektavern.com`。使用酒馆一键启动器时，密钥由酒馆服务端代理读取并注入，浏览器前端不会拿到 Key。

---

## ⚙️ 默认模型与设置项

| 设置项 | 默认值 | 说明 |
|---|---|---|
| ASR 来源 | 酒馆专属大模型 `tavern-asr` | 可切换：**自定义 OpenAI 兼容 ASR** / 酒馆本地 Whisper / 酒馆专属大模型 `tavern-asr`；独立用户可完全不用像素酒馆默认模型 |
| ASR 模型 | `tavern-asr` | 酒馆专属大模型 ASR 模型名（可自定义） |
| ASR 接口地址（自定义） | 空 | 自定义 OpenAI 兼容 Base URL，例如 `https://api.openai.com/v1` 或自建 ASR 服务地址 |
| ASR API Key（自定义） | 空 | 自定义 ASR 接口密钥 |
| ASR 模型（自定义） | `whisper-1` | 你的 ASR 服务支持的模型名，例如 `whisper-1`、`whisper-large-v3`、`SenseVoiceSmall` 等 |
| Whisper 模型（本地） | `Xenova/whisper-base` | 酒馆本地 Whisper：tiny / base / small |
| 识别语言 | 中文 | 中文 / English / 自动检测 |
| TTS 模式 | `breeze` | Tavern Breeze 实时语音（WebSocket 实时合成） |
| Breeze 模型 | `tavern-tts-breeze` | 酒馆专属大模型语音合成模型 |
| Breeze 音色 ID | `voc_BfHgYrij_zV1E98djBzbzgpx` | 默认公共音色，可填自定义音色 ID |
| Breeze 语速 | `1.0` | 0.6 ~ 1.5 |
| 麦克风设备 | 系统默认麦克风 | 可刷新并选择具体设备 |
| API Key（备用） | 空 | 服务端代理不可用时直连 `deepseektavern.com` |
| 回复超时 | 120 秒 | 等待角色文字回复的最长时间 |

设置保存在 `extension_settings['tavern-realtime-voice-chat']`，随酒馆设置保存。

---

## 🧩 自己配置 ASR 模型（独立安装 / 非像素酒馆用户）

如果你想使用自己的 ASR 模型，而不是酒馆专属大模型的 `tavern-asr`，无需任何像素酒馆账号或酒馆一键启动器：

1. 在角色聊天页打开「📞 语音通话」→ 点击 **开始通话** → 点击 **⚙ 设置**
2. 找到「**ASR 来源（可自定义模型）**」下拉框，选择 **自定义 OpenAI 兼容 ASR（自己填接口与模型）**
3. 填写：
   - **ASR 接口地址（Base URL）**：例如 `https://api.openai.com/v1`，或你的自建 ASR / 中转服务地址
   - **ASR API Key**：你的 ASR 服务密钥
   - **ASR 模型**：你的接口支持的模型名，例如 `whisper-1`、`whisper-large-v3`、`SenseVoiceSmall` 等
4. 关闭设置，**按住说话**即可。插件会把录音转成 WAV 后以标准 `multipart/form-data` 请求 `POST {Base URL}/audio/transcriptions`（字段 `file` / `model` / `language`），识别文本会发送到酒馆聊天并进入实时语音流程

也可以选择「**酒馆本地 Whisper（transformers.js）**」，使用酒馆服务端 `/api/speech/recognize` 的本地模型（tiny / base / small），无需外部 ASR 服务。

> TTS 语音同样支持配置模型：设置里的「**TTS 模型（Breeze）**」默认为酒馆专属大模型 `tavern-tts-breeze`，也可填写其他 Breeze 模型名；实时语音与同步回退都会使用该模型名。若完全不用酒馆专属大模型，可继续使用自己在设置中配置的 ASR，并自行接入兼容 TTS 服务 / 后续扩展。

## 🖥️ 服务端代理说明（给独立安装 / 开发者）

酒馆一键启动器 v3.2.4+ 会在内置酒馆启动时自动补齐下面两个路由（已有则跳过，不会重复）：

- `POST /api/speech/tavern-transcribe`：接收 `{ audio: dataURI, model: 'tavern-asr', lang }`，服务端读取酒馆 secrets 中的酒馆专属大模型 Key 并转发到 `https://deepseektavern.com/v1/audio/transcriptions`
- `POST /api/speech/tavern-breeze-session`：接收 `{ voice, speed, language, inactivity_timeout_seconds }`，服务端注入 Key 创建 Breeze 实时会话并返回 `websocket_url` / `audio_format`
- 同步回退使用酒馆自带 `/api/openai/custom/generate-voice`

独立安装时有两种选择：

1. **最简单**：在插件设置中填写酒馆专属大模型 API Key，让插件直连 `https://deepseektavern.com`（实时会话走直连回退）
2. **完整代理**：参考 [酒馆一键启动器源码](https://github.com/leigegehaha01/sillytavernlauncher) 中 `src-tauri/src/pixel_tavern.rs` 的 `ensure_st_patches`（或 Android `TavernManager.ensureStPatches`）为自己的酒馆添加上述路由

---

## 🔐 权限、隐私与安全

- **麦克风权限**：需要浏览器 / 系统允许麦克风；酒馆一键启动器桌面端已写入 `NSMicrophoneUsageDescription`，Android 端已声明 `RECORD_AUDIO` 并处理 WebView `onPermissionRequest`
- **音频去向**：录音仅发送到你配置的 ASR 来源（默认酒馆专属大模型 `deepseektavern.com`）；TTS 请求也只发往 `deepseektavern.com`
- **密钥安全**：默认通过酒馆服务端代理注入密钥，前端代码不包含任何内置密钥
- **文字记录**：用户语音转文字与角色回复都会保存到酒馆聊天记录，可在酒馆内正常查看、删除
- **开源透明**：MIT 协议，无追踪、无广告、无第三方统计代码

---

## 🧩 兼容性

| 环境 | 支持情况 |
|---|---|
| SillyTavern 1.19.x | ✅ 推荐（启动器内置 1.19.1） |
| 酒馆一键启动器桌面端（Windows / macOS） | ✅ v3.2.4+ 内置默认安装，含服务端代理与麦克风权限 |
| 酒馆一键启动器 Android 版 | ✅ v3.2.4+ 内置默认安装，已适配触摸按住说话与麦克风授权 |
| Chrome / Edge / Safari | ✅ 支持 MediaRecorder、WebAudio、WebSocket |
| 手机浏览器 / 手机端布局 | ✅ 全屏通话界面支持移动悬浮按钮与调整字幕框高度 |

---

## ❓ 常见问题 FAQ

**Q：点击通话后没有声音 / 识别不到麦克风？**  
A：确认浏览器允许麦克风权限；在设置中切换麦克风设备；插件检测到音量过低会自动启用兼容录音模式并提示。Android 端首次使用请允许麦克风权限。桌面端请在系统「隐私与安全性 → 麦克风」中允许启动器 / 浏览器。

**Q：我不是像素酒馆 / 启动器用户，可以自己配置 ASR 模型吗？**  
A：可以。在通话界面 ⚙ 设置 →「ASR 来源」选择「自定义 OpenAI 兼容 ASR」，填写你自己的接口地址 Base URL、API Key 与模型名即可；录音会直接发到你的接口（`POST {Base URL}/audio/transcriptions`），不会调用像素酒馆默认模型。也支持「酒馆本地 Whisper」本地模型。

**Q：为什么之前版本 TTS 很慢？现在还会吗？**  
A：旧版需要等待整段回复生成完、且首次朗读时才创建 Breeze 实时会话；新版在**接通时预热会话**、监听酒馆**流式输出逐句送合成**，第一句标点到达即可开始合成与播放，延迟显著降低。

**Q：提示「未找到酒馆专属大模型 API Key」或「实时会话创建失败」？**  
A：使用 [酒馆一键启动器](https://launch.deepseektavern.com/) 登录像素酒馆账号即可自动通过服务端代理调用；独立安装时请在 [deepseektavern.com](https://deepseektavern.com/) 获取 API Key 并填入设置中的「API Key（备用）」。

**Q：语音通话怎么和像素酒馆账号配合？**  
A：先在 **[chat.xstavern.com](https://chat.xstavern.com/)** 注册 / 登录像素酒馆；同一个账号密码也可登录 **[酒馆专属大模型网站](https://deepseektavern.com/)** 查看 token 消耗与模型定价。使用 **[酒馆一键启动器](https://launch.deepseektavern.com/)** 登录后会自动创建密钥并配置酒馆与语音插件。

**Q：字幕框太长看不全怎么办？**  
A：字幕框下方有三条横线把手，按住上下拖动可以放大 / 缩小；手机上轻点把手可在默认高度与展开高度间快速切换，高度会自动记住。

**Q：说话时角色一直在回答，能打断吗？**  
A：可以。角色朗读过程中再次按住绿色大按钮，会立即停止朗读并开始录入你的下一句话。

**Q：支持哪些模型？可以换音色吗？**  
A：默认 ASR `tavern-asr`、TTS `tavern-tts-breeze`（酒馆专属大模型）。在设置中可填写自定义 Breeze 音色 ID 与语速；音色列表与模型可用性以 **[deepseektavern.com](https://deepseektavern.com/)** 为准。

**Q：和「语音输入」插件有什么区别？**  
A：**[语音输入插件](https://github.com/leigegehaha01/tavern-voice-input)** 只负责把语音转成文字填入输入框（适合打字替代与文字创作）；**本插件**提供完整的微信通话式实时对话体验（语音输入 + 角色自动语音回答 + 实时字幕）。两者独立安装，可同时启用。

---

## 🔗 相关项目与官方入口

| 项目 | 说明 | 链接 |
|---|---|---|
| 🏮 **像素酒馆** | 在线 AI 角色扮演酒馆，注册登录即可用；角色卡集市、世界书、正则、预设、TTS、生图 | [chat.xstavern.com](https://chat.xstavern.com/) |
| 🚀 **酒馆一键启动器** | 内置 SillyTavern 1.19.1 的桌面 / Android 启动器（v3.2.4+ 内置本插件与语音输入） | [launch.deepseektavern.com](https://launch.deepseektavern.com/) · [下载页](https://launch.deepseektavern.com/download.html) |
| 🧠 **酒馆专属大模型** | 注册 / 登录、API Key、模型定价与 token 查询；`tavern-asr` / `tavern-tts-breeze` 模型入口 | [deepseektavern.com](https://deepseektavern.com/) · [找回密钥](https://deepseektavern.com/reset) |
| 🎙 **语音输入插件** | 轻量 ASR 语音输入扩展（按住说话转文字填入输入框） | [tavern-voice-input](https://github.com/leigegehaha01/tavern-voice-input) |
| 🐙 **启动器 GitHub** | 酒馆一键启动器开源仓库与 Release 下载 | [leigegehaha01/sillytavernlauncher](https://github.com/leigegehaha01/sillytavernlauncher) |

---

## 🛠️ 项目结构

```text
tavern-realtime-voice-chat/
├── manifest.json   # SillyTavern 扩展清单
├── index.js        # 微信通话式界面、按住说话、录音/ASR、Breeze 实时 WebSocket 语音
├── lib.js          # 音频转码 / ASR 请求工具库
├── style.css       # 通话全屏界面、声波、字幕框拖动把手与移动端适配
├── docs/           # 桌面端 / 手机端界面预览
├── LICENSE         # MIT
└── README.md
```

## 🌐 English Overview

**Realtime Voice Call** is an open-source SillyTavern extension that provides a WeChat-call-style full-screen voice conversation experience. Tap the floating **📞 Voice Call** button, press and hold to talk, release to send, and the character answers with **Tavern Breeze realtime streaming TTS** while text is generated. It supports **bring-your-own ASR models**: choose *Custom OpenAI-compatible ASR* and fill your own Base URL, API key and model name, or use the local SillyTavern Whisper endpoint; no Pixel Tavern account or launcher is required. The zero-config defaults are **`tavern-asr`** and **`tavern-tts-breeze`** (realtime WebSocket), with sentence-by-sentence streaming, barge-in interruption, live captions, resizable caption box, and automatic sync fallback. Bundled by default in **[Tavern Launcher](https://launch.deepseektavern.com/) v3.2.4+** and works with **[Pixel Tavern](https://chat.xstavern.com/)** accounts. Licensed under MIT.

---

## 📄 License

[MIT](LICENSE) © 2026 [leigegehaha01](https://github.com/leigegehaha01)

欢迎提交 Issue 与 Pull Request，一起把酒馆实时语音体验做得更好。
