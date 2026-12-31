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
v3.2.14 使用 JDK 17、Android SDK 36、NDK 28.2.13676358 和 CMake 3.22.1。最低 API 24，目标架构 arm64-v8a。以下命令从仓库根目录执行。

1. 备好 `mobile/android/app/src/main/assets/sillytavern.zip`，使用含生产依赖及 Node 18 兼容补丁的 SillyTavern 1.19.1 发行资源。该大文件、Node 二进制和签名密钥未随仓库提供。
2. 准备按 16 KB 对齐的 nodejs-mobile 18.20.4、头文件及对应的 C++ 运行库。在 Apple Silicon Mac 上可用下面的脚本从固定版本源码构建。需要 Python 3.11、Xcode 命令行工具、`ANDROID_HOME` 和上述 NDK。输出目录必须尚不存在。
3. 发布构建需在 `mobile/android/keystore.properties` 指定自己的签名配置。请勿提交签名文件。自行签名的 APK 无法直接覆盖其他证书签名的版本。

```bash
out="$PWD/node-mobile-arm64"
bash mobile/android/node-mobile/build.sh "$out"
src=mobile/android/app/src/main
mkdir -p "$src/jniLibs/arm64-v8a" "$src/cpp/include" "$src/assets/www"
cp "$out/libnode.so" "$out/libc++_shared.so" "$src/jniLibs/arm64-v8a/"
cp -R "$out/include/node" "$src/cpp/include/"
cp -R mobile/www/. "$src/assets/www/"
node mobile/android/prebuild-st.mjs
python3 mobile/android/tests/verify-package.py
cd mobile/android
./gradlew assembleRelease bundleRelease
python3 tests/verify-package.py app/build/outputs/apk/release/*.apk app/build/outputs/bundle/release/*.aab
```

`libtavern_node.so` 由 CMake 编译，不要在 `jniLibs` 中另存旧副本。预编译步骤会生成与压缩包匹配的前端文件，减少手机启动时的编译开销。包校验会比较首页、聊天补丁、依赖资源与本机库的内存页对齐。

## v3.2.14 · 羊年迎新春

北京时间 **2027 年 1 月 1 日 01:00 至 2 月 20 日（正月十五）全天结束**。单笔未满 200 无折扣，满 200 享 9 折，满 1000 享 8.5 折，满 2000 享 7.5 折。活动按达到的最高档结算。

活动期间提供 20、50、100、200、500、1000 和 2000 七个充值档位，对应实付 ¥20、¥50、¥100、¥180、¥450、¥850 和 ¥1500。单笔按满足的最高档优惠结算。点击开屏的「立即充值」或首页滚动通知，选择档位，核对实付金额和节省金额。实际金额以充值页当前报价为准。

## Android 升级与排查

- 从 v3.2.13 升级前请备份数据，关闭本地 SillyTavern 后覆盖安装 APK。首次启动需要解压资源，请等待首页显示「酒馆已启动」。
- 刷新酒馆后，用手指拖动「语音通话」按钮移动位置，轻点打开通话。应用内页面和手机浏览器分别记住位置。要复位，请在通话设置点击「恢复通话按钮到右下角」。
- 继续内置[语音通话插件 v1.3.0](https://github.com/leigegehaha01/tavern-realtime-voice-chat/releases/tag/v1.3.0)。未修改的旧版会自动升级。Git 安装请通过仓库更新，手动改过的文件和禁用状态会保留。
- 若切换浏览器时页面被系统回收，回到首页查看服务状态。服务仍在运行时可直接重新打开页面。启动中可以取消，服务关闭后可以重新启动。
- 如果已经获取模型列表却没收到角色回复，在「API 配置」选择模型并应用，复制草稿并刷新已打开的酒馆页面，再向角色发送消息。检查角色回复和刷新后的记录。自备接口需支持所选格式、模型和输出长度。
- 反馈问题时请附设备型号、系统版本、复现步骤及已脱敏的错误提示。请勿上传密钥、Cookie、个人聊天或完整的配置文件。

## iOS 构建
### 方式 A：Xcode 工程（推荐有 Xcode 的 Mac）
```bash
cd mobile/ios
./generate-project.sh   # 需要 xcodegen
open TavernMobile.xcodeproj
```
准备好 NodeMobile.xcframework 和共享资源后，选择签名 Team 并连接真机运行。

### 方式 B：无 Xcode 本地交叉编译（CLT + iPhoneOS SDK）
`ios/objc-fallback/` 包含 ObjC++ 备用实现和构建脚本。该路径需要兼容的 iPhoneOS SDK 和 NodeMobile.xcframework。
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
- `node_modules/webpack/lib/{RuntimeTemplate.js,cli.js,util/conventions.js,library/AssignLibraryPlugin.js}`（兼容旧版资源。Android v3.2.14 在打包时预编译前端库）
- `mobile-polyfill.mjs` + `server.js` 顶部引入（无 ICU 环境下忽略 TextDecoder 的 fatal 选项）

## 发布产物（v3.2.14）

Android `versionCode 30214`。首次安装及从 v3.2.13 升级均使用 APK。AAB 供应用商店分发。iOS 仍为 v3.0.0，此次未发布新版 IPA。

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| [Tavern-Deepseek-3.2.14-android-arm64.apk](https://launch.deepseektavern.com/go/android_apk) | 146.8 MiB | `20b2339322b3e0fd9082a0354b7b57c4cfe0980a8b8d0fb472bcb66793e48afe` |
| [Tavern-Deepseek-3.2.14-android-arm64.aab](https://launch.deepseektavern.com/go/android_aab) | 144.3 MiB | `f7f13f67d3af41319b1605277c111acbe02caa081bc3a6d14a6922c13851087c` |

[GitHub 发布说明](https://github.com/leigegehaha01/sillytavernlauncher/releases/tag/v3.2.14) · [历史版本](https://launch.deepseektavern.com/mobile-history.html) · [官网下载](https://launch.deepseektavern.com/download.html)

### Android v3.2.0 新增功能（历史版本）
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
