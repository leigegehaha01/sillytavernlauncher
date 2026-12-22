# 语音输入 · ASR Voice Input（SillyTavern 扩展）

在酒馆输入框右侧添加 🎙 按钮和 ⚙ 设置按钮：

- 点击 🎙 开始录音，再次点击停止（或点击状态条上的「取消」放弃本次录音）；期间显示录音时长和音量条。
- 录音转成 16k 单声道 WAV 后识别，结果填入输入框，可继续编辑后发送。
- 设置里可开启「自动发送消息」（识别完成后直接发送）。
- 可设置键盘快捷键（默认 `Ctrl+Shift+M`，可在设置面板修改或关闭）。

## ASR 来源

- **酒馆本地 Whisper（默认，免配置）**：调用 SillyTavern 服务端 `/api/speech/recognize`（transformers.js），模型 `whisper-tiny / whisper-base / whisper-small`，语言 `zh / en / auto`。首次使用会下载模型；国内网络需要镜像（启动器已为内置 SillyTavern 设置 `hf-mirror.com`，也可用环境变量 `TAVERN_HF_ENDPOINT` 覆盖）。
- **OpenAI 兼容 ASR 接口**：填写接口地址（如 `https://api.openai.com/v1`）、API Key、模型名，调用 `{接口地址}/audio/transcriptions`。
- **浏览器语音识别**：Chrome / Edge / Safari 的 Web Speech API。

## 设置持久化

所有设置保存在 `extensionSettings['tavern-voice-input']`（随酒馆设置保存）。

## 安装

启动器内置扩展会自动复制到 `default-user/extensions/tavern-voice-input/`；手动安装时把整个目录复制过去并刷新 SillyTavern 即可。

## 常见问题

- 麦克风权限：浏览器需要允许麦克风（`localhost` / `https`）。桌面 Tauri 端需要宿主 App 在 `Info.plist` 中声明 `NSMicrophoneUsageDescription`。
- 本地 Whisper 首次识别较慢（需加载/下载模型）；`whisper-tiny` 最快，`whisper-base` 平衡，`whisper-small` 更准但更慢。
- 中文识别可能出现繁体字，可换用更大的模型或改用 OpenAI 兼容接口。
