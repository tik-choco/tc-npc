# tc-npc

tc-npc 是一个用 Rust 编写的命令行工具和服务器，可在单个进程中运行虚拟吉祥物。
聊天、记忆、语音、视觉、VRChat 化身控制和定时播报等模块通过进程内消息总线
（`tokio::sync::broadcast`）通信。启动后会提供本地 Web 界面，默认地址为
`http://127.0.0.1:47950`。

[English](README.md) · [日本語](README.ja.md)

## Features

- **聊天**：通过兼容 OpenAI API 的大语言模型进行对话，在提示词模板中加入短期记忆、
  长期记忆和角色设定。支持情绪驱动模型和自动结束对话（`talk.affect`）。
- **记忆**：为近期对话生成摘要，将长期记忆分块并转换为向量，以便检索增强生成（RAG）。
  也可根据说话者姓名和可选的视觉信息记录每个人的相关信息（`memory.people`）。
- **语音**：通过语音活动检测（VAD）为麦克风输入分段，使用兼容 OpenAI API 的服务进行
  语音识别（STT）和语音合成（TTS）。默认关闭。
- **视觉**：定期截取屏幕或窗口，由视觉语言模型描述画面。默认关闭。
- **动作**：通过兼容 VRChat 的 OSC 控制化身，管理位置和路线，并将自然语言转换为命令。
  默认关闭。
- **定时任务**：按设定时间播放语音播报和提示音，也可执行命令、提交聊天输入、暂停或恢复，
  或发送原始总线消息。在「予定」（日程）标签页中，从 `~/.tc-npc/sound/` 下的
  `.wav` 或 `.mp3` 文件选择提示音和背景音乐。点击「音声フォルダ」（声音文件夹）
  按钮即可打开该目录。默认关闭。
- **翻译**：支持 `interpret`（仅翻译）和 `assist`（聊天并附译文）两种模式，
  最多可选两种目标语言。默认关闭。
- **Web 界面**：基于 Preact，随可执行文件一起分发，包含「チャット」（聊天）、
  「キャラ」（角色）、「人物」（人物）、「音声」（语音）、「視覚」（视觉）、
  「行動」（动作）、「予定」（日程）、「通訳」（翻译）和「設定」（设置）标签页。
- **导入角色**：可将 tc-town 导出的角色 JSON 文件导入为角色设定。
- **VRM 化身**：将 `.vrm` 文件放入 `~/.tc-npc/vrm/`，或从「キャラ」（角色）
  标签页添加，即可在「チャット」（聊天）标签页中以化身为主画面。模型支持待机动作、
  眨眼和随情绪变化的表情，嘴部动作随服务器实际播放的 TTS 音量变化。模型可以单独使用，
  也可以为每个角色分别指定。在独立窗口打开 `#/avatar` 可只显示化身，画面构图、
  背景和相机角度会在重新加载后保留。
- **Live2D 化身**：支持 Cubism 4/5 模型。将导出的整个文件夹放入
  `~/.tc-npc/live2d/<模型名称>/`，保留 `.model3.json`、`.moc3`、纹理和动作等
  文件的相对路径。也可以在「キャラ」（角色）标签页添加文件夹或 `.zip`，然后将模型
  分配给角色。模型循环播放 `Idle` 动作，眨眼和呼吸遵循模型设置，嘴部随 TTS 音量
  变化。有匹配名称的表情（如 `Smile`、`Angry`、`笑顔`）时，模型会随情绪切换
  表情。在 `#/avatar` 窗口中，可拖动模型、滚动缩放、双击重置，并用「配置」（位置）
  按钮将模型固定在底部、居中或顶部。这些设置会在重新加载后保留。
  - **Cubism Core 许可**：显示 Live2D 模型需要单独加载 Live2D Inc. 的专有软件
    Cubism Core。首次显示模型时，浏览器会在你同意
    [Live2D 专有软件许可协议](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html)
    后加载 Core。默认使用官方地址，可在「キャラ」（角色）标签页更改。加载失败时，
    化身区域会显示错误，其他功能可继续使用。使用或直播模型前，请查看该模型的使用条款。
  - 渲染器仅在显示 Live2D 化身时加载 [pixi.js](https://github.com/pixijs/pixijs)
    和 [pixi-live2d-display](https://github.com/guansss/pixi-live2d-display)。
    两者均采用 MIT 许可，其中后者包含按 Live2D Open Software License 分发的
    Live2D Cubism Framework。
- **mist（可选功能）**：通过 mistlib（P2P）连接到 tc-town 的角色目录房间。默认关闭。

模块、消息总线和协议的详细说明（包括人物记忆）见[架构文档](docs/ARCHITECTURE.zh.md)
（[English](docs/ARCHITECTURE.md) · [日本語](docs/ARCHITECTURE.ja.md)）。

## Quick start

准备稳定版 Rust 和用于构建 Web 界面的 Node.js。使用下面的快捷命令还需要 `just`。

```bash
just release          # 构建 Web 界面和含桌面界面的可执行文件
tc-npc                # 启动服务器、Web 界面窗口和桌面吉祥物
```

也可以手动构建。

```bash
cd web && npm install && npm run build
cd ..
cargo build --release --features desktop
```

如果可执行文件未加入 PATH，可从仓库根目录运行 `./target/release/tc-npc`。
如需构建无桌面界面的版本，可省略 `--features desktop` 或使用
`just release-headless`，详见[运行模式](#modes)。

Web 界面的监听地址由 `config.server.addr` 指定，默认为 `http://127.0.0.1:47950`。
使用 `--no-open` 或将 `config.server.auto_open` 设为 `false`，可跳过自动打开
浏览器标签页。这样用 `just watch` 在 Rust 源码变更后自动重启时，就不会反复打开新标签页。

### 从 tc-town 导入角色

无需打开 tc-town，即可下载[示例角色 JSON](docs/examples/sample-character.json)，
从第 2 步开始试用导入功能。导入后，**Mira the Mapmaker** 会出现在角色列表中。

1. 将 tc-town 的角色导出保存为 `.json` 文件。文件包含
   `"app": "tc-town"`、`"version": 1`、`"kind": "character"` 和 `characters` 列表。
2. 在本地 tc-npc 的 Web 界面中打开 **角色**。点击 **选择文件** 并选中导出文件，
   或将文件拖到导入区域。
3. 在角色列表中，点击已导入角色旁的 **启用** 按钮。
   确认该角色名称旁显示 **启用** 标记后，再打开 **聊天**。

详见[架构指南的角色章节](docs/ARCHITECTURE.zh.md#characters)。

## Tests

```bash
cargo test --workspace     # Rust
cd web && npm test         # Web 界面（Vitest）
```

## Modes

通过子命令选择运行模式。

| 命令 | 功能 |
|---|---|
| `tc-npc` / `tc-npc app` | 默认模式。启动服务器、Web 界面窗口和桌面角色窗口 |
| `tc-npc mascot` | 仅打开桌面角色窗口，连接到已运行的 tc-npc |
| `tc-npc serve` | 启动服务器，通过浏览器访问 Web 界面（`run` 是别名） |
| `tc-npc tui` | 打开终端界面，连接到已运行的 tc-npc |

`app` 和 `mascot` 需要启用 `--features desktop`（`just release`）以引入
Tauri。无桌面构建（`just release-headless`）无需窗口系统，适合服务器或无显示器的
设备。此时可使用 `serve` 和 `tui`，运行 `app` 会提示重新构建并退出。

桌面角色窗口以透明、无边框、始终置顶的方式显示 `#/avatar`。将鼠标悬停在窗口上可
看到拖动手柄，拖动窗口顶部的条带即可移动窗口。拖动角色身体可旋转相机。右键点击
托盘图标可隐藏、显示或退出。

`tui` 使用与 Web 界面相同的 HTTP/WebSocket API，可以通过 SSH 端口转发连接远程
实例（`tc-npc tui --addr 127.0.0.1:47950`）。

## Configuration

```bash
cp config.example.json config.json
```

默认读取 `~/.tc-npc/config.json`，也可用 `--config <path>` 指定其他路径。
若按上面的命令把配置复制到仓库根目录，首次运行 `tc-npc` 时会自动将其复制到默认
位置，已有配置会保留。将密钥写入 `.env`（参见 [.env.example](.env.example)）。
程序会先加载 `.env`，其中的部分环境变量会覆盖对应的 JSON 字段。

**请勿提交 API 密钥。** `config.json` 和 `.env` 已加入 `.gitignore`。

大语言模型使用已启用的服务提供方和直接引用 `{provider_id, model}`，对应
`default_ref`、各任务可选的 `model_ref` 和 `memory.embedding_ref`。旧预设在
加载时迁移一次，后续不会保存。请求不会发送 `temperature`。请将示例中的模型名
替换为服务端实际使用的模型 ID。HTTP 端点兼容 OpenAI API，房间提供方使用
`mist-network://<room>`，由 `mistl ai serve` 提供服务。配置结构和迁移细节见
[模型配置文档](docs/LLM-CONFIG.zh.md)。

如果服务端使用私有 CA 证书，而连接测试报错
`invalid peer certificate: UnknownIssuer`，且无法将根 CA 加入操作系统的信任库，
可将 `TC_NPC_CA_BUNDLE` 设为 PEM 证书包的路径。最后才考虑使用
`TC_NPC_INSECURE_TLS=1`。

## 在有其他人的场合使用

在 VRChat 实例等场合，聊天框文字和合成语音会传达给在场的其他人，而他们可能并不知道对方
是 AI。在公开实例中使用前，请告诉其他人这是 AI。有些地区的法律要求告知对方正在与 AI
交流（例如欧盟的《人工智能法》）。

- **聊天框的 AI 标识**：AI 的发言发送到聊天框时（`vrc.chatbox`、`translation.chatbox`），
  每一行开头都会加上 `🤖 AI`。可以在设置的“AI 标识文字”（`vrc.ai_label`）中修改文字，
  但无法去掉标识。
- **语音的 AI 提示**：使用语音合成说话时，会在第一句之前以及 10 分钟以上没有说话之后，
  先朗读“这是 AI 语音。”（`tts.ai_notice`，默认开启）。发送到聊天框的设置开启时，每一行
  都已带有 AI 标识，因此不会朗读。只有在你独自使用，或者头像名称、外观已让周围的人明显
  知道这是 AI 时，才关闭此项。
- **人物记录**：人物记录（`memory.people`，默认开启）会根据对话中提到的名字，以及开启
  画面人物检测（`vision.person_detection`）时画面中人物的样子，自动记录关于其他人的事实。
  记录保存在本地的 `~/.tc-npc/people/`，提取时会把对话内容发送到你配置的 LLM 端点。
  可以在“人物”标签页中查看和删除记录。不想记录其他人时，请把 `memory.people.enabled`
  设为 `false`。如果要记录，请告知相关的人。

## 故障排查

### Web 界面的端口已被占用

默认地址为 `http://127.0.0.1:47950`。如果该端口已被占用，tc-npc 会尝试后续端口。
请打开启动日志中显示的实际地址，或将 `server.addr` 改为空闲端口后重启。

### 聊天模型未配置

添加并启用一个 LLM 提供方，然后在 `default_ref` 或 `talk.model_ref` 中指定该提供方
支持的聊天模型。如果聊天界面显示模型错误，请按提示检查连接或在任务设置中检查所选模型。
详见 [LLM 配置](docs/LLM-CONFIG.zh.md)。

### 麦克风没有输入或语音播报没有声音

麦克风采集和语音播报默认关闭。使用麦克风时，启用 `stt.enabled`，通过
`stt.model_ref` 指定转录模型，在系统中允许访问麦克风，并检查 `speech.input_device`。
使用语音播报时，启用 `tts.enabled`，通过 `tts.model_ref` 指定语音合成模型，并检查
`speech.output_device`。设备设置留空时使用系统默认设备。
如果日程铃声或背景音乐没有声音，将 `.wav` 或 `.mp3` 文件放入
`~/.tc-npc/sound/`，然后在日程标签页中选择。

### 找不到 VRM 模型

将 `.vrm` 文件放入 `~/.tc-npc/vrm/`，或从角色标签页添加。
在角色标签页中为当前启用的角色选择该模型，或者在没有启用角色时将其设为默认化身。

### 角色导入被拒绝

查看角色标签页中显示的错误。请使用从 tc-town 导出的角色 JSON 文件，并参照
[角色导入步骤](#从-tc-town-导入角色)检查版本。

## CLI

| 命令 | 功能 |
|---|---|
| `tc-npc run` | 启动服务和 Web 界面，是 `tc-npc serve` 的别名 |
| `tc-npc import <path>` | 从 tc-town 导出的 JSON 文件导入角色 |
| `tc-npc characters` | 列出已导入的角色 |
| `tc-npc config-path` | 显示实际使用的配置文件路径和数据目录 |

所有子命令均接受 `--config <path>`。

## License

本仓库采用 [MPL-2.0 许可](LICENSE)。
