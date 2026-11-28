# Architecture

Overlay is an Electron app with two processes:

- **Main process** (`electron/*.ts`, Node.js): owns the window, global hotkeys, the menu bar icon,
  screenshots, settings and API keys, the whisper-server child process, and every network call to an AI
  provider.
- **Page** (`renderer/`, Chromium): captures audio, shows the transcript and answers, and hosts the
  settings screen. It talks to the main process only through the API in `electron/preload.ts`, and never
  sees API keys.

## One answer, end to end

```
 microphone ──getUserMedia──┐
                             ├─► AudioWorklet (pcm-worklet.js): any rate → 16 kHz 16-bit PCM, 100 ms frames
 system audio ─getDisplayMedia (main answers with audio:"loopback")─┘
                             │
          ┌──────────────────┴───────────────────┐
   Local whisper                          Speechmatics
   frames → IPC → PhraseChunker            frames → WebSocket per speaker
   (cut at 500 ms pause / 12 s max)        (temporary key fetched by main)
   → WAV → whisper-server /inference
          └──────────────────┬───────────────────┘
                             ▼
                transcript lines { who: "me" | "them", text }
                             │  ⌘↵  (+ screenshot from ⌘⌥↵)
                             ▼
            main: ai.ts streamAnswer() → provider
              • Ollama  POST /api/chat (NDJSON stream, keep_alive 30m)
              • Gemini / Groq / OpenRouter  POST /chat/completions (SSE stream)
              • Claude  @anthropic-ai/sdk messages.stream
                             │  text pieces over IPC ("answer:chunk")
                             ▼
            page renders Markdown safely, adds to history, saves the session file
```

Each speaker gets its own transcription stream, which is how lines are labelled "You" (mic) and "Them"
(system audio) without voice recognition.

## The window

Created in `createOverlay()` in `electron/main.ts`:

| Setting | Why |
|---|---|
| `setContentProtection(true)` | Sets `NSWindow.sharingType = .none`: the window server leaves the window out of all screen capture. Toggled by ⌘⇧P / settings. |
| `type: "panel"`, `focusable: false` | A non-activating panel: it floats and doesn't take focus from the meeting app. It becomes focusable only while the chat box or settings are open. |
| `setAlwaysOnTop(true, "screen-saver")` | Above full-screen apps. |
| `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` | Follows you across desktops and into full-screen Zoom. |
| `hiddenInMissionControl`, `skipTaskbar`, `app.dock.hide()`, `LSUIElement` | Not in Mission Control or the Dock. |
| `setIgnoreMouseEvents(true, { forward: true })` | Clicks pass through to the app underneath; the page turns this off while the mouse is over a control. |
| `transparent`, `frame: false`, `hasShadow: false` | Only the rounded card is drawn. |

You can check a window's capture state yourself: `CGWindowListCopyWindowInfo` reports
`kCGWindowSharingState = 0` for a protected window.

## Answer providers (`electron/ai.ts`)

| Provider | Endpoint | Screenshots |
|---|---|---|
| Ollama | `http://127.0.0.1:11434/api/chat` | Sent as `images`. If the answer model lacks the `vision` capability (from `/api/tags`), the request goes to the configured vision model, else any installed vision model. |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `image_url` data URL |
| Groq | `https://api.groq.com/openai/v1` | `image_url` (vision models only) |
| OpenRouter | `https://openrouter.ai/api/v1` | `image_url` (vision models only) |
| Claude | Anthropic Messages API via `@anthropic-ai/sdk` | Base64 image block |

Claude requests use low effort for a fast first token and turn on the server-side refusal fallback
(`server-side-fallback-2026-07-01`, `fallbacks: "default"`) for Opus and Sonnet.

The system prompt is built from the answer style (General / Coding / Behavioral) plus the resume and job
description from settings. The user message is the last 24 transcript lines.

A new ⌘↵ aborts the answer still streaming.

## Local transcription (`electron/stt.ts`, `electron/chunker.ts`)

- `whisper-server` (from `brew install whisper-cpp`) is started on a free `127.0.0.1` port picked at start
  (so two copies never collide) with `ggml-base.en.bin` (or `small.en` / `tiny.en` if present) from
  `~/Library/Application Support/Overlay/models`. A half-second of silence is transcribed right away to
  warm it up; the first inference is the slow one.
- `PhraseChunker` keeps one frame of lead-in, collects frames once loudness passes a threshold, and emits a
  phrase after 500 ms of quiet or 12 s total. Blips under 300 ms are dropped.
- Each phrase becomes a WAV file posted to `/inference`; whisper's non-speech tags such as `[BLANK_AUDIO]`
  are removed. A failed request is retried once (restarting whisper if it died) and logged, never silently
  dropped.
- Phrases are transcribed in order per speaker, so lines never arrive out of order.
- Before answering, the page calls `flushLocalStt()`: whatever was said since the last pause is transcribed
  and delivered first, so pressing answer mid-sentence still includes the question.

## Shortcuts

- Stored as Electron accelerators in `settings.shortcuts` (`DEFAULT_SHORTCUTS` in `settings.ts`).
- `applyShortcuts()` unregisters everything and registers each action, returning `ok`, `taken` (another
  app owns it), `invalid` or `off` per action; Settings and Setup show these states.
- While you record a new one, all shortcuts are suspended so pressing an existing combination doesn't fire it.
  `renderer/shortcuts.js` turns the key event into an accelerator using the physical key (`e.code`), so
  Option+letter records as `Alt+P`, not `Alt+π`.

## First-run setup

Shown while `settings.setupDone` is false: shortcut choice, permission status via
`systemPreferences.getMediaAccessStatus` (polled every 2 s while open), Ollama model download via
`/api/pull` with progress, whisper.cpp install via `brew install whisper-cpp`, and a streamed download of the
speech model. Listening starts only after setup, so permission prompts appear when you ask for them.

## Speed

- Ollama model warmed at startup and on model change with the same `options` as answers (a different
  `num_ctx` reloads the model). Measured: first word 0.14 s warm vs 4–15 s cold.
- Last 24 transcript lines only; streaming everywhere; screenshots scaled to 1600 px wide; a new question
  aborts the previous stream.

## Settings and keys (`electron/settings.ts`)

- `~/Library/Application Support/Overlay/settings.json`: plain settings.
- `~/Library/Application Support/Overlay/keys.bin`: API keys, encrypted with Electron `safeStorage`
  (a key held in the macOS Keychain), file mode 600. The page can only ask which keys exist, not read them.

## Sessions

After every answer the page builds a Markdown file (transcript + all answers) and the main process writes
it to `~/Documents/Overlay Sessions/<date time>.md`. ⌃⌘N starts a new file.

## Security notes

- The page has a strict Content-Security-Policy: scripts only from the app, network only to Speechmatics'
  WebSocket. All other network calls happen in the main process.
- Model output is HTML-escaped before Markdown formatting, so an answer can't inject markup.
- `open-url` only opens `https://` links; session file names are reduced to safe characters.
