<p align="center">
  <img src="assets/icon.png" width="128" alt="Overlay icon">
</p>

<h1 align="center">Overlay</h1>

<p align="center"><b>A floating AI helper for calls, meetings and interviews that you can see and screen share can't.</b></p>

<p align="center">
  <a href="https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg"><b>⬇ Download for Mac (Apple Silicon)</b></a>
  &nbsp;·&nbsp; free &amp; open source &nbsp;·&nbsp; runs offline with Ollama
</p>

---

Overlay listens to both sides of a call, writes a live transcript, and answers the latest question in a
small always-on-top panel with one shortcut. It can also read your screen (code, a question, a slide) and
solve what's on it. The panel is excluded from screen sharing, screen recording and screenshots, so Zoom,
Google Meet, Teams, Discord, OBS and QuickTime don't show it.

It runs **fully free and offline**: answers from [Ollama](https://ollama.com) and transcription from
[whisper.cpp](https://github.com/ggml-org/whisper.cpp), both on your Mac. Free cloud APIs (Gemini, Groq,
OpenRouter) and Claude are optional.

> **Use it honestly.** Hiding a window from capture is a standard macOS feature (password managers,
> presenter notes and teleprompters use it). Using hidden AI help in a live interview or exam usually breaks
> its rules and can get an offer withdrawn. You are responsible for how you use this.

- **macOS 13+, Apple Silicon** (M1 or newer). Intel Macs: build from source.
- Electron 45 + TypeScript. No account, no telemetry, no server of ours.

---

## Contents

- [Install](#install)
- [First-run setup](#first-run-setup)
- [Features](#features)
- [Free AI options and where to get keys](#free-ai-options-and-where-to-get-keys)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Speed](#speed)
- [How the invisibility works](#how-the-invisibility-works)
- [Privacy: where your data goes](#privacy-where-your-data-goes)
- [Troubleshooting](#troubleshooting)
- [Build from source](#build-from-source)
- [Tests](#tests)
- [Project layout](#project-layout)
- [Limitations](#limitations)

---

## Install

**One command** (downloads the latest release into `/Applications` and opens it):

```bash
curl -fsSL https://raw.githubusercontent.com/Gaurav06120714/overlay-ai/main/install.sh | bash
```

**Or download the app:** [Overlay.dmg](https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg),
open it, drag **Overlay** onto **Applications**.

Overlay isn't notarized by Apple (that needs a paid developer account), so the first time you open a
downloaded copy macOS says it *can't verify* the app. To allow it: **System Settings → Privacy & Security**,
scroll down, click **Open Anyway** next to Overlay, then confirm. You only do this once. The one-command
install above skips this step.

---

## First-run setup

The first time Overlay opens, a setup panel walks you through everything:

1. **Your shortcut to show / hide Overlay**: **⌥ Space** (Option + Space), **⌃ Space** (Control + Space),
   or record your own. It tells you right away if another app already uses it
   (the ChatGPT app also uses ⌥ Space; ⌃ Space switches keyboard languages if you have several).
2. **Permissions**: Microphone (one click) and Screen Recording (opens System Settings; Overlay needs a
   restart after you turn it on, and the panel has a restart link).
3. **AI**: checks Ollama. If it isn't installed there's a link; if it has no models, one click downloads
   `qwen2.5-coder:7b` (16 GB Macs) or `qwen2.5:3b` (8 GB Macs), plus `gemma3:4b` for reading screenshots.
4. **Listening**: one click installs whisper.cpp (via Homebrew) and downloads the 148 MB speech model.

Open it again any time from the ◐ menu bar icon → **Setup…** or the **setup…** button in Settings.

---

## Features

| | |
|---|---|
| **Hidden from screen share** | One toggle (on by default) removes the panel from every screen capture. A pill shows the current state. |
| **Your own shortcuts** | Every shortcut can be re-recorded in Settings; conflicts with other apps are flagged. |
| **Three kinds of AI** | Ollama (free, local), free cloud APIs (Gemini, Groq, OpenRouter) or Claude. Switch any time. |
| **Fast local answers** | The Ollama model is loaded in the background when Overlay starts, so answers begin in about 0.15 s. |
| **Free local transcription** | whisper.cpp on your Mac. Your mic is "You", system audio is "Them". Pressing answer transcribes the sentence still being spoken first, so the question isn't missed. |
| **Screenshot answers** | Grab the screen under your cursor and send it with the next question. With Ollama a vision model is used automatically for screenshots. |
| **Answer styles** | General (short points to say out loud), Coding (approach, code, complexity) or Behavioral (STAR stories from your resume). |
| **Your context** | Paste your resume and the job description once; every answer uses them. |
| **Answer history** | Flip through earlier answers, copy any of them. Each shows which model answered and how fast. |
| **Saved sessions** | Transcript and answers saved as Markdown in `~/Documents/Overlay Sessions/` after every answer. |
| **Typed questions** | A text box when you can't or don't want to speak. |
| **Stays out of the way** | No Dock icon, floats above full-screen apps, follows you across desktops, clicks pass through it except on its buttons, doesn't steal focus from the meeting app. |
| **Menu bar icon** | ◐ for Show/Hide, hidden mode, Settings, Setup, saved sessions and Quit (can be turned off). |
| **Keys kept safe** | API keys are encrypted with your macOS Keychain and never reach the page. |

---

## Free AI options and where to get keys

| Option | Cost | Key | Notes |
|---|---|---|---|
| **Ollama** (local) | Free | None | Runs on your Mac, works offline, nothing leaves your machine. Install from [ollama.com](https://ollama.com/download). |
| **Google Gemini** | Free tier | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | Sign in with Google, *Create API key*. Generous free limits, reads screenshots. On the free tier Google may use prompts to improve its products. |
| **Groq** | Free tier | [console.groq.com/keys](https://console.groq.com/keys) | Very fast open models (Llama, Qwen…). Rate-limited per minute/day. |
| **OpenRouter** | Free models | [openrouter.ai/keys](https://openrouter.ai/keys) | One key for many providers. Overlay lists only the models ending in `:free`. |
| **Claude** | Paid | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Pay-as-you-go, no free tier. Best answer quality. `claude-opus-5-5` by default; Sonnet 5.5 and Haiku 5.5 selectable. |
| **Speechmatics** (transcription) | Free monthly hours | [portal.speechmatics.com](https://portal.speechmatics.com/) | Cloud transcription, better than whisper `base.en` in noisy rooms. |

Free tiers change often; check each provider's page for current limits. To use one: **Settings** → pick the
provider → paste the key → **save** → choose a model.

**Which Ollama model?** 16 GB of RAM: `qwen2.5-coder:7b` (great at coding questions), `llama3.1:8b` or
`qwen2.5:7b` (general). 8 GB: `qwen2.5:3b`, `gemma3:4b`. For screenshots: `gemma3:4b`.

---

## Keyboard shortcuts

Defaults below. **Every one can be changed** in Settings → Shortcuts (click it, press the new keys; Esc
cancels, Backspace turns it off).

| Default | Action |
|---|---|
| **⌥ Space** (chosen in setup) | Show / hide Overlay |
| **⌘ ↵** | Answer the latest question |
| **⌥⌘ ↵** | Add a screenshot to the next question |
| **⇧⌘ Space** | Type a question |
| **⇧⌘ P** | Hidden from screen share on / off |
| **⇧⌘ ,** | Settings |
| **⌃⌘ ← / →** | Previous / next answer |
| **⌃⌘ N** | New session |
| **⇧⌘ arrows** | Move the panel (fixed) |

Shortcuts are global: while Overlay runs, other apps don't receive them (e.g. ⌘↵ in a chat app). Change
any that get in your way.

---

## Speed

Measured on an M2 Pro (16 GB) with `qwen2.5-coder:7b` and whisper `base.en` by the test suite:

| | |
|---|---|
| First word of an answer, model warmed (normal case) | **~0.15 s** |
| Short answer, start to finish | ~0.7–2 s |
| First word when the model has to load from disk | 4–15 s (only after switching models) |
| Transcribing a spoken sentence (warm) | ~0.1 s |

What makes it fast: the model is loaded in the background at startup with the exact options used for
answers (a different context size makes Ollama reload it); only the last 24 transcript lines are sent;
answers stream word by word; screenshots are scaled to 1600 px; whisper is warmed up on start and phrases
end after 0.5 s of silence; a new question cancels the one still streaming.

---

## How the invisibility works

macOS lets an app mark a window so the window server leaves it out of every capture:
`NSWindow.sharingType = .none`. Electron exposes this as `win.setContentProtection(true)`.
ScreenCaptureKit, `screencapture`, ⌘⇧3/4/5 and every app that shares or records the screen through them see
whatever is *behind* the window. You still see it on your display.

The rest is window settings: a non-activating panel, screen-saver window level, visible on all desktops and
over full-screen apps, hidden from Mission Control, no Dock icon, and click-through except over controls.

**It does not hide from:** a camera pointed at you or your screen, software that lists running apps,
remote-desktop tools that read the display hardware directly, or the macOS microphone and screen-recording
indicators. The ◐ menu bar icon is visible in screen shares; turn it off in Settings if that matters.

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Privacy: where your data goes

| Setup | What leaves your Mac |
|---|---|
| Ollama + local whisper | **Nothing.** Audio, transcript, screenshots and answers stay on your Mac. |
| Free cloud API or Claude | The recent transcript (last 24 lines), your resume/job description and any screenshot you add go to that provider for each answer. |
| Speechmatics | Live audio from your mic and system audio is streamed to Speechmatics while listening. |

Sessions are saved in `~/Documents/Overlay Sessions/`; delete that folder to remove them. Settings live in
`~/Library/Application Support/Overlay/` (`keys.bin` there is Keychain-encrypted). No analytics, no server.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "macOS can't verify Overlay" | System Settings → Privacy & Security → **Open Anyway**. Or install with the one-line command. |
| A shortcut does nothing | Settings → Shortcuts shows "taken by another app" next to it. Record a different one. |
| "Ollama isn't running" | Open the Ollama app (or `ollama serve`). |
| Screenshot ignored with Ollama | No vision model: Setup → download `gemma3:4b`, or `ollama pull gemma3:4b`. |
| "not listening" / no "Them" lines | Allow **Screen Recording** (system audio comes through it) and **Microphone**, then restart Overlay. |
| Your own words show up as "Them" | Your speakers are feeding the mic. Wear headphones. |
| The panel shows in a screen share | The pill says **VISIBLE**: press your hidden-mode shortcut (⇧⌘P). If it still shows, the sharing tool reads the display hardware directly. |
| Can't find the panel | Your show/hide shortcut, or ◐ → Show / Hide. |
| Permission prompt names "Terminal" or another app | You started Overlay from that app with `npm start`. Use the installed Overlay.app so permissions belong to Overlay. |

---

## Build from source

Needs Node.js 20+.

```bash
git clone https://github.com/Gaurav06120714/overlay-ai.git
cd overlay-ai
npm install
npm start          # run from source
npm run dmg        # → release/Overlay.dmg and release/Overlay.app (ad-hoc signed)
```

`scripts/build-mac.sh` packages with electron-builder, ad-hoc signs the app (electron-builder's own ad-hoc
signing fails on recent macOS), and wraps it in a drag-to-Applications DMG with `hdiutil`.

---

## Tests

```bash
npm test
```

| Test file | Checks |
|---|---|
| `chunker.test.ts` | Phrases are cut at pauses, short blips and silence are ignored, long speech is split, WAV header, whisper's `[BLANK_AUDIO]` tags removed |
| `shortcuts.test.ts` | Recorded keys become correct accelerators (⌥Space, ⌃Space, Option-letters, arrows, punctuation); bare keys refused; labels in Apple's ⌃⌥⇧⌘ order |
| `markdown.test.ts` | Model output can't inject HTML; code blocks, lists, bold, headings render |
| `ai.test.ts` | Prompt contains style/resume/job; only 24 lines sent; clear errors without keys; **live:** real Ollama answer, warm start faster than cold and under 3 s, screenshot routed to a vision model or explained |
| `stt.test.ts` | **live:** spoken audio (macOS `say`) transcribed and labelled by speaker; pressing answer mid-sentence still includes the last words |

Live tests skip themselves when Ollama or whisper.cpp isn't installed.

---

## Project layout

```
electron/
  main.ts       window + invisibility, shortcuts, menu bar icon, permissions, system audio, screenshots, IPC
  preload.ts    the small API the page is allowed to call
  ai.ts         providers (Ollama, Gemini/Groq/OpenRouter, Claude), prompts, model warm-up and download
  stt.ts        whisper-server process, per-speaker phrase queues, retry, speech-model download, Homebrew install
  chunker.ts    splits 16 kHz audio into phrases at pauses; WAV encoding; transcript cleanup
  settings.ts   settings.json, default shortcuts, Keychain-encrypted API keys
renderer/
  index.html    main, setup and settings views
  app.js        audio capture, transcription, answers, history, sessions, settings
  setup.js      first-run setup and the shortcut recorder
  shortcuts.js  key press → accelerator, accelerator → ⌘⇧ label
  markdown.js   safe Markdown renderer
  pcm-worklet.js  audio → 16 kHz 16-bit PCM frames
assets/         app icon (icns/png) and menu bar template icon
scripts/build-mac.sh   build, sign, DMG
install.sh      one-line installer
test/           unit + live tests
docs/ARCHITECTURE.md
```

---

## Limitations

- macOS on Apple Silicon only for the download. The code mostly works on Windows (content protection maps to
  `WDA_EXCLUDEFROMCAPTURE`), but transcription, loopback audio and the build are Mac-only.
- Not notarized by Apple, so the first launch of a downloaded copy needs **Open Anyway**.
- Local whisper finds phrases with a loudness threshold; very noisy rooms can split or merge sentences.
- Speaker labels come from the audio source (mic vs system audio), not voice recognition.

## License

[MIT](LICENSE)
