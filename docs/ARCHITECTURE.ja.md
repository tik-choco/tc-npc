# tc-npc アーキテクチャ

[English](ARCHITECTURE.md) · 日本語 · [简体中文](ARCHITECTURE.zh.md)

> この文書は [英語版](ARCHITECTURE.md) の翻訳です。内容が食い違う場合は英語版が
> 正となります。コード中の識別子、設定キー、トピック名、パスは英語のまま残しています。

`tc-npc` は、かつての Go 製 `agent-talk` / `agent-memory` / `agent-speech`
/ `agent-vision` / `agent-action` / `agent-scheduler` サービス(以前は Redis
pub/sub で結ばれた別々のプロセスでした)と Web UI サーバーを、1つの Rust バイナリに
まとめたものです。**Redis は使いません**: pub/sub バスはプロセス内の
`tokio::sync::broadcast` チャネルになりました。

<a id="role"></a>
## 役割

tc-npc はランタイムであって、作者ではありません。よそで作られたキャラクターを受け取って
実際に動かしますが、ペルソナの編集、成長インタビュー、公開といった機能は持ちません。
キャラクターは `import_tc_town_export`([キャラクター](#characters) を参照)か、
P2P カタログルームでの発見([mist](#mist-optional-feature) を参照)によって
流れ込むだけで、外へ出ていくことはありません。

キャラクターをどこに宿らせるかは、アクチュエーターのバックエンドと表示モードの違いであって、
別のアプリケーションではありません。OSC による VRChat アバター制御(`npc-action`)が
現在のバックエンドで、以下で説明する他のすべてのモジュールと同じ `Module`/バス構造の
裏側に組み込まれています。アクチュエーターのバックエンドを追加するときも同じやり方で
実装し、tc-npc をフォークすることはしません。

LLM への接続も同様に、依存先ではなく設定された接続先です。
`api.base_url`(`crates/npc-core/src/config.rs`)は、ローカルに常駐しているものを含め
任意の OpenAI 互換サーバーを指せますが、ここにはそのサーバーの存在を前提にしたものは
何もありません。そうしたものが一切ない、素の OpenAI 互換 API に対しても tc-npc は
同じように動きます。

<a id="crate-layout"></a>
## クレート構成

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

上のどのクレートも同じコンストラクター
`module(&ModuleCtx) -> anyhow::Result<Box<dyn Module>>` を公開しており、すべて実装済みです。
`src/main.rs` はこのコンストラクターを呼び、`Err` が返ってきたら警告をログに出して処理を
続けます。起動できないモジュールが1つあるからといって、プロセスの残りまで道連れにする
理由にはなりません。

どれを起動するかは、単純に「設定で有効になっているもの」ではありません。表している
ことが2種類あるためです。

- **設定で有効なときだけ起動する**: `npc-talk`、`npc-memory`、`npc-vision`、
  `npc-action`、そして(`mist` feature の内側の)`npc-mist`。これらを有効にするには
  再起動が必要です。
- **常に起動し、機能が無効なら待機する**: `npc-speech`、`npc-scheduler`、
  `npc-translate`、`npc-server`。これらは `npc:config` バストピックを監視し、
  Web UI から行った変更をその場で反映します。起動時の設定でこれらの *起動* を
  ゲートしていたせいで、音声のトグルや予定の編集が再起動するまで壊れているように
  見えていました。それは単に反映が遅れているのではなく、機能が壊れていると受け取られます。
  分けているのはそのためです。

`npc-server` が2つ目のグループにいるのには、さらに理由があります。Web UI、デスクトップの
ウィンドウ、TUI はどれもこれを通じて接続するので、他に何が動いていようと動いている
必要があります。

<a id="one-binary-four-modes"></a>
## 1つのバイナリ、4つのモード

実行ファイルはちょうど1つです。何をするかはサブコマンドで選び、どの成果物を配布したかでは
決まりません。

| モード | サーバーを持つか | `--features desktop` が必要か |
|---|---|---|
| `app`(既定) | はい | はい |
| `mascot` | いいえ — 既存のものに接続 | はい |
| `serve`(別名 `run`) | はい | いいえ |
| `tui` | いいえ — 既存のものに接続 | いいえ |

どちらも壊しやすいので、2つの帰結をはっきり書いておきます。

**Tauri をヘッドレスビルドに入れてはいけません。** ロードマップにある AR や物理ロボット
向けのターゲット、そしてあらゆるサーバー配置には、ウィンドウを出すディスプレイが
ありません。そのため `tauri`/`tauri-plugin-window-state`/`tauri-build` は `desktop`
feature の裏にあるオプションの依存関係で、`src/desktop/` も同じ `cfg` の裏で宣言されて
います。これは `crates/npc-mist` が `mist` feature に使っているのと同じ形で、理由も
同じです。feature なしの `cargo tree -e normal` は `tauri` の行を1つも出してはいけません。
これが不変条件で、確認するのは簡単です。feature なしでは、`app`/`mascot` はコンパイルに
失敗するのではなく、再ビルドを促す単純なエラーを返します。

**Windows では Tauri のイベントループがメインスレッドを占有します。** `src/main.rs` に
`#[tokio::main]` がないのはそのためです。ランタイムは手で組み立てて
`tauri::async_runtime::set` で Tauri に渡し、`app` がイベントループでブロックする前に
その上でモジュールを起動します。`serve` は同じランタイムを組み立てて、代わりに
`block_on` するだけです。`start_modules` が共通の起動経路なので、2つのモードが立ち上げる
ものがずれていくことはありません。

`npc-tui` は意図して **クライアント** にしています。バスもモジュールも `npc-core` への
依存も持たず、Web UI がすでに使っている HTTP/WebSocket API だけで tc-npc に接続します。
だからこそ `tc-npc tui` は、SSH のポートフォワード越しに別のマシンで動いている tc-npc に
接続できます。ポートの見つけ方は、プロセス外のクライアントが取るべき方法と同じで、
`~/.tc-npc/server-port.txt` を読みます。`bind_with_retry` が設定されたポートから
ずれている可能性があるので、このファイルには実際にバインドしたポートが記録されます。

<a id="the-actuator-seam-npc-action"></a>
### アクチュエーターの継ぎ目(`npc-action`)

`npc_action::actuator::Actuator` は、「動くと決める」が終わって「この特定の身体を動かす」が
始まる境目です。呼び出しは4つ(`vertical`、`horizontal`、`look_horizontal`、`jump`)で、
軸の値は `-1.0..=1.0` に丸められます。`Controller`(時間指定のプリミティブ)、
`Navigator`(推測航法によるメートル/度)、`Autopilot`(ルート)、コマンドディスパッチャーは
いずれも `Arc<dyn Actuator>` を持ち、具体的な身体の名前は出てきません。現在の実装は
`VrcClient`(`osc.rs`)ただ1つで、それを構築するのは `ActionModule::run` の1か所だけです。
**身体を追加するときは、そこで差し替える2つ目の実装になります**。[役割](#role) を
参照してください。

このトレイトは、この層をテスト可能にするものでもあります。以前は軸を動かすのに本物の
UDP ソケットが必要だったので、その上のコードは計算部分しかテストされていませんでした。
`actuator::test_support::RecordingActuator` は呼び出しを順番どおりに記録します。
`controller.rs` のテストはこれを使って、最も重要な契約を固定しています。軸は置かれた
位置に留まるので、**キャンセルされたホールドでも必ずゼロに戻す** 必要があります。
そうしないと、きっかけになったコマンドが途中で打ち切られた後も身体が歩き続けます。

<a id="the-bus"></a>
## バス

`npc_core::bus::Bus` は1つの `tokio::sync::broadcast::Sender<BusMessage>`(容量 256)を
包んでいます。各モジュールは `ModuleCtx.bus` 経由でそのクローンを受け取り、`publish` や
`subscribe` ができます。エンベロープの形は Go のサービスから変わらず
`{"type": "...", "payload": ...}` です。

<a id="topics-npc_corebustopic"></a>
### トピック(`npc_core::bus::topic`)

| 定数        | 値                |
|-------------|-------------------|
| `CHAT`      | `agent:chat`      |
| `MEM`       | `agent:mem`       |
| `SENSE`     | `agent:sense`     |
| `INTERRUPT` | `agent:interrupt` |
| `ACTION`    | `agent:action`    |

<a id="message-types-npc_corebusmsg"></a>
### メッセージ型(`npc_core::bus::msg`)

| 定数                 | 値                    |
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

これらは元の Go スイートの `agent-common/pkg/bus` と1対1で対応しているので、
「誰が何を publish/subscribe するか」についての既存のドキュメントや理解はそのまま
通用します。変わったのはトランスポートだけです。

4つの `PERSON_*` 型には Go の対応物がなく、[人物メモリ](#person-memory) のために
新しく追加されたものです。

| 型                | トピック        | publish するもの                           | subscribe するもの                                             |
|-------------------|-----------------|--------------------------------------------|----------------------------------------------------------------|
| `person_seen`     | `topic::SENSE`  | npc-vision(`observe_person` ツール呼び出し) | npc-memory                                                      |
| `person_memory`   | `topic::MEM`    | npc-memory                                  | npc-talk(`{{person_memory}}` を埋める)                         |
| `person_updated`  | `topic::UI`     | npc-memory、npc-server(REST ハンドラー)   | npc-server の `bus_forward`(WS クライアントへ `person` として中継) |
| `person_deleted`  | `topic::UI`     | npc-server(REST `DELETE /api/people/:id`) | npc-server の `bus_forward`(WS クライアントへ `personDeleted` として中継) |

<a id="the-module-trait"></a>
## `Module` トレイト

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

各クレートは `pub fn module(ctx: &ModuleCtx) -> anyhow::Result<Box<dyn Module>>` という
ファクトリーを公開します。`run` はボックス化されたモジュールの所有権を受け取り、
`ctx.shutdown` がキャンセルされるまで動き続けます(早めに中断するならエラーを返します。
呼び出し側はプロセス全体を落とすのではなく、ログに出して先へ進みます)。

<a id="config-schema"></a>
## 設定スキーマ

`--config <path>` か `~/.tc-npc/config.json` から読み込みます(ファイルがなければ
既定値になるだけです。この既定の場所ができる前の古い `./config.json` は、初回起動時に
新しい場所へ自動で移行されます。`crates/npc-core/src/config.rs` の
`Config::resolve_path`/`Config::load` を参照)。先に `dotenvy` で `.env` を読み込み、
その後、決まった一連の環境変数が対応する JSON フィールドを上書きします。完全な例は
`config.example.json` を、正式なフィールド一覧と既定値は `crates/npc-core/src/config.rs`
を参照してください。トップレベルのセクション: `api`、`tts`、`stt`、`talk`、`memory`、
`vision`、`speech`、`action`、`vrc`、`scheduler`、`schedule_profile`、`translation`、
`server`、`character`、`mist`。`Config::redacted_json()` は Web UI で安全に表示できるよう、
すべての `api_key` フィールドを伏せ字にします。

`talk.prompts[].content` のプロンプトテンプレートでは次のプレースホルダーが使えます:
`{{session_meta}}`、`{{short_term_memory}}`、`{{long_term_memory}}`、
`{{person_memory}}`、`{{persona}}`。`{{person_memory}}` は他のメモリ用プレースホルダーと
同じように埋められ(言うことがなければ空文字列)、これができる前に書かれたテンプレートも
そのまま動きます(未知のプレースホルダーはエラーではなく何もしません)。

<a id="spoken-reply-discipline-npc-talk"></a>
## 話し言葉の返答ルール(`npc-talk`)

返答は読み上げられ(npc-speech は `chat_response` をそのまま TTS に回します)、
チャットの吹き出しとしても表示されるので、文章ではなく *話し言葉* でなければなりません。
仕組みは2つあり、どちらも `crates/npc-talk/src/style.rs` にあります。

- **`SPOKEN_REPLY_RULES`** — `talk.prompts` の後、情動状態の前に追加される組み込みの
  システムメッセージです。ト書きや地の文なし、マークダウン/絵文字/話者の接頭辞なし、
  改行なし、短い1〜2文、それに `tik-choco-lab/archives/agent-conversation` での会話品質の
  取り組みから取り入れたターンテイキング/グラウンディング/会話の締めのルール。
  `talk.prompts` は既定で *空* なので、`config.json` ではなくバイナリに持たせています。
  設定にだけ置いたルールは、NPC が普段それなしで動くルールになってしまいます。
  自前のプロンプトですでにこれを扱っている構成では、`talk.style_rules: false` で
  無効にできます。
- **`sanitize_reply`** — 完成した返答に(フィルターを通した後、publish/履歴に入れる前に)
  適用されます。括弧書きのト書き(「（ふっと視線を緩め…）」)、アスタリスクの
  ロールプレイ記法、マークダウンの行頭記号、空行を取り除きます。小さなローカルモデルは
  プロンプトをどう書いてもこれらを漏らします。

<a id="silence-talkallow_silence-default-on"></a>
### 沈黙(`talk.allow_silence`、既定で有効)

ターンは NPC が何も言わずに終わることがあります。これがないと、あらゆる発話に答えが返り、
会話が本当に終わることはありません。[`is_silence`] に至る経路は3つあり、どれも同じに
扱われます。

- 返答ルールで定めた `<silence>` タグをモデルが出力する(会話が終わった、NPC に向けた
  発話ではない、聞き取れない STT の断片);
- 情動モデルの締めくくりの状態機械が、言葉にならない「……」を出す(別れの挨拶はすでに
  返していて、相手は相づちを打っているだけ);
- サニタイズした後に、口に出せるものが何も残らない(全部がト書きだった)。

沈黙のターンは `chat_response` の代わりに `agent:chat` / `chat_silent` `{reason, input}`
を publish します。何も話さず、吹き出しも描かず、アシスタントのターンを履歴に入れません。
ただし `chat_log` は空の出力で publish されるので、答えなかった発言も npc-memory は
記録します。npc-server はこれを WS の `silent` フレームとして中継し、それによって Web UI の
入力中表示が止まり、控えめな「応答しませんでした」の行が残ります。
`talk.allow_silence: false` にすると、常に答える動作に戻ります。

[`is_silence`]: ../crates/npc-talk/src/style.rs

<a id="scheduled-actions"></a>
## 予定アクション

`scheduler.announcements[].actions[]` は、Go の `agent-scheduler` の `redis_actions` を
移植したものです。アナウンスが発火したときに、`text` とは別に publish する追加の
バスメッセージです(テキストがなくアクションだけのエントリも、「17:00 に何かする」と
して十分に成り立ちます)。各エントリは `kind` でタグ付けされます
(`npc_core::config::ScheduledAction`)。

| `kind`     | publish するもの                                     |
|------------|------------------------------------------------------|
| `speak`    | `agent:interrupt` / `tts` `{content, chime_file}`     |
| `action`   | `agent:action` / `action` `{content}`(自然言語 → npc-action) |
| `command`  | `agent:action` / `command` `{text}`(CLI ディスパッチャー) |
| `chat`     | `agent:sense` / `speech` `{content}`(npc-talk が応答) |
| `suspend`  | `agent:interrupt` / `suspend`                         |
| `resume`   | `agent:interrupt` / `resume`                          |
| `raw`      | `{topic, type, payload}` をそのまま — Go の書き方そのもの |

これを行うのは `npc_scheduler::fire_announcement` の1か所だけで、時計と
`POST /api/scheduler/test` がこれを共有しています。

<a id="voice-cascade-npc-speech"></a>
## 音声カスケード(`npc-speech`)

Go の `agent-speech` から移植した、マイク→返答のループです。

```
mic (cpal capture thread) → resample to stt.input_sample_rate → RMS VAD
  → WAV segment → POST /audio/transcriptions → agent:sense / speech
  → npc-talk → LLM → agent:chat / chat_response
  → POST /audio/speech → cpal playback thread
```

このモジュールには、他と違う点が2つあります。

**常に起動します。** `tts.enabled` / `stt.enabled` がゲートするのは起動ではなく2本の
オーディオスレッドで、`apply_config` が `npc:config` の `config_updated` のたびに
それらを開始・停止します。同じ処理の中で、`speech.input_device` / `input_sample_rate` が
変わればキャプチャスレッドを、`speech.output_device` が変われば再生スレッドを再起動し、
それ以外では両方に手を付けません。関係のない設定の保存で、返答が言葉の途中で
切れないようにするためです。接続先、モデル、声、VAD のつまみは、モジュールが持つ
最新の設定のコピーから読むので、`stt`/`tts`/`speech` の下にあるものはどれもアプリの
再起動を必要としません(他のすべてのモジュールにとって `ctx.config` は起動時のスナップ
ショットのままです)。

**割り込み(バージイン)。** クリップの再生中、マイクの音声は VAD に届きません。
エージェント自身の声を文字起こしすると、独り言を言い始めてしまうからです。
`stt.barge_in` が有効なとき(既定)、マイクは引き続き `stt.input_threshold ×
stt.barge_in_factor` を基準に *測定* されます。その線を超える発話が続くと再生を止めて
`agent:interrupt` / `interrupt` を publish し、その割り込みは通常の VAD 経路で拾われます。
スピーカーのそばで開いたマイクにはエージェントの声がほぼ発話並みの大きさで聞こえるので、
係数は 1.0 より大きくしてあります。返答が自分で割り込んでしまうなら値を上げるか、
バージインを無効にしてクリップ再生中はずっとマイクをミュートにしてください。
優先クリップ(`agent:interrupt` / `tts` — チャイムや予定のアナウンス)は対象外で、
Go の元実装の `!a.isPriorityPlaying.Load()` と同じです。

<a id="sound-library-chime--bgm"></a>
### サウンドライブラリ(チャイム / BGM)

アナウンスの `chime_file` と `bgm_file` は `{data_dir}/sound/` から取ってきます
(`npc_core::sound`)。`vrm/` や `sprites/` と同じ「フォルダーがライブラリ」という
仕組みで、`GET /api/sound` で一覧され、予定タブのセレクトから選びます。

この2つのフィールドはフォルダーより前からあるので、参照がライブラリのファイル名である
必要は **ありません**。`resolve_sound_path` は順に、絶対パスならそのまま、次に
`{data_dir}/sound/{ref}`、次に `{data_dir}/{ref}`(データディレクトリからプロセスを
起動するしかなかった頃に書かれた `"sound/chime.wav"` も解決できるように)、最後に参照を
そのまま、つまり以前からのカレントディレクトリ基準の解釈を試します。以前動いていたものは
何も動かなくなりません。変わったのは、単なる `chime.wav` に意味が生まれ、しかもプロセスを
どこから起動したかに関係なく同じ意味になったことです。一覧エンドポイントが適用する
`validate_sound_file_name` は意図して省いている点に注意してください。設定はオペレーターが
ローカルで書くもので、どこを指していても正当でありえますが、URL で届く名前はそうでは
ありません。

デコードは `npc-speech` の `wavio::decode_audio` で、拡張子ではなくコンテナ自体の
マジックで振り分けます。`RIFF` は `hound` へ、それ以外はすべて symphonia へ
(mp3 のみ — `default-features = false`)。`SOUND_EXTENSIONS` と symphonia の有効な
feature は1つの判断の両半分です。デコーダーを広げずに一覧だけを広げると、再生時に
失敗するファイルがピッカーに並び、理由はログ1行でしかわかりません。ミキシングは
ブロッキングスレッド(`mix_off_thread`)で行います。曲全体の BGM は数秒分の CPU を
使うので、ランタイムのワーカーでやることではありません。

<a id="simultaneous-interpretation-npc-translate"></a>
## 同時通訳(`npc-translate`)

Go の `agent-speech` の翻訳部分(`handleTranslation` / `handleAgentTranslation`)を
移植したもので、`config.translation` で動作が決まります。

- `mode: "off"` — 何も動きません。
- `mode: "interpret"` — 聞き取った発話(`agent:sense` / `speech`)を翻訳し、
  **npc-talk はそれに答えません**。npc-talk も同じ設定を読み、このモードの間は発話入力を
  捨てるので、NPC は純粋に通訳として振る舞います。
- `mode: "assist"` — 通常の会話で、聞き取った発話と NPC の `chat_response` を字幕として
  翻訳します。

次に `scope` で、そのうちどちらを実際に翻訳するかを選びます。`"input"`(聞き取った
発話のみ)、`"output"`(NPC の返答のみ)、`"both"`(既定値で、この設定ができる前に
書かれたすべての設定の動作)。これは意図して `mode` とは別の軸にしています。mode は
NPC が答えるかどうかを決め、scope は何に字幕を付けるかを決めます。すべての組み合わせが
意味を持つわけではありません。`interpret` + `output` は、モードがすでに抑止している返答に
字幕を求めるので何も翻訳せず、npc-translate は起動時に、Web UI は選択した時点で警告します。

翻訳先は `target_language`(+ 任意の `target_language_2`)で、`auto_reverse` は翻訳先の
言語 *で書かれた* 返答を `source_language` に逆翻訳します。結果は `npc:ui` に
`translation` メッセージとして publish されます。翻訳先の言語ごとに1つで、UI が
まとめられるよう、その前に publish された「この行を聞き取った」メッセージと `id` を
共有します。必要に応じて OSC で VRChat のチャットボックスにも映します
(`translation.chatbox`)。

npc-scheduler と同様に npc-translate は常に起動し、`npc:config` の `config_updated` から
`config.translation` を読み直すので、モードや言語は再起動せずに Web UI から切り替え
られます。LLM への接続(`api.*`)は引き続き起動時のみです。

### VRChat チャットボックスの AI 表示

同じ VRChat インスタンスにいる人は、チャットボックスや合成音声だけでは、その発話を
AI が作ったと気づけない場合があります。そのため、AI が生成してチャットボックスへ送る
文には、先頭に短い印(既定は `🤖 AI`)を付けます。透明性のための表示であり、法的な
助言ではありません。個々の利用で表示が必要かどうかは、運用する人が判断してください。

- **初期設定でオン。変えられるのは文言だけ。** `vrc.ai_label` と
  `vrc.translation_label` で文言(どの言語でも可)を変えられます。空にすると既定の
  文言に戻ります。AI の文を印なしで送る設定はありません。
- **セッション単位ではなく、1 件ごと。** 印は各チャットボックス行に含まれるので、途中から
  来た人にも見えます。チャットボックスに「AI です」という別メッセージは送りません。
  印が付くのはチャットボックスを使う箇所(発話と通知は `vrc.chatbox`、翻訳は
  `translation.chatbox`)で、両方オフならチャットボックスには何も送らず、印も付きません。
- **チャットボックスなしの音声。** `vrc.chatbox` がオフのまま TTS で話すと、画面には
  AI の声だと示すものがありません。そこで npc-speech は、最初の発話の前と、10 分以上
  話さなかった後に、短い告知(「これは AI の音声です。」。`language` に合わせ、`auto`
  では応答文の文字で判断)を読み上げます。会話の応答と通知の両方が対象です
  (`tts.ai_notice`、既定オン。聞き手に AI だと明らかな場合だけオフにする想定)。
- **文字数。** チャットボックスは 144 文字までです。印は必ず残し、本文を切り詰めます
  (独自の文言は 32 文字までに丸めます)。
- **行の種類による違い。** AI が自分で話す文(発話の返答、通知、NPC の返答の翻訳)は
  `ai_label` です。本人の発言を訳した文もモデルが生成した文なので印を付けますが、AI
  キャラクターが話していると読まれないよう、より狭い意味の `translation_label`
  (`🤖 AI translation`)を使います。聞き取った発言(人が話した内容の文字起こし)は
  その人自身の文なので、そのまま送ります。

<a id="characters"></a>
## キャラクター

`npc_core::character` はキャラクターシートを `{data_dir}/characters/{id}.json`
(`data_dir` = `~/.tc-npc/`)に JSON ファイルとして保存します。
`import_tc_town_export` は tc-town のキャラクターエクスポートバンドル
(`{"app":"tc-town","version":1,"kind":"character","characters":[...]}`)を解析して
`Character` にします。`persona_prompt` は `CharacterSheet` を、tc-town 自身が使っている
日本語のセクション分けされたシステムプロンプト形式に描画します(空のセクションは省きます)。

キャラクター ID はファイルパスに入るので、`load_character`/`save_character` は区切り文字、
`..`、`:` を含む ID を拒否します。`PUT /api/characters/{id}/avatar` は ID をそのまま
書き込みパスに入れるからです。

**キャラクターの切り替えはその場で反映されます。** `POST /api/characters/{id}/activate` は
`npc:config` に `config_updated` を publish します。npc-talk の既存のサブスクライバー
(`npc_talk::module`)は `character.active_id` を前回適用したものと比べ、変わっていれば
シートを読み直し、`persona_prompt` で描画し直して、`set_persona` でエンジンに設定します。
ペルソナはエンジンの `ChatState` にあり、チャットのターンが最初から最後まで保持するのと
同じミューテックスの裏にあるので、切り替えによって進行中のターンからペルソナが引き剥がされる
ことはなく、次のターンから反映されます。`active_id` を空にしたとき、またはキャラクターの
ファイルがなくなっていたときはペルソナがなしにリセットされます。オペレーターが無効にした
ばかりの誰かを演じ続けるほうが、悪い失敗だからです。会話履歴と相手ごとの情動状態は意図して
そのままにしています(消すと、再起動をなくすことで避けたかった中断そのものを再び持ち込む
ことになります)。

<a id="avatars-vrm"></a>
### アバター(VRM)

キャラクターは `avatar: {kind: "vrm", file}` を持つことができ、モデルフォルダー
`{data_dir}/vrm/` にある `.vrm` を名前で指します(`npc_core::vrm`)。**フォルダーが
ライブラリです**。tc-npc はオペレーター自身のマシンで動くので、手でコピーしたモデルは
すぐに使え、`POST /api/vrm/{file}` はそのコピーをブラウザーから行う手段にすぎません。
これは意図して tc-town とは違えています。tc-town にはファイルを書き込むサーバーがないので
モデルを IndexedDB に置いています。2つのライブラリは別物です(オリジンすら同じでは
ありません)。

参照は内容のハッシュではなく **ファイル名** なので、ファイルを置き換えても変わらず、
削除されても残ります。フォルダーにないモデルを指しているキャラクターは、どこでもエラーに
なりません。Web UI はただの頭文字の表示に戻ります。そのため `import_tc_town_export` は
tc-town の VRM アバターの `fileName` も引き継ぎ、同じ `.vrm` をフォルダーに入れるだけで、
取り込んだキャラクターにそれ以上の手順なしでアバターが付きます。名前はすべて、
ディスクに触れる前に検証されます(`validate_vrm_file_name`)。

キャラクターは必須ではありません。`config.character.avatar_file` は、有効なキャラクターが
モデルを持っていないときに表示するモデルを指すので、tc-town のエクスポートを先に取り込まなくても、
`.vrm` を入れてすぐに話しかけられます。NPC はどちらにしてもキャラクターシートなしで会話
できます。解決の順番は、有効なキャラクター自身の `avatar`、なければ
`character.avatar_file` で、どちらの場合もファイルがフォルダーになければ参照は捨てられます
(`npc_server::ws::avatar_ref`)。

`hello` は接続時にしかこれを運ばないので、この結果を変えるものはすべて `avatar` フレームを
ブロードキャストします。

モデルはブラウザー側で描画されます(three.js + `@pixiv/three-vrm`、`web/src/vrm/` を参照。
動的 `import()` で独立したチャンクとして読み込むので、アバターを表示しないセッションは
ダウンロードしません)。リップシンクを駆動するのもここです。
[音声カスケード](#voice-cascade-npc-speech) の `speaking` フレームを参照してください。

<a id="avatars-live2d"></a>
### アバター(Live2D)

`avatar: {kind: "live2d", file}` は `{data_dir}/live2d/` にあるモデルの **フォルダー** を
指します(`npc_core::live2d`)。Cubism 4/5 のエクスポートは1つのファイルではありません。
`.model3.json` が `.moc3`、テクスチャ、物理演算、表情、モーションを相対パスで指すので、
ライブラリはモデルごとに1つのサブフォルダーで、どのファイルもモデル + 相対パスで指定します。
3階層以内に `.model3.json` があるフォルダーがモデルです(最も浅いもののうち、名前順で
最初のものがエントリーになります)。手で入れたフォルダーも他のライブラリ項目と同じように
一覧に出ます。モデル名と相対パスは字句的に検証され(`..`、もう一方の種類の区切り文字、
ドライブ接頭辞、先頭のドット、制御文字は不可)、配信・書き込みするパスはさらに正規化した
うえでモデルフォルダーの中にあることを確認するので、シンボリックリンクで外へ出ることは
できません。

Live2D モデルはスプライトシートと同じくキャラクターごとに割り当てます。単独の
`character.avatar_file` は VRM のままです。

ブラウザーは pixi.js 6 + pixi-live2d-display(Cubism 4 ビルド)でモデルを描画します。
これらは独立したチャンク(`web/src/live2d/mount.ts`)として、Live2D アバターを表示する
ときにだけ読み込まれます。モデルの `Idle` グループがループし、まばたきや呼吸はモデル自身の
設定によるものです。tc-npc が加えるのは口(VRM の口と同じエンベロープフォロワー
`web/src/lib/mouth.ts` で、モデルの `LipSync` パラメーター、なければ `ParamMouthOpenY` に
書き込みます)と表情(VRM の顔と同じ `decideEmotion` の出力を、
`web/src/lib/live2d-expression.ts` がモデルの表情名と照合します。一致しなければ表情なし)です。

**Cubism Core** は Live2D Inc. のプロプライエタリなランタイムで、同梱することは決して
ありません。バイナリにも `dist` にも含みません。`config.character.live2d_core_url`
(空 = 公式 URL)がブラウザーの取得元を示し、`config.character.live2d_core_accepted` が
オペレーターがそのライセンスに同意したかどうかを記録します。同意するまでステージは同意を
求める表示を出し、何も取得しません。Core はページ全体で1つのシングルトンなので、URL の
変更はリロード後に反映され、ステージがリロードを案内します。取得の失敗は Live2D のステージ
にだけ表示されます。

`#/avatar` ウィンドウでの配置(アンカー — 下/中央/上 — に、ドラッグしたオフセットと
スクロールしたスケール)は、VRM のカメラ位置の記憶と同じく、モデルとアンカーごとに
`localStorage` に保存されます。

<a id="person-memory"></a>
## 人物メモリ

メモリは会話全体だけでなく、個人に結び付けることができます。データモデル、ディスク上の
保存、ワイヤー形式への変換は `npc_core::person` にあります(`npc_core::character` の兄弟で、
`{data_dir}/people/{id}.json` に1レコード1ファイルという同じ配置、同じアトミックな
tmp+rename による保存):

- `Person { id, name, aliases, first_seen, last_seen, encounter_count,
  appearance, facts: Vec<PersonFact>, familiarity, source, notes }` と
  `PersonFact { text, source, created_at }` — ディスク上の snake_case の形。
- `people_dir` / `list_people` / `load_person` / `save_person` /
  `delete_person` — 保存処理で、どれも `data_dir: &Path` を受け取ります。ID はファイル
  システムに触れる前に `[A-Za-z0-9-]` で検証されるので、細工した ID で
  `{data_dir}/people/` の外に出ることはできません。
- `new_person(name, source)` は新しいレコードを作ります(uuid v4 の ID、
  `first_seen`/`last_seen` = 現在時刻、`encounter_count` = 1)。
- `normalize_person_name` / `find_person` は、話された・入力された名前を既存のレコードと
  照合します。前後の空白を除き、全角空白を畳み、末尾の日本語の敬称
  (さん/くん/ちゃん/様/氏/先生/せんせい)を外し、小文字にしてから、`name` と
  `aliases` の各項目と比べます。
- `person_to_wire(&Person) -> serde_json::Value` は、ディスク上の snake_case の形を
  REST/WS と Web UI が使う camelCase の `PersonRecord` JSON の形に変換する唯一の場所です。
  npc-memory と npc-server はどちらも、フィールドの対応付けを重複させずにこれを呼びます。

<a id="data-flow-chat--person"></a>
### データの流れ: チャット → 人物

1. 話者名が発話と一緒に届きます。`agent:sense`/`speech` の任意の `speaker` フィールド、
   `agent:chat`/`chat_log` の任意の `speaker` フィールド、または予定/イベントの
   ユーザー名からです。npc-memory は `find_person` でそれを `Person` に解決し、一致する
   ものがなければ新しく作ります(`source: "chat"` または `"event"`)。
2. npc-memory は LLM に(`memory.people.extract_prompt`)、直近のターンから会話に
   出てきた人物についての新しい事実を `{name, facts}` の JSON 配列として抜き出すよう
   頼みます。
3. 抜き出した事実は一致した人物の `facts` に追加され(`memory.people.max_facts` を
   超えたら古いものから捨てます)、`last_seen` と `encounter_count` が更新され、
   レコードが保存されます。
4. npc-memory は短いプロフィールを `topic::MEM` に `person_memory`
   (`{person_id, name, content}`)として publish します。npc-talk の `ChatEngine` は
   それを保持し、プロンプトテンプレートの `{{person_memory}}` を
   `{{short_term_memory}}`/`{{long_term_memory}}` とまったく同じように埋めます。
   言うことがなければ空です。

<a id="data-flow-vision--person"></a>
### データの流れ: 視覚 → 人物

`vision.person_detection` が有効なとき、npc-vision の VLM 呼び出しはキャプチャ周期ごとに
1回 `observe_person` ツールを呼べます。ツールのハンドラーは `topic::SENSE` に
`person_seen` を `{name, appearance, note, source: "vision"}` で publish します(`name` は
空のことが多いです。モデルは画面から名前を読み取れないことがよくあります)。
`memory.people.link_vision` が有効なら、npc-memory はこれを既存のレコードとまず名前で、
次に外見で照合し、一致したものに統合する(`appearance`/`last_seen`/`encounter_count` を
更新)か、新しいレコードを作ります(`source: "vision"`)。画面から名前をいつも取り戻せる
わけではないので、VLM が同じ正体不明の訪問者を少しずつ違う言い方で描写するたびに新しい
`Person` を作るのではなく、npc-memory は名前のない視覚のみのレコードを作る数に上限を
設けています。

事実の抽出も人物の検出も LLM/VLM を通るので、これはベストエフォートです。目撃が照合
されないことも、事実が見落とされることも、名前を読み違えることもあり、正確な認識を保証する
ものではありません。

<a id="person-tagged-long-term-memory"></a>
### 人物タグ付きの長期記憶

解決済みの人物が文脈にいる間に作られた長期記憶のチャンクは、`metadata.person_id` に
その人物の ID を入れて保存されます(人物が解決されていなければ空)。長期記憶に対する RAG
検索は、`metadata.person_id` が現在文脈にいる人物と一致するヒットに小さな関連度ボーナスを
与えるので、いま話している相手についての記憶が、それ以外は似ている他の誰かについての
チャンクより先に出てきます。`GET /api/people/:id` は同じ `metadata.person_id` フィールドを
使って、その人物の記憶を一覧します。

<a id="the-face-affect--vrm-expression"></a>
## 顔(情動 → VRM の表情)

アバターの表情は、モデルに返答のラベル付けを頼んで選ぶのではありません。チャットのターンが
すでに計算した情動状態から自然に決まり、それはワイヤーの両側にある2つの段階で行われます。

1. `npc-talk` の `AffectState::update`(crates/npc-talk/src/affect.rs)が、相手の発話を
   22 の駆動値に畳み込み、`affect` フレームとして publish します。
2. `decideEmotion`(web/src/lib/vrm-emotion.ts)が1つのフレームを VRM 標準の6つの表情の
   どれか1つにまとめ、`VrmAnimator` がそれをなめらかに反映します。

このパイプラインには、間違えやすく差分を見ても気づけない性質が3つあるので、書いておきます。

- **積分器には上限があります。** 駆動値の1ステップは残りの余地でスケールされます
  (上向きは `delta * (1 - level)`、下向きは `delta * level`)。元の移植は上限なしで
  積分していたため、不動点が `base + delta/pull` になっていました。これは普通の会話が
  毎ターン押し上げるすべての駆動値で 1.0 を超えます。それらの駆動値は数ターンで 1.0 に
  張り付いて一切情報を運ばなくなり、顔 *と* `to_prompt` がペルソナに渡す上位3つの駆動値の
  両方を固めてしまいました。affect.rs が TypeScript の元実装から意図して外れているのは
  ここだけです。そのファイルの注記を参照してください。
- **警戒心はプロンプトには届きますが、顔には届きません。** `familiarity` が低いと
  コルチゾール/ノルアドレナリンが加算され、NPC は見知らぬ相手に警戒しているように
  振る舞います。これはペルソナには正しく、顔には間違いです。何もしなければ、礼儀正しい
  最初の挨拶が怒りに見えてしまいます。affect.rs がそれを抑えるのではなく、
  `vrm-emotion.ts` がその寄与の推定値を差し引くので、2つの利用側は意図して食い違えます。
- **判定は状態を持ちます。** `decideEmotion` は前回の判定を受け取り、切り替えのマージンと
  最低保持時間を適用します。フレームごとの argmax は、2つの感情のスコアが近いといつも
  ちらつくからです。したがって利用側は必ず `useEmotion`(web/src/hooks/useEmotion.ts)を
  通し、表示面ごとに1回だけ呼ぶ必要があります。呼び出し箇所が2つあれば、独立した状態機械が
  2つになります。

<a id="evaluating-a-change"></a>
### 変更の評価

どちらの段階も読んだだけでは判断できないので、どちらも手でラベル付けした会話に対して
採点します。`just eval-emotion` は `eval/emotion/dataset.jsonl` を本物の情動モデルに
通して再生し、出てきたフレームを本物の対応付けに通して、正解率、混同行列、dev/holdout の
差を表示します。データ形式とデータセットを分けている理由は
[eval/emotion/CONTRACT.md](../eval/emotion/CONTRACT.md) を参照してください。

変更が改善かどうかは2つの数字で決まります。1つ目は、すべての正解率の横に表示される
**「常に neutral と予測する」定数モデル** です。実際の会話のほとんどのターンは本当に
neutral なので、何も表現しなくなった対応付けでも、それなりに見えるスコアを出せてしまいます。
これが置き換えた投票方式の対応付けは、実際にその定数 *より低い* スコアでした。2つ目は
**dev/holdout の差** です。語彙リストは dev の言い回しを読める人が調整するので、差が
開いてきたら、それはその調整が汎化していないということです。`emotion-eval.test.ts` は
その両方を検査します。

<a id="ws--rest-protocol-implemented-by-npc-server"></a>
## WS / REST プロトコル(`npc-server` が実装)

WS の仕様は、兄弟アプリ(`tc-assistant2`)が定める「拡張 API」の上位集合に意図して
しているので、その仕様に沿って書かれたクライアントはここでもそのまま動きます。その互換性の
ためだけにある部分については、[リクエストの対応付け](#request-correlation) と下の
`event`/ack の行を参照してください。発見の仕方も同じで、実際にバインドしたポートが
`{data_dir}/server-port.txt` に10進数のテキストで書かれます。`bind_with_retry` が設定された
ポートから退避しなければならなかった可能性があり、そうでないとプロセス外のクライアントには
サーバーを見つける手段がないからです。

<a id="request-correlation"></a>
### リクエストの対応付け

クライアントの `input` には `inputAccepted {requestId}` で ack が返り、最終的にそれに答える
`response` は同じ `requestId` を持ちます。返答はリクエストを受けたのとは別のモジュールが
非同期に作るので、この ID は3つのクレートをまたいで生き残らなければなりません。

1. `npc-server` の `ws.rs` が、publish する `agent:sense`/`speech` のペイロードに ID を
   `request_id` として刻みます。既存の任意フィールド `speaker` の兄弟です。
2. `npc-talk` がそれを読み(`module::extract_request_id`)、`ChatState` ではなく
   **呼び出しの引数として** 運びます。2つのターンが同時にキューに入ることがあり、共有状態
   だと2つ目が、1つ目が publish する前にその ID を上書きしてしまうからです。この配管が
   防ぐためにある、まさにそのバグです。
3. ターンを終わらせる3つの結果のどれかが、それをバスに戻します。`chat_response`(話した)、
   `chat_silent`(意図して何も言わなかった — それでも待っているクライアントを解放する必要が
   あります)、`chat_error`(ターンがそもそも失敗したので、他の2つは来ません)。
   `bus_forward` がそれぞれを `response` フレームにします。

NPC が自分から始めたターン(予定のアナウンスや視覚がきっかけの発言)には依頼者がいないので、
このフィールドは空ではなく **存在しません**。`bus_forward` は `requestId: "-"` を報告します。
この場合 `chat_error` はそもそも publish されません。誰も待っていないエラーはログ1行で
あって、ブロードキャストするものではありません。

<a id="websocket-server--client-ws"></a>
### WebSocket、サーバー → クライアント(`/ws`)

| フレーム         | フィールド                                       |
|-------------------|--------------------------------------------------|
| `hello`           | `{version, modules, character, avatar?}` — `avatar` は解決できたとき `{kind, file}`(`kind` は `"vrm"`、`"sprite"`、`"live2d"` のいずれか)。`character` のフィールドではなく兄弟です。NPC はキャラクターシートを読み込まずにチャットするので、アバターは有効なキャラクター自身の割り当て *または* 単独の `config.character.avatar_file` に解決されます([アバター](#avatars-vrm) を参照) |
| `chat`            | `{role: "user"\|"assistant", text, ts}`          |
| `ttsLine`         | `{text, translations?}` — **文ごとに** 1フレーム。npc-speech がその文を話そうとするときに publish します(返答ごとに1回ではありません)。TTS が無効な間は出ないのが正しい動作です。何も読み上げていないからです |
| `sense`           | `{kind: "vision"\|"speech", text, ts}`            |
| `translation`     | `{id, source: "user"\|"agent", original, lang, text, reversed, ts}` |
| `memory`          | `{kind: "short"\|"long", text}`                   |
| `actionLog`       | `{text}`                                          |
| `position`        | `{x, y, heading}`                                 |
| `volume`          | `{level}`                                         |
| `voice`           | `{active}` — カスケード音声ループの開始/停止スイッチの位置。`hello` の直後に送られ、変化のたびにブロードキャストされます |
| `avatar`          | `{avatar}` — 表示する VRM が変わった(割り当て/解除、モデルの追加/削除、別のキャラクターの有効化)。なしなら `null`。`hello` は接続時にしかアバターを運ばないので、ブロードキャストしないと、すでに開いているタブはリロードするまで気づきません |
| `speakingLevel`   | `{level}` — いま聞こえている声の大きさ(0..=1)。クリップの再生中は npc-speech の再生スレッドがおよそ 50ms ごとに、終わったときに1回 `0` として publish します。VRM アバターの口がどれだけ開くかを決めるので、固定の振動ではなく実際の発話のエンベロープに追従します。オン/オフの正式な情報である `speaking` とは別で、このフレームを無視するクライアントでも正しくアニメーションします |
| `speaking`        | `{active}` — 合成音声がホストのスピーカーで聞こえている(または聞こえなくなった)。npc-speech の再生スレッドが切り替わったときにだけ publish し、Web UI はこれで VRM アバターのリップシンクを行います。ブラウザーは音声を受け取らず、`ttsLine` は *テキスト* の準備ができたとき(合成を依頼する前)に発火するので、どちらも代わりにはなりません |
| `status`          | `{modules}`                                       |
| `error`           | `{message}`                                       |
| `inputAccepted`   | `{requestId}`                                     |
| `eventAccepted`   | `{kind}` — クライアントの `event` への ack |
| `interruptAccepted` | `{}` |
| `suspendAccepted`  | `{}` |
| `resumeAccepted`   | `{}` |
| `response`        | `{requestId, status: "done"\|"error", text?, message?}` — `requestId` はターンを始めた `inputAccepted` の ID で、バスを越えて運ばれます([リクエストの対応付け](#request-correlation) を参照)。`"-"` は、ターンが自発的なもの(予定のアナウンス、視覚による発言)で、誰も待っていなかったことを意味します |
| `person`          | `{person: PersonRecord}` — 作成時と更新時の両方に送られ、`person_updated` から中継されます(`agent:mem`/`npc-server` のハンドラー。[人物メモリ](#person-memory) を参照) |
| `personDeleted`   | `{id}` — `person_deleted` から中継                    |

<a id="websocket-client--server"></a>
### WebSocket、クライアント → サーバー

| フレーム     | フィールド                                          |
|--------------|-----------------------------------------------------|
| `input`      | `{text, speaker?}` — `speaker` があれば、npc-memory が人物に解決できるよう、結果の `agent:sense`/`speech` ペイロードに付けられます |
| `command`    | `{text}`                                            |
| `interrupt`  | `{}` — `agent:interrupt` / `interrupt` として publish されます。返答に被せて話しているのをマイクが聞いたときも、npc-speech が同じエンベロープを(`{"source": "barge_in"}` 付きで)出します |
| `suspend`    | `{}` — `resume` まで、届いた `input`/`event` を WS 層で保留し(上限付きのキューで、あふれたら古いものから捨てます)、**かつ** TTS の再生を一時停止します。再生側は `npc-speech: SUSPEND_TIMEOUT` の後に自動で解除されます。入力側は解除されませんが、suspend したクライアントが切断すると解放されます。そのため、拡張機能がクラッシュしても NPC が固まることはなく、関係のないタブが閉じても再開はしません |
| `resume`     | `{}`                                                |
| `voiceStart` | `{}` — カスケード音声ループのマスタースイッチ。マイク → VAD/STT が再び `agent:sense`/`speech` に送られ、`chat_response` の返答も再び読み上げられます。`suspend`/`resume` と違い、期限切れになりません |
| `voiceStop`  | `{}` — マイクが STT パイプラインに届かなくなり、返答は読み上げられません。cpal の入力ストリームは開いたままなので、再開は即座です |
| `event`      | `{kind, userName?, text?, amount?, tier?, message?, rewardTitle?}` — `userName` は `speaker` としても運ばれます。種類: `follow`、`subscribe`、`resub`、`gift`、`cheer`、`raid`、`points`。未知の種類は `text` を説明として使います。`amount` の意味は種類が決めます(月数、ビッツ、視聴者数、ギフト数)。実際の寄付以外では、意図して通貨として **表示しません** |

<a id="rest"></a>
### REST

- `GET /healthz` → `{ok: true}`
- `GET /api/state`
- `GET /api/config`(伏せ字あり) / `PUT /api/config`
- `GET /api/characters`
- `POST /api/characters/import`(tc-town エクスポートの JSON ボディ)
- `POST /api/characters/{id}/activate` — `character.active_id` を書き込み、
  `PUT /api/config` と同じように `npc:config` に `config_updated` を publish するので、
  npc-talk がその場でペルソナを入れ替えます([キャラクター](#characters) を参照)。
  再起動は不要です。
- `PUT /api/characters/{id}/avatar` → ボディ `{file, kind?}` で、キャラクターが VRM フォルダー
  のモデル(`kind` を省略または `"vrm"`)、シート(`"sprite"`)、Live2D のモデルフォルダー
  (`"live2d"`)を指すようにします。`{file: null}`(または `""`)で解除します。モデルは
  すでにフォルダーにある必要があります。存在しない名前は、決して解決できない参照として
  保存するのではなく 404 になります。
- `GET /api/vrm` → `{models: [{file, name, size}], dir, default}` — `{data_dir}/vrm/` の
  一覧と、その絶対パス(オペレーターがファイルを直接置く場所がわかるよう、キャラタブに
  表示します)、そして単独の既定アバターのファイル名(なければ `""`)。
- `PUT /api/vrm/default` → ボディ `{file}` で `config.character.avatar_file`、つまり有効な
  キャラクターがモデルを持たないときに使うアバターを設定します。`{file: null}`(または
  `""`)で解除します。これによって、キャラクターシートなしで VRM を使えます。`default` が
  モデル名として読まれないよう、`/api/vrm/:file` より前に登録しています。
- `GET /api/vrm/file/{file}` → ブラウザーの VRM ローダー向けの生の `.vrm` バイト列
  (`model/gltf-binary`)。ファイルのサイズと mtime から作った強い `ETag` を送り、
  `If-None-Match` にはボディなしの `304` で応えます。10〜50 MB のモデルでは、これが
  キャッシュする価値を生む違いになります。`Cache-Control` は `private, no-cache` です。
  「キャッシュするな」ではなく「毎回再検証せよ」という意味で、検証子があるので再検証の
  コストは `304` 1つで済み、`max-age` と違って、モデルを上書き(同じファイル名で
  アップロード)した後も古いバイト列を配信し続ける期間が生まれません。
- `POST /api/vrm/{file}`(生のモデルのバイト列)は `.vrm` をフォルダーにコピーし、同じ名前の
  ものを置き換えます。このルートだけが axum のボディ上限を引き上げます
  (`MAX_VRM_UPLOAD_BYTES`、200 MB)。既定の 2 MB ではモデルが通りません。
- `DELETE /api/vrm/{file}`。削除したモデルを指していたキャラクターは参照を保ちます。
  ファイルを戻せばアバターも戻ります。
- `GET /api/live2d` → `{models: [{name, entry, size}], dir, coreUrl,
  defaultCoreUrl, coreAccepted}` — `{data_dir}/live2d/` のモデルフォルダー(それぞれが
  読み込む `.model3.json` 付き)と Cubism Core の設定。
- `PUT /api/live2d/core` → ボディ `{url?, accepted?}` で Core の URL を変え(空にすると公式
  URL に戻ります。受け付けるのは絶対 `http(s)` URL のみ)、またはライセンスへの回答を
  記録します。設定ファイルに書き込まれます。
- `GET /api/live2d/file/{model}/{*path}` → モデルフォルダー内のパスで指定した、モデルの
  ファイル1つ。VRM のルートと同じ `ETag`/`no-cache` の扱いです。無効な名前やパスは `400`
  です。
- `POST /api/live2d/upload/{model}/{*path}`(生のバイト列)はモデルのファイルを1つ書き込み、
  必要に応じてフォルダーを作ります。受け付けるのは Cubism のエクスポートに含まれる種類の
  ファイル(`json`、`moc3`、画像、音声)だけで、1ファイル 64 MB までです。キャラタブは、
  選んだフォルダーや展開した zip をファイルごとにアップロードし、`.model3.json` を最後に
  送ります。エントリーを書き込むと `avatar` がブロードキャストされます。
- `DELETE /api/live2d/model/{model}` はモデルフォルダー全体を削除します(シンボリック
  リンクのフォルダーはリンクだけを削除します)。
- `GET /api/sound` → `{sounds: [{file, name, size}], dir}` — チャイム/BGM のフォルダー
  `{data_dir}/sound/` の一覧と、その絶対パス。再生経路でデコードできる形式(`.wav`、
  `.mp3`)だけを一覧するので、予定タブのピッカーが再生時に失敗するファイルを出すことは
  ありません。アップロード版はありません。`POST /api/sound/reveal` がオペレーター自身の
  ファイルマネージャーでフォルダーを開きます(ブラウザーにはできませんが、サーバーは同じ
  マシンにあります)。数曲追加するならこちらのほうが近道です。フォルダーは先に作られるので、
  一度もサウンドを入れたことのない環境でもボタンが動きます。パスの引数は取りません。
  開くフォルダーはサーバー側の定数です。
- `POST /api/scheduler/test` → `{index?, text?, chime_file?, actions?}` で、
  `npc_scheduler::fire_announcement` を通じてアナウンスを1つ即座に発火します(時計と
  `scheduler.enabled` は無視します)。応答は `{ok, fired, spoke, actions}` で、
  `fired: false` はそのエントリが何もしない(テキストもアクションもない)ことを意味します。
- `GET /api/affect/history?limit=N` → `{entries: [...]}`、古い順で、各エントリは `affect`
  WS フレームと同じ camelCase のフィールドを持ちます。ブラウザー自身の情動履歴はライブの
  フレームだけなので、ページを読み込むたびに空になります。そのため npc-server は最近の
  スナップショットを上限付きのローリングバッファに保持しています(`bus_forward` の中で
  ライブのブロードキャストと並べて埋めます。`shortTerm` のキャッシュと同じ手法です)。
  感情タブの推移グラフはまずこれで初期化し、その後ライブのフレームで延ばしていき、`ts` で
  重複を除きます。
- `GET /api/memory` → `{shortTerm, longTerm}`。各 `longTerm` のエントリは `personId`
  (チャンクの `metadata.person_id`、なければ `""`)も持つようになりました
  ([人物メモリ](#person-memory) を参照)。
- `GET /api/people` → `{people: PersonRecord[]}`、`lastSeen` の降順。
- `POST /api/people` → ボディ `{name, notes?}` で手動のレコードを作ります
  (`source: "manual"`。一致する名前/別名がすでにあれば、そのレコードを代わりに返します)
  → `{person: PersonRecord}`。
- `GET /api/people/:id` → `{person: PersonRecord, memories: [{docId, text,
  createdAt}]}`。その人物の `metadata.person_id` でタグ付けされた長期記憶を、新しい順に
  最大 50 件。
- `PATCH /api/people/:id` → ボディ `{name?, aliases?, notes?, appearance?}` で、送った
  フィールドだけを更新します → `{person: PersonRecord}`。
- `DELETE /api/people/:id` → `{ok: true}`。
- `/api/people*` への `POST`/`PATCH`/`DELETE` は、成功すると `topic::UI` に
  `person_updated` / `person_deleted` を publish します。未知の `:id` は 404
  `{error: "..."}` です。
- `GET /` と、`/api`/`/ws` 以外のすべてのパス → 埋め込まれた `web/dist` の静的ファイル。
  SPA のため `index.html` にフォールバックします。

<a id="ownership"></a>
## 担当範囲

この土台(ワークスペース、`npc-core`、`npc-llm`、CLI の骨組み、スタブのクレート、
ドキュメント、設定例)が基盤です。本当のロジックは `npc-talk`、`npc-memory`、
`npc-speech`、`npc-vision`、`npc-action`、`npc-scheduler`、`npc-server`(この土台が意図して
作らない `web/` フロントエンドを含む)の中に、他の担当者が実装します。

<a id="mist-optional-feature"></a>
## mist(オプション機能)

`npc-mist`(`crates/npc-mist`)はオプションの、feature でゲートされたモジュールで、tc-npc を
[mistlib](https://github.com/tik-choco-lab/mistlib) の P2P ネットワーク(MPL-2.0)に
つなぎます。既定のビルドからは除外されており、`cargo check --workspace`/`cargo build
--workspace` が触れることはありません。`cargo build --features mist`(または
`just check-mist` / `just build-mist`)でビルドすると、特定のタグ(現在は v0.6.0)に固定した
git 依存として `mistlib-core`/`mistlib-native` を取り込み、モジュールを組み込みます。
重いビルドです(mistlib は WebRTC スタックを同梱しています)。`src/main.rs` がこの
モジュールを起動するのは、コンパイル時に `mist` feature が有効で、*かつ* 実行時に
`config.mist.enabled` が true のときだけです(`crates/npc-core/src/config.rs` の
`config.mist` を参照: `enabled`、`signaling_url`、`room_id`)。

動作中は次のことを行います。

- 永続的なノード ID を `{data_dir}/mist-node-id.txt` に生成(または読み込み)します
  (`tc-npc-<16進8文字>`)。
- mistlib エンジンを初期化し(`config.mist.signaling_url` が空なら mistlib 自身の既定の
  シグナリング URL(`mistlib_core::config::Config::new_default()`)を使います)、ルームに
  1つだけ参加します。
  - `config.mist.room_id` が設定されていれば、それに参加します。単なるプレゼンス/
    メッセージ用のルームで、そのトラフィックをまだ特別には扱いません。
  - そうでなければ、公開されている tc-town のキャラクターカタログルーム
    (`tc-town-character-catalog-v1`)に参加します。そこでブロードキャストされたエントリは
    mist のコンテンツストレージ(`storage_get`)から取得し、tc-town の `CatalogPayloadV1`
    として解析し、`npc_core::Character` に変換して `{data_dir}/catalog/{id}.json` に
    保存します。`{data_dir}/characters/` とは意図して分けています。これらはオペレーターが
    まだ取り込むと決めていない、*発見された* キャラクターだからです。発見のたびに info で
    ログを出し、Web UI のログに表示されるよう `npc:ui`/`action_log` のバスメッセージを
    publish します。
  - このクレートが依存している固定タグの mistlib-native のエンジンは、プロセスごとに
    参加中のルームを **1つ** しか追跡しないので、`config.mist.room_id` を設定すると
    その実行ではカタログの発見が無効になります(警告としてログに出ます)。根本的な制約に
    ついては `crates/npc-mist/src/engine.rs` のモジュールのドキュメントコメントを
    参照してください。
- `ctx.shutdown` でルームを離れ、エンジンをきれいに破棄します。

カタログのエントリは、tc-town の did:key 署名(`CatalogEntryWire.signature`)を検証せずに
信頼しています。tc-npc 側にはまだ DID のアイデンティティ/暗号の仕組みがないためです。
`crates/npc-mist/src/catalog.rs` の `NOTE (v1)` コメントを参照してください。
