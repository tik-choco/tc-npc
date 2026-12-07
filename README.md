# tc-npc

A single-binary Rust CLI/server that runs an AI NPC (mascot). Chat, memory,
speech, vision, VRChat avatar control, and scheduled announcements all run as
modules inside one process, talking to each other over an in-process bus
(`tokio::sync::broadcast`) instead of the original Go microservices +
Redis pub/sub setup. A local Web UI (default `http://127.0.0.1:47950`) is
served on startup.

日本語版は [README.ja.md](README.ja.md) を参照してください。

简体中文版见 [README.zh.md](README.zh.md)。

## Features

- **Chat**: OpenAI-compatible LLM chat agent with short/long-term memory and
  persona injected into the prompt template. Includes an affect/emotion drive
  model and automatic conversation closing (`talk.affect`).
- **Memory**: short-term summarization plus a chunked, embedded long-term
  vector store (RAG). Also tracks per-person records (`memory.people`) built
  from speaker names and, optionally, vision.
- **Speech**: VAD-segmented mic input via OpenAI-compatible STT, and
  OpenAI-compatible TTS playback. Disabled by default.
- **Vision**: periodic screen/window capture described by a VLM. Disabled by
  default.
- **Action**: VRChat-compatible OSC avatar control, position/route
  management, and natural-language-to-command generation. Disabled by
  default.
- **Scheduler**: timed announcements (TTS + chime) that can also fire actions
  (commands, chat input, suspend/resume, raw bus messages). Chimes and BGM are
  picked in the Schedule (予定) tab from the `.wav` / `.mp3` files in
  `~/.tc-npc/sound/`, which the tab's Sound folder (音声フォルダ) button
  opens. Disabled by default.
- **Translation**: `interpret` (translate-only) and `assist` (chat +
  translation) modes, up to two target languages. Disabled by default.
- **Web UI**: a Preact app (chat/character/people/speech/vision/action/
  schedule/translation/settings tabs) bundled into the binary.
- **Character import**: loads tc-town character-export JSON as a persona
  sheet.
- **VRM avatar**: drop a `.vrm` into `~/.tc-npc/vrm/` (or add it from the
  Characters (キャラ) tab) and the Chat (チャット) tab can put the model front
  and centre — idle motion, blinking, an expression driven by the affect model, and a mouth
  that follows the loudness of the host's actual TTS playback. A character
  isn't required: with none set up the model is used on its own, and
  assigning one per character works too. `#/avatar` is the same avatar with
  no UI around it, for opening in a window of its own; its framing, backdrop
  and camera angle are remembered between reloads.
- **Live2D avatar**: a Cubism 4/5 model can be the body instead. Put the
  exported folder (the `.model3.json` together with its `.moc3`, textures,
  motions and other files, keeping their relative paths) in
  `~/.tc-npc/live2d/<model name>/`, or add it from the Characters (キャラ) tab
  as a folder or a `.zip`, then assign it to a character. The model's `Idle`
  motion loops, blinking and breathing follow the model's own settings, the
  mouth follows the TTS loudness, and the affect-driven emotion picks a
  matching expression when the model has one named like it (e.g. `Smile`,
  `Angry`, `笑顔`). In the `#/avatar` window, drag to move the model, scroll
  to scale it, double-click to reset, and use the Position button to pin it
  to the bottom, centre or top; all of this is remembered between reloads.
  - **Cubism Core licence**: drawing a Live2D model needs Live2D Inc.'s
    Cubism Core, which is proprietary and **not included** with tc-npc. The
    first time a Live2D model is shown you are asked to agree to the
    [Live2D Proprietary Software License Agreement](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html);
    only then does the browser load the Core, from the official URL by
    default (changeable in the Characters tab, e.g. to a copy you host
    yourself). If the Core can't be loaded, the avatar shows an error and
    nothing else is affected. Live2D models themselves come with their own
    terms of use — check them before using or streaming one.
  - The renderer uses [pixi.js](https://github.com/pixijs/pixijs) (MIT) and
    [pixi-live2d-display](https://github.com/guansss/pixi-live2d-display)
    (MIT, which includes the Live2D Cubism Framework under the Live2D Open
    Software License). Both are loaded only when a Live2D avatar is shown.
- **mist** (optional feature): connects to tc-town's character catalog room
  via mistlib (P2P). Disabled by default.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the modules,
bus, and protocol fit together, including a deeper look at person memory
([日本語](docs/ARCHITECTURE.ja.md) · [简体中文](docs/ARCHITECTURE.zh.md)).

## Quick start

Prerequisites: Rust (stable), Node.js (for the Web UI build).

```bash
just release          # build web UI + the one binary, with the desktop UI
tc-npc                # first run — server, web UI window, and the mascot
```

Or manually:

```bash
cd web && npm install && npm run build
cd ..
cargo build --release --features desktop
```

Drop `--features desktop` (or use `just release-headless`) for a build with
no window system attached — see [Modes](#modes).

The Web UI opens at `config.server.addr` (default `http://127.0.0.1:47950`).
Pass `--no-open` (or set `config.server.auto_open: false`) to skip
auto-opening a browser tab — useful with `just watch`, which restarts the
binary on every Rust source change without spawning a new tab each time.

### Bring a character from tc-town

To try character import without opening tc-town, download the
[sample character JSON](docs/examples/sample-character.json) and start at step 2.
**Mira the Mapmaker** will appear in the character list.

1. Save the character export from tc-town as a `.json` file. The export has
   `"app": "tc-town"`, `"version": 1`, `"kind": "character"`, and a `characters` list.
2. In the local tc-npc Web UI, open **Characters**. Click **Choose file** and
   select the export, or drop it onto the import area.
3. In the character list, click **Activate** beside the imported character.
   Confirm **Enabled** appears next to that character’s name, then open **Chat**.

See [Characters in the architecture guide](docs/ARCHITECTURE.md#characters) for details.

## Tests

```bash
cargo test --workspace     # Rust
cd web && npm test         # Web UI (vitest)
```

## Modes

One executable, four faces. The subcommand picks which:

| Command | What you get |
|---|---|
| `tc-npc` / `tc-npc app` | **Default.** Server plus two desktop windows: the web UI, and the character standing on your desktop |
| `tc-npc mascot` | The desktop character alone, attached to a tc-npc already running |
| `tc-npc serve` | No GUI at all — just the server and the web UI in your browser (`run` is an alias) |
| `tc-npc tui` | A terminal UI, attached to a tc-npc already running |

`app` and `mascot` need a `--features desktop` build (`just release`), which
is what pulls in Tauri. A build without it — `just release-headless` — is
smaller and has no window-system dependencies at all, for a server or a
machine with no display; `serve` and `tui` still work there, and `app` exits
with a message rather than misbehaving.

The desktop character is a transparent, undecorated, always-on-top window
showing the `#/avatar` page. Drag the strip along its top edge to move it — a
grip fades in when you hover the window. Dragging the character's body
instead orbits the camera, which is deliberate. Right-click the tray icon to
hide, show, or quit; there is no title bar to close.

`tui` is a client, not a second server: it speaks the same HTTP/WebSocket API
the web UI does, so it works just as well against a tc-npc on the far end of
an SSH port-forward (`tc-npc tui --addr 127.0.0.1:47950`).

## Configuration

```bash
cp config.example.json config.json
```

`~/.tc-npc/config.json` is read by default (or pass `--config <path>` to use
a different location). If you place the copy above at the repo root, it's
auto-migrated to `~/.tc-npc/config.json` the first time you run `tc-npc` (a
one-time copy; it won't overwrite a config that's already at the new
location). Secrets go in `.env` (see `.env.example`), loaded before config
and used to override a few JSON fields via environment variables.

**Never commit API keys.** `config.json` and `.env` are already
`.gitignore`d.

LLM configuration uses enabled providers and direct `{provider_id, model}`
references: `default_ref`, optional task `model_ref`, and
`memory.embedding_ref`. Presets migrate once on load and are never saved again.
Temperature is never sent. Replace the example's model placeholders with your
endpoint's raw model IDs. HTTP endpoints are OpenAI-compatible; Room providers
use `mist-network://<room>` through `mistl ai serve`.
See [LLM configuration](docs/LLM-CONFIG.md) for the schema and migration
([日本語](docs/LLM-CONFIG.ja.md) · [简体中文](docs/LLM-CONFIG.zh.md)).

If your OpenAI-compatible endpoint uses a private-CA certificate (common on
institutional networks) and you can't install the root CA into the OS trust
store, set `TC_NPC_CA_BUNDLE` to a PEM bundle path, or `TC_NPC_INSECURE_TLS=1`
as a last resort. This is the fix for an LLM probe failing with
`invalid peer certificate: UnknownIssuer`.

## Using it around other people

In places like a VRChat instance, the chatbox text and the synthesized voice
reach everyone there, and they may not know they are hearing an AI. Before
using it in a public instance, let the other people know it is an AI. Some
places require by law that people are told they are interacting with an AI
(for example, the EU AI Act).

- **AI label on the chatbox**: when the AI's lines go to the chatbox
  (`vrc.chatbox`, `translation.chatbox`), each line starts with `🤖 AI`. You
  can change the wording in Settings ("AI label wording", `vrc.ai_label`), but
  you can't remove the label.
- **AI notice by voice**: when speaking with text to speech, it says "This is
  an AI voice." before the first line and again after 10 minutes or more
  without speaking (`tts.ai_notice`, on by default). While lines are sent to
  the chatbox it is skipped, because each chatbox line already has the AI
  label. Turn it off only if you use it alone, or if the avatar's name or look
  already makes it clear to people nearby that it is an AI.
- **Records about people**: person records (`memory.people`, on by default)
  automatically store facts about other people from names mentioned in
  conversation and, if screen person detection (`vision.person_detection`) is
  on, from how people look on screen. Records are saved locally in
  `~/.tc-npc/people/`, and the conversation is sent to your configured LLM
  endpoint to extract them. You can review and delete records in the People
  tab. To stop recording other people, set `memory.people.enabled` to
  `false`. If you do keep records, tell the people involved.

## Troubleshooting

### Web UI port is already in use

The default address is `http://127.0.0.1:47950`. If the port is busy,
tc-npc tries subsequent ports. Open the actual address shown in the startup
log, or change `server.addr` to a free port and restart.

### Chat has no configured model

Add and enable an LLM provider, then set `default_ref` or `talk.model_ref`
to a chat model supported by that provider. If Chat shows a model error,
follow its guidance to check the connection or the model selected in Tasks.
See [LLM configuration](docs/LLM-CONFIG.md).

### Microphone or speech has no sound

Microphone capture and TTS are off by default. For microphone input, enable
`stt.enabled`, set `stt.model_ref` to a transcription model, allow microphone
access in the OS, and check `speech.input_device`. For spoken replies, enable
`tts.enabled`, select a speech synthesis model with `tts.model_ref`, and check
`speech.output_device`. Empty device fields use the system defaults.
For scheduled chimes or background music, place `.wav` or `.mp3` files in
`~/.tc-npc/sound/` and select them in Schedule.

### VRM is missing

Put the `.vrm` file in `~/.tc-npc/vrm/` or add it from Characters. Select it
there for the active character or as the default avatar when no character is active.

### Character import is rejected

Check the error displayed in Characters. Use a tc-town character export in
JSON format and check its version against the
[character import steps](#bring-a-character-from-tc-town).

## CLI

| Command | Description |
|---|---|
| `tc-npc run` | Start the agents and Web server (default when no subcommand is given) |
| `tc-npc import <path>` | Import a character from a tc-town export JSON |
| `tc-npc characters` | List imported characters |
| `tc-npc config-path` | Print the resolved config file path and data directory |

All subcommands accept `--config <path>`.

## License

This repository is [MPL-2.0 licensed](LICENSE).
