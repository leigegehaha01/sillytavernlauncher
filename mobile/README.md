# 酒馆一键启动器 Tavern Launcher · 移动版 (Android / iOS)

移动端与桌面版共享像素酒馆账号体系与内置 SillyTavern 1.19.1，核心能力：

- **本地 SillyTavern**：把 SillyTavern 1.19.1 + Node.js 运行时打包进 App，手机上本机运行（127.0.0.1:11451），数据/角色卡/世界书/正则/预设/插件/API 配置均保存在手机本地。
- **在线像素酒馆（推荐）**：点击「进入像素酒馆（在线）」打开应用内新页面访问 https://chat.xstavern.com/ ，也可用外部浏览器打开。
- **API 快速配置**：可把自己的 OpenAI 兼容 API（Base URL / Key / 模型）一键写入本地 SillyTavern，同时统一上下文 1M、最大回复 2w 并开启自动连接。

## 目录
- `www/` 双端共用移动端界面（HTML/CSS/JS）
- `android/` Android 原生工程（Java + WebView + JNI NodeMobile 18.20.4 + 前台服务）
- `ios/` iOS 原生工程（Swift + WKWebView + NodeMobile.xcframework + XcodeGen 配置）

## Android 构建
需要 Android SDK/NDK、JDK 17+：
```bash
cd mobile/android
./gradlew assembleRelease      # APK
./gradlew bundleRelease        # AAB (Google Play)
```
产物：`app/build/outputs/apk/release/app-release.apk`、`app/build/outputs/bundle/release/app-release.aab`。
- 当前 `keystore/` 为测试签名密钥，正式发布请替换为自己的发布 keystore。
- 已内置 libnode.so（arm64-v8a，nodejs-mobile 18.20.4）、libc++_shared.so、sillytavern.zip（含移动端兼容补丁）。
- 首次启动自动解压资源（约 340MB）并启动 Node；前台服务保持后台运行，通知栏显示状态。

## iOS 构建
### 方式 A：Xcode 工程（推荐有 Xcode 的 Mac）
```bash
cd mobile/ios
./generate-project.sh   # 需要 xcodegen
open TavernMobile.xcodeproj
```
选择签名 Team 后连接真机/模拟器运行。NodeMobile.xcframework 已就位，资源已同步。

### 方式 B：无 Xcode 本地交叉编译（CLT + iPhoneOS SDK）
本机只有 Command Line Tools，没有安装 Xcode。`ios/objc-fallback/` 提供了与 Swift 版功能等价的 ObjC++ 实现与构建脚本，可用 Apple CLT clang + theos/sdks 的 `iPhoneOS16.5.sdk` + NodeMobile.xcframework 直接编译 arm64 iOS arm64 可执行文件并打包 IPA：
```bash
cd mobile/ios/objc-fallback
SDK=/path/to/iPhoneOS16.5.sdk ./build-ipa.sh
```
脚本会编译源码、嵌入 `NodeMobile.framework`、内置 `www` / `SillyTavern` / `st_config.yaml`、生成 Info.plist 与图标，ad-hoc 签名并输出 `build/Tavern-Deepseek-3.0.0-ios-unsigned.ipa`。
- 已编译产物：`release/3.0.0/Tavern-Deepseek-3.0.0-ios-unsigned.ipa`（约 150MB，arm64，ad-hoc 签名，未使用 Apple 开发者证书签名；需用 AltStore / Sideloadly / 开发者证书重签后安装）。
- 下载：GitHub Releases v3.0.0 资产 `Tavern-Deepseek-3.0.0-ios-unsigned.ipa`。

iOS 限制：切到外部 Safari 后 App 会被挂起，本地 ST 服务停止；因此本地模式使用「应用内打开」（WKWebView 与 Node 在同一 App 前台运行）。App Store 审核与 400MB 体积建议先用 TestFlight 验证。

## 移动端对 SillyTavern 的兼容补丁（已打入资源）
nodejs-mobile 的 Node 18.20.4 编译时未启用 ICU，因此修复了以下 Unicode 属性正则与 TextDecoder：
- `node_modules/sillytavern-transformers/{src/tokenizers.js,dist/transformers.js,dist/transformers.min.js}`（`\p{L}` / `\p{N}` / `\p{P}` / `\p{Cc}` 等改为显式字符范围）
- `node_modules/gpt-3-encoder/Encoder.js`、`node_modules/tiktoken/encoders/*`
- `node_modules/webpack/lib/{RuntimeTemplate.js,cli.js,util/conventions.js,library/AssignLibraryPlugin.js}`（首次前端库编译需要）
- `mobile-polyfill.mjs` + `server.js` 顶部引入（无 ICU 环境下忽略 TextDecoder 的 fatal 选项）

## 发布产物（3.2.0 · 当前版本）
- `release/3.2.0/Tavern-Deepseek-3.2.0-android-arm64.apk`（约 145MB，versionCode 30200 / versionName 3.2.0）
- `release/3.2.0/Tavern-Deepseek-3.2.0-android-arm64.aab`（约 159MB）
- SHA256（APK）：`6e699d3598ff4e2cbc5e444551c8f323bfc47ddded726421a454b3817f0b3d76`
- SHA256（AAB）：`a6af58a1bf5e5d4408688eb0da6a173a9a01dafb7796faf6a22500fde73399b2`
- 手机历史版本下载页：`https://launch.deepseektavern.com/mobile-history.html`（v3.1.1 手机端增强版、v3.1.0 Beta 存档、v3.0.0 稳定版简化版 APK、iOS v3.0.0 IPA）
- 桌面端 3.2.0 同步打包：Windows x64 / ARM64 安装包、macOS arm64 / x64 DMG。

### Android v3.2.0 新增功能
- 🃏 手机端 UI 优化：底部导航「集市」更名「角色卡集市」；集市「已导入 / NSFW」筛选改为紧凑自定义复选框（不再显示为高白条）。
- ■ 启动页「关闭 SillyTavern」按钮：运行 / 启动中显示，可停止或取消启动。`TavernService` 运行在独立 `:tavern` 进程，关闭后服务进程退出、主界面存活，再次启动新建进程重新初始化 V8 并正常就绪；主进程与服务进程通过 `st_status.json` 同步状态并校验 PID / HTTP 就绪。
- 🟢 顶部 Logo 就绪后绿色涟漪动画 + 绿色「酒馆已启动」胶囊提示（替换节日标签位置）。
- ↩️ 退出应用按钮从「在线」页移至启动页底部，并新增「↻ 检查应用更新」。
- 🌐 版本页新增「在线拉取 SillyTavern 版本」：在线列表从 GitHub `mobile/st-versions.json` 获取（失败回退内置列表），提供 1.19.1（内置）+ 1.19.0 / 1.18.0 / 1.17.0 手机适配完整包；下载显示进度与解压状态，校验 SHA256；拉取完成后弹窗询问是否替换本地（是→如正在运行先关闭再切换；否→保留版本列表稍后切换）；各版本可切换启动。
- 🔄 应用内自动更新：`AppUpdateManager` 抓取 `update.json`（主站失败回退 GitHub），启动后约 4.2s 自动检查，发现新版本弹窗并自动下载 APK 到应用外部下载目录 `更新/`，校验 SHA256 后通过 `UpdateFileProvider`（`content://${applicationId}.updatefileprovider/...`）+ `ACTION_VIEW` 拉起系统安装界面；支持失败回退 `githubUrl` / 加速镜像、手动重试、去官网手动下载、稍后。
- 💳 保留角色卡下载 / 导入余额 > 3 元校验。

### Android v3.1.1 新增功能（历史版本）
- 🎄 圣诞开屏动画（与桌面端同款，针对竖屏手机适配；联合像素酒馆，凸显双 12 限时充值活动）
- 📢 顶部滚动活动通知（像素酒馆双十二充值活动）
- 🃏 角色卡集市（与桌面端同一集市，原创/公开、筛选搜索、详情、下载、一键导入角色卡+世界书+正则+预设）
- 🔍 集市「已导入」筛选（查看 / 取消导入）
- 📚 我的资源（已导入角色卡、世界书、正则、预设；取消导入角色卡时询问是否同时取消世界书/正则/预设：「是」一并清理，「否」仅取消角色卡）
- 🔑 像素酒馆账号直连模型（默认 OOC）+ 多 API 供应商切换
- 🧩 插件管理（桌面端同款 10 个常用插件一键下载部署到本地 SillyTavern，支持用户/全局扩展与移除）
- 📦 SillyTavern 多版本管理（导入本地完整 ZIP、切换版本、删除版本）
- 📲 应用内打开优先与顶部状态栏/导航栏遮挡修复
- 💳 角色卡下载 / 导入余额校验：需登录像素酒馆账号且账户余额大于 3 元；余额不足弹窗提示充值，并说明角色卡本身不收费、充值金额仅用于 Token 消耗（桌面端同步）
- 📜 手机历史版本下载页（v3.0.0 稳定版简化版 APK、v3.1.0 Beta 存档、iOS v3.0.0 IPA）

## 发布产物（3.1.1）
- `release/3.1.1/Tavern-Deepseek-3.1.1-android-arm64.apk`（约 145MB，versionCode 30101 / versionName 3.1.1）
- `release/3.1.1/Tavern-Deepseek-3.1.1-android-arm64.aab`（约 159MB）

## 发布产物（3.0.0）
- `release/3.0.0/Tavern-Deepseek-3.0.0-android-arm64.apk`（145MB，测试签名）
- `release/3.0.0/Tavern-Deepseek-3.0.0-android-arm64.aab`（159MB，测试签名）
- `release/3.0.0/Tavern-Deepseek-3.0.0-ios-unsigned.ipa`（约 150MB，arm64，ad-hoc 签名，未签名 IPA）
