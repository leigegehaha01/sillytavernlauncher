<div align="center">

# 🎙️ 语音输入 · ASR Voice Input

**SillyTavern 语音转文字扩展（SillyTavern ASR Plugin）**：点击麦克风说话，自动识别成文字填入酒馆输入框。  
默认调用**酒馆专属大模型 `tavern-asr`**，也可切换酒馆本地 Whisper、OpenAI 兼容 ASR 或浏览器 Web Speech。

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![SillyTavern](https://img.shields.io/badge/SillyTavern-1.19.x-7c3aed)](https://github.com/SillyTavern/SillyTavern)
[![Version](https://img.shields.io/badge/version-1.0.0-e5b65b)](https://github.com/leigegehaha01/tavern-voice-input/releases)
[![Tavern Launcher](https://img.shields.io/badge/酒馆一键启动器-官网-e5b65b)](https://launch.deepseektavern.com/)
[![Pixel Tavern](https://img.shields.io/badge/像素酒馆-在线注册-07c160)](https://chat.xstavern.com/)
[![Tavern API](https://img.shields.io/badge/酒馆专属大模型-deepseektavern.com-2563eb)](https://deepseektavern.com/)

[酒馆一键启动器](https://launch.deepseektavern.com/) · [启动器下载](https://launch.deepseektavern.com/download.html) · [像素酒馆在线注册](https://chat.xstavern.com/) · [酒馆专属大模型](https://deepseektavern.com/) · [语音通话插件](https://github.com/leigegehaha01/tavern-realtime-voice-chat)

</div>

---

## ✨ 这个插件是什么

**语音输入（ASR Voice Input）** 是一个开源的 SillyTavern 扩展，为酒馆输入框增加语音转文字能力，适合：

- 不想打字时直接用语音聊天、和角色对话
- 文字创作、写长段设定 / 提示词时口述输入
- 手机端、桌面端都可用的免打字输入方式
- 需要中文语音识别、也支持英文与自动检测语言

识别结果会填入酒馆输入框，**可以先修改再发送**，也可以开启「识别后自动发送」。

> 💡 推荐搭配 **[酒馆一键启动器 Tavern Launcher](https://launch.deepseektavern.com/)** 使用：启动器 v3.2.4 及以上版本已**内置本插件并默认安装**，登录像素酒馆账号后自动配置 `tavern-asr`，无需手动填写 API Key。
>
> 🧩 **独立使用 / 自定义 ASR 模型**：不通过酒馆一键启动器、没有像素酒馆账号也能使用本插件。打开插件 **⚙ 设置** → ASR 来源选择「**自定义 OpenAI 兼容 ASR（自行配置接口与模型）**」，填写你的接口地址 Base URL、API Key 与模型名即可使用你自己的 ASR 模型；也支持酒馆本地 Whisper 与浏览器 Web Speech，完全不需要像素酒馆默认模型。

---

## 🖼️ 界面预览

![语音输入设置面板](docs/settings.png)

---

## 🚀 核心功能

- 🎙 **一键录音 / 停止**：输入框右侧新增麦克风按钮，点击开始录音，再次点击停止识别
- 📊 **录音状态条**：显示录音时长、实时音量条，可点击「取消」放弃本次录音
- 📝 **填入输入框**：默认识别完成后填入 `#send_textarea`，可继续编辑后手动发送
- ⚡ **自动发送选项**：设置中可开启「识别后自动发送」
- 🎧 **多 ASR 来源**：酒馆专属大模型 `tavern-asr`（默认）、酒馆本地 Whisper、OpenAI 兼容接口、浏览器 Web Speech
- 🎚 **麦克风设备选择**：可选择系统默认或指定输入设备，支持刷新设备列表
- 🌐 **语言切换**：中文 / English / 自动检测
- ⌨️ **快捷键**：默认 `Ctrl + Shift + M`，可在设置中修改或关闭
- 🛡 **兼容录音模式**：遇到浏览器 / Edge / 移动端录音音量过低时自动切换兼容模式并给出诊断提示
- 🎨 **跟随酒馆主题**：界面样式自动适配 SillyTavern 当前主题（包括像素酒馆主题）

---

## 📥 安装方法

### 方式一：通过酒馆一键启动器使用（推荐，零配置）

1. 打开 **[酒馆一键启动器官网](https://launch.deepseektavern.com/)** 下载安装桌面端（Windows / macOS）或 Android 手机版
2. 启动器 **v3.2.4 及以上版本** 已内置 `tavern-voice-input` 与 `tavern-realtime-voice-chat` 两个插件，首次启动会自动复制到酒馆用户扩展目录
3. 运行酒馆后刷新页面，输入框右侧就会出现 🎙 按钮
4. 在 **[像素酒馆](https://chat.xstavern.com/)** 注册 / 登录账号（同一个账号也可登录 **[酒馆专属大模型网站](https://deepseektavern.com/)**），启动器会自动配置 `tavern-asr` 所需的密钥
5. 点击 🎙 说话即可

> 还没有账号？前往 **[chat.xstavern.com](https://chat.xstavern.com/)** 注册像素酒馆账号；也可以直接访问 **[deepseektavern.com](https://deepseektavern.com/)** 注册 / 登录酒馆专属大模型网站，在控制台创建 API Key 填入插件设置。

### 方式二：在 SillyTavern 中通过 Git 安装

1. 打开 SillyTavern → **Extensions（扩展）** → **Install Extension（安装扩展）**
2. 粘贴本仓库地址：
   ```text
   https://github.com/leigegehaha01/tavern-voice-input
   ```
3. 安装完成后刷新酒馆页面即可生效

### 方式三：手动安装

将本仓库文件放入 SillyTavern 用户扩展目录：

```text
<SillyTavern 数据目录>/default-user/extensions/tavern-voice-input/
├── manifest.json
├── index.js
├── lib.js
├── style.css
├── LICENSE
└── README.md
```

刷新 SillyTavern 页面。桌面端 / Android 端使用手动安装时，需要在插件设置里填写 **酒馆专属大模型 API Key**（从 [deepseektavern.com](https://deepseektavern.com/) 获取）作为直连备用；或为酒馆服务端添加 `/api/speech/tavern-transcribe` 代理（启动器内置酒馆会自动完成）。

---

## 🎯 使用方法

1. 在酒馆中打开任意角色聊天
2. 点击输入框右侧的 **🎙 麦克风按钮** 开始录音
3. 说话时输入框上方会显示录音状态条、音量条和计时
4. 再次点击 🎙（或按快捷键 / 点击「停止」）结束录音并自动识别
5. 识别文字会填入输入框，检查 / 修改后发送；或开启「自动发送」直接发送
6. 点击输入框右侧的 **⚙ 齿轮** 打开设置面板

---

## 🧠 ASR 来源详解

设置面板中的「ASR 来源」支持四种模式：

### 1. 酒馆专属大模型 · `tavern-asr`（默认，推荐）

- 使用酒馆专属大模型网站 `https://deepseektavern.com/v1/audio/transcriptions`
- 模型：`tavern-asr`
- 默认通过酒馆本地服务端代理 `/api/speech/tavern-transcribe` 调用：**密钥由服务端读取并注入，不会出现在浏览器前端**
- 在酒馆一键启动器中，登录像素酒馆账号后即自动可用，无需填写 Key
- 如果代理不可用，可以在设置中填写**酒馆专属大模型 API Key** 作为直连备用（仍是直连 `deepseektavern.com`）
- 需要登录 **[酒馆专属大模型网站 / 像素酒馆](https://deepseektavern.com/)** 获取账号与密钥

### 2. 酒馆本地 Whisper

- 调用 SillyTavern 服务端 `/api/speech/recognize`
- 可选 `Xenova/whisper-tiny`（最快）、`Xenova/whisper-base`（推荐）、`Xenova/whisper-small`（更准但慢）
- 首次使用需要下载模型；国内网络可使用 HuggingFace 镜像（启动器内置酒馆已默认配置 `https://hf-mirror.com/`，也可用环境变量 `TAVERN_HF_ENDPOINT` 覆盖）
- 全程本地离线识别，不消耗在线 API 额度

### 3. OpenAI 兼容 ASR 接口

- 填写接口地址（Base URL，例如 `https://api.openai.com/v1`）、API Key、模型名
- 请求 `{Base URL}/audio/transcriptions`，兼容标准 OpenAI Audio Transcriptions 协议

### 4. 浏览器语音识别（Web Speech API）

- 使用 Chrome / Edge / Safari 自带语音识别
- 不需要上传音频，但依赖浏览器与网络服务
- 不支持的环境会提示改用 `tavern-asr` 或本地 Whisper

---

## ⚙️ 设置项说明

| 设置项 | 默认值 | 说明 |
|---|---|---|
| ASR 来源 | 酒馆专属大模型 · `tavern-asr` | 可切换：酒馆专属大模型 / **自定义 OpenAI 兼容 ASR** / 酒馆本地 Whisper / 浏览器 Web Speech |
| 模型 | `tavern-asr` | 酒馆专属大模型 ASR 模型名 |
| API Key（备用） | 空 | 代理不可用时直连 `deepseektavern.com`；已登录启动器时可留空 |
| Whisper 模型 | `Xenova/whisper-base` | 本地 Whisper 模型大小 |
| 识别语言 | 中文 | 中文 / English / 自动检测 |
| 麦克风设备 | 系统默认麦克风 | 选择具体输入设备，可刷新设备列表 |
| 识别后 | 填入输入框（可继续编辑） | 可改为识别后自动发送 |
| 最长录音 | 60 秒 | 单次录音自动停止上限 |
| 键盘快捷键 | 开启，`Ctrl+Shift+M` | 可自定义按键组合或关闭 |

设置保存在 `extension_settings['tavern-voice-input']`，随酒馆设置自动保存。

---

## 🔐 权限、隐私与安全

- **麦克风权限**：浏览器需允许当前页面使用麦克风（`localhost` / `https`）；酒馆一键启动器桌面端与 Android 端已声明麦克风权限并在系统 / WebView 中授权
- **音频去向**：音频只会发送到你选择的 ASR 来源（酒馆专属大模型网站 / 本地酒馆服务 / 你填写的 OpenAI 兼容地址 / 浏览器识别）
- **密钥安全**：默认路径通过酒馆服务端代理读取密钥，前端页面不会暴露酒馆 API Key
- **本地优先**：插件代码完全开源（MIT），可在本仓库逐行审查，不含追踪、统计或第三方广告代码
- **语音通话联动**：如果你同时使用 [语音通话插件](https://github.com/leigegehaha01/tavern-realtime-voice-chat)，两个插件各自独立安装、互不依赖

---

## 🧩 兼容性

| 环境 | 支持情况 |
|---|---|
| SillyTavern 1.19.x | ✅ 推荐版本（随启动器内置 1.19.1） |
| 酒馆一键启动器桌面端（Windows / macOS） | ✅ v3.2.4+ 内置默认安装，麦克风权限已配置 |
| 酒馆一键启动器 Android 版 | ✅ v3.2.4+ 内置默认安装，已适配麦克风与 WebView 授权 |
| Chrome / Edge / Safari | ✅ 支持 MediaRecorder 与 WebAudio |
| Firefox | ⚠️ 基础录音可用；Web Speech 识别支持有限，建议使用 `tavern-asr` 或本地 Whisper |

---

## ❓ 常见问题 FAQ

**Q：点击麦克风没有声音 / 提示「没有检测到麦克风声音（音量过低）」？**  
A：先检查浏览器与系统麦克风权限；在设置中选择正确的麦克风设备。插件会在首次检测到音量过低时自动启用「兼容录音模式」，请再试一次。桌面端需允许系统「隐私与安全性 → 麦克风」；Android 首次使用时请允许麦克风权限。

**Q：我没有像素酒馆账号，也不想用酒馆一键启动器，可以自己配置 ASR 模型吗？**  
A：可以。打开插件设置 → 「ASR 来源」选择「自定义 OpenAI 兼容 ASR（自行配置接口与模型）」→ 填写你的 Base URL（例如 `https://api.openai.com/v1`、自建 faster-whisper / FunASR / Whisper 服务地址）、API Key 和模型名，之后识别请求会直接发往你的接口，不会调用像素酒馆或酒馆专属大模型。也可以选择酒馆本地 Whisper 或浏览器语音识别。

**Q：提示「酒馆专属大模型 ASR 调用失败 / 未找到 API Key」？**  
A：请确认已使用 [酒馆一键启动器](https://launch.deepseektavern.com/) 登录像素酒馆账号，或在 [deepseektavern.com](https://deepseektavern.com/) 获取 API Key 填入设置里的「API Key（备用）」。也可以暂时切换为本地 Whisper 或浏览器识别。

**Q：第一次识别很慢？**  
A：`tavern-asr` 首次识别需要联网建立请求；本地 Whisper 首次需要下载模型。后续识别会明显变快。`tavern-asr` 在正常网络下通常几秒内返回。

**Q：识别出来是繁体字或错字？**  
A：可以在设置里切换语言为「中文」或「自动检测」，或改用 `whisper-small` / OpenAI 兼容接口。口齿清晰、靠近麦克风会显著提升准确率。

**Q：如何配合像素酒馆与酒馆一键启动器使用？**  
A：在 **[chat.xstavern.com](https://chat.xstavern.com/)** 注册像素酒馆账号 → 下载安装 **[酒馆一键启动器](https://launch.deepseektavern.com/download.html)** → 登录后启动酒馆，插件即已内置并自动配置好 `tavern-asr`。

**Q：插件会上传我的聊天内容吗？**  
A：不会。插件只处理你按住麦克风时录制的音频片段，并按你选择的 ASR 来源进行识别；聊天内容仍由 SillyTavern 自己保存。

---

## 🔗 相关项目与官方入口

| 项目 | 说明 | 链接 |
|---|---|---|
| 🏮 **像素酒馆** | 在线 AI 角色扮演酒馆，注册登录即可聊天，支持角色卡集市、世界书、正则、预设、TTS 与生图 | [chat.xstavern.com](https://chat.xstavern.com/) |
| 🚀 **酒馆一键启动器** | 内置 SillyTavern 1.19.1 的桌面 / Android 启动器（v3.2.4+ 内置本插件） | [launch.deepseektavern.com](https://launch.deepseektavern.com/) · [下载](https://launch.deepseektavern.com/download.html) |
| 🧠 **酒馆专属大模型** | 注册 / 登录、获取 API Key、查看模型定价与 token 消耗；`tavern-asr`、`tavern-tts-breeze` 等模型入口 | [deepseektavern.com](https://deepseektavern.com/) · [找回密钥](https://deepseektavern.com/reset) |
| 📞 **语音通话插件** | 微信电话式实时语音对话扩展：按住说话 + 实时流式语音回答 | [tavern-realtime-voice-chat](https://github.com/leigegehaha01/tavern-realtime-voice-chat) |
| 🐙 **启动器 GitHub** | 酒馆一键启动器开源仓库 | [leigegehaha01/sillytavernlauncher](https://github.com/leigegehaha01/sillytavernlauncher) |

---

## 🛠️ 项目结构

```text
tavern-voice-input/
├── manifest.json   # SillyTavern 扩展清单
├── index.js        # UI、录音流程、设置与快捷键
├── lib.js          # 音频转码 / ASR 请求 / Web Speech 工具库
├── style.css       # 状态条与设置面板样式（适配酒馆主题）
├── docs/           # 界面预览图
├── LICENSE         # MIT
└── README.md
```

## 🌐 English Overview

**ASR Voice Input** is an open-source SillyTavern extension that turns speech into text directly in the chat input box. You can bring **your own ASR model** (any OpenAI-compatible `/audio/transcriptions` endpoint with your own Base URL, API key and model name), or use the local Whisper server endpoint / browser Web Speech API. The **Tavern ASR model (`tavern-asr`)** from [deepseektavern.com](https://deepseektavern.com/) is just the zero-config default when using **[Tavern Launcher](https://launch.deepseektavern.com/) v3.2.4+** / **[Pixel Tavern](https://chat.xstavern.com/)**; standalone users are not required to use it.

Features: one-click recording & stop, live audio meter, device selector, language selection, auto-send option, keyboard shortcut, Edge/mobile compatible recording mode, theme-aware UI. Licensed under MIT.

---

## 📄 License

[MIT](LICENSE) © 2026 [leigegehaha01](https://github.com/leigegehaha01)

欢迎提交 Issue 与 Pull Request，让酒馆语音输入更好用。
