# tc-npc 架构

[English](ARCHITECTURE.md) · [日本語](ARCHITECTURE.ja.md) · 简体中文

> 本文档译自[英文版](ARCHITECTURE.md)。如内容不一致，以英文版为准。代码中的标识符、
> 配置键、主题名和路径均保留英文原样。

`tc-npc` 把原先 Go 编写的 `agent-talk` / `agent-memory` / `agent-speech`
/ `agent-vision` / `agent-action` / `agent-scheduler` 服务（以前是通过 Redis
pub/sub 连接的独立进程）以及一个 Web 界面服务器，合并成了一个 Rust 二进制程序。
**不再使用 Redis**：pub/sub 总线现在是进程内的 `tokio::sync::broadcast` 通道。

<a id="role"></a>
## 定位

tc-npc 是运行时，而不是创作工具：它接收在别处创作好的角色并真正运行它，但自身不提供
人设编辑、成长访谈或发布功能。角色只会流入——通过 `import_tc_town_export`（见
[角色](#characters)）或在 P2P 目录房间中被发现（见 [mist](#mist-optional-feature)）——
从不流出。

角色在哪里“具身”，取决于执行器后端和显示模式的不同，而不是另一个应用程序。通过 OSC
控制 VRChat 化身（`npc-action`）是目前的后端，它和下文介绍的其他所有模块一样，接在同一套
`Module`/总线结构之后；新增执行器后端也用同样的方式实现，而不是分叉 tc-npc。

LLM 连接同样是一个配置好的接入点，而不是依赖：`api.base_url`
（`crates/npc-core/src/config.rs`）可以指向任何兼容 OpenAI 的服务器——包括本地常驻的
服务器——但这里没有任何部分假定那样的服务器存在。面对一个普通的、什么附加组件都没有的
OpenAI 兼容 API，tc-npc 的运行方式完全相同。

<a id="crate-layout"></a>
## crate 结构

```
tc-npc/                 root binary crate (src/main.rs) — CLI, wiring, startup
  src/desktop/           Tauri windows (`app`/`mascot`) — only compiled with --features desktop
crates/
  npc-core/              bus, Module trait, config, character sheets — no I/O to external services
  npc-llm/                OpenAI-compatible API client (chat/stream/embeddings/STT/TTS)
  npc-talk/               chat/dialogue module               (ports agent-talk)
  npc-memory/             short/long-term memory module       (ports agent-memory)
  npc-speech/              STT/TTS + mic/speaker I/O module     (ports agent-speech)
  npc-vision/              screen capture + description module (ports agent-vision)
  npc-action/              movement module, VRChat/OSC body    (ports agent-action)
  npc-scheduler/           scheduled announcements module      (ports agent-scheduler)
  npc-translate/           simultaneous interpretation module  (ports agent-speech's translation)
  npc-server/              HTTP/WebSocket server + embedded web UI host
  npc-tui/                 terminal UI — a *client* of npc-server, not a module
```

上面每个 crate 都公开同一个构造函数
`module(&ModuleCtx) -> anyhow::Result<Box<dyn Module>>`，并且都已实现。`src/main.rs`
调用该构造函数，如果返回 `Err` 就记录一条警告并继续——一个模块无法启动，不应成为拖垮
整个进程的理由。

哪些模块会被启动，并不只是“配置启用了什么”，因为这里表达的是两件不同的事：

- **仅在配置中启用时才启动**：`npc-talk`、`npc-memory`、`npc-vision`、`npc-action`，
  以及（在 `mist` feature 之后的）`npc-mist`。启用它们需要重启。
- **始终启动，功能关闭时处于空闲状态**：`npc-speech`、`npc-scheduler`、
  `npc-translate` 和 `npc-server`。它们监听 `npc:config` 总线主题，实时应用在 Web
  界面中所做的更改。过去按启动时的配置来决定是否 *启动* 它们，导致语音开关和日程编辑在
  重启之前看起来像坏了——这会被理解为功能损坏，而不只是生效延迟——因此才做了这样的区分。

`npc-server` 属于第二组还有一个原因：Web 界面、桌面窗口和 TUI 都通过它连接，所以无论
其他模块是否在运行，它都必须运行。

<a id="one-binary-four-modes"></a>
## 一个二进制，四种模式

可执行文件只有一个。它做什么由子命令决定，而不是由你发布了哪个产物决定：

| 模式 | 是否自带服务器？ | 是否需要 `--features desktop`？ |
|---|---|---|
| `app`（默认） | 是 | 是 |
| `mascot` | 否——连接到已有服务器 | 是 |
| `serve`（别名 `run`） | 是 | 否 |
| `tui` | 否——连接到已有服务器 | 否 |

有两个后果值得明确写出来，因为两者都很容易被破坏：

**Tauri 绝不能进入无界面构建。** 路线图中的 AR 和实体机器人目标，以及任何服务器部署，
都没有可以显示窗口的屏幕。因此 `tauri`/`tauri-plugin-window-state`/`tauri-build` 是
`desktop` feature 之后的可选依赖，`src/desktop/` 也声明在同一个 `cfg` 之后——这与
`crates/npc-mist` 对 `mist` feature 的处理方式相同，原因也相同。不带 feature 的
`cargo tree -e normal` 必须输出零行 `tauri`；这是不变式，而且检查成本很低。没有该 feature
时，`app`/`mascot` 会返回一个提示你重新构建的普通错误，而不是编译失败。

**在 Windows 上，Tauri 的事件循环占用主线程。** 这就是 `src/main.rs` 中没有
`#[tokio::main]` 的原因：运行时是手动构建的，通过 `tauri::async_runtime::set` 交给 Tauri，
模块在 `app` 阻塞于事件循环之前就在其上启动。`serve` 构建同样的运行时，只是改为
`block_on`。`start_modules` 是共用的启动路径，因此两种模式启动的内容不会产生偏差。

`npc-tui` 被有意设计为 **客户端**：它不持有总线、不持有模块，也不依赖 `npc-core`，只通过
Web 界面已经在用的 HTTP/WebSocket API 访问 tc-npc。正因如此，`tc-npc tui` 才能通过 SSH
端口转发连接到运行在另一台机器上的 tc-npc。它获取端口的方式与任何进程外客户端必须采用的
方式相同——读取 `~/.tc-npc/server-port.txt`，其中记录的是实际绑定的端口，因为
`bind_with_retry` 可能已经偏离了配置的端口。

<a id="the-actuator-seam-npc-action"></a>
### 执行器接缝（`npc-action`）

`npc_action::actuator::Actuator` 是“决定要动”结束、“驱动这个具体的身体”开始的地方——
四个调用（`vertical`、`horizontal`、`look_horizontal`、`jump`），轴的值被限制在
`-1.0..=1.0`。`Controller`（定时原语）、`Navigator`（航位推算的米/度）、`Autopilot`
（路线）以及命令分发器都持有一个 `Arc<dyn Actuator>`，不涉及任何具体的身体；`VrcClient`
（`osc.rs`）是目前唯一的实现，`ActionModule::run` 是唯一构造它的地方。**新增一个身体，
就是在那里换入第二个实现**——见[定位](#role)。

这个 trait 也让这一层变得可测试：过去驱动一个轴需要真实的 UDP 套接字，因此其上层代码
只测试过算术部分。`actuator::test_support::RecordingActuator` 按顺序记录调用，
`controller.rs` 的测试正是借此固定了最重要的契约——轴会停留在被设置的位置，所以
**被取消的保持也必须把它归零**，否则在触发它的命令被中途打断后，身体仍会继续行走。

<a id="the-bus"></a>
## 总线

`npc_core::bus::Bus` 包装了一个 `tokio::sync::broadcast::Sender<BusMessage>`
（容量 256）。每个模块通过 `ModuleCtx.bus` 获得它的克隆，可以 `publish` 或
`subscribe`。信封格式与 Go 服务保持不变：`{"type": "...", "payload": ...}`。

<a id="topics-npc_corebustopic"></a>
### 主题（`npc_core::bus::topic`）

| 常量        | 值                |
|-------------|-------------------|
| `CHAT`      | `agent:chat`      |
| `MEM`       | `agent:mem`       |
| `SENSE`     | `agent:sense`     |
| `INTERRUPT` | `agent:interrupt` |
| `ACTION`    | `agent:action`    |

<a id="message-types-npc_corebusmsg"></a>
### 消息类型（`npc_core::bus::msg`）

| 常量                 | 值                    |
|----------------------|-----------------------|
| `CHAT_RESPONSE`      | `chat_response`       |
| `CHAT_SILENT`        | `chat_silent`          |
| `CHAT_ERROR`         | `chat_error`           |
| `CHAT_LOG`           | `chat_log`             |
| `SHORT_TERM_MEMORY`  | `short_term_memory`    |
| `LONG_TERM_MEMORY`   | `long_term_memory`     |
| `SPEECH`             | `speech`                |
| `VISION`             | `vision`                 |
| `ACTION`             | `action`                 |
| `TTS`                | `tts`                    |
| `SUSPEND`            | `suspend`                |
| `RESUME`             | `resume`                 |
| `VOICE_START`        | `voice_start`            |
| `VOICE_STOP`         | `voice_stop`             |
| `PERSON_SEEN`        | `person_seen`            |
| `PERSON_MEMORY`      | `person_memory`          |
| `PERSON_UPDATED`     | `person_updated`         |
| `PERSON_DELETED`     | `person_deleted`         |

这些与原 Go 套件中的 `agent-common/pkg/bus` 一一对应，因此关于“谁发布/订阅什么”的已有
文档和理解依然适用——只是传输方式变了。

四个 `PERSON_*` 类型在 Go 中没有对应项——它们是为[人物记忆](#person-memory)新增的：

| 类型              | 主题            | 发布方                                     | 订阅方                                                         |
|-------------------|-----------------|--------------------------------------------|----------------------------------------------------------------|
| `person_seen`     | `topic::SENSE`  | npc-vision（`observe_person` 工具调用）     | npc-memory                                                      |
| `person_memory`   | `topic::MEM`    | npc-memory                                  | npc-talk（填充 `{{person_memory}}`）                            |
| `person_updated`  | `topic::UI`     | npc-memory、npc-server（REST 处理器）       | npc-server 的 `bus_forward`（作为 `person` 转发给 WS 客户端）   |
| `person_deleted`  | `topic::UI`     | npc-server（REST `DELETE /api/people/:id`） | npc-server 的 `bus_forward`（作为 `personDeleted` 转发给 WS 客户端） |

<a id="the-module-trait"></a>
## `Module` trait

```rust
#[async_trait]
pub trait Module: Send {
    fn name(&self) -> &'static str;
    async fn run(self: Box<Self>, ctx: ModuleCtx) -> anyhow::Result<()>;
}

#[derive(Clone)]
pub struct ModuleCtx {
    pub bus: Bus,
    pub config: Arc<Config>,
    pub shutdown: CancellationToken,
    pub data_dir: PathBuf,
}
```

每个 crate 都公开一个 `pub fn module(ctx: &ModuleCtx) -> anyhow::Result<Box<dyn Module>>`
工厂函数。`run` 获取装箱模块的所有权，应一直运行到 `ctx.shutdown` 被取消（或返回错误以
提前中止——调用方会记录日志并继续，而不是让整个进程崩溃）。

<a id="config-schema"></a>
## 配置结构

从 `--config <path>` 或 `~/.tc-npc/config.json` 加载（文件不存在只意味着使用默认值；
在这个默认位置出现之前的旧 `./config.json` 会在首次运行时自动迁移到新位置——见
`crates/npc-core/src/config.rs` 中的 `Config::resolve_path`/`Config::load`）；先通过
`dotenvy` 加载 `.env`，然后由一组固定的环境变量覆盖对应的 JSON 字段。完整示例见
`config.example.json`，权威的字段列表和默认值见 `crates/npc-core/src/config.rs`。顶层
分区：`api`、`tts`、`stt`、`talk`、`memory`、`vision`、`speech`、`action`、`vrc`、
`scheduler`、`schedule_profile`、`translation`、`server`、`character`、`mist`。
`Config::redacted_json()` 会遮盖所有 `api_key` 字段，以便在 Web 界面中安全显示。

`talk.prompts[].content` 中的提示词模板支持以下占位符：`{{session_meta}}`、
`{{short_term_memory}}`、`{{long_term_memory}}`、`{{person_memory}}`、`{{persona}}`。
`{{person_memory}}` 的填充方式与其他记忆占位符相同——没有内容时为空字符串——在它出现
之前写的模板也能照常工作（未知占位符不会报错，只是不起作用）。

<a id="spoken-reply-discipline-npc-talk"></a>
## 口语回复规范（`npc-talk`）

回复会被朗读出来（npc-speech 会把 `chat_response` 直接交给 TTS），也会显示为聊天气泡，
所以它必须是 *口语*，而不是书面文字。分为两部分，都在 `crates/npc-talk/src/style.rs` 中：

- **`SPOKEN_REPLY_RULES`**——一条内置的系统消息，插在 `talk.prompts` 之后、情绪状态之前：
  不要舞台说明或旁白，不要 markdown/表情符号/说话人前缀，不要换行，1–2 个短句，另外还有
  从 `tik-choco-lab/archives/agent-conversation` 的对话质量研究中改编而来的话轮转换/
  对话基础/收尾规则。它放在二进制程序里而不是 `config.json` 里，因为 `talk.prompts` 默认
  是 *空的*——只放在配置里的规则，就是 NPC 平时运行时根本没有的规则。如果你的提示词已经
  涵盖了这些，可以用 `talk.style_rules: false` 关闭它。
- **`sanitize_reply`**——作用于最终的回复（在任何过滤处理之后、发布/写入历史之前）：
  去除括号里的舞台说明（“（ふっと視線を緩め…）”）、星号角色扮演标记、markdown 行首标记
  以及空行。无论提示词怎么写，小型本地模型都会漏出这些内容。

<a id="silence-talkallow_silence-default-on"></a>
### 沉默（`talk.allow_silence`，默认开启）

一个话轮可以以 NPC 什么都不说结束——没有这一点，每句话都会得到回答，对话永远无法真正
结束。进入 [`is_silence`] 有三条路径，处理方式都一样：

- 模型输出回复规则中定义的 `<silence>` 标签（对话已结束、话不是对 NPC 说的、无法理解的
  STT 片段）；
- 情绪模型的收尾状态机产生无言的“……”（告别已经回过了，对方只是在附和）；
- 清理之后回复中没有任何可说的内容（全部是舞台说明）。

沉默的话轮会发布 `agent:chat` / `chat_silent` `{reason, input}`，而不是 `chat_response`：
不朗读、不画气泡、也不把助手话轮写入历史——但 `chat_log` 仍会以空输出发布，所以即使没有
回答，npc-memory 也会记录对方说了什么。npc-server 将其作为 WS 的 `silent` 帧转发，Web
界面据此停止“正在输入”提示，并留下一行淡色的“応答しませんでした”。
`talk.allow_silence: false` 会恢复总是回答的行为。

[`is_silence`]: ../crates/npc-talk/src/style.rs

<a id="scheduled-actions"></a>
## 定时动作

`scheduler.announcements[].actions[]` 移植自 Go `agent-scheduler` 的 `redis_actions`：
播报触发时额外发布的总线消息，独立于它的 `text`（没有文本、只有动作的条目，完全可以表示
“17:00 做某件事”）。每个条目以 `kind` 作为标签（`npc_core::config::ScheduledAction`）：

| `kind`     | 发布内容                                             |
|------------|------------------------------------------------------|
| `speak`    | `agent:interrupt` / `tts` `{content, chime_file}`     |
| `action`   | `agent:action` / `action` `{content}`（自然语言 → npc-action） |
| `command`  | `agent:action` / `command` `{text}`（CLI 分发器）     |
| `chat`     | `agent:sense` / `speech` `{content}`（由 npc-talk 回答） |
| `suspend`  | `agent:interrupt` / `suspend`                         |
| `resume`   | `agent:interrupt` / `resume`                          |
| `raw`      | 原样发布 `{topic, type, payload}`——即 Go 中的原始写法 |

只有 `npc_scheduler::fire_announcement` 这一处负责执行，时钟和
`POST /api/scheduler/test` 共用它。

<a id="voice-cascade-npc-speech"></a>
## 语音级联（`npc-speech`）

从 Go `agent-speech` 移植过来的“麦克风→回复”循环：

```
mic (cpal capture thread) → resample to stt.input_sample_rate → RMS VAD
  → WAV segment → POST /audio/transcriptions → agent:sense / speech
  → npc-talk → LLM → agent:chat / chat_response
  → POST /audio/speech → cpal playback thread
```

这个模块有两点与其他模块不同：

**它始终启动。** `tts.enabled` / `stt.enabled` 控制的不是启动，而是两个音频线程，
`apply_config` 会在每次 `npc:config` 的 `config_updated` 时启动或停止它们。同一处理过程中，
`speech.input_device` / `input_sample_rate` 变化时重启采集线程，`speech.output_device`
变化时重启播放线程，其他情况下两者都不动，这样无关的配置保存不会把回复从半句处切断。
接入点、模型、音色和 VAD 参数都从模块自己持有的最新配置副本中读取，因此 `stt`/`tts`/
`speech` 下的任何设置都不需要重启应用。（对其他所有模块而言，`ctx.config` 仍然是启动时的
快照。）

**插话（barge-in）。** 片段播放期间，麦克风音频永远不会到达 VAD——转写智能体自己的声音
会让它自言自语。开启 `stt.barge_in`（默认）时，麦克风仍会以
`stt.input_threshold × stt.barge_in_factor` 为基准被 *测量*；持续高于这条线的说话会停止
播放并发布 `agent:interrupt` / `interrupt`，随后这次打断由普通的 VAD 路径接收。系数大于
1.0，是因为放在扬声器旁边的开放麦克风听到智能体的声音大致与说话音量相当；如果回复会打断
自己，就调高它，或者关闭插话，让麦克风在整个片段播放期间保持静音。优先片段
（`agent:interrupt` / `tts`——提示音、日程播报）不受影响，与 Go 原版中的
`!a.isPriorityPlaying.Load()` 一致。

<a id="sound-library-chime--bgm"></a>
### 声音库（提示音 / BGM）

播报的 `chime_file` 和 `bgm_file` 来自 `{data_dir}/sound/`（`npc_core::sound`）——与
`vrm/` 和 `sprites/` 一样采用“文件夹就是库”的方式，由 `GET /api/sound` 列出，并在
“予定”标签页的下拉框中选择。

引用 **不** 要求是库中的文件名，因为这两个字段比文件夹出现得更早。`resolve_sound_path`
依次尝试：绝对路径原样使用；然后 `{data_dir}/sound/{ref}`；然后 `{data_dir}/{ref}`
（这样在只能从数据目录启动进程才能找到文件的时期写下的 `"sound/chime.wav"` 仍能解析）；
最后是原样的引用——也就是它一直以来相对于当前工作目录的解释。以前能用的都不会失效；
变化在于单独一个 `chime.wav` 现在有了意义，而且无论进程从哪里启动，意义都相同。注意这里
有意跳过了列表接口所使用的 `validate_sound_file_name`：配置由操作者在本地编写，可以合理地
指向任何位置，而通过 URL 传来的名字则不行。

解码由 `npc-speech` 的 `wavio::decode_audio` 完成，它根据容器本身的魔数而不是扩展名来分派：
`RIFF` 交给 `hound`，其余全部交给 symphonia（仅 mp3——`default-features = false`）。
`SOUND_EXTENSIONS` 和 symphonia 启用的 feature 是同一个决定的两半；只扩大列表而不扩大
解码器，会让选择器里出现播放时才失败的文件，而原因只有一行日志。混音随后在阻塞线程上
运行（`mix_off_thread`）：一整首 BGM 需要数秒的 CPU 时间，不适合放在运行时的工作线程上。

<a id="simultaneous-interpretation-npc-translate"></a>
## 同声传译（`npc-translate`）

移植自 Go `agent-speech` 的翻译部分（`handleTranslation` / `handleAgentTranslation`），
由 `config.translation` 控制：

- `mode: "off"`——什么都不运行。
- `mode: "interpret"`——听到的话（`agent:sense` / `speech`）会被翻译，并且
  **npc-talk 不回答它**：npc-talk 读取同一设置，在此模式下丢弃语音输入，因此 NPC 纯粹
  充当译员。
- `mode: "assist"`——正常对话，听到的话和 NPC 的 `chat_response` 会作为字幕被翻译。

接着由 `scope` 选择实际翻译哪一部分——`"input"`（仅听到的话）、`"output"`（仅 NPC 的
回复），或 `"both"`（默认值，也是该设置出现之前所写的所有配置的行为）。它特意与 `mode`
分开成为独立的维度：mode 决定 NPC 是否回答，scope 决定给什么加字幕。并非每种组合都有
效果——`interpret` + `output` 要求给已被该模式抑制的回复加字幕，结果什么都不翻译，
npc-translate 会在启动时警告，Web 界面也会在选择时警告。

目标语言为 `target_language`（以及可选的 `target_language_2`），`auto_reverse` 会把 *以*
目标语言写成的回复反向翻译回 `source_language`。结果以 `translation` 消息的形式发布到
`npc:ui`——每种目标语言一条，与之前发布的“听到了这句话”消息共用一个 `id`，以便界面
分组——并可选择通过 OSC 同步到 VRChat 的聊天框（`translation.chatbox`）。

与 npc-scheduler 一样，npc-translate 始终启动，并从 `npc:config` 的 `config_updated` 中
重新读取 `config.translation`，因此可以在 Web 界面中切换模式和语言而无需重启；LLM 连接
（`api.*`）仍然只在启动时读取。

### VRChat 聊天框的 AI 标识

同一 VRChat 实例中的其他人，仅凭聊天框或合成语音，可能无法察觉这句话由 AI 生成。因此，
凡是 AI 生成并发送到聊天框的内容，开头都会带一个简短的标识（默认 `🤖 AI`）。这是为了
提高透明度的提示，不构成法律意见；具体使用是否需要披露，由运营者自行判断。

- **默认开启，只能修改文字。** `vrc.ai_label` 与 `vrc.translation_label` 可以修改标识
  文字（任何语言均可）；留空则恢复默认。不存在不带标识就发送 AI 文本的设置。
- **逐条标注，而非按会话。** 标识包含在每条聊天框内容中，中途加入的人也能看到，也不会
  另外向聊天框发送“我是 AI”的消息。凡使用聊天框之处都会带标识（语音回复与播报由
  `vrc.chatbox` 控制，翻译由 `translation.chatbox` 控制）；两者都关闭时，不向聊天框发送
  任何内容，也就没有标识。
- **没有聊天框时的语音。** 在 `vrc.chatbox` 关闭的情况下用 TTS 说话时，画面上没有任何
  表明这是 AI 声音的提示。因此 npc-speech 会在第一句之前，以及 10 分钟以上没有说话之后，
  先朗读一句简短的提示（“这是 AI 语音。”，按 `language` 选择语言，`auto` 时按回复文字
  判断）。聊天回复和播报都适用（`tts.ai_notice`，默认开启；仅在听众已能明显知道是 AI 时
  才关闭）。
- **长度。** 聊天框最多 144 个字符。标识一定保留，正文会被截短（自定义标识最多 32 个字符）。
- **不同类型的内容。** AI 自己说的话（语音回复、播报、NPC 回复的翻译）使用 `ai_label`。
  将本人发言翻译出来的内容同样是模型生成的文本，也会加标识，但使用含义更窄的
  `translation_label`（`🤖 AI translation`），避免被误读为 AI 角色在说话。听到的发言
  （某人所说内容的转写）是此人自己的文字，原样发送。

<a id="characters"></a>
## 角色

`npc_core::character` 把角色卡以 JSON 文件的形式保存在 `{data_dir}/characters/{id}.json`
（`data_dir` = `~/.tc-npc/`）。`import_tc_town_export` 把 tc-town 的角色导出包
（`{"app":"tc-town","version":1,"kind":"character","characters":[...]}`）解析为
`Character`；`persona_prompt` 把 `CharacterSheet` 渲染成 tc-town 自身使用的、分节的日语
系统提示词格式（跳过空的分节）。

角色 id 会进入文件路径，因此 `load_character`/`save_character` 会拒绝包含分隔符、`..` 或
`:` 的 id——`PUT /api/characters/{id}/avatar` 会把 id 直接放进写入路径。

**切换角色即时生效。** `POST /api/characters/{id}/activate` 会在 `npc:config` 上发布
`config_updated`；npc-talk 已有的订阅者（`npc_talk::module`）会把 `character.active_id` 与
上次应用的值比较，一旦变化就重新加载角色卡，用 `persona_prompt` 重新渲染，并通过
`set_persona` 安装到引擎上。人设保存在引擎的 `ChatState` 中，位于一个聊天话轮在整个过程中
都持有的同一把互斥锁之后，因此切换绝不会把人设从正在进行的话轮下抽走——它会在下一个
话轮生效。清空 `active_id`，或角色文件已经丢失时，人设会被重置为无：继续扮演操作者刚刚
停用的角色是更糟的失败。对话历史和按对象区分的情绪状态被有意保留（清除它们会重新带来
取消重启本想避免的那种中断）。

<a id="avatars-vrm"></a>
### 化身（VRM）

角色可以带有 `avatar: {kind: "vrm", file}`，指向模型文件夹 `{data_dir}/vrm/` 中的一个
`.vrm`（`npc_core::vrm`）。**文件夹就是库**：tc-npc 运行在操作者自己的机器上，手动复制
进去的模型立即可用，`POST /api/vrm/{file}` 只是从浏览器完成这次复制的一种方式。这与
tc-town 有意不同：tc-town 没有可以写文件的服务器，因此把模型保存在 IndexedDB 中；两个库
是分开的（它们甚至不是同一个源）。

引用使用 **文件名** 而不是内容哈希，因此文件被替换后仍然稳定，文件被删除后引用也会保留：
角色指向一个不在文件夹中的模型，在任何地方都不算错误——Web 界面会退回到简单的首字显示。
因此 `import_tc_town_export` 也会带上 tc-town VRM 化身的 `fileName`，只要把同一个 `.vrm`
放进文件夹，导入的角色就会挂上化身，无需其他步骤。每个名字在接触磁盘之前都会经过校验
（`validate_vrm_file_name`）。

角色不是必需的。`config.character.avatar_file` 指定在没有启用角色提供模型时显示的模型，
因此无需先导入 tc-town 导出文件，放进一个 `.vrm` 就能直接对话——无论哪种情况，NPC 在
没有角色卡时都能进行对话。解析顺序为：启用角色自己的 `avatar`，否则
`character.avatar_file`；两种情况下，如果文件不在文件夹中，该引用都会被丢弃
（`npc_server::ws::avatar_ref`）。

任何改变这一结果的操作都会广播一个 `avatar` 帧，因为 `hello` 只在连接时携带它。

模型在浏览器端渲染（three.js + `@pixiv/three-vrm`，见 `web/src/vrm/`，通过动态
`import()` 作为独立的代码块加载，因此从不显示化身的会话不会下载它），口型同步也在这里
驱动——见[语音级联](#voice-cascade-npc-speech)中的 `speaking` 帧。

<a id="avatars-live2d"></a>
### 化身（Live2D）

`avatar: {kind: "live2d", file}` 指向 `{data_dir}/live2d/` 中的一个模型 **文件夹**
（`npc_core::live2d`）。Cubism 4/5 的导出不是单个文件：它的 `.model3.json` 通过相对路径
引用 `.moc3`、纹理、物理、表情和动作，因此库是每个模型一个子文件夹，每个文件都以
“模型 + 相对路径”来定位。三层以内存在 `.model3.json` 的文件夹就是一个模型（最浅的那些
中按名称排第一的是入口）；手动放入的文件夹会和其他库条目一样被列出。模型名和相对路径会
进行词法校验（不允许 `..`、另一种分隔符、驱动器前缀、开头的点或控制字符），提供或写入的
路径还会额外规范化，并且必须仍位于模型文件夹内，因此符号链接无法把路径引到外面。

Live2D 模型和精灵图一样按角色分配；独立的 `character.avatar_file` 仍然是 VRM。

浏览器使用 pixi.js 6 + pixi-live2d-display（Cubism 4 构建）渲染模型，它们作为独立的
代码块（`web/src/live2d/mount.ts`）仅在显示 Live2D 化身时加载。模型的 `Idle` 组循环播放，
眨眼/呼吸来自模型自身的设置；tc-npc 添加的是嘴（与 VRM 嘴部相同的包络跟随器
`web/src/lib/mouth.ts`，写入模型的 `LipSync` 参数，没有则写入 `ParamMouthOpenY`）和
表情（与 VRM 面部相同的 `decideEmotion` 输出，由 `web/src/lib/live2d-expression.ts`
匹配到模型的表情名；没有匹配就不显示表情）。

**Cubism Core** 是 Live2D Inc. 的专有运行时，从不随附——既不在二进制中，也不在 `dist`
中。`config.character.live2d_core_url`（空 = 官方 URL）指定浏览器从哪里获取它，
`config.character.live2d_core_accepted` 记录操作者是否同意了它的许可证；在同意之前，舞台
会显示同意提示，不获取任何内容。Core 是整个页面范围的单例，因此更改 URL 后需要重新加载
才能生效，舞台会提示重新加载。获取失败只会显示在 Live2D 舞台上。

`#/avatar` 窗口中的摆放（一个锚点——底部/居中/顶部——加上拖动的偏移和滚动的缩放）按
模型和锚点保存在 `localStorage` 中，与 VRM 的相机记忆方式一致。

<a id="person-memory"></a>
## 人物记忆

记忆可以与某个具体的人关联，而不只是与整段对话关联。数据模型、磁盘存储和传输格式转换
位于 `npc_core::person`（与 `npc_core::character` 并列，在 `{data_dir}/people/{id}.json`
下采用同样的一条记录一个文件的布局，同样使用原子的 tmp+rename 保存）：

- `Person { id, name, aliases, first_seen, last_seen, encounter_count,
  appearance, facts: Vec<PersonFact>, familiarity, source, notes }` 和
  `PersonFact { text, source, created_at }`——磁盘上的 snake_case 形式。
- `people_dir` / `list_people` / `load_person` / `save_person` /
  `delete_person`——存储操作，都接收 `data_dir: &Path`；id 在接触文件系统之前会按
  `[A-Za-z0-9-]` 校验，因此精心构造的 id 无法逃出 `{data_dir}/people/`。
- `new_person(name, source)` 创建一条新记录（uuid v4 id，`first_seen`/`last_seen` =
  当前时间，`encounter_count` = 1）。
- `normalize_person_name` / `find_person` 将说出或输入的名字与已有记录匹配：去除首尾空白，
  折叠全角空白，去掉末尾的日语敬称（さん/くん/ちゃん/様/氏/先生/せんせい），转为小写，
  再与 `name` 及 `aliases` 中的每一项比较。
- `person_to_wire(&Person) -> serde_json::Value` 是把磁盘上的 snake_case 形式转换为
  REST/WS 和 Web 界面使用的 camelCase `PersonRecord` JSON 形式的唯一位置；npc-memory 和
  npc-server 都调用它，而不是重复编写字段映射。

<a id="data-flow-chat--person"></a>
### 数据流：聊天 → 人物

1. 说话人名字随语音一起到达——来自 `agent:sense`/`speech` 的可选 `speaker` 字段、
   `agent:chat`/`chat_log` 的可选 `speaker` 字段，或日程/事件的用户名——npc-memory 通过
   `find_person` 把它解析为一个 `Person`，没有匹配时新建一条（`source: "chat"` 或
   `"event"`）。
2. npc-memory 请 LLM（`memory.people.extract_prompt`）从最近的话轮中提取关于对话中提到的
   人物的新事实，形式为 `{name, facts}` 的 JSON 数组。
3. 提取到的事实追加到匹配人物的 `facts` 中（超过 `memory.people.max_facts` 时丢弃最旧的），
   更新 `last_seen` 和 `encounter_count`，然后保存记录。
4. npc-memory 在 `topic::MEM` 上以 `person_memory`（`{person_id, name, content}`）发布一份
   简短档案；npc-talk 的 `ChatEngine` 保存它，并像 `{{short_term_memory}}`/
   `{{long_term_memory}}` 一样填充提示词模板中的 `{{person_memory}}`——没有内容时为空。

<a id="data-flow-vision--person"></a>
### 数据流：视觉 → 人物

启用 `vision.person_detection` 时，npc-vision 的 VLM 调用在每个截屏周期内可以调用一次
`observe_person` 工具；工具处理器会在 `topic::SENSE` 上发布 `person_seen`，内容为
`{name, appearance, note, source: "vision"}`（`name` 经常为空——模型常常无法从屏幕上读出
名字）。如果启用了 `memory.people.link_vision`，npc-memory 会先按名字、再按外貌把它与已有
记录匹配，要么合并到匹配项（更新 `appearance`/`last_seen`/`encounter_count`），要么新建
一条记录（`source: "vision"`）。由于并不总能从屏幕上恢复名字，npc-memory 会限制它创建的
无名、仅来自视觉的记录数量，而不是在 VLM 每次用略有不同的说法重新描述同一位身份不明的
访客时都新建一个 `Person`。

由于事实提取和人物检测都要经过 LLM/VLM，这只能尽力而为：一次目击可能匹配不上，一个事实
可能被遗漏，一个名字可能被读错——这些都不保证识别准确。

<a id="person-tagged-long-term-memory"></a>
### 带人物标签的长期记忆

在已解析出的人物处于上下文中时创建的长期记忆块，保存时会把 `metadata.person_id` 设为该
人物的 id（未解析出人物时为空）。对长期存储的 RAG 检索会给 `metadata.person_id` 与当前
上下文人物相符的结果一点相关度加分，因此关于正在交谈的人的记忆，会排在关于其他人的、
其他方面相似的记忆块之前。`GET /api/people/:id` 复用同一个 `metadata.person_id` 字段来
列出某个人物的记忆。

<a id="the-face-affect--vrm-expression"></a>
## 面部（情绪 → VRM 表情）

化身的表情不是通过让模型给回复打标签来选的。它直接来自聊天话轮已经计算出的情绪状态，
分为两个阶段，分别位于传输线的两侧：

1. `npc-talk` 的 `AffectState::update`（crates/npc-talk/src/affect.rs）把对方的话语折算进
   22 个驱动值，作为 `affect` 帧发布。
2. `decideEmotion`（web/src/lib/vrm-emotion.ts）把一帧归结为六种 VRM 标准表情之一，由
   `VrmAnimator` 平滑地过渡过去。

这条管线有三个特性容易出错，而且在 diff 中看不出来，所以值得写明：

- **积分器是有界的。** 驱动值每一步的变化按剩余空间缩放（向上为 `delta * (1 - level)`，
  向下为 `delta * level`）。最初的移植版本无界积分，使其不动点落在 `base + delta/pull`——
  对于普通对话每个话轮都会推动的所有驱动值，这个值都高于 1.0。这些驱动值几个话轮内就会
  卡在 1.0，完全不再携带信息，既冻结了面部，*也* 冻结了 `to_prompt` 传给人设的前三个
  驱动值。这是 affect.rs 唯一有意偏离其 TypeScript 原版的地方；见该文件中的说明。
- **戒备会影响提示词，但不影响面部。** 较低的 `familiarity` 会增加皮质醇/去甲肾上腺素，
  让 NPC 对陌生人显得有所戒备，这对人设是对的，对面部却是错的——不加处理的话，一句礼貌的
  初次问候会看起来像是在生气。由 `vrm-emotion.ts` 减去这部分贡献的估计值，而不是由
  affect.rs 去抑制它，因此两个使用方可以有意地得出不同结果。
- **判定是有状态的。** `decideEmotion` 接收上一次的判定，并应用切换余量和最短保持时间，
  因为每帧取 argmax 时，只要两种情绪得分接近就会闪烁。因此使用方必须通过 `useEmotion`
  （web/src/hooks/useEmotion.ts），并且每个显示面只调用一次——两个调用点就是两个相互
  独立的状态机。

<a id="evaluating-a-change"></a>
### 评估一项改动

两个阶段都无法靠阅读代码来判断，因此都要对照人工标注的对话来打分。`just eval-emotion`
会把 `eval/emotion/dataset.jsonl` 通过真实的情绪模型重放，再把生成的帧通过真实的映射，
输出准确率、混淆矩阵以及 dev/holdout 差距。数据格式和数据集拆分的原因见
[eval/emotion/CONTRACT.md](../eval/emotion/CONTRACT.md)。

一项改动是否算改进由两个数字决定。第一个是 **“总是预测 neutral”的常数模型**，它的结果
会打印在每个准确率旁边：真实对话中的大多数话轮确实是 neutral，所以一个映射即使已经不再
表达任何东西，也能拿到看起来还不错的分数——被它取代的投票式映射实际得分就 *低于* 这个
常数。第二个是 **dev/holdout 差距**：词表是由能看到 dev 中措辞的人调的，差距一旦拉开，
就说明这种调整没能泛化。`emotion-eval.test.ts` 对两者都做了断言。

<a id="ws--rest-protocol-implemented-by-npc-server"></a>
## WS / REST 协议（由 `npc-server` 实现）

WS 接口被有意设计为一个姊妹应用（`tc-assistant2`）所定义的“扩展 API”的超集，因此按那份
规范编写的客户端在这里无需修改即可使用——纯粹为这种兼容性而存在的部分，见
[请求关联](#request-correlation)以及下面的 `event`/ack 行。发现机制也相同：实际绑定的
端口会以十进制文本写入 `{data_dir}/server-port.txt`，因为 `bind_with_retry` 可能不得不
退回到配置以外的端口，否则进程外客户端将无法找到服务器。

<a id="request-correlation"></a>
### 请求关联

客户端的 `input` 会以 `inputAccepted {requestId}` 确认，最终回答它的 `response` 带有同一个
`requestId`。由于回复是由与接收请求不同的模块异步生成的，这个 id 必须跨越三个 crate 保留
下来：

1. `npc-server` 的 `ws.rs` 把 id 作为 `request_id` 写入它所发布的 `agent:sense`/`speech`
   载荷——与已有的可选字段 `speaker` 并列。
2. `npc-talk` 读取它（`module::extract_request_id`），并把它 **作为调用参数** 传递，而不是
   放在 `ChatState` 中：两个话轮可能同时排队，共享状态会让第二个话轮在第一个发布之前覆盖
   它的 id——这正是这套传递机制要防止的那个 bug。
3. 结束话轮的三种结果中的任意一种会把它放回总线：`chat_response`（说了话）、`chat_silent`
   （有意什么都没说——这仍需释放正在等待的客户端），或 `chat_error`（话轮直接失败，因此
   另外两种都不会出现）。`bus_forward` 把每一种都转换成 `response` 帧。

由 NPC 自己发起的话轮——日程播报、由视觉触发的发言——没有请求者，因此该字段是 **不存在**
而不是空，`bus_forward` 报告 `requestId: "-"`。这种情况下根本不会发布 `chat_error`：没有人
在等待的错误只是一行日志，而不是广播。

<a id="websocket-server--client-ws"></a>
### WebSocket，服务器 → 客户端（`/ws`）

| 帧               | 字段                                             |
|-------------------|--------------------------------------------------|
| `hello`           | `{version, modules, character, avatar?}`——能解析出化身时 `avatar` 为 `{kind, file}`（`kind` 为 `"vrm"`、`"sprite"` 或 `"live2d"`）。它与 `character` 并列，而不是其中的字段：NPC 在不加载角色卡的情况下也能聊天，所以化身会解析为启用角色自己的设定 *或* 独立的 `config.character.avatar_file`（见[化身](#avatars-vrm)） |
| `chat`            | `{role: "user"\|"assistant", text, ts}`          |
| `ttsLine`         | `{text, translations?}`——**每句话** 一帧，由 npc-speech 在即将朗读该句时发布（不是每条回复一次）。TTS 关闭时不出现是正确的：没有任何内容在朗读 |
| `sense`           | `{kind: "vision"\|"speech", text, ts}`            |
| `translation`     | `{id, source: "user"\|"agent", original, lang, text, reversed, ts}` |
| `memory`          | `{kind: "short"\|"long", text}`                   |
| `actionLog`       | `{text}`                                          |
| `position`        | `{x, y, heading}`                                 |
| `volume`          | `{level}`                                         |
| `voice`           | `{active}`——语音级联循环开始/停止开关的位置；在 `hello` 之后立即发送，每次变化时广播 |
| `avatar`          | `{avatar}`——要显示的 VRM 发生了变化（设置/清除、添加/删除模型，或启用了另一个角色）；没有时为 `null`。之所以广播，是因为 `hello` 只在连接时携带化身，否则已经打开的标签页在重新加载之前不会察觉 |
| `speakingLevel`   | `{level}`——当前可听见的声音有多响（0..=1），片段播放期间由 npc-speech 的播放线程大约每 50ms 发布一次，结束时发布一次 `0`。它决定 VRM 化身的嘴张开多大，从而跟随真实的语音包络而不是固定的振荡。它与 `speaking` 分开，后者仍是权威的开/关状态：忽略此帧的客户端也能正确播放动画 |
| `speaking`        | `{active}`——合成语音正在（或不再）从主机扬声器中播出。仅在状态切换时由 npc-speech 的播放线程发布，Web 界面用它为 VRM 化身做口型同步：浏览器从不接收音频，而 `ttsLine` 在 *文本* 准备好时（甚至在请求合成之前）就会触发，所以两者都无法替代它 |
| `status`          | `{modules}`                                       |
| `error`           | `{message}`                                       |
| `inputAccepted`   | `{requestId}`                                     |
| `eventAccepted`   | `{kind}`——对客户端 `event` 的确认 |
| `interruptAccepted` | `{}` |
| `suspendAccepted`  | `{}` |
| `resumeAccepted`   | `{}` |
| `response`        | `{requestId, status: "done"\|"error", text?, message?}`——`requestId` 是开启该话轮的 `inputAccepted` 中的 id，经由总线传递（见[请求关联](#request-correlation)）。`"-"` 表示该话轮是自发的（日程播报、视觉触发的发言），没有人在等待它 |
| `person`          | `{person: PersonRecord}`——创建和更新时都会发送，由 `person_updated` 转发（`agent:mem`/`npc-server` 处理器，见[人物记忆](#person-memory)） |
| `personDeleted`   | `{id}`——由 `person_deleted` 转发                     |

<a id="websocket-client--server"></a>
### WebSocket，客户端 → 服务器

| 帧           | 字段                                                |
|--------------|-----------------------------------------------------|
| `input`      | `{text, speaker?}`——如果有 `speaker`，它会附加到生成的 `agent:sense`/`speech` 载荷上，以便 npc-memory 将其解析为某个人物 |
| `command`    | `{text}`                                            |
| `interrupt`  | `{}`——作为 `agent:interrupt` / `interrupt` 发布；当麦克风听到你在回复过程中插话时，npc-speech 也会发出同样的信封（带有 `{"source": "barge_in"}`） |
| `suspend`    | `{}`——在 `resume` 之前，于 WS 层暂存收到的 `input`/`event`（有界队列，溢出时丢弃最旧的），**并且** 暂停 TTS 播放。播放部分会在 `npc-speech: SUSPEND_TIMEOUT` 之后自动解除；输入闸门不会，但发起暂停的客户端断开时会被释放——因此崩溃的扩展不会让 NPC 卡死，而关闭一个无关的标签页也不会让它恢复 |
| `resume`     | `{}`                                                |
| `voiceStart` | `{}`——语音级联循环的总开关：麦克风 → VAD/STT 恢复向 `agent:sense`/`speech` 输入，`chat_response` 回复也会重新被朗读。与 `suspend`/`resume` 不同，它永不过期 |
| `voiceStop`  | `{}`——麦克风不再进入 STT 管线，回复不再朗读；cpal 输入流保持打开，因此可以立即重新开始 |
| `event`      | `{kind, userName?, text?, amount?, tier?, message?, rewardTitle?}`——`userName` 也会作为 `speaker` 传递。种类：`follow`、`subscribe`、`resub`、`gift`、`cheer`、`raid`、`points`；未知种类会退回使用 `text` 作为描述。`amount` 的含义由种类决定（月数、bits、观众数、赠送数量）——除了真正的捐赠之外，有意 **不** 以货币形式显示 |

<a id="rest"></a>
### REST

- `GET /healthz` → `{ok: true}`
- `GET /api/state`
- `GET /api/config`（已遮盖） / `PUT /api/config`
- `GET /api/characters`
- `POST /api/characters/import`（tc-town 导出的 JSON 正文）
- `POST /api/characters/{id}/activate`——写入 `character.active_id`，并与
  `PUT /api/config` 一样在 `npc:config` 上发布 `config_updated`，因此 npc-talk 会即时
  切换人设（见[角色](#characters)）。无需重启。
- `PUT /api/characters/{id}/avatar` → 正文 `{file, kind?}` 让角色指向 VRM 文件夹中的模型
  （`kind` 省略或为 `"vrm"`）、精灵图（`"sprite"`）或 Live2D 模型文件夹（`"live2d"`）；
  `{file: null}`（或 `""`）清除它。模型必须已经在文件夹中——不存在的名字会返回 404，
  而不是保存一个永远无法解析的引用。
- `GET /api/vrm` → `{models: [{file, name, size}], dir, default}`——`{data_dir}/vrm/` 的
  列表、它的绝对路径（显示在“キャラ”标签页中，让操作者知道该把文件直接放在哪里），以及
  独立默认化身的文件名（没有时为 `""`）。
- `PUT /api/vrm/default` → 正文 `{file}` 设置 `config.character.avatar_file`，即没有启用
  角色提供模型时使用的化身；`{file: null}`（或 `""`）清除它。正是它让 VRM 可以在完全没有
  角色卡的情况下使用。它注册在 `/api/vrm/:file` 之前，以免 `default` 被当作模型名。
- `GET /api/vrm/file/{file}` → 原始的 `.vrm` 字节（`model/gltf-binary`），供浏览器的 VRM
  加载器使用。发送由文件大小和 mtime 生成的强 `ETag`，并以无正文的 `304` 响应
  `If-None-Match`，对于 10–50 MB 的模型，这正是缓存值得做的关键。`Cache-Control` 为
  `private, no-cache`——意思是“每次都重新验证”，而不是“不要缓存”：有了验证器，重新验证
  只需一个 `304`，而且与 `max-age` 不同，它不会留下覆盖模型（用相同文件名上传）后仍提供
  旧字节的时间窗口。
- `POST /api/vrm/{file}`（原始模型字节）把一个 `.vrm` 复制到文件夹中，替换同名文件。只有
  这条路由提高了 axum 的正文上限（`MAX_VRM_UPLOAD_BYTES`，200 MB）——默认的 2 MB 放不下
  一个模型。
- `DELETE /api/vrm/{file}`。指向被删除模型的角色会保留引用：恢复文件即可恢复化身。
- `GET /api/live2d` → `{models: [{name, entry, size}], dir, coreUrl,
  defaultCoreUrl, coreAccepted}`——`{data_dir}/live2d/` 中的模型文件夹（各自附带其加载的
  `.model3.json`）以及 Cubism Core 设置。
- `PUT /api/live2d/core` → 正文 `{url?, accepted?}` 更改 Core URL（为空时恢复为官方 URL；
  只接受绝对的 `http(s)` URL），和/或记录对许可证的回答。会写入配置文件。
- `GET /api/live2d/file/{model}/{*path}` → 按模型文件夹内的路径返回模型的一个文件，与 VRM
  路由使用相同的 `ETag`/`no-cache` 处理。无效的名字或路径返回 `400`。
- `POST /api/live2d/upload/{model}/{*path}`（原始字节）写入模型的一个文件，必要时创建
  文件夹。只接受 Cubism 导出中包含的文件类型（`json`、`moc3`、图片、声音），每个文件
  64 MB。“キャラ”标签页会逐个文件上传所选文件夹或解压后的 zip，并最后上传
  `.model3.json`；写入入口文件时会广播 `avatar`。
- `DELETE /api/live2d/model/{model}` 删除整个模型文件夹（符号链接的文件夹只删除链接）。
- `GET /api/sound` → `{sounds: [{file, name, size}], dir}`——提示音/BGM 文件夹
  `{data_dir}/sound/` 的列表及其绝对路径。只列出播放路径能解码的格式（`.wav`、`.mp3`），
  因此“予定”标签页的选择器不会提供播放时会失败的文件。没有对应的上传接口：
  `POST /api/sound/reveal` 会在操作者自己的文件管理器中打开该文件夹（浏览器做不到，但
  服务器就在同一台机器上），添加几首曲目时这样更快捷。文件夹会先被创建，因此在从未放过
  声音的安装环境中按钮也能用。它不接受路径参数——打开的文件夹是服务器端的常量。
- `POST /api/scheduler/test` → `{index?, text?, chime_file?, actions?}` 通过
  `npc_scheduler::fire_announcement` 立即触发一条播报（忽略时钟和 `scheduler.enabled`）；
  响应 `{ok, fired, spoke, actions}`，其中 `fired: false` 表示该条目什么都不做（既没有文本
  也没有动作）。
- `GET /api/affect/history?limit=N` → `{entries: [...]}`，按时间从旧到新，每个条目带有与
  `affect` WS 帧相同的 camelCase 字段。npc-server 保留一个有界的滚动缓冲区存放最近的快照
  （在 `bus_forward` 中与实时广播一同填充，和 `shortTerm` 缓存的做法相同），因为浏览器
  自己的情绪历史只有实时帧，每次加载页面时都是空的——“感情”标签页的趋势线先用它初始化，
  再用实时帧延伸，并按 `ts` 去重。
- `GET /api/memory` → `{shortTerm, longTerm}`；每个 `longTerm` 条目现在还带有 `personId`
  （记忆块的 `metadata.person_id`，没有则为 `""`——见[人物记忆](#person-memory)）。
- `GET /api/people` → `{people: PersonRecord[]}`，按 `lastSeen` 降序排列。
- `POST /api/people` → 正文 `{name, notes?}` 创建一条手动记录（`source: "manual"`；如果
  已存在匹配的名字/别名，则返回那条已有记录）→ `{person: PersonRecord}`。
- `GET /api/people/:id` → `{person: PersonRecord, memories: [{docId, text,
  createdAt}]}`，即该人物带有 `metadata.person_id` 标签的长期记忆，最新的在前，最多 50 条。
- `PATCH /api/people/:id` → 正文 `{name?, aliases?, notes?, appearance?}` 只更新所发送的
  字段 → `{person: PersonRecord}`。
- `DELETE /api/people/:id` → `{ok: true}`。
- 对 `/api/people*` 的 `POST`/`PATCH`/`DELETE` 成功时会在 `topic::UI` 上发布
  `person_updated` / `person_deleted`；未知的 `:id` 返回 404 `{error: "..."}`。
- `GET /` 以及所有非 `/api`/`/ws` 路径 → 内嵌的 `web/dist` 静态文件，并以
  `index.html` 作为 SPA 回退。

<a id="ownership"></a>
## 分工

这套脚手架（工作区、`npc-core`、`npc-llm`、CLI 骨架、占位 crate、文档、示例配置）是基础。
真正的逻辑由其他开发者在 `npc-talk`、`npc-memory`、`npc-speech`、`npc-vision`、
`npc-action`、`npc-scheduler` 和 `npc-server`（包括本脚手架有意不创建的 `web/` 前端）中
实现。

<a id="mist-optional-feature"></a>
## mist（可选功能）

`npc-mist`（`crates/npc-mist`）是一个可选的、由 feature 控制的模块，它把 tc-npc 连接到
[mistlib](https://github.com/tik-choco-lab/mistlib) P2P 网络（MPL-2.0）。它不包含在默认
构建中——`cargo check --workspace`/`cargo build --workspace` 永远不会触及它。使用
`cargo build --features mist`（或 `just check-mist` / `just build-mist`）构建时，会以固定到
特定标签（目前为 v0.6.0）的 git 依赖引入 `mistlib-core`/`mistlib-native` 并编译该模块；
这是一次较重的构建（mistlib 自带 WebRTC 协议栈）。只有当编译时启用了 `mist` feature *并且*
运行时 `config.mist.enabled` 为 true 时，`src/main.rs` 才会启动该模块（见
`crates/npc-core/src/config.rs` 中的 `config.mist`：`enabled`、`signaling_url`、
`room_id`）。

运行时，它会：

- 在 `{data_dir}/mist-node-id.txt` 生成（或加载）一个持久的节点 id
  （`tc-npc-<8 个十六进制字符>`）。
- 初始化 mistlib 引擎——当 `config.mist.signaling_url` 为空时，退回到 mistlib 自身的默认
  信令 URL（`mistlib_core::config::Config::new_default()`）——并只加入一个房间：
  - 如果设置了 `config.mist.room_id`：加入该房间，这是一个普通的在线状态/消息房间，目前
    不对其流量做特殊处理。
  - 否则，加入公开的 tc-town 角色目录房间（`tc-town-character-catalog-v1`）：在那里广播
    的条目会通过 mist 内容存储（`storage_get`）获取，按 tc-town 的 `CatalogPayloadV1`
    解析，转换为 `npc_core::Character`，并保存到 `{data_dir}/catalog/{id}.json`——有意与
    `{data_dir}/characters/` 分开，因为这些是操作者尚未选择导入的、*被发现* 的角色。每次
    发现都会以 info 级别记录日志，并发布一条 `npc:ui`/`action_log` 总线消息，使其显示在
    Web 界面的日志中。
  - 在本 crate 所依赖的固定标签版本中，mistlib-native 的引擎每个进程只跟踪 **一个** 已加入
    的房间，因此设置 `config.mist.room_id` 会让该次运行停用目录发现（以警告形式记录）——
    底层限制见 `crates/npc-mist/src/engine.rs` 中的模块文档注释。
- 在 `ctx.shutdown` 时离开房间并干净地释放引擎。

目录条目在未验证 tc-town 的 did:key 签名（`CatalogEntryWire.signature`）的情况下即被信任——
tc-npc 这边还没有 DID 身份/加密机制；见 `crates/npc-mist/src/catalog.rs` 中的
`NOTE (v1)` 注释。
