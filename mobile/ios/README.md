# Tavern Deepseek 酒馆启动器 · iOS 版

与 Android 版共用同一套移动端网页 UI（`mobile/www`）和同一套内置 SillyTavern 1.19.1 资源。
iOS 版通过 **NodeMobile（nodejs-mobile 18.20.4）** 把 Node.js 作为动态库嵌入 App，在 App 内运行本地 SillyTavern 服务（127.0.0.1:11451），并通过应用内 WKWebView 使用；同时提供在线像素酒馆入口。

## 目录
- `TavernMobile/` Swift 源码、Info.plist、www、SillyTavern 资源
- `NodeMobile.xcframework` Node 18.20.4 运行时（设备 arm64 + 模拟器）
- `project.yml` XcodeGen 工程描述
- `sync-resources.sh` 同步共享 UI 与 SillyTavern 资源
- `generate-project.sh` 生成 Xcode 工程

## 构建（需要 macOS + Xcode，本机当前只有 Command Line Tools，无法编译 iOS）
1. 安装 Xcode（App Store）并安装 XcodeGen：`brew install xcodegen`
2. `cd mobile/ios && ./generate-project.sh`
3. 打开 `TavernMobile.xcodeproj`，选择签名 Team（Bundle ID `com.tavern.launcher.mobile`），连接 iPhone 真机或模拟器运行/Archive。
4. 首次启动会复制内置 SillyTavern 到 App 沙盒 Documents/TavernMobile，然后启动本地 Node 服务；点击「应用内打开」即可在 WKWebView 使用 SillyTavern（含角色卡/世界书/插件/API 配置）。
5. 「像素酒馆（在线）」会打开应用内新页面访问 https://chat.xstavern.com/ ，或调用系统 Safari 打开。

## 已知 iOS 限制
- iOS 不允许后台长期运行任意网络服务：切到 Safari 等外部 App 后系统会挂起本 App，本地 SillyTavern 会暂停；因此本地模式请使用「应用内打开」（WKWebView 与 Node 在同一 App 内保持前台运行）。
- App Store 审核：内置 Node.js 运行时 + 体积约 400MB 的大型本地资源有审核/下载大小限制风险，建议先 TestFlight 内测；正式上架可考虑 On-Demand Resources 或在线模式。
- 如果要从手机外部浏览器访问本地 ST，在 iOS 上不可行（App 被挂起后本地服务停止）。
