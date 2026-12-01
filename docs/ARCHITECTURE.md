# Architecture

Overlay is an Electron app with a main process and two windows:

- **Main process** (`electron/*.ts`, Node.js): owns both windows, the interview lifecycle, global shortcuts,
  the menu bar icon, screenshots, settings and API keys, the whisper-server child process, resume reading,
  sessions, and every network call to an AI provider.
- **Main window** (`renderer/home.*`): profile, resume, AI models, listening, shortcuts, sessions, general
  settings, likely questions and the Practice page (`renderer/practice.js`). A normal macOS window. It opens
  the microphone only while you answer out loud in Practice.
- **Interview popup** (`renderer/overlay.*`): created when you press *Start interview*, destroyed when you
  end it. Captures audio, shows the transcript and answers.

Both pages talk to the main process only through `electron/preload.ts` and never see API keys.

## Interview lifecycle

```
 main window ── Start interview ──► startInterview()
                                     • hide main window, hide Dock icon
                                     • create popup (content-protected panel)
                                     • register interview shortcuts, warm the Ollama model
 popup loads ──► opens mic + system audio, starts transcription
 popup ✕ (twice) / menu bar "End interview" ──► popup saves the session ──► endInterview()
                                     • stop whisper, abort any answer
                                     • destroy the popup  → mic and system-audio capture end with it
                                     • unregister interview shortcuts, show main window + Dock icon
                                     • main window opens Sessions on the new file
```

Muting in the popup stops the microphone track itself (the macOS mic indicator goes off); unmuting opens it
again. System audio keeps flowing so you still get the other side.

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
                             │  ⌘↵ (+ screenshot from ⌥⌘↵), or auto-answer: a "them" line that
                             │  isQuestion() → 0.9 s quiet (more "them" lines restart the wait)
                             ▼
            main: ai.ts streamAnswer() → provider
              • Ollama  POST /api/chat (NDJSON stream, keep_alive 30m)
              • Gemini / Groq / OpenRouter  POST /chat/completions (SSE stream)
              • Claude  @anthropic-ai/sdk messages.stream
                             │  text pieces over IPC ("answer:chunk")
                             ▼
            popup renders Markdown safely, adds to history, saves the session file
```

Each speaker gets its own transcription stream, which is how lines are labelled "You" (mic) and "Them"
(system audio) without voice recognition.

## The popup window

Created in `createOverlay()` in `electron/main.ts`:

| Setting | Why |
|---|---|
| `setContentProtection(true)` | Sets `NSWindow.sharingType = .none`: the window server leaves the window out of all screen capture. The main window gets it too. Toggled by ⇧⌘P / General. |
| `type: "panel"`, `focusable: false` | A non-activating panel: it floats and doesn't take focus from the meeting app. It becomes focusable only while the chat box is open. |
| `setAlwaysOnTop(true, "screen-saver")` | Above full-screen apps. |
| `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` | Follows you across desktops and into full-screen Zoom. |
| `hiddenInMissionControl`, `skipTaskbar`, `app.dock.hide()` during interviews | Not in Mission Control or the Dock. |
| `setIgnoreMouseEvents(true, { forward: true })` | Clicks pass through to the app underneath; the page turns this off while the mouse is over a control. |
| `transparent`, `frame: false`, `hasShadow: false` | Only the rounded card is drawn. |
| Minimize | `setBounds` to 62 px high (just the top bar); expand restores 500 px. |

To verify hiding, take a real capture (`screencapture -R…` of the popup's area): it shows what's behind it.
`CGWindowListCopyWindowInfo`'s `kCGWindowSharingState` is not reliable for this; it can stay at 1 after
protection is turned back on even though captures exclude the window.

The main window calls `app.focus({ steal: true })` when shown, so macOS switches to it even from a
full-screen app on another Space. Closing it hides it; Overlay keeps running in the menu bar.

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

The system prompt is built from the answer style (General / Coding / Behavioral), the name, role and company,
the resume and the job description. The user message is the last 24 transcript lines. The AI recap passes
its own `prompt` (`RECAP_SYSTEM` + the session Markdown) through the same providers.

Prep and practice use the same path: the main window calls `ai:task` with `{ kind: "prep" | "question" |
"feedback" }`, `taskPrompt()` builds the prompt (`PREP_SYSTEM`, the interviewer prompt with the questions
already asked, `FEEDBACK_SYSTEM`), and text streams back as `task:chunk`. Likely questions are saved in
settings (`prep`); practice reads them with `prepQuestions()` and the score with `feedbackScore()`
(`renderer/interview-text.js`).

## Practice

`renderer/practice.js` runs the mock interview in the main window. Questions are spoken with the Web Speech
API (`speechSynthesis`, macOS voices). Voice answers reuse the interview pipeline: `getUserMedia` → the same
PCM worklet → `stt:frame` → whisper. `stt:start-local` sends text back to whichever window started it, so
the popup and the main window both use it. The mic stops when you press 🎙 again, grade, change page or hide
the window. Runs are written with `practice:save` (`<date time> Practice <company>.md`).

Ollama management: `ollamaStatus()` (installed / running / Homebrew / free disk via `statfs`),
`installOllama()` (`brew install ollama`), `startOllama()` (opens Ollama.app, else `ollama serve` detached),
`pullOllama()` (`/api/pull` with progress), `deleteOllama()` (`/api/delete`).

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
- Before answering, the popup calls `flushLocalStt()`: whatever was said since the last pause is transcribed
  and delivered first, so pressing answer mid-sentence still includes the question.

## Shortcuts (`electron/settings.ts`, `electron/conflicts.ts`, `renderer/shortcuts.js`)

- Stored as Electron accelerators in `settings.shortcuts`. Only `toggle` (default ⌃Space) is registered all
  the time; the interview shortcuts are registered when an interview starts and unregistered when it ends,
  so ⌘↵ and friends never block other apps otherwise.
- `applyShortcuts()` reports each action as `ok`, `waiting` (valid and free, active during interviews),
  `taken` (another app's Carbon hotkey), `invalid` or `off`, plus a `conflict` owner.
- macOS lets two apps register the same hotkey (both fire), so `register()` can't see clashes like the
  ChatGPT app's ⌥Space. `knownShortcuts()` reads `KeyboardShortcuts_toggleLauncher` /
  `toggleAttachedLauncher` from `com.openai.chat` (Carbon key code + modifiers) and the Spotlight /
  input-source entries of `com.apple.symbolichotkeys` (Cocoa modifier flags), and the UI labels any match.
- Settings from v1 that still use ⌥Space are moved to ⌃Space once (`version` < 2).
- While you record a new shortcut, all shortcuts are suspended so pressing an existing combination doesn't
  fire it. The recorder uses the physical key (`e.code`), so Option+letter records as `Alt+P`, not `Alt+π`.

## Resume (`electron/resume.ts`)

PDF → `unpdf` (pdf.js, loaded with a dynamic `import()` since it's ESM-only; `tsconfig` uses `module: node16`
so the import is kept). Word / RTF / ODT / HTML → macOS `textutil -convert txt`. Text / Markdown read
directly. 15 MB limit; whitespace normalised; empty results (scanned PDFs) get a clear message. Files come
from the open dialog or a drop (`webUtils.getPathForFile` in the preload).

## Speed

- Ollama model warmed at launch, on model change, and when an interview starts, with the same `options` as
  answers (a different `num_ctx` reloads the model). Measured: first word 0.14 s warm vs 4–15 s cold.
- Last 24 transcript lines only; streaming everywhere; screenshots scaled to 1600 px wide; a new question
  aborts the previous stream.

## Settings and keys (`electron/settings.ts`)

- `~/Library/Application Support/Overlay/settings.json`: plain settings (profile, resume text, models,
  shortcuts, window).
- `~/Library/Application Support/Overlay/keys.bin`: API keys, encrypted with Electron `safeStorage`
  (a key held in the macOS Keychain), file mode 600. Pages can only ask which keys exist, not read them.

## Sessions

The popup builds Markdown (profile line, transcript, every answer with model and speed) and the main process
writes it to `~/Documents/Overlay Sessions/<date time> <company>.md` after each line and answer, and once more
when the interview ends. The main window lists, shows, reveals in Finder, moves to Trash (`shell.trashItem`),
and appends an `## Recap` section. *Export PDF* renders the Markdown in the page and the main process prints it
from a hidden window with JavaScript off (`webContents.printToPDF`) to `<session>.pdf`.

## Security notes

- Both pages have a strict Content-Security-Policy: scripts only from the app; the popup may also reach
  Speechmatics' WebSocket. All other network calls happen in the main process.
- Model output is HTML-escaped before Markdown formatting, so an answer can't inject markup.
- `open-url` only opens `https://` and System Settings links; session names from the pages are reduced to a
  bare file name inside the sessions folder.
