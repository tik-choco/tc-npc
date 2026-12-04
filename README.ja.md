# tc-npc

AI NPC(マスコット)を1プロセスで動かすRustのCLI/サーバーです。会話・記憶・音声・
画面認識・VRChatアバター制御・定時アナウンスといったモジュール群が、プロセス内バス
(`tokio::sync::broadcast`)経由でやり取りします。もとは複数のGoマイクロサービス
(Redis pub/sub連携)だった構成を1バイナリへ統合したものです。起動時にローカル
Web UI(既定 `http://127.0.0.1:47950`)を配信します。

English README: [README.md](README.md)

简体中文版见 [README.zh.md](README.zh.md)。

## 特徴

- **会話 (talk)**: OpenAI互換LLMとのチャットエージェント。プロンプトテンプレートに
  短期/長期記憶・ペルソナを差し込み。感情ドライブモデルと終話の自動制御にも対応
  (`talk.affect`)
- **記憶 (memory)**: 直近会話の短期要約と、チャンク分割+埋め込みによる長期ベクトル
  ストア(RAG検索)。話者名や視覚から人物ごとの記録も蓄積(`memory.people`)
- **音声 (speech)**: マイク入力のVAD区切り+OpenAI互換STT、OpenAI互換TTSでの発話
  再生。既定では無効
- **視覚 (vision)**: 画面/ウィンドウの定期キャプチャとVLMによる説明。既定では無効
- **行動 (action)**: VRChat互換OSCでのアバター制御、位置管理、自然言語からのコマンド
  列生成。既定では無効
- **スケジューラ (scheduler)**: 時刻指定の定時アナウンス(TTS+チャイム)に加え、
  同じ時刻にアクション(コマンド・会話投入・suspend/resume・raw送信)も実行可能。
  チャイムとBGMは `~/.tc-npc/sound/` に置いた `.wav` / `.mp3` から予定タブで
  選ぶ(タブの「音声フォルダ」ボタンでそのフォルダを開ける)。既定では無効
- **同時通訳 (translation)**: `interpret`(通訳のみ)/ `assist`(会話+訳文付き)の
  2モード、翻訳先は最大2言語。既定では無効
- **Web UI**: Preact製のローカルUI(チャット/キャラ/人物/音声/視覚/行動/予定/通訳/
  設定タブ)をバイナリに同梱して配信
- **キャラクターインポート**: tc-town のキャラクターエクスポートJSONをペルソナ
  シートとして取り込み
- **VRMアバター**: `~/.tc-npc/vrm/` に `.vrm` を置く(またはキャラタブから追加)
  だけでモデル一覧に載り、チャット画面をアバター主体のレイアウトに切り替えられる。
  待機モーション・まばたき・感情モデル連動の表情に加え、口はサーバー側で実際に
  鳴っているTTSの音量に追従する。キャラクターは必須ではなく、未登録ならモデル
  単体で使え、キャラごとの割り当ても可能。`#/avatar` は同じアバターだけを表示
  する画面で、別ウィンドウとして開ける(画角・背景・カメラ位置はリロードしても
  保持される)
- **Live2Dアバター**: Cubism 4/5 のモデルも表示できる。書き出したフォルダー
  (`.model3.json` と、`.moc3`・テクスチャ・モーションなどの参照ファイル一式。
  相対パスはそのまま)を `~/.tc-npc/live2d/<モデル名>/` に置くか、キャラタブから
  フォルダーまたは `.zip` で追加し、キャラに割り当てる。`Idle` モーションの
  繰り返し、まばたき、呼吸はモデルの設定に従い、口はTTSの音量に追従する。
  感情モデルの表情は、モデルに名前の合う表情(例: `Smile`、`Angry`、`笑顔`)が
  あればそれを使う。`#/avatar` の画面では、ドラッグで移動、ホイールで拡大縮小、
  ダブルクリックで元に戻せ、「配置」ボタンで下寄せ・中央・上寄せを切り替えられる
  (どれもリロードしても保持される)
  - **Cubism Core の使用許諾**: Live2D モデルの表示には Live2D 社の Cubism Core
    が必要だが、Core は Live2D 社のプロプライエタリなソフトウェアのため tc-npc
    には**同梱していない**。初めて Live2D モデルを表示するときに
    [Live2D Proprietary Software 使用許諾契約](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_jp.html)
    への同意を確認し、同意後にブラウザーが Core を読み込む。読み込み先は既定で
    公式の URL で、キャラタブで変更できる(自分で配置した Core など)。Core を
    読み込めないときはアバターの場所にエラーを表示し、ほかの機能には影響しない。
    Live2D モデル自体にもそれぞれ利用規約があるので、使用や配信の前に確認すること
  - 描画には [pixi.js](https://github.com/pixijs/pixijs) (MIT) と
    [pixi-live2d-display](https://github.com/guansss/pixi-live2d-display)
    (MIT。Live2D Cubism Framework を Live2D Open Software License のもとで含む)
    を使う。どちらも Live2D アバターを表示するときにだけ読み込まれる
- **mist (オプション機能)**: `mist` cargo featureで mistlib (P2P) を組み込み、
  tc-townのキャラクターカタログルームに接続。既定では無効

モジュール・バス・プロトコルの詳細(人物メモリの仕組みを含む)は
[アーキテクチャガイド](docs/ARCHITECTURE.ja.md)を参照してください
([English](docs/ARCHITECTURE.md) · [简体中文](docs/ARCHITECTURE.zh.md))。

## クイックスタート

前提: Rust (stable)、Node.js(Web UIビルド用)

```bash
just release          # Web UIビルド + 単一バイナリ(デスクトップUI付き)
tc-npc                # 初回実行 — サーバー、Web UI ウィンドウ、マスコット
```

または手動で:

```bash
cd web && npm install && npm run build
cd ..
cargo build --release --features desktop
```

ウィンドウシステムに依存しないビルドが欲しい場合は `--features desktop` を
外してください(`just release-headless`)。詳細は[モード](#モード)を参照。

起動すると `config.server.addr`(既定 `http://127.0.0.1:47950`)でWeb UIが開きます。
ブラウザを自動で開かせたくない場合は `--no-open`(または
`config.server.auto_open: false`)を指定してください。`just watch` はRust
ソースの変更ごとに再起動しますが、この場合毎回新しいタブが開くことはありません。

### tc-town からキャラクターを取り込む

tc-town を開かずにインポートを試すには、[サンプルキャラクターの JSON](docs/examples/sample-character.json)を
ダウンロードし、手順 2 から進めます。キャラクター一覧に **Mira the Mapmaker** が表示されます。

1. tc-town のキャラクターエクスポートを `.json` ファイルとして保存します。
   ファイルには `"app": "tc-town"`、`"version": 1`、`"kind": "character"`、`characters` の一覧が含まれます。
2. ローカルの tc-npc の Web UI で **キャラ** を開きます。**ファイルを選択** を押して
   エクスポートファイルを選ぶか、インポート欄にドラッグ＆ドロップします。
3. キャラクター一覧で、取り込んだキャラクターの **有効化** を押します。
   名前の横に **有効** と表示されたことを確認してから **チャット** を開きます。

詳しくは[アーキテクチャガイドのキャラクターの節](docs/ARCHITECTURE.ja.md#characters)を参照してください。

## テスト

```bash
cargo test --workspace     # Rust
cd web && npm test         # Web UI (vitest)
```

## モード

実行ファイルは1つ、顔が4つあります。サブコマンドで切り替えます。

| コマンド | 内容 |
|---|---|
| `tc-npc` / `tc-npc app` | **既定**。サーバー + デスクトップウィンドウ2枚(Web UI と、デスクトップに立つキャラクター) |
| `tc-npc mascot` | キャラクターのウィンドウだけ。起動中の tc-npc に接続 |
| `tc-npc serve` | GUI なし。サーバーのみで、Web UI はブラウザで開く(`run` はエイリアス) |
| `tc-npc tui` | 端末UI。起動中の tc-npc に接続 |

`app` と `mascot` は `--features desktop` ビルド(`just release`)が必要です。
これが Tauri を引き込む唯一のスイッチです。付けないビルド
(`just release-headless`)はウィンドウシステムへの依存が一切なく、サーバーや
ディスプレイの無いマシン向けに小さくなります。そこでも `serve` と `tui` は
動き、`app` は誤動作せず「desktop 付きで再ビルドしてください」と言って終了
します。

デスクトップのキャラクターは `#/avatar` を透過・枠なし・最前面で表示した
ウィンドウです。**移動はウィンドウ上端の帯をドラッグ**してください。ウィンドウに
カーソルを乗せるとグリップが浮かび上がります。キャラクターの体をドラッグすると
カメラが回転しますが、これは意図した挙動です。閉じる・隠す・表示するはトレイ
アイコンから行います(タイトルバーが無いため)。

`tui` はサーバーではなくクライアントです。Web UI と同じ HTTP/WebSocket API を
話すので、SSH ポートフォワード越しの tc-npc にもそのまま繋がります
(`tc-npc tui --addr 127.0.0.1:47950`)。

## 設定

```bash
cp config.example.json config.json
```

設定ファイルは既定で `~/.tc-npc/config.json` から読み込まれます(別の場所を
使う場合は `--config <path>` を指定してください)。上記でリポジトリ直下に
コピーした場合は、`tc-npc` の初回起動時に `~/.tc-npc/config.json` へ自動で
移行されます(一度きりのコピーで、既に新しい場所に設定ファイルがある場合は
上書きしません)。APIキーなどの秘匿情報は `.env` に記載します
(`.env.example` を参照)。`.env` は先に読み込まれ、一部の環境変数が対応する
JSONフィールドを上書きします。

**APIキーは絶対にコミットしないでください。** `config.json` と `.env` は
`.gitignore` 済みです。

LLM 設定は有効な接続先と `{provider_id, model}` の直接参照を使います。
`default_ref`、各タスクの任意の `model_ref`、`memory.embedding_ref` で選択します。
旧プリセットは読み込み時に一度だけ移行し、保存しません。temperature は送信しません。
設定例のモデル名は実際のモデル ID に置き換えてください。HTTP は OpenAI 互換、
ルームは `mist-network://<room>` を指定し、`mistl ai serve` 経由で利用します。
詳しくは [LLM 設定](docs/LLM-CONFIG.ja.md) を参照してください。

学内・社内のOpenAI互換サーバーがプライベートCA証明書を使っていてOSのトラスト
ストアにルートCAをインストールできない場合は、環境変数 `TC_NPC_CA_BUNDLE` に
PEMバンドルのパスを指定するか、最終手段として `TC_NPC_INSECURE_TLS=1` を設定して
ください。接続テストが `invalid peer certificate: UnknownIssuer` で失敗する場合は
これが原因です。

## トラブルシューティング

### Web UI のポートが使用中

既定のアドレスは `http://127.0.0.1:47950` です。ポートが使用中の場合、
tc-npc は後続のポートを試します。起動ログに表示された実際のアドレスを開くか、
`server.addr` を空いているポートに変更して再起動してください。

### チャット用のモデルが未設定

LLM の接続先を追加して有効にし、対応するチャットモデルを `default_ref` または
`talk.model_ref` に指定してください。チャットにモデルのエラーが表示されたら、
案内に沿って接続先やタスク設定で選んだモデルを確認してください。
詳しくは [LLM 設定](docs/LLM-CONFIG.ja.md) を参照してください。

### マイク入力や読み上げの音声が出ない

マイク入力と読み上げは既定で無効です。マイクを使うには `stt.enabled` を有効にし、
`stt.model_ref` に文字起こし用のモデルを指定してください。OS でマイクへのアクセスを
許可し、`speech.input_device` を確認してください。読み上げには `tts.enabled` を
有効にし、`tts.model_ref` に音声合成モデルを指定して、`speech.output_device` を
確認してください。デバイスの指定が空欄の場合はシステムの既定を使います。
予定のチャイムや BGM は `.wav` または `.mp3` を `~/.tc-npc/sound/` に置き、
予定タブで選んでください。

### VRM が表示されない

`.vrm` ファイルを `~/.tc-npc/vrm/` に置くか、キャラタブから追加してください。
キャラタブで有効なキャラクターにモデルを割り当てるか、有効なキャラクターがいない
場合は既定アバターとして選んでください。

### キャラクターをインポートできない

キャラタブに表示されたエラーを確認してください。tc-town からエクスポートした
キャラクターの JSON を使い、[取り込み手順](#tc-town-からキャラクターを取り込む)
で対応するバージョンを確認してください。

## CLI

| コマンド | 説明 |
|---|---|
| `tc-npc run` | エージェント群とWebサーバーを起動(サブコマンド省略時の既定動作) |
| `tc-npc import <path>` | tc-townエクスポートJSONからキャラクターを取り込み |
| `tc-npc characters` | 保存済みキャラクターの一覧表示 |
| `tc-npc config-path` | 解決される設定ファイルパスとデータディレクトリを表示 |

すべてのサブコマンドで `--config <path>` を指定可能です。

## ライセンス

このリポジトリ自体は [MPL-2.0 License](LICENSE) です。
