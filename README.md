<div align="center">

<img src="assets/logo.png" alt="酒馆一键启动器 Tavern Launcher" width="112" />

# 酒馆一键启动器 Tavern Launcher

**专为 SillyTavern 打造的跨平台桌面 / 移动客户端：内置 SillyTavern 1.19.1，一键启动 · 深度集成像素酒馆生态 · 支持手机本机运行 SillyTavern（无需 Termux）**

一键启动 **内置 SillyTavern 1.19.1**，自动配置酒馆专属大模型、TTS、生图与主题皮肤；内置角色卡集市、常用插件一键安装、多 API 供应商管理与版本管理。

[![Version](https://img.shields.io/badge/version-3.2.8-e5b65b?style=for-the-badge)](https://github.com/leigegehaha01/sillytavernlauncher/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Android%20%7C%20iOS-1e7a46?style=for-the-badge)](#-下载安装)
[![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue?style=for-the-badge)](LICENSE)
[![Website](https://img.shields.io/badge/官网-launch.deepseektavern.com-c0392b?style=for-the-badge)](https://launch.deepseektavern.com/)

[官网](https://launch.deepseektavern.com/) · [功能详解](https://launch.deepseektavern.com/features.html) · [手机版（免 Termux）](https://launch.deepseektavern.com/mobile.html) · [像素酒馆专题](https://launch.deepseektavern.com/pixel-tavern.html) · [酒馆专属大模型](https://launch.deepseektavern.com/deepseek-tavern.html) · [酒馆中文 Wiki](https://launch.deepseektavern.com/wiki.html) · [更新历史](https://launch.deepseektavern.com/changelog.html) · [下载页](https://launch.deepseektavern.com/download.html) · [手机历史版本](https://launch.deepseektavern.com/mobile-history.html)

</div>

![圣诞特别版开屏动画](assets/screenshots/splash.png)

> 🧩 **v3.2.8 · 修复内置预设导入（2026-12-30）**
>
> 💳 **v3.2.7 · 修复内嵌支付渠道（2026-12-25）**
>
> 💳 **v3.2.6 · 新增内嵌支付渠道（2026-12-25）**
>
> 🧩 **v3.2.5 · 语音插件支持用户自由配置 ASR 模型（2026-12-23）**：两个语音插件都支持独立使用，不再强制依赖酒馆专属大模型 / 像素酒馆默认模型。语音输入在设置中选择「自定义 OpenAI 兼容 ASR」填写自己的 Base URL、API Key 与模型名即可使用自己的 ASR 模型（也支持酒馆本地 Whisper / 浏览器识别）；语音通话在 ⚙ 语音设置中同样可切换自定义 OpenAI 兼容 ASR（Base URL / API Key / 模型名）或酒馆本地 Whisper，并支持自定义 TTS（Breeze）模型名。同步更新两个 MIT 开源插件仓库与官网语音插件专题页（https://launch.deepseektavern.com/plugins.html）。
>
> 🎙️ **v3.2.4 · 语音输入 + 微信通话式语音对话插件（2026-12-22）**：启动器桌面端与 Android 内置两个新语音插件并默认安装。**语音输入**：按住麦克风说话，默认调用酒馆专属大模型 `tavern-asr` 转成文字填入输入框，方便聊天与文字创作；**语音通话**：微信电话式全屏界面，点击「语音通话」接通后按住说话、松开发送，角色通过 `tavern-tts-breeze` 实时 WebSocket 语音边生成边回答，支持随时打断、实时字幕、通话计时与可拖动放大的字幕文本框。同步补齐酒馆服务端 ASR / Breeze 会话代理、HuggingFace 镜像、Android 麦克风权限与移动端适配；桌面端与 Android 同步更新。
>
> 🛠️ **v3.2.3 · 修复 UI 美化主题不生效（2026-12-22）**：修复桌面端与 Android 应用 UI 美化主题后 SillyTavern 界面不变的问题。ST 1.19 页面加载时只读取 `settings.json → power_user` 中的色值、`custom_css` 等主题字段，不会按主题名反查主题文件；现在应用主题时会把主题 JSON 全量字段合并进 `power_user`，用 ST 默认 settings 模板补齐旧版最小配置，并在桌面端启动 / Android 启动 SillyTavern 前自动同步；像素酒馆登录自动应用主题同样修复。
>
> 🎨 **v3.2.2 · UI 美化主题中心 + 默认像素酒馆主题（2026-12-22）**：桌面端侧边栏新增「UI 美化」、Android 手机端底部导航新增「美化」标签页。内置 **12 套酒馆 UI 美化包**（像素酒馆、星夜漫游、傍晚、可爱捏、情人节主题、爱莉希雅、白、线条小狗、蒸汽波 梦核、赛博朋克、闪亮冬季、雾霾蓝，共 18 个主题样式），附真实预览图，支持同包多款式选择。全新制作 **像素酒馆风格 UI 主题**（深色像素网格背景、金色描边、方形像素边框、金色 / 蓝色聊天气泡、酒馆金色按钮与输入框）并设为 **默认加载主题**；应用主题时写入 `default-user/themes/` 并同步 `settings.json` 当前主题（重启或刷新 SillyTavern 后生效），所有内置主题也会一并安装到酒馆主题列表。
>
> 🔧 **v3.2.1 · 像素酒馆登录修复（2026-12-22）**：修复桌面端与 Android 手机端登录像素酒馆账号失败的问题（服务端把登录设备数上限提升到 128）；登录失败时按服务端返回明确提示（设备数量已达上限 / 登录过于频繁 / 用户名或密码错误），不再一律显示「账号或密码错误」；「酒馆账户」登录页提示更新：同一账号密码可登录「酒馆专属大模型网站」查看 token 消耗和模型定价（https://deepseektavern.com ，找回密钥 https://deepseektavern.com/reset）；启动器内置「酒馆助手（TavernHelper）」扩展，首次启动自动安装到 SillyTavern 用户扩展目录（默认安装，已安装则不覆盖）。

> 📱 **v3.2.0 · 手机端优化 + 应用内自动更新（2026-12-17）**：桌面端与 Android 同步升级 3.2.0。Android 手机端优化 UI：底部导航「集市」更名「角色卡集市」、集市筛选紧凑复选框；启动页新增 **「关闭 SillyTavern」按钮**（独立 `:tavern` 服务进程，关闭后主界面存活、再次启动重新初始化）；顶部 Logo 就绪后 **绿色涟漪 + 绿色「酒馆已启动」胶囊**；退出应用移至启动页底部并新增 **「检查应用更新」**；版本页新增 **在线拉取 SillyTavern 历史版本**（内置 1.19.1 + 在线 1.19.0 / 1.18.0 / 1.17.0，拉取后弹窗询问是否替换本地：是→关闭并切换 / 否→保留版本列表稍后切换，各版本可切换启动）。
>
> 🔄 **应用内自动更新（桌面 + 手机）**：启动后检测官方 `update.json`（失败回退 GitHub），发现新版本 → 自动下载（流式进度）→ SHA256 校验 → Windows 静默 `/S` 安装并退出、macOS 自动替换 `.app` 并重启（失败打开 DMG）、Android 通过 `FileProvider` 拉起系统安装界面；支持手动重试、去官网手动下载、稍后提醒。
>
> 🎄 **桌面端 v3.2.0**：新增应用内自动更新命令与弹窗（`AppUpdateModal`），设置页检查更新继续可用；重新打包 Windows x64 / ARM64、macOS arm64 / x64；保留 v3.0.0 / v3.1.1 全部能力。
>
> 📱 **手机本机运行**：Android 安装 APK 即可在手机本机直接运行 SillyTavern 1.19.1，**无需 Termux、无需命令行、无需配置 Node.js / Git**；历史版本（v3.1.1 手机端增强版、v3.1.0 Beta、v3.0.0 稳定版简化版）可在 [手机历史版本下载页](https://launch.deepseektavern.com/mobile-history.html) 获取。
>
> 💳 **角色卡下载 / 导入规则（桌面端 + Android v3.2.0）**：需先登录像素酒馆账号，并且像素酒馆账户余额 **大于 3 元** 才能下载或导入角色卡；余额不足时会弹窗提示前往像素酒馆充值，并明确说明 **角色卡本身不收费**，充值金额仅用于 SillyTavern 聊天时消耗模型 Token，不会因下载或导入角色卡额外扣费。

---

## 目录

- [下载安装](#-下载安装)
- [核心特性一览](#-核心特性一览)
- [界面预览](#-界面预览)
- [手机版：免 Termux 手机本机运行 SillyTavern](#-手机版免-termux-手机本机运行-sillytavern)
- [酒馆专属大模型与酒馆中文 Wiki](#-酒馆专属大模型与酒馆中文-wiki)
- [功能详解](#-功能详解)
  - [1. 一键启动与内置 SillyTavern](#1-一键启动与内置-sillytavern)
  - [2. 像素酒馆深度集成](#2-像素酒馆深度集成)
  - [3. 角色卡集市](#3-角色卡集市)
  - [4. 多 API 供应商连接](#4-多-api-供应商连接)
  - [5. SillyTavern 自动集成（API / TTS / 生图 / 主题）](#5-sillytavern-自动集成api--tts--生图--主题)
  - [6. 常用插件一键安装](#6-常用插件一键安装)
  - [7. SillyTavern 版本管理](#7-sillytavern-版本管理)
  - [8. 我的角色卡 / 世界书 / 预设 / 扩展](#8-我的角色卡--世界书--预设--扩展)
  - [9. 角色卡制作 Build 与 Wiki](#9-角色卡制作-build-与-wiki)
  - [10. 手机版：免 Termux 手机本机运行 SillyTavern](#10-手机版免-termux-手机本机运行-sillytavern)
  - [11. 圣诞特别版与主题美化](#11-圣诞特别版与主题美化)
  - [12. 桌面端工具与安全](#12-桌面端工具与安全)
- [技术栈与项目结构](#-技术栈与项目结构)
- [从源码构建](#-从源码构建)
- [更新历史](#-更新历史)
- [致谢与许可](#-致谢与许可)

---

## 📥 下载安装

> 所有版本均发布在 [GitHub Releases](https://github.com/leigegehaha01/sillytavernlauncher/releases/latest)；官网 [下载页](https://launch.deepseektavern.com/download.html) 与 [手机历史版本](https://launch.deepseektavern.com/mobile-history.html) 提供各平台安装包与历史版本下载。所有安装包统一发布在 GitHub Releases（见下方文件列表）。

| 平台 | 架构 | 文件 | 说明 |
|---|---|---|---|
| **Windows** | x64 | `Tavern-Deepseek-3.2.1-windows-x64-setup.exe` | Windows 10/11 常规电脑首选 |
| **Windows** | ARM64 | `Tavern-Deepseek-3.2.1-windows-arm64-setup.exe` | 骁龙本等 ARM64 Windows |
| **macOS** | Apple Silicon | `Tavern-Deepseek-3.2.1-macos-arm64.dmg` | M 系列芯片 |
| **macOS** | Intel | `Tavern-Deepseek-3.2.1-macos-x64.dmg` | Intel Mac |
| **Android** | arm64-v8a | `Tavern-Deepseek-3.2.1-android-arm64.apk` | v3.2.0 最新版；另有 `.aab` 供 Google Play；旧版见 [手机历史版本](https://launch.deepseektavern.com/mobile-history.html)（含 v3.1.1、v3.1.0 Beta、v3.0.0 稳定版简化版） |
| **iOS** | arm64 | `Tavern-Deepseek-3.0.0-ios-unsigned.ipa` | 约 150 MB，已编译 ad-hoc 签名未签名 IPA，需自签 / 开发者证书，详见 [mobile/README.md](mobile/README.md) |

- Windows 安装包内置 WebView2 引导，安装后自动包含内置 SillyTavern 1.19.1 与全部预设/资源。
- macOS 首次打开如提示“已损坏”，可执行 `xattr -rd com.apple.quarantine "/Applications/Tavern Deepseek.app"` 或运行 `scripts/fix-macos.sh`。
- 移动端说明：[mobile/README.md](mobile/README.md)。

---

## ✨ 核心特性一览

| 模块 | 能力 |
|---|---|
| 🍺 **一键启动** | 内置 SillyTavern 1.19.1 + Node.js 运行时 + 依赖，安装即可用；无需配环境、无需命令行 |
| 🎆 **像素酒馆集成** | 同一账号登录像素酒馆 / 酒馆专属大模型；自动创建 `launch-tavern-chat` 密钥并配置 ST；内置网页端窗口；专属主题皮肤 |
| 🃏 **角色卡集市** | 原创 + 公开角色卡（900+ 张）、预设/世界书/正则资源；查看全部介绍、下载 PNG+JSON、一键导入四件套、取消导入 |
| 🔌 **多 API 供应商** | OpenAI Chat Completions / OpenAI Responses / Anthropic Messages / Google Gemini；添加、测试、获取模型、一键切换并应用 |
| ⚙️ **自动集成** | 聊天 API、TTS（tavern-speech-2.8-turbo）、图片生成（gpt-image-2.6-flare 等）、像素酒馆主题；启动酒馆时自动重应用 |
| 🧩 **常用插件** | 内置 11 个高人气 SillyTavern 扩展，一键下载安装（用户扩展 / 全局扩展）；「酒馆助手」随启动器内置并默认安装 |
| 🕰️ **版本管理** | 内置版本 + GitHub 在线拉取 / 本地版本；切换版本后配置、角色卡、API 自动落到选中版本 |
| 🧠 **预设上限统一** | 内置 ST 所有预设统一上下文 1M（1,000,000）、最大回复 2w（20,000），开启解锁上下文 |
| 📱 **Android / iOS** | Android v3.2.0 手机本机运行 SillyTavern（一键关闭 SillyTavern、绿色涟漪与「酒馆已启动」、在线拉取历史版本 1.19.0 / 1.18.0 / 1.17.0、应用内自动更新，以及角色卡集市、账号直连模型、多 API、我的资源、插件管理、多版本管理、开屏动画与活动通知）；iOS v3.0.0；同时推荐在线像素酒馆一键直达 |
| 🎄 **圣诞特别版** | 像素风雪夜开屏动画、全屏飘雪、圣诞帽 / 彩灯 / 圣诞横幅 |

---

## 🖼️ 界面预览

| 一键启动（Windows） | 角色卡集市 |
|---|---|
| ![首页](assets/screenshots/home.png) | ![集市](assets/screenshots/market.png) |

| Android 本地版 | 手机端 SillyTavern | 在线像素酒馆 |
|---|---|---|
| ![Android 首页](assets/screenshots/mobile-home.png) | ![手机 ST](assets/screenshots/mobile-st.png) | ![在线像素酒馆](assets/screenshots/mobile-pixel.png) |

---

## 🔍 功能详解

### 1. 一键启动与内置 SillyTavern

- 内置 **SillyTavern 1.19.1** 完整源码与 `node_modules`（无需联网安装依赖），内置 **Node.js 22.12.0** 运行时，Windows / macOS 解压即用。
- 首页一键启动 / 停止 SillyTavern，自动检测端口占用、仅清理自身 `server.js` 进程，避免误杀。
- 自动写入默认配置（`dataRoot`、`configPath`），支持 **全局数据模式** 与 **当前版本独立数据模式**。
- 默认自动连接 API（`power_user.auto_connect = true`），打开 SillyTavern 不会再出现「未连接到 API！」。
- 默认中文界面：自动给 SillyTavern 打上 `zh-cn` 默认语言补丁，并在进入后默认中文。
- 自动应用「像素酒馆」SillyTavern 主题皮肤（深色酒馆金配色）。
- 内置预设与角色卡资源，开箱即用；首启自动配置内置版本，旧版内置版本自动迁移。

### 2. 像素酒馆深度集成

像素酒馆（[chat.xstavern.com](https://chat.xstavern.com/)）与酒馆专属大模型（[deepseektavern.com](https://deepseektavern.com/)）是同一账号体系：

- **统一登录**：在启动器「API 连接」页登录像素酒馆账号，同时完成像素酒馆网页端 + 酒馆专属大模型（New API）登录。
- **自动密钥**：登录后自动查找 / 创建名为 `launch-tavern-chat` 的令牌（与网页端注册生成的 `open-tavern-chat` 区分开），获取完整 `sk-` 密钥并写入供应商配置。
- **登录即用**：登录后无需填写 API 地址与密钥，直接选择酒馆专属模型（默认推荐 **OOC · 破限模式** `deepseek-tavern-v2-pro-ooc`，可选 Pro / Low / XHigh），点击「应用此模型到 SillyTavern」即可。
- **在线酒馆入口**：侧边栏「在线酒馆-像素酒馆」打开内置网页窗口直接进入像素酒馆；「像素酒馆介绍」页提供全面介绍、功能介绍、B 站介绍视频、客户端下载。
- **预设上限统一**：所有预设与当前设置上下文长度统一 **1,000,000（1M）**、最大回复 **20,000（2w）**，避免思考过长吃掉正文。
- **TTS / 生图自动配置**：自动将 `tavern-speech-2.8-turbo`（OpenAI 兼容 TTS，音色 `female-tianmei` 等）与 `gpt-image-2.6-flare` 等生图模型写入 SillyTavern，并给内置 ST 打上「自定义生图端点」补丁。
- **主题皮肤**：自动安装「像素酒馆」主题，视觉风格与 chat.xstavern.com 一致。
- **在线像素酒馆**：手机 / 桌面均可直接进入在线像素酒馆，功能与本地版一致，注册登录即可使用。

### 3. 角色卡集市

- **原创角色卡 / 公开角色卡** 双来源切换，支持分类、系列、标签、NSFW、搜索、按热度 / 下载量排序、分页（原创 900+ 张，公开 4000+ 张）。
- **资源库**：集市内预设、世界书、正则资源一键导入 SillyTavern。
- **角色卡详情**：封面、作者、标签、评分、下载量、系列、资源数量统计。
- **查看全部介绍**：完整展示角色卡全部描述（description / 性格 / 场景 / 开场白 / 对话示例 / 系统提示词 / 历史后指令 / 作者备注 / 备选开场白）、全部世界书条目、全部正则脚本、全部预设（模型参数、系统提示词、提示词条目）以及原始 JSON。
- **下载**：一键下载 `PNG 角色卡 + JSON` 到「下载/像素酒馆角色卡」目录。
- **一键导入**：角色卡 PNG + 世界书 + 正则 + 预设四件套导入当前选中的 SillyTavern 版本；世界书自动关联到角色卡，正则写入 ST 正则扩展并启用，预设写入 OpenAI Settings 并激活。
- **导入状态管理**：已导入的卡显示「已导入」标记与「取消导入」按钮；取消导入会删除角色卡、世界书、预设与新增正则并清除记录；重复导入会被阻止；历史导入也会按文件名识别。
- **性能优化**：SQLite 本地导入记录、JSON/PNG 并发下载、共享 HTTP 客户端、`OnceCell` 去重缓存；打开详情后台预加载，查看 / 下载 / 导入共享缓存；导入成功后提示刷新 SillyTavern 前端。

### 4. 多 API 供应商连接

- 支持 4 种 API 格式：
  - **OpenAI Chat Completions**（DeepSeek、OpenRouter、自定义中转等）
  - **OpenAI Responses**（新版 Response API）
  - **Anthropic Messages**（Claude 及兼容代理）
  - **Google Gemini**
- 多供应商管理：添加 / 编辑 / 删除、设置 Base URL、API Key、模型名、格式；测试连接、获取模型列表、设为当前使用、一键应用到 SillyTavern。
- 登录像素酒馆后自动使用 `launch-tavern-chat` 密钥创建「酒馆专属大模型」供应商，无需手填 API 与密钥；仍可随时切换到自己配置的其他 API。
- 供应商配置持久化在 `providers.json`（0600 权限），并同步旧版 `secrets.json` 逻辑。

### 5. SillyTavern 自动集成（API / TTS / 生图 / 主题）

- 「SillyTavern 自动集成」卡片位于 API 连接页：**未登录时灰显锁定**，登录像素酒馆账号后自动激活。
- 可配置：
  - 启动酒馆时自动应用聊天 API（酒馆专属大模型优先）
  - 自动配置 TTS 语音合成模型 / 默认音色
  - 自动配置图片生成模型
  - 应用「像素酒馆」主题皮肤
- 每次启动酒馆前自动重新应用设置；同时自动写入：
  - `secrets.json`：`api_key_custom`、`api_key_custom_openai_tts`、`api_key_openai`
  - `settings.json`：`oai_settings`（聊天源、模型、预设参数、1M 上下文 / 2w 回复）、TTS、SD、主题
  - 所有 `OpenAI Settings/*.json` 预设统一为 1M / 2w
  - 内置 ST 补丁：自定义生图端点、生图模型列表、默认中文

### 6. 常用插件一键安装

内置 11 个常用 SillyTavern 扩展（其中「酒馆助手」随启动器内置、默认自动安装），点击即可下载并安装到当前选中的酒馆版本（可勾选安装为全局扩展）：

| 插件 | 说明 | 分类 |
|---|---|---|
| **酒馆助手（TavernHelper）** | 前端界面渲染、脚本、变量与 ST API 增强（内置、默认安装） | 功能增强 |
| **EchoChamber** | 观众反应：为剧情生成 AI 观众弹幕式反应，增加沉浸感 | 玩法扩展 |
| **Horae 时光记忆** | 记忆增强：长对话记忆检索与时间线管理 | 记忆增强 |
| **Summaryception** | 自动摘要记忆：分层总结长对话，节省上下文 | 记忆增强 |
| **Character Creator** | 用 LLM 辅助创建角色卡（人设 / 世界书 / 开场白） | 角色创作 |
| **Character Library** | 角色库管理：发现、整理、管理与切换角色卡 | 角色管理 |
| **Stepped Thinking** | 让角色分步思考后再回复，提升回复质量 | 对话增强 |
| **World Info Recommender** | 根据对话上下文智能推荐世界书条目 | 世界书 |
| **Pathweaver** | 把剧情变成冒险：路线选择与分支探索玩法 | 玩法扩展 |
| **Image Auto Generation** | 自动根据对话内容生成配图 | 图像生成 |
| **Chat Top Bar** | 官方扩展：聊天窗口顶部快捷操作栏 | 界面美化 |

- 用户扩展安装到 `default-user/extensions/`，全局扩展安装到 `public/scripts/extensions/third-party/`；自动检测已安装状态，支持 GitHub 加速代理。

### 7. SillyTavern 版本管理

- 内置 SillyTavern 1.19.1（默认）；支持从 GitHub Releases 拉取其他版本并部署到本地，也支持扫描 / 添加本地已有版本。
- 版本切换后，角色卡导入、API 配置、自动集成、预设上限等全部作用于当前选中的版本。
- 支持版本备份、日志查看、Node 兼容性检测与缺失依赖修复。

### 8. 我的角色卡 / 世界书 / 预设 / 扩展

- **我的角色卡**：浏览、搜索、导入 / 上传 PNG 角色卡、批量导入、预览角色详情、删除管理。
- **世界书**：查看 / 导入 / 编辑当前酒馆的世界书 JSON。
- **预设**：内置精选预设库 + 一键导入多个分类预设；支持全局预设 / 角色卡内置预设管理。
- **扩展管理**：查看、启用 / 禁用、删除已安装的 SillyTavern 扩展。
- **酒馆选项**：直接编辑 SillyTavern 配置（端口、监听、白名单、CORS、SSL、备份、缓存、限流、SSO 等）。

### 9. 角色卡制作 Build 与 Wiki

- **角色卡制作**：侧边栏直接打开 **Build（cardbuilder.xstavern.com）**，在线制作角色卡。
- **酒馆 Wiki**：内置 SillyTavern 中文 Wiki（[sillytaverncn.com](https://sillytaverncn.com/)）页面，也支持独立窗口打开。
- **教程**：聚合官方文档、模型配置、API 密钥、TTS、酒馆卡蒸馏、Wiki 等教程入口。
- **酒馆专属大模型**：余额 / 充值 / 令牌 / API Key 获取入口。

### 9.5 酒馆专属大模型与酒馆中文 Wiki

- **酒馆专属大模型（Tavern Deepseek）**：[deepseektavern.com](https://deepseektavern.com/) 为酒馆创作而生——DeepSeek Tavern V2 系列（low / pro / xhigh / OOC）与 GLM Tavern Pro V2（Beta）酒馆专属微调模型，同时汇聚 Claude Sonnet 5.5、GPT-6.1 sol / luna、Gemini 3 Pro / 3.1 Pro / 3.7 Flash 等全球顶尖创作模型；OpenAI 兼容接口，一个 API Key 全场景通用。
- **酒馆中文 Wiki**：[sillytaverncn.com](https://sillytaverncn.com/) 是 SillyTavern 中文文档与教程站，覆盖安装指南、快速开始、角色卡、世界书、预设、正则、API 接入、TTS、扩展插件、AI 跑团与像素酒馆玩法。官网新增 [酒馆大模型专题页](https://launch.deepseektavern.com/deepseek-tavern.html) 与 [酒馆 Wiki 导航页](https://launch.deepseektavern.com/wiki.html)。

### 10. 手机版：免 Termux 手机本机运行 SillyTavern

- **不需要 Termux**：Node.js 运行时 + SillyTavern 1.19.1 + 全部依赖已打包进 App，安装后点一下即可在手机本机启动，无需命令行、无需手动配置 Node / Git。
- **Android v3.2.0**：原生 Java + WebView + JNI 嵌入 **nodejs-mobile 18.20.4**；内置 SillyTavern 1.19.1 资源；SillyTavern 服务运行在独立 `:tavern` 进程；前台服务保持运行；支持本地数据 / 插件 / 自备 API；**优先应用内打开**本地 `127.0.0.1:11451`，浏览器打开会提示配置可能不生效。
- **Android v3.2.0 新功能**：🃏 底部导航「角色卡集市」更名、集市「已导入 / NSFW」紧凑自定义复选框；■ 启动页运行/启动中显示「关闭 SillyTavern」按钮（可停止/取消，关闭后独立服务进程退出、主界面存活，再次启动新建进程重新初始化并正常就绪）；🟢 顶部 Logo 就绪后绿色涟漪动画 + 绿色「酒馆已启动」胶囊提示；↩️ 退出应用按钮移至启动页底部并增加「↻ 检查应用更新」；🌐 版本页「在线拉取 SillyTavern 版本」卡片：内置 1.19.1 + 在线 1.19.0 / 1.18.0 / 1.17.0（手机适配完整包，约 130MB），显示下载进度与解压状态、下载后 SHA256 校验，完成后弹窗询问是否替换本地（是→如正在运行先关闭再切换；否→保留版本列表可稍后切换），各版本可切换启动；🔄 应用内自动更新（启动后约 4.2s 自动检查 `update.json`，主站失败回退 GitHub，发现新版本自动下载 → SHA256 校验 → 通过 `content://` FileProvider 拉起系统安装界面；可手动重试 / 去官网手动下载 / 稍后；启动页底部可手动检查）。
- **Android v3.1.1 功能（继续保留）**：🎄 手机适配圣诞开屏动画（桌面同款，含像素酒馆双 12 限时充值活动 200/8.5 折、500/8 折、1000+/7.5 折）· 📢 顶部滚动双 12 活动通知 · 🃏 角色卡集市（与桌面端同一集市：原创/公开角色卡、搜索/排序/筛选、详情/全部介绍、下载 PNG+JSON、一键导入角色卡+世界书+正则+预设）· 🔍 集市「已导入」筛选（查看 / 取消导入）· 📚 我的资源（已导入角色卡、世界书、正则、预设；取消导入角色卡时询问是否同时取消关联世界书/正则/预设：「是」一并清理，「否」仅取消角色卡）· 🔑 像素酒馆账号直连模型（登录后直接选模型自动写入 ST，默认推荐 OOC）+ 多 API 供应商（OpenAI / Responses / Anthropic / Gemini）· 🧩 插件管理（桌面端同款 10 个常用插件一键下载部署到手机本地 SillyTavern，支持用户扩展/全局扩展与移除）· 📦 SillyTavern 多版本管理（导入本地完整 ZIP、切换使用版本、删除版本，内置 1.19.1 保留）。
- **手机历史版本**：[`mobile-history.html`](https://launch.deepseektavern.com/mobile-history.html) 提供 **v3.1.1 手机端增强版**、v3.1.0 Beta 存档与 **v3.0.0 稳定版简化版 APK**（仅基础本机启动 / 单 API 快速配置 / 在线像素酒馆）；
- **在线像素酒馆**：首页一键进入 [xstavern.com](https://xstavern.com/)（在线像素酒馆）或外部浏览器打开，功能与桌面端一致。
- **iOS**：Swift + WKWebView + NodeMobile.xcframework，同一套本地 ST 运行逻辑；当前提供 v3.0.0 未签名 IPA（需自签，详见 [mobile/README.md](mobile/README.md)）；Android 3.1.1 / 3.2.0 手机端新功能将后续适配 iOS。

#### Android v3.2.0 手机端详细说明

**1. 手机端 UI 优化**
- 底部导航「集市」更名为「角色卡集市」；集市「已导入」「NSFW」筛选改为紧凑自定义复选框（小方形勾选样式，不再出现系统默认高白条）。
- 启动页新增「关闭 SillyTavern」按钮：运行 / 启动中显示，可随时停止或取消启动。SillyTavern 运行在独立 `:tavern` 服务进程（`AndroidManifest.xml` 中 `TavernService android:process=":tavern"`），关闭后服务进程退出、主界面存活；再次启动会新建服务进程、重新初始化 V8 运行时并正常就绪。
- 顶部 Logo 在 SillyTavern 就绪后亮起绿色光环并播放涟漪动画，右上角显示绿色「酒馆已启动」胶囊提示（替换节日标签位置）。
- 退出应用按钮从「在线」页移至启动页底部，并附带「↻ 检查应用更新」按钮。
- 页面通过 `st_status.json` 状态文件在主进程与服务进程之间同步状态，并校验服务进程 PID 与本地 HTTP 就绪状态。

**2. 在线拉取 SillyTavern 历史版本**
- 版本页新增「在线拉取 SillyTavern 版本」卡片：内置 1.19.1，另有 1.19.0（2026-09-14）、1.18.0（2026-05-03）、1.17.0（2026-03-28）三个手机适配完整包（含 node_modules，约 130MB）。
- 点击「在线拉取」显示下载进度与解压状态；下载完成后校验 SHA256 再解压安装到 `st_versions`；完成后弹窗询问是否替换本地 SillyTavern：
  - 选「是，替换本地并切换到该版本」：若 SillyTavern 正在运行先调用停止并等待退出，再 `setActiveVersion` 切换；
  - 选「否，保留版本稍后切换」：保留在已安装版本列表，可稍后点击「使用此版本」切换。
- 各版本可随时切换并启动；在线列表加载失败时回退内置版本列表。

**3. 应用内自动更新（Android + 桌面）**
- Android 启动后自动检测 `https://launch.deepseektavern.com/update.json`（失败回退 GitHub raw `update.json`），对比版本号；发现新版本弹出更新弹窗并自动下载 APK 到应用外部下载目录（`更新/`），带进度条；下载后校验 SHA256，通过 `UpdateFileProvider` 的 `content://` URI + `ACTION_VIEW` 拉起系统安装界面；失败自动回退 `githubUrl` / 加速镜像；支持重新下载、去官网手动下载、稍后（同版本不再提示）。启动页「检查应用更新」可手动检查（当前已是最新版本时给出提示）。
- 桌面端 `src-tauri/src/app_update.rs` 提供 `check_app_update` 与 `download_and_install_update` 命令：抓取同一 `update.json`，流式下载并通过 `app-update-progress` 事件报告进度，SHA256 校验；Windows 以 `/S` 静默安装并退出；macOS 挂载 DMG、`ditto` 替换当前 `.app` 并重启（失败打开 DMG）；Linux 打开安装包。前端 `src/lib/updater.ts`（reactive `updateState` + `AppUpdateModal.vue`）实现自动检查/下载/重试/官网下载/稍后。

**4. 保留余额 > 3 元规则**
- 角色卡下载 / 导入校验保持不变：需登录像素酒馆账号且账户余额大于 3 元；角色卡本身不收费，充值金额仅用于 Token 消耗。

#### Android v3.1.1 手机端详细说明（继续保留）

**1. 开屏动画与活动通知**
- 启动 App 即播放与桌面端同款的像素风雪夜圣诞开屏动画，针对竖屏手机重新适配；展示「酒馆启动器 × 联合像素酒馆」品牌、飘雪、圣诞礼物盒，并突出像素酒馆双 12 限时充值活动（充值 200 享 8.5 折、500 享 8 折、1000 及以上享 7.5 折，12 月结束后恢复原价）。
- 应用最上方新增循环滚动的双十二充值活动通知条，点击可直达像素酒馆。

**2. 角色卡集市与「已导入」筛选**
- 「集市」页与桌面端同一数据源：原创角色卡 / 公开角色卡切换，搜索、排序、分类 / 系列 / 标签筛选与 NSFW 开关；详情页展示完整介绍、下载量、评分、世界书 / 正则 / 预设数量。
- 支持把角色卡 + 世界书 + 正则脚本 + 预设一键导入手机本地 SillyTavern，也可下载 PNG + JSON 到手机下载目录。
- 勾选「已导入」后只展示已导入的角色卡，可直接查看详情或取消导入。

**3. 我的资源**
- 「资源 → 我的资源」集中展示本地 SillyTavern 中已导入的角色卡、世界书、正则脚本与预设，并标识随角色卡导入的关联资源。
- 取消导入角色卡时会弹窗询问：「是否同时取消该角色卡关联的世界书、正则脚本和预设的导入？」
  - 选「是，一并取消」：清理角色卡 + 关联世界书 + 该角色新增正则 + 预设；
  - 选「否，仅取消角色卡」：只移除角色卡文件与导入记录，保留世界书 / 正则 / 预设。

**4. 像素酒馆账号直连模型 + 多 API 供应商**
- 在「API」页登录像素酒馆账号后可直接选择酒馆模型（默认推荐 OOC `deepseek-tavern-v2-pro-ooc`），应用后自动把模型名、API 地址、密钥写入 SillyTavern，并统一 1M 上下文 / 2w 最大回复 / 自动连接。
- 保留多 API 供应商管理：支持 OpenAI Chat Completions / OpenAI Responses / Anthropic / Google Gemini 的添加、编辑、删除、测试连接、获取模型、设为当前并应用，支持多个 API 切换。
- 首页按钮顺序改为「应用内打开 SillyTavern」优先，并提示浏览器打开时部分 API 配置可能不生效；修复应用内 WebView 顶部工具栏被状态栏 / 导航栏遮挡的问题。

**5. 插件管理（与桌面端一致）**
- 「资源 → 插件管理」内置桌面端同款 11 个精选插件（「酒馆助手」随 APK 内置并默认安装）：酒馆助手、EchoChamber、Horae 时光记忆、Summaryception、Character Creator、Character Library、Stepped Thinking、World Info Recommender、Pathweaver、Image Auto Generation、Chat Top Bar。
- 一键从 GitHub 下载并部署到手机本地 SillyTavern 的「用户扩展」（`default-user/extensions`）或「全局扩展」（`public/scripts/extensions/third-party`，需先启动一次本地 SillyTavern）；已安装插件可二次确认移除。安装后刷新 SillyTavern 前端并在扩展中启用。

**6. SillyTavern 多版本管理**
- 「版本」页支持导入本地完整 SillyTavern ZIP（需包含 `node_modules` 与 `manifest`/`server.js` 等完整目录）作为新版本、在多个版本间切换「使用此版本」、删除不再需要的版本；内置 1.19.1 不可删除，可随时切回。

**7. 角色卡下载 / 导入的余额校验（桌面端 + Android）**
- 桌面端与 Android v3.2.0 都会在下载 / 导入角色卡前，用当前像素酒馆登录会话向服务器校验最新余额：**必须已登录像素酒馆账号，且账户余额大于 3 元**。
- 余额不足时弹出「余额不足」提示，写明当前余额与「需大于 3 元」，并提供「前往像素酒馆充值」与「我已完成充值，重新检查」按钮；提示中明确说明：**角色卡本身不收费**，充值的金额仅用于 SillyTavern 聊天时消耗模型 Token，不会因下载或导入角色卡而额外扣费。
- 若服务器返回余额不足错误（`required_balance_usd` / `balance_usd`），客户端同样会解析并弹出该提示；请同时确保服务端对集市下载接口执行余额校验。
- 登录失效时会提示先重新登录像素酒馆账号；下载 / 导入前也会检查 SillyTavern 是否已初始化（请先启动一次本地 SillyTavern）。

**8. 手机历史版本下载页**
- 桌面官网与镜像站均提供 `mobile-history.html`：可下载 v3.1.1 手机端增强版、v3.1.0 Beta 存档、v3.0.0 稳定版简化版 APK（仅基础本机启动 / 单 API 快速配置 / 在线像素酒馆）与 iOS v3.0.0 未签名 IPA；最新 Android 下载链接统一指向 v3.2.0。
- 移动端推荐在线像素酒馆：点击「进入像素酒馆（在线）」直接打开新页面使用，功能与桌面一致。

### 11. 圣诞特别版与主题美化

- **开屏动画**：像素风雪夜 / 圣诞树 / 飘雪 / 礼物盒打开动画，文案「酒馆启动器 · 联合像素酒馆 · 专属折扣 双 12 限时充值活动」。
- 只在启动器打开时播放一次；支持点击跳过。
- 全屏飘雪 Canvas 装饰、标题栏圣诞帽与「圣诞特别版」徽章、彩灯挂饰、侧边栏灯串、顶部圣诞横幅。
- 侧边栏「在线酒馆-像素酒馆」带「强烈推荐」斜飘带。

### 12. 桌面端工具与安全

- 系统信息面板、快捷打开配置目录 / 数据目录 / 日志目录 / 酒馆目录 / 扩展目录 / Node / Git。
- 自动检查更新、GitHub 镜像代理 / 网络代理设置、网络诊断。
- 控制台实时日志、进程状态；关闭窗口时如酒馆运行中 / 安装任务进行中会二次确认并安全停止。
- Rust 后端全量安全检查：路径穿越防护、原子写入、权限 0600 保存密钥、防误删、正确清理子进程等。

---

## 🛠 技术栈与项目结构

- **桌面端**：Tauri v2（Rust）+ Vue 3 + TypeScript + Vite + Tailwind CSS + daisyUI + Phosphor Icons
- **后端模块**（`src-tauri/src/`）：
  - `pixel_tavern.rs`：像素酒馆账号、集市、导入、资源、插件、自动集成、多供应商
  - `sillytavern.rs`：ST 启动 / 停止 / 版本管理 / 配置 / 日志 / 内置资源
  - `deep_tavern/`：DeepTavern 聊天引擎、角色卡读取、ST 代理、预设、余额
  - `config.rs` / `secrets.rs` / `node.rs` / `git.rs` / `extensions.rs` / `presets.rs` / `character.rs` 等
- **前端页面**（`src/views/`）：一键启动、酒馆专属大模型、像素酒馆介绍、API 连接、我的角色卡、角色卡集市、角色卡制作、常用插件、扩展管理、酒馆选项、版本管理、教程、控制台、酒馆 Wiki、设置
- **移动端**（`mobile/`）：
  - `mobile/www/`：双端共用移动 UI（原生 HTML/CSS/JS）
  - `mobile/android/`：Android 原生工程（Gradle 8.14 / AGP 8.13 / NDK 27 / CMake）
  - `mobile/ios/`：iOS 原生工程（XcodeGen 生成 `TavernMobile.xcodeproj`，Swift + ObjC++）

---

## 🚀 从源码构建

### 桌面端（macOS / Windows / Linux）

```bash
# 前端依赖
npm install
# 开发模式
npx tauri dev
# 构建安装包（需要 Rust 工具链）
npx tauri build
```

Windows 交叉编译（macOS 上使用 cargo-xwin）：

```bash
npm run build
npx tauri build --target x86_64-pc-windows-msvc --runner cargo-xwin --config src-tauri/tauri.windows.conf.json
npx tauri build --target aarch64-pc-windows-msvc --runner cargo-xwin --config src-tauri/tauri.windows.conf.json
```

> 说明：Windows 交叉编译需准备 `resources/node` 对应架构的 Node、`src-tauri/tauri.windows.conf.json`，以及 cargo-xwin + LLVM/lld；`scripts/build-windows-clang.mjs` 为 ARM64 C 编译器包装。

### Android

```bash
cd mobile/android
./gradlew assembleRelease   # APK
./gradlew bundleRelease     # AAB
```

需要 Android SDK（platform 36、build-tools 36）、NDK `27.0.12077973`、CMake `3.22.1`、JDK 17+。首次构建前确认 `app/src/main/assets/sillytavern.zip` 与 `app/src/main/jniLibs/arm64-v8a/{libnode.so,libc++_shared.so}` 已就位（详见 `mobile/README.md`）。

### iOS

```bash
cd mobile/ios
./generate-project.sh   # 需要 xcodegen
open TavernMobile.xcodeproj
```

需要 macOS + Xcode + Apple 开发者签名；`NodeMobile.xcframework`、SillyTavern 资源与共享 `www` 已由脚本同步。

---

## 📜 更新历史

### v3.2.1 — 2026-12-22 · 像素酒馆登录修复（当前版本）
- 🔑 修复像素酒馆账号登录失败：像素酒馆服务端调整登录设备数量上限（32 → 128），此前达到上限时登录返回 `device_limit`。
- 📢 登录失败提示更明确：按服务端返回显示「登录设备数量已达上限，请退出不再使用的设备后重试」「登录请求过于频繁」「用户名或密码错误，或账号已被禁用」等提示。
- 💡 「酒馆账户」登录页说明更新：你可以用相同的账号密码登录「酒馆专属大模型网站」，查看 token 消耗和模型定价；网站的模型 API 还能接入其他应用，比如 Tavo、SillyTavern、Cherry Studio 等。网址：https://deepseektavern.com 找回密钥：https://deepseektavern.com/reset
- 📦 Windows x64 / ARM64、macOS arm64 / x64、Android APK / AAB 同步更新至 3.2.1。

### v3.2.0 — 2026-12-17 · 手机端优化 + 应用内自动更新
- 📱 手机端 UI 优化：底部导航「集市」→「角色卡集市」；集市「已导入 / NSFW」紧凑自定义复选框；启动页新增「关闭 SillyTavern」按钮；顶部绿色涟漪 + 绿色「酒馆已启动」胶囊；退出应用移至启动页底部并增加「检查应用更新」。
- ■ 手机端多进程与停止：`TavernService` 独立 `:tavern` 进程，关闭 SillyTavern 后服务进程退出、主界面存活，再次启动新建进程重新初始化并正常就绪；`st_status.json` 主/服务进程状态同步与 PID/HTTP 校验。
- 🌐 手机端在线拉取 SillyTavern 历史版本：版本页在线列表（1.19.1 内置 + 1.19.0 / 1.18.0 / 1.17.0），下载进度、SHA256 校验、解压安装；完成后弹窗询问是否替换本地（是→如运行中先关闭再切换；否→保留版本稍后切换）；各版本可切换启动。
- 🔄 应用内自动更新（桌面 + 手机）：抓取 `update.json`（失败回退 GitHub），流式下载 + SHA256 校验 + 自动安装（Windows `/S` 静默安装退出、macOS 替换 `.app` 重启、Android FileProvider 拉起系统安装界面）；支持手动重试 / 去官网手动下载 / 稍后。
- 💳 保留角色卡下载 / 导入余额 > 3 元校验。
- 🌐 官网双站同步 3.2.0（下载页、手机页详细介绍、历史版本页、更新记录、`update.json`）。
- 🕘 Android 下载链接统一指向最新 v3.2.0；iOS 保持 v3.0.0。

### v3.1.1 — 2026-12-17 · 手机端增强版
- 📱 Android 新增：圣诞开屏动画（手机适配，含像素酒馆双 12 活动）、顶部滚动双 12 活动通知、角色卡集市一键导入、集市「已导入」筛选、我的资源（取消导入可选一并清理世界书/正则/预设）、像素酒馆账号直连模型、多 API 供应商、插件管理（10 个常用插件）、SillyTavern 多版本管理、应用内打开优先与遮挡修复。
- 🖥️ 桌面端同步升级 3.1.1（Windows x64 / ARM64、macOS arm64 / x64）。
- 🌐 双站更新手机端介绍并新增手机历史版本下载页（v3.0.0 稳定版简化版 APK、v3.1.0 Beta 存档、iOS v3.0.0 IPA）。
- 🕘 Android 下载链接统一指向最新 v3.1.1。

### v3.0.0 — 2026-12-16 · 圣诞特别版

**新增**
- 🎆 像素酒馆全链路集成：统一账号登录、自动创建 `launch-tavern-chat` 密钥、登录后直接选择酒馆专属模型并应用
- 🃏 角色卡集市大升级：原创 + 公开角色卡、预设 / 世界书 / 正则资源库、查看全部介绍、下载 PNG+JSON、一键导入四件套（卡+世界书+正则+预设）、已导入标记、取消导入、重复导入拦截
- 🔌 多 API 供应商管理：OpenAI Chat Completions / OpenAI Responses / Anthropic / Google Gemini
- 🎄 圣诞特别版：像素风开屏动画、飘雪、圣诞帽 / 彩灯 / 横幅；「强烈推荐」飘带
- 📱 Android 版（本机运行 SillyTavern + 在线像素酒馆入口）；iOS 工程与源码
- 🧩 常用插件一键安装（10 个精选插件）
- 📚 酒馆 Wiki 页面、像素酒馆介绍页、教程页
- ⚙️ SillyTavern 自动集成（API / TTS / 生图 / 主题，未登录灰显，登录后激活）
- 🧠 所有预设统一上下文 1M / 最大回复 2w
- 🍎 macOS 版本、Windows x64 / ARM64 安装包

**优化 / 修复**
- 一键导入加速：并发下载 + 共享客户端 + 缓存；打开详情后台预加载
- 移除旧「在线资源库 / 酒馆聊天」入口，侧边栏重构为「我的角色卡 / 角色卡集市 / 角色卡制作」等
- 全面审查并修复 35+ 个前后端 Bug（路径穿越、并发、进程清理、配置原子写、密钥权限等）
- Windows 首次启动版本识别竞态、侧边栏横向滚动条、路径前缀等问题修复
- SillyTavern 1.19.1 升级（内置版本 + 依赖 + 中文默认 + 自动连接 API）

### v2.0.2 — 2026-06
- 修复 macOS Node.js 路径不匹配问题，内置 `node_modules`，清理 secrets 防止泄漏
- 更新下载链接与 macOS 修复脚本

### v2.0.1 / v2.0.0 — 2026 初
- 全新的中世纪酒馆风格 UI、侧边栏导航、一键启动与多版本管理
- 内置 SillyTavern 下载 / 部署 / 配置管理、角色卡与世界书、预设管理、扩展管理、控制台日志、设置中心

### v1.x 系列 — 2026-04 ～ 2026-05
- v1.0.8：修复 tar.gz 解压失败（willflier PR）与 macOS 可用性
- v1.0.7：修复 macOS 内置 Node.js 解压与数据目录
- v1.0.5：修复非 Windows Node.js 下载格式、权限丢失、多显示器 DPI 缩放
- v1.0.3 / v1.0.4：酒馆数据模式、路径统一、端口占用、更新器工作目录等修复
- v1.0.0 ～ v1.0.2：酒馆一键安装 / 启动 / 管理基础框架、Node/Git 环境检测与安装

### v0.x 系列 — 2025 ～ 2026-03
- 项目起步：SillyTavern 本地安装、启动、配置与角色卡管理原型

---

## 🙏 致谢与许可

- 基于 [al01cn/sillyTavern-launcher](https://github.com/al01cn/sillytavern-launcher) 重写与扩展，感谢原作者。
- 感谢 [SillyTavern](https://github.com/SillyTavern/SillyTavern)、[nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile) 及所有插件作者。
- 采用 [GNU AGPLv3（AGPL-3.0-or-later）](LICENSE) 开源（自 v3.1.1 起）；原始项目的 MIT 许可声明保留在 [LICENSE-MIT](LICENSE-MIT)，补充说明见 [NOTICE](NOTICE)。
- 网络使用说明：依据 AGPLv3，若你修改本程序并通过网络向用户提供服务，需要按 AGPLv3 向用户提供对应的完整源代码。

<div align="center">

**酒馆一键启动器 Tavern Launcher** · Made with ❤️ by 磊哥哥

[⬆ 回到顶部](#酒馆一键启动器-tavern-launcher)

</div>
