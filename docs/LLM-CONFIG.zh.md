# LLM 配置

[English](LLM-CONFIG.md) · [日本語](LLM-CONFIG.ja.md) · 简体中文

tc-npc 直接从已启用的服务提供方（连接）中选择原始模型 ID。运行时没有预设，
也没有 temperature 参数。设置界面中的“连接 / 任务 / 共享”选项卡以 Rust 端的
配置为准。

```json
{
  "providers": [
    {
      "id": "http",
      "label": "My endpoint",
      "base_url": "http://localhost:8000/v1",
      "api_key": "",
      "enabled": true,
      "models": ["chat-model", "embedding-model"]
    },
    {
      "id": "room",
      "label": "Team",
      "base_url": "mist-network://team-room",
      "api_key": "",
      "enabled": true,
      "models": ["remote-model"],
      "provide": true,
      "shared": [{ "provider_id": "http", "model": "chat-model" }]
    }
  ],
  "default_ref": { "provider_id": "http", "model": "chat-model" },
  "talk": { "reasoning_effort": "none" },
  "translation": {
    "model_ref": { "provider_id": "room", "model": "remote-model" },
    "reasoning_effort": "medium"
  },
  "memory": {
    "embedding_ref": { "provider_id": "http", "model": "embedding-model" }
  },
  "tts": {
    "model_ref": { "provider_id": "http", "model": "speech-model" },
    "voice": "speaker",
    "speed": 1.0
  },
  "stt": {
    "model_ref": { "provider_id": "http", "model": "transcription-model" }
  },
  "mist": {
    "ai_base_url": "http://127.0.0.1:6478/v1",
    "cli_path": "mistl",
    "instance": "work",
    "state_dir": "C:/path/to/mistl-state"
  }
}
```

示例中的模型名只是占位符，请替换为服务端实际使用的模型 ID。`talk`、`memory`、
`vision`、`action`、`translation`、`tts` 和 `stt` 均可设置可选的 `model_ref`；
嵌入模型通过 `memory.embedding_ref` 选择。未设置的引用继承 `default_ref`。
聊天类任务带有 `reasoning_effort`，为空时回退到 `api.reasoning_effort`。
`none` 是一个明确的取值。TTS 的音色和语速，以及 STT 的麦克风和 VAD 设置仍保留在
各自的配置节中。

连接默认 `enabled: true`。禁用连接会保留已有的分配。如果任务所用的连接被禁用，
运行时会回退到可用的默认模型，但不会改写该任务的引用。连接不存在、模型为空或
默认模型不可用时会报错；tc-npc 不会自动选择第一个连接或缓存中的模型。HTTP 连接的
API 密钥为空时保持为空，不会继承其他连接的凭据。

`models` 和可选的 `models_fetched_at` 是缓存，不是允许列表。连接条目还可以设置
`provide` 和 `shared` 引用。“共享”选项卡用于编辑每个房间的这些标志和 HTTP 模型
引用，再由 mistl 通过外部注册生效。

## 通过 mistl 使用房间

请运行实现了外部注册 API（SPEC N1/N2）和房间级 `ai serve` API（M1/M3）的
mistl 守护进程。tc-npc 会在服务器启动时以及成功保存配置后自动注册已启用的房间。
它只调用 `ai external apply --owner tc-npc`、`remove --owner tc-npc` 和
`get --owner tc-npc`，从不读取或修改 mistl 的配置。

`mist.cli_path` 默认使用 PATH 中的 `mistl`。如果找不到，tc-npc 会尝试
`%LOCALAPPDATA%/Programs/mistl/mistl.exe`。明确指定可执行文件路径时不会进行
这一回退。可选的 `mist.instance` 和 `mist.state_dir` 作为独立的全局参数
（`--instance` / `--state-dir`）传递，不经过 shell。省略时使用 mistl 的默认实例。
JSON 通过标准输入和标准输出传递；每个操作的超时时间为 10 秒，取消时会终止子进程。

注册会替换 `tc-npc` 名下的全部内容。已启用的房间以 `consume: true` 和所配置的
`provide` 标志注册。已禁用的房间不会注册，因此既不加入也不提供模型；其已保存的
标志和引用保持不变。只有被可用房间共享引用的已启用 HTTP 连接才会注册（带上真实的
密钥）；房间引用、不存在或已禁用的连接以及模型为空的引用都会从共享中排除。连接和
房间按确定的顺序排序；共享引用保持首次出现的顺序，因为多个连接共享同一模型 ID 时，
以第一个引用为准。没有已启用的房间时，tc-npc 会移除自己的注册。与其他注册及
mistl 自身设置的合并由 mistl 负责；被 mistl 用户禁用的房间会保持禁用，并可能产生
警告。

同步在后台运行，不会阻塞保存或服务器启动。保存按顺序进行，最新的配置优先于正在
进行的旧同步。失败会记录到日志，并可通过 `GET /api/mist/sync`（`pending`、
`applied`、`error`、`warnings`、`updated_at`、`generation`）查看；下一次保存或
服务器启动时会重试。`GET /api/mist/rooms` 返回 `tc-npc` 注册中已应用的房间、
时间戳，以及通过外部 get 获取的实时状态（`joined`、`providing`、`peers`、
`models`），不包含连接的凭据。CLI 失败时返回 HTTP 502。打开 AI 设置时，界面会
读取这些实时状态，用于显示房间状态指示、模型列表以及“共享”选项卡中已应用或待处理
的状态，并显示同步错误和警告。

房间引用会路由到 `{mist.ai_base_url}/rooms/{URL 编码的房间}/...`，使用原始模型 ID，
不带 API 密钥。聊天请求（流式和非流式）都会携带任务的 `reasoning_effort`，包括
明确的 `none` 和未知取值。mistl 对文本聊天使用 `llm_request`，对 OCR 等包含图像的
请求使用 OAI 隧道。模型列表和语音请求使用相同的房间路径；`network-auto` 可以把
语音模型的选择交给该房间。M3 规范没有定义房间级的嵌入路由，因此嵌入模型请使用
HTTP 连接。`mist.ai_base_url` 默认为 `http://127.0.0.1:6478/v1`；使用其他端口或
实例时，请设置为实际的 serve 地址。直接指向 mistl 默认 `/v1` 路由的 HTTP 连接
仍可正常使用。`mist.enabled` 控制可选的原生集成，注册和此桥接都不需要它。

## 迁移

加载时，`presets`、`default_preset_id`、任务的 `preset_id` 和
`memory.embedding_preset_id` 只会被读取一次，之后不再写入保存的 JSON。通过 REST
配置接口保存文档前也会执行相同的规范化。新的引用和任务推理强度优先；否则引用来自
旧预设，聊天类任务继承其推理强度。手动设置的 HTTP 预设模型会填入连接的缓存；房间
预设的模型不会同步。无法解析的旧 ID 会保留为不可用的分配，而不会悄悄采用默认值。
迁移是幂等的，只有数据发生变化时才会保存。

在尚未配置任何连接或引用时，旧版的 `api.*`、TTS/STT 和视觉的端点与模型字段也会
迁移。端点或凭据组合不同的会成为不同的连接，并保留之前各用途对应的目标。这些旧字段
为兼容起见仍可读取，但运行时的请求使用引用。

环境变量覆盖在迁移之后生效，不会写入迁移时的保存。`OPENAI_API_BASE_URL`、
`OPENAI_API_KEY` 和 `OPENAI_MODEL` 覆盖默认目标；`OPENAI_EMBEDDING_MODEL` 覆盖
嵌入引用。TTS/STT 端点的覆盖会在内存中创建独立的连接，因此修改语音设置不会影响聊天
连接。目标为房间时，URL 覆盖会改变本地 mistl 桥接的地址，API 密钥会被忽略。
