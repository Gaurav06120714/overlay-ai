# Overlay

**A floating AI helper for calls, meetings and interviews that you can see and screen share can't.**

Overlay listens to both sides of a call, writes a live transcript, and answers the latest question in a
small always-on-top panel when you press **⌘↵**. It can also read your screen (code, a question, a slide)
and solve what's on it. The panel is excluded from screen sharing, screen recording and screenshots, so
Zoom, Google Meet, Teams, Discord, OBS and QuickTime don't show it.

It runs **fully free and offline** on a Mac: answers from [Ollama](https://ollama.com) and transcription
from [whisper.cpp](https://github.com/ggml-org/whisper.cpp). Free cloud APIs (Gemini, Groq, OpenRouter) and
Claude are optional.

> **Use it honestly.** Hiding a window from capture is a standard macOS feature (password managers,
> presenter notes and teleprompters use it). Using hidden AI help in a live interview or exam usually breaks
> its rules and can get an offer withdrawn. You are responsible for how you use this.

- Platform: **macOS 13+**, Apple Silicon or Intel (tested on an M2 Pro, macOS 27)
- Built with Electron 45 + TypeScript. No account, no telemetry, no server of ours.

---

## Contents

- [Features](#features)
- [Quick start (free, local)](#quick-start-free-local)
- [Free AI options and where to get keys](#free-ai-options-and-where-to-get-keys)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Settings](#settings)
- [How the invisibility works](#how-the-invisibility-works)
- [Privacy: where your data goes](#privacy-where-your-data-goes)
- [Build the Mac app](#build-the-mac-app)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)
- [Development](#development)
- [Limitations](#limitations)

---

## Features

| | |
|---|---|
| **Hidden from screen share** | One toggle (⌘⇧P, on by default) removes the panel from every screen capture. A pill shows the current state. |
| **Three kinds of AI** | Ollama (free, local), free cloud APIs (Gemini, Groq, OpenRouter) or Claude. Switch any time in Settings. |
| **Free local transcription** | whisper.cpp runs on your Mac. Your mic is labelled "You", system audio is "Them". Speechmatics is optional. |
| **Screenshot answers** | ⌘⌥↵ grabs the screen under your cursor and sends it with the next question. With Ollama, a vision model (e.g. `gemma3:4b`) is picked automatically for screenshots. |
| **Answer styles** | General (short points to say out loud), Coding (approach, code, complexity) or Behavioral (STAR stories from your resume). |
| **Your context** | Paste your resume and the job description once; every answer uses them. |
| **Answer history** | Every answer is kept; flip through with ⌃⌘← / ⌃⌘→ or the ‹ › buttons, and copy any of them. |
| **Saved sessions** | The transcript and answers are saved as Markdown in `~/Documents/Overlay Sessions/` after every answer. |
| **Typed questions** | ⌘⇧Space opens a text box when you can't or don't want to speak. |
| **Stays out of the way** | No Dock icon, floats above full-screen apps, follows you across desktops, clicks pass through it except on its buttons, doesn't steal focus from the meeting app. |
| **Menu bar icon** | ◐ in the menu bar for Show/Hide, hidden mode, Settings, saved sessions and Quit (can be turned off). |
| **Keys kept safe** | API keys are encrypted with your macOS Keychain (Electron `safeStorage`) and never reach the page. |
| **Adjustable** | Opacity slider, movable with ⌘⇧ arrows, remembers its position. |

---

## Quick start (free, local)

You need [Node.js](https://nodejs.org) 20+ and [Homebrew](https://brew.sh).

```bash
# 1. Local AI
brew install ollama            # or download the Ollama app from ollama.com
ollama pull qwen2.5-coder:7b   # answers (4.7 GB) - good at code and general questions
ollama pull gemma3:4b          # optional: reads screenshots (3.3 GB)

# 2. Local transcription
brew install whisper-cpp
mkdir -p ~/Library/Application\ Support/Overlay/models
curl -L -o ~/Library/Application\ Support/Overlay/models/ggml-base.en.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin   # 148 MB

# 3. Run Overlay
git clone https://github.com/Gaurav06120714/overlay-ai.git
cd overlay-ai
npm install
npm start
```

On first start macOS asks for **Microphone** and **Screen Recording** permission (System Settings →
Privacy & Security). Grant both, then quit Overlay (◐ menu → Quit) and start it again.

Then press **⌘↵** after someone asks you something.

**Which Ollama model?** With 16 GB of RAM, 7B–8B models are the sweet spot. `qwen2.5-coder:7b` is
strong for coding questions; `llama3.1:8b` or `qwen2.5:7b` are good general choices; `gemma3:4b` reads
images. With 8 GB of RAM, use 3B–4B models (`qwen2.5:3b`, `gemma3:4b`).

---

## Free AI options and where to get keys

| Option | Cost | Key | Notes |
|---|---|---|---|
| **Ollama** (local) | Free | None | Runs on your Mac, works offline, nothing leaves your machine. Speed depends on your Mac; first answer after a while loads the model (a few seconds), later ones are faster. |
| **Google Gemini** | Free tier | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | Sign in with Google, click *Create API key*. Generous free rate limits, reads screenshots. On the free tier Google may use your prompts to improve its products. |
| **Groq** | Free tier | [console.groq.com/keys](https://console.groq.com/keys) | Very fast open models (Llama, Qwen, etc.). Rate-limited per minute/day. |
| **OpenRouter** | Free models | [openrouter.ai/keys](https://openrouter.ai/keys) | One key for many providers. Overlay lists only the models ending in `:free`. Daily request cap on free models. |
| **Claude** | Paid | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Pay-as-you-go credits, no free tier. Best answer quality. Uses `claude-opus-5-5` by default (Sonnet 5.5 and Haiku 5.5 selectable). |
| **Speechmatics** (transcription) | Free monthly hours | [portal.speechmatics.com](https://portal.speechmatics.com/) | Cloud transcription, more accurate than whisper `base.en` in noisy rooms. |

Free tiers and limits change often; check each provider's page for the current numbers.

To use one: open **Settings** (⌘⇧,) → pick the provider → paste the key → **save** → choose a model.
Keys are stored encrypted on your Mac only.

---

## Keyboard shortcuts

These work from any app while Overlay is running.

| Keys | Action |
|---|---|
| **⌘↵** | Answer the latest question |
| **⌘⌥↵** | Add a screenshot of the current screen to the next question |
| **⌘⇧Space** | Type a question (Enter sends, Esc closes) |
| **⌘⇧P** | Hidden from screen share on/off |
| **⌘⇧H** | Hide / show the panel |
| **⌘⇧,** | Settings |
| **⌘⇧ ← ↑ → ↓** | Move the panel |
| **⌃⌘← / ⌃⌘→** | Previous / next answer |
| **⌃⌘N** | New session (clears transcript and answers, starts a new saved file) |

Note: ⌘↵ is taken globally while Overlay runs, so apps that use ⌘↵ (some chat apps, LeetCode's submit)
won't receive it.

---

## Settings

Open with **⌘⇧,**, the **settings** button, or the ◐ menu.

- **AI model**: Ollama (answer model + screenshot model), free cloud API (service, key, model) or Claude (model, key).
- **Answer style**: General, Coding or Behavioral.
- **Listening**: Local whisper, Speechmatics, or Off.
- **About you**: resume and job description used as context.
- **Window**: hidden from capture, menu bar icon, opacity.

Settings live in `~/Library/Application Support/Overlay/settings.json`; keys in `keys.bin` next to it
(encrypted).

---

## How the invisibility works

macOS lets an app mark a window so the window server leaves it out of every capture:
`NSWindow.sharingType = .none`. Electron exposes this as `win.setContentProtection(true)`.
ScreenCaptureKit, `screencapture`, ⌘⇧3/4/5, and every app that shares or records the screen through them
see whatever is *behind* the window. You still see it on your display.

The rest of the stealth comes from window settings: a non-activating `panel` window, screen-saver window
level, visible on all desktops and over full-screen apps, hidden from Mission Control, no Dock icon, and
click-through except over controls.

**It does not hide from:** a camera pointed at you or your screen, software that lists running apps,
remote-desktop tools that read the display hardware directly, or the macOS microphone and screen-recording
indicators in the menu bar. The ◐ menu bar icon is visible in screen shares; turn it off in Settings if
that matters.

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Privacy: where your data goes

| Setup | What leaves your Mac |
|---|---|
| Ollama + local whisper | **Nothing.** Audio, transcript, screenshots and answers stay on your Mac. |
| Free cloud API or Claude | The recent transcript (last 40 lines), your resume/job description and any screenshot you add go to that provider for each answer. |
| Speechmatics | Live audio from your mic and system audio is streamed to Speechmatics while listening. |

Sessions are saved locally in `~/Documents/Overlay Sessions/`. Delete that folder to remove them.
Overlay has no analytics and no server.

---

## Build the Mac app

```bash
npm run app     # → release/mac-arm64/Overlay.app
cp -R release/mac-arm64/Overlay.app /Applications/
```

Or `npm run dmg` for a disk image. The build is not signed with a Developer ID, so on another Mac the
first launch needs right-click → **Open**. On your own Mac it opens normally.

After installing, grant Microphone and Screen Recording to **Overlay** (not Electron) in System Settings.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Ollama isn't running" | Open the Ollama app, or run `ollama serve`. |
| "No Ollama models installed" | `ollama pull qwen2.5-coder:7b` |
| Screenshot ignored with Ollama | The answer model can't read images and no vision model is installed: `ollama pull gemma3:4b`. |
| "whisper-cpp not installed" | `brew install whisper-cpp` |
| "Speech model missing" | Download `ggml-base.en.bin` as in Quick start. |
| "audio error" / no "Them" lines | Allow **Screen Recording** (system audio comes through it) and **Microphone**, then quit and restart Overlay. |
| Your own words show up as "Them" | Your speakers are feeding the mic. Wear headphones. |
| A hotkey does nothing | Another app owns it. Run `npm start` from Terminal and look for `hotkey taken by another app`. |
| The panel shows in my screen share | The pill says **VISIBLE**: press ⌘⇧P. If it still shows, your sharing tool captures the display hardware directly; nothing an app can do. |
| Can't find the panel | ⌘⇧H, or ◐ → Show / Hide. |
| "Overlay is damaged" or permissions keep resetting after a rebuild | Re-sign it: `xattr -cr /Applications/Overlay.app && codesign --force --deep --sign - /Applications/Overlay.app` |
| Permission prompt names "Terminal" or another app | You started Overlay from that app with `npm start`. Use the installed Overlay.app for real use so permissions belong to Overlay. |

---

## Project layout

```
electron/
  main.ts       window + invisibility, hotkeys, menu bar icon, system-audio loopback, screenshots, IPC
  preload.ts    the small, safe API the page is allowed to call
  ai.ts         answer providers: Ollama, OpenAI-compatible free clouds, Claude; prompts per answer style
  stt.ts        local whisper-server process + per-speaker phrase queue; Speechmatics token
  chunker.ts    splits 16 kHz audio into phrases at pauses; WAV encoding; whisper output cleanup
  settings.ts   settings.json + Keychain-encrypted API keys
renderer/
  index.html    main view + settings view
  app.js        audio capture, transcription, answers, history, sessions, settings UI
  markdown.js   tiny safe Markdown renderer (escapes first)
  pcm-worklet.js  audio → 16 kHz 16-bit PCM frames
  style.css
test/
  chunker.test.ts
docs/
  ARCHITECTURE.md
```

---

## Development

```bash
npm start         # build TypeScript and run
npm test          # unit tests (phrase chunker, WAV header, transcript cleanup)
npm run typecheck
```

Main-process logs and page console messages print in the terminal you ran `npm start` from.

---

## Limitations

- macOS only. The Electron code mostly works on Windows (content protection maps to
  `WDA_EXCLUDEFROMCAPTURE`), but local transcription paths, loopback audio and the build config are Mac-only.
- Local whisper uses a simple loudness threshold to find phrases; very noisy rooms can split or merge sentences.
- Speaker labels come from the audio source (mic vs system audio), not voice recognition.
- Local model speed depends on your Mac. A 7B model on 16 GB of RAM usually starts answering within a few seconds.

## License

[MIT](LICENSE)
