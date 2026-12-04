# LLM 設定

[English](LLM-CONFIG.md) · 日本語 · [简体中文](LLM-CONFIG.zh.md)

tc-npc は、有効な接続先(プロバイダー)から生のモデル ID を直接選択します。
実行時のプリセットや temperature パラメーターはありません。設定画面の
「接続先 / タスク / 提供」タブは、Rust 側の設定を唯一の正としています。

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

例のモデル名はプレースホルダーです。接続先で実際に使うモデル ID に置き換えて
ください。`talk`、`memory`、`vision`、`action`、`translation`、`tts`、`stt`
はそれぞれ任意の `model_ref` を受け付けます。埋め込みモデルは
`memory.embedding_ref` で選択します。未指定の参照は `default_ref` を継承します。
チャット系のタスクは `reasoning_effort` を持ち、空の場合は `api.reasoning_effort`
を使います。`none` も明示的な値として扱います。TTS の声・速度や、STT のマイク・
VAD 設定はそれぞれのセクションに残ります。

接続先は既定で `enabled: true` です。無効にしても割り当ては保持されます。
接続先が無効なタスクは、参照を書き換えずに、実行時に利用可能な既定へ切り替えます。
接続先が見つからない、モデルが空、既定が使えない場合はエラーになります。tc-npc が
最初の接続先やキャッシュ済みのモデルを勝手に選ぶことはありません。HTTP の API
キーが空の場合は空のままで、他の接続先の認証情報を引き継ぎません。

`models` と任意の `models_fetched_at` はキャッシュであり、許可リストでは
ありません。接続先の項目には `provide` と `shared` の参照も指定できます。
「提供」タブではルームごとのこれらのフラグと HTTP モデルの参照を編集し、mistl が
外部登録を通じて反映します。

## mistl 経由のルーム

外部登録 API(SPEC N1/N2)と、ルーム単位の `ai serve` API(M1/M3)を実装した
mistl デーモンを起動してください。tc-npc はサーバー起動時と設定の保存に成功した
後に、有効なルームを自動で登録します。実行するのは
`ai external apply --owner tc-npc`、`remove --owner tc-npc`、
`get --owner tc-npc` だけで、mistl の設定を読み書きすることはありません。

`mist.cli_path` の既定値は PATH 上の `mistl` です。見つからない場合は
`%LOCALAPPDATA%/Programs/mistl/mistl.exe` を試します。実行ファイルのパスを明示した
場合、このフォールバックは行いません。任意の `mist.instance` と `mist.state_dir`
は、シェルを介さずに個別のグローバル引数(`--instance` / `--state-dir`)として
渡します。省略すると mistl の既定インスタンスを使います。JSON は標準入出力で
やり取りし、各操作は 10 秒でタイムアウトし、キャンセル時には子プロセスを終了します。

登録内容は、`tc-npc` が所有するものをすべて置き換えます。有効なルームは
`consume: true` と、設定した `provide` フラグで登録します。無効なルームは
登録から外すため、参加も提供もしません。保存済みのフラグや参照はそのまま残ります。
登録されるのは、利用可能なルーム共有から参照されている有効な HTTP 接続先だけで、
実際のキーとともに登録します。ルーム参照、存在しない・無効な接続先、モデルが空の
参照は共有から除外します。接続先とルームは決まった順序に並べ替えます。共有参照は
最初に現れた順序を保ちます。複数の接続先が同じモデル ID を共有する場合、最初の
参照が優先されるためです。有効なルームがない場合、tc-npc は自身の登録を削除します。
他の登録や mistl 自身の設定との統合は mistl が行います。mistl の利用者が無効にした
ルームは無効のままで、警告が出ることがあります。

同期はバックグラウンドで実行し、保存やサーバー起動を妨げません。保存は直列化され、
実行中の古い同期よりも最新の設定が優先されます。失敗はログに記録され、
`GET /api/mist/sync`(`pending`、`applied`、`error`、`warnings`、`updated_at`、
`generation`)で確認できます。次の保存やサーバー起動時に再試行します。
`GET /api/mist/rooms` は、`tc-npc` の登録で適用されたルーム、タイムスタンプ、
外部 get による現在の状態(`joined`、`providing`、`peers`、`models`)を返し、
接続先の認証情報は含みません。CLI が失敗した場合は HTTP 502 を返します。
AI 設定を開いている間、画面はこの状態を読み取り、ルームの状態表示、モデル一覧、
「提供」タブの適用済み・保留中の状態を更新し、同期エラーや警告を表示します。

ルーム参照は `{mist.ai_base_url}/rooms/{URL エンコードしたルーム}/...` に、生の
モデル ID を使い、API キーなしで送信します。チャット(ストリーミング・非ストリーミング
とも)にはタスクの `reasoning_effort` を含めます。明示的な `none` や未知の値も
そのまま送ります。mistl はテキストのチャットに `llm_request` を、OCR などの画像を
含む要求には OAI トンネルを使います。モデル一覧と音声の要求も同じルームのパスを
使います。`network-auto` を指定すると、音声モデルの選択をそのルームに任せられます。
M3 の仕様にはルーム単位の埋め込みルートがないため、埋め込みには HTTP 接続先を
使ってください。`mist.ai_base_url` の既定値は `http://127.0.0.1:6478/v1` です。
別のポートやインスタンスを使う場合は、実際の serve の URL を指定してください。
mistl の既定の `/v1` ルートを直接指す HTTP 接続先も引き続き使えます。
`mist.enabled` は任意のネイティブ連携を制御するもので、登録やこのブリッジには
必要ありません。

## 移行

読み込み時に、`presets`、`default_preset_id`、タスクの `preset_id`、
`memory.embedding_preset_id` を一度だけ取り込み、以降は保存する JSON から
除外します。REST の設定エンドポイントで保存する前にも同じ正規化を行います。
新しい参照とタスクの推論強度が優先されます。それ以外の場合、参照は旧プリセットから
引き継ぎ、チャット系のタスクはその推論強度を継承します。手動で設定した HTTP
プリセットのモデルは接続先のキャッシュに入ります。ルームのプリセットのモデルは
反映しません。解決できない旧 ID は、黙って既定を採用せず、利用できない割り当てと
して残ります。移行は何度実行しても同じ結果になり、データが変わる場合だけ保存します。

接続先や参照がまだ設定されていない場合は、旧形式の `api.*`、TTS/STT、画面認識の
エンドポイント・モデルの項目も移行します。エンドポイントや認証情報の組み合わせが
異なるものは別々の接続先になり、それぞれの用途の接続先は以前のまま保たれます。
これらの旧項目は互換性のため読み込めますが、実行時の要求には参照を使います。

環境変数による上書きは移行の後に適用され、移行時の保存には書き込まれません。
`OPENAI_API_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL` は既定の接続先を、
`OPENAI_EMBEDDING_MODEL` は埋め込みの参照を上書きします。TTS/STT のエンドポイントの
上書きは、メモリ上に別の接続先を作るため、音声の変更がチャットの接続に影響しません。
ルームが対象の場合、URL の上書きはローカルの mistl ブリッジの URL を変更し、
API キーは無視します。
