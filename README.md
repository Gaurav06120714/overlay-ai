<p align="center">
  <img src="assets/icon.png" width="128" alt="Overlay icon">
</p>

<h1 align="center">Overlay</h1>

<p align="center"><b>Prepare in a normal Mac app. During the call, a small popup that you can see and screen share can't.</b></p>

<p align="center">
  <a href="https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay.dmg"><b>⬇ Download for Mac (Apple Silicon)</b></a>
  &nbsp;·&nbsp; free to use &nbsp;·&nbsp; runs offline with Ollama
  <br><a href="https://overlayai.dev">overlayai.dev</a>
</p>

---

Overlay is an AI helper for interviews, meetings and calls:

1. **Get ready in the main window**: your name, the role, the company, your resume (drop a PDF or Word file),
   the job description, which AI to use. **Predict your likely questions** with talking points from your
   resume, then **practice** them in a mock interview: the AI asks out loud, you answer out loud, it scores you.
2. **Press Start interview**: the main window goes away and a small popup appears. It listens to both sides
   of the call, writes a live transcript, and **answers as soon as the interviewer asks a question** (or when
   you press **⌃↵**). It can also read your screen (a coding problem, a slide) and solve it, rewrite any answer
   shorter, simpler or with an example, and follow interviews in Hindi, Telugu, Tamil and other languages.
3. **Press ✕ to end**: the popup closes, the microphone turns off, and the main window comes back with the
   saved session and an **AI recap** of how it went.

Both windows are excluded from screen sharing and recording, so Zoom, Google Meet, Teams, Discord, OBS and
QuickTime don't show them. It runs **fully free and offline** with [Ollama](https://ollama.com) and
[whisper.cpp](https://github.com/ggml-org/whisper.cpp); free cloud APIs (Gemini, Groq, OpenRouter), ChatGPT (OpenAI API) and Claude
are optional.

> **Use it honestly.** Hiding a window from capture is a standard macOS feature (password managers,
> presenter notes and teleprompters use it). Using hidden AI help in a live interview or exam usually breaks
> its rules and can get an offer withdrawn. You are responsible for how you use this.

| Main window | Interview popup |
|---|---|
| ![Main window](docs/screenshots/1-main-window.png) | ![Interview popup](docs/screenshots/3-interview-popup.png) |
| ![AI models](docs/screenshots/2-models.png) | ![Session with AI recap](docs/screenshots/5-session-recap.png) |

- **macOS 13+, Apple Silicon** (M1 or newer). Intel Macs: build from source.
- Electron 45 + TypeScript. No account needed, no telemetry.

---

## Contents

- [Install](#install)
- [Using it](#using-it)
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
downloaded copy macOS says it *can't verify* the app. Allow it once: **System Settings → Privacy &
Security**, scroll down, **Open Anyway**. The one-command install skips this.

---

## Using it

### 1. Get ready (main window)

- **Interview**: your name, the role, the company, the interview type (General / Coding / Behavioral),
  your resume and the job description. Drop a **PDF, Word (.docx/.doc), RTF, ODT, HTML or text** file onto
  the resume box (or *Choose file…*); the text is read on your Mac and you can edit it. **Predict my
  questions** writes the 10 questions you're most likely to get, each with talking points from your resume.
  The **Ready?** list shows what works and links to fix anything missing.
- **Practice**: a mock interview. The AI interviewer asks your likely questions first, then its own (read out
  loud by a macOS voice). Answer by typing or with **🎙 answer out loud**, then **Get feedback** for a score
  out of 10, what worked, what to improve and a stronger answer. Each run is saved to Sessions with your
  average score.
- **AI models**: pick Ollama, a free cloud API or Claude.
  - **Ollama manager**: install Ollama with one click (Homebrew), start it, see installed models with their
    size, choose which answers and which reads screenshots, delete models to free disk, and download
    recommended ones. Downloads that don't fit on your disk are greyed out.
- **Listening**: local whisper (one-click install + 148 MB speech model), Speechmatics, or off;
  Microphone and Screen Recording permissions.
- **Shortcuts**: the show/hide key and every interview shortcut, with clash warnings.
- **Sessions**: every past interview and practice run, with **AI recap** and **export PDF** buttons.
- **General**: hidden from screen share, menu bar icon, popup opacity.

The main window opens your microphone **only** while 🎙 is red on the Practice page; it turns off when you
press it again, change page or hide the window. Closing the window keeps Overlay in the menu bar (◐); click
the Dock icon or press your show/hide shortcut to bring it back.

### 2. During the interview (popup)

Press **Start interview**. The popup shows a timer, hidden/visible state, the model and listening status:

| Control | Does |
|---|---|
| **auto** | Auto-answer (green = on): answers by itself about a second after they finish a question. Small talk ("Okay, let me share my screen") is ignored, and a question spread over two sentences gets one answer |
| **answer** / ⌃↵ | Answer the latest question now (transcribes your last words first) |
| **Rewrite: shorter · more detail · simpler · add example** | Redo the answer on screen in that style; the new version is added to the answer history |
| **screenshot** / ⌥⌘↵ | Attach the screen to the next question |
| **mic on / off** / ⌃⌘M | Turn your microphone completely off (macOS mic indicator goes off) and back on; you still hear the other side |
| **–** | Minimize to a thin bar; **+** expands it again |
| **✕** | End the interview (click twice: the first click asks *end?*) |
| ‹ › / ⌃⌘← ⌃⌘→ | Earlier / later answers |
| ⇧⌘Space | Jump to the ask bar (or just click it) to type a question |

The popup floats above everything (including full-screen Zoom), clicks pass through it except on its
buttons, and it doesn't steal focus from the meeting app.

### 3. After the interview

The popup and the microphone turn off, and the main window opens **Sessions** with the transcript and every
answer. Click **AI recap** for: the questions you were asked, stronger answers for each, and three things to
work on. It's saved into the same file in `~/Documents/Overlay Sessions/`. **Export PDF** saves a printable
copy next to it.

---

## Features

| | |
|---|---|
| **Auto-answer** | The popup answers as soon as the interviewer finishes a question: no key to press. Skips small talk; waits for multi-sentence questions. One click (or the Interview page) turns it off. |
| **Likely questions** | Predicts the 10 questions you're most likely to get from your resume and the job description, each with talking points from your resume. |
| **Practice mode** | A mock interview with an AI interviewer that speaks its questions; answer out loud or by typing; get a score out of 10, what worked, what to improve and a stronger answer. Runs are saved with your average score. |
| **PDF export** | Any session or practice run as a clean PDF, saved next to it. |
| **Rewrite any answer** | Buttons under each answer: shorter, more detail, simpler words, or add an example. Uses the same prompt as live answers, so it's fast with Ollama. |
| **Other languages** | Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali and more, or "detect automatically", with the multilingual speech model. Answers stay in English unless you choose the interviewer's language. |
| **Practice progress** | A chart of your practice scores over time, your average answer time, scores by interview type, your three lowest-scoring questions and a button to practise them again. A timer shows how long you take on each answer. |
| **Updates** | Overlay checks for a new version, sends one macOS notification for it (held until an interview ends) and installs it with **Update and restart**. *What's new* opens [overlayai.dev/whats-new.html](https://overlayai.dev/whats-new.html) at that version. It can be turned off in General. |
| **Browser extension** | For Chrome, Brave and Edge ([download](https://github.com/Gaurav06120714/overlay-ai/releases/latest/download/Overlay-Extension.zip)). Sends the coding problem you have open on LeetCode, HackerRank, CoderPad, Codeforces or CodeChef (title, statement and the code in the editor) to Overlay, so answers come from the exact question with no screenshot. Anywhere else: select text, right-click, **Send to Overlay**. It talks only to the app on your Mac, with a pairing key from General. A pill in the popup shows the question in use; click it to stop using it. |
| **Your solved problems** | Optional: connect your coding-practice account (server address + token in General). When the interviewer asks a problem you've solved before, the answer follows your own solution and language. Your practice record (problems solved, strongest and least practised topics) shapes answers, and practice asks more about your weakest topics. Loaded once at interview start; if the server is down, Overlay just answers normally. |
| **Two windows** | A normal app to prepare and review; a tiny popup only while an interview runs. |
| **Mic only during interviews** | Listening starts with *Start interview* and stops at ✕; the mic button switches the mic itself off mid-call. |
| **Hidden from screen share** | Both windows are excluded from capture (on by default, one switch to turn off). |
| **Resume upload** | PDF, Word, RTF, ODT, HTML, text: read locally, editable. |
| **Knows who you are** | Name, role, company, resume and job description go into every answer. |
| **Your choice of AI** | Ollama (free, local), Gemini / Groq / OpenRouter free tiers, ChatGPT (OpenAI API) or Claude. |
| **Ollama manager** | Install, start, download, choose and delete models from the app, with disk-space checks. |
| **Fast** | The model is loaded in the background; answers begin in about 0.15 s. |
| **Free local transcription** | whisper.cpp; your mic is "You", system audio is "Them". |
| **Screenshot answers** | With Ollama, screenshots automatically go to a vision model. |
| **Answer styles** | General, Coding (approach, code, complexity) or Behavioral (STAR stories from your resume). |
| **Sessions + AI recap** | Every interview saved as Markdown; one click for a coaching recap. |
| **Separate from ChatGPT** | Defaults to **⌃Space**, and warns when a key is already used by the ChatGPT app's quick bar (⌥Space), Spotlight or keyboard-language switching. |
| **Shortcuts that stay out of the way** | Only show/hide is global; interview shortcuts switch on only while the popup is open. All re-recordable. |
| **Keys kept safe** | API keys are encrypted with your macOS Keychain and never reach the pages. |
| **Word-perfect local transcripts** | Audio is captured at 16 kHz with proper resampling; whisper gets clean speech. |
| **Answers the right question** | The latest question is named explicitly, so even small local models don't drift back to an earlier one. |
| **Never loses a session** | Every interview gets its own file, even two in the same minute; saved after every line and answer. |
| **Works with one side missing** | Without Screen Recording you still get your own transcript, and the popup says exactly what to allow. |
| **Safe with multiple monitors** | If the screen the popup was on is unplugged, it opens on the main screen instead of off-screen. |
| **Can't get stuck** | Pressing answer waits at most 6 s for the last sentence; transcriptions time out; one copy of the app at a time. |
| **Clean screenshots** | With hiding off, the popup fades out while the screenshot is taken so it isn't in the picture. |
| **Shortcut safety** | Clashes with ChatGPT / macOS, and the same keys on two Overlay actions, are flagged; clicking away cancels recording. |

---

## Free AI options and where to get keys

| Option | Cost | Key | Notes |
|---|---|---|---|
| **Ollama** (local) | Free | None | Runs on your Mac, offline, nothing leaves your machine. Install from the AI models page or [ollama.com](https://ollama.com/download). |
| **Google Gemini** | Free tier | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | *Create API key*. Generous free limits, reads screenshots. On the free tier Google may use prompts to improve its products. |
| **Groq** | Free tier | [console.groq.com/keys](https://console.groq.com/keys) | Very fast open models (Llama, Qwen…). Rate-limited. |
| **OpenRouter** | Free models | [openrouter.ai/keys](https://openrouter.ai/keys) | One key for many providers; Overlay lists only `:free` models. |
| **ChatGPT (OpenAI API)** | Paid | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | *Create new secret key*, add billing. Pay as you go; a ChatGPT Plus subscription doesn't include API use. Only chat models are listed. |
| **Claude** | Paid | [console.anthropic.com](https://console.anthropic.com/settings/keys) | Pay-as-you-go. `claude-opus-5-5` by default; Sonnet 5.5 / Haiku 5.5 selectable. |
| **Speechmatics** (transcription) | Free monthly hours | [portal.speechmatics.com](https://portal.speechmatics.com/) | Cloud transcription, better than whisper `base.en` in noisy rooms. |

Free tiers change often; check each provider's page for current limits.

**Which Ollama model?** 16 GB RAM: `qwen2.5-coder:7b` (coding) or `llama3.1:8b` (general). 8 GB: `qwen2.5:3b`.
Screenshots: `gemma3:4b`.

---

## Keyboard shortcuts

**Always on** (change it in Shortcuts):

| Default | Action |
|---|---|
| **⌃ Space** | Open the main window, or show / hide the popup during an interview |

Presets: ⌃Space, ⌥Space, ⌃⌥Space, or record your own. ⌥Space is the **ChatGPT app's** quick-bar key; if you
pick it, both apps open, so Overlay labels it *used by ChatGPT quick bar*. Overlay reads ChatGPT's and macOS's
shortcut settings to spot these clashes, because macOS lets two apps register the same key.

**Only while an interview runs:**

| Default | Action |
|---|---|
| **⌃ ↵** | Answer now (not ⌘↵, which coding sites use to run code) |
| **⌥⌘ ↵** | Add a screenshot |
| **⇧⌘ Space** | Type a question |
| **⌃⌘ M** | Microphone on / off |
| **⌃⌘ H** | Hidden from screen share on / off (not ⇧⌘P, which is VS Code's command palette) |
| **⌃⌘ ← / →** | Previous / next answer |
| **⇧⌘ arrows** | Move the popup |

---

## Speed

Measured on an M2 Pro (16 GB) with `qwen2.5-coder:7b` and whisper `base.en` by the test suite:

| | |
|---|---|
| First word of an answer, model warmed (normal case) | **~0.15 s** |
| First answer of an interview with a 650-word resume loaded | **~0.4 s** (the resume is pre-read when you press Start) |
| Short answer, start to finish | ~0.5–2 s |
| First word when the model has to load from disk | 4–15 s (only after switching models) |
| Transcribing a spoken sentence (warm) | ~0.1 s |
| Screenshot answer (`gemma3:4b`), asked ~10 s after the screenshot | first word ~0.4 s (6–10 s if asked right away, while it loads) |

The model is warmed at launch and when you start an interview, with the same options as answers; only the
last 24 transcript lines are sent; answers stream; screenshots are scaled to 1600 px; whisper is warmed up
and phrases end after 0.5 s of silence; a new question cancels the previous one. Taking a screenshot starts
loading the vision model right away, and the text model is loaded back after the screenshot answer (on most
Macs Ollama keeps only one of them in memory).

---

## How the invisibility works

macOS lets an app mark a window so the window server leaves it out of every capture:
`NSWindow.sharingType = .none`. Electron exposes this as `win.setContentProtection(true)`.
ScreenCaptureKit, `screencapture`, ⌘⇧3/4/5 and every app that shares or records the screen through them see
whatever is *behind* the window. You still see it on your display.

The popup is also a non-activating panel at screen-saver level, on all desktops and over full-screen apps,
hidden from Mission Control, with no Dock icon while an interview runs, and click-through except over its
buttons.

**It does not hide from:** a camera pointed at you or your screen, software that lists running apps,
remote-desktop tools that read the display hardware directly, or the macOS microphone and screen-recording
indicators. The ◐ menu bar icon is visible in screen shares; turn it off in General if that matters.

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Privacy: where your data goes

| Setup | What leaves your Mac |
|---|---|
| Ollama + local whisper | **Nothing.** Audio, transcript, screenshots, resume and answers stay on your Mac. The only request Overlay makes is the update check: it asks GitHub for the latest version number (turn it off in General). |
| Cloud API (Gemini, Groq, OpenRouter, ChatGPT) or Claude | For each answer: the recent transcript (24 lines), your name/role/company, resume, job description and any screenshot you add. For a recap: that session's text. For likely questions and practice: your profile, resume, job description, the question and your answer. |
| Speechmatics | Live audio from your mic and system audio while an interview runs. |
| Browser extension | Nothing leaves your Mac: it sends the problem to the Overlay app over `127.0.0.1:17321` only, with the pairing key. Web pages can't use that port (Overlay refuses any web-page origin, unknown hosts and wrong keys). |
| Your solved problems | Overlay *downloads* your solutions and practice record from the server you entered, with your token. |
| Signed in to overlayai.dev | Practice results (question, score, time) and, per interview, its date, company, number of questions and AI recap, shown at overlayai.dev/interviews. Never the transcript, answers or audio. Off switch in General. |

The microphone and system audio are only captured while an interview runs, and the microphone (not system
audio) while you answer out loud on the Practice page. Practice voice answers always use local whisper.
Questions are read out loud by the macOS voice on your Mac. Sessions are in
`~/Documents/Overlay Sessions/` (*move to Trash* in the app sends them to the Trash, so they can be restored).
Settings are in `~/Library/Application Support/Overlay/`; `keys.bin` there is Keychain-encrypted.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "macOS can't verify Overlay" | System Settings → Privacy & Security → **Open Anyway**, or install with the one-line command. |
| ⌥Space opens ChatGPT too | That's ChatGPT's key. Shortcuts → pick **⌃ Space** (the default) or record another. |
| A shortcut does nothing | Shortcuts shows *taken by another app* or *also used by …*. Record a different one. |
| Main window doesn't appear | Press your show/hide shortcut or click Overlay in the Dock; it switches you to the window even from a full-screen app. |
| "Ollama isn't running" | AI models → **Start Ollama** (or open the Ollama app). |
| Screenshot ignored with Ollama | No vision model: AI models → download `gemma3:4b`. |
| Answers start before they finish asking | Turn off **auto** in the popup (or on the Interview page) and press ⌃↵ yourself. |
| ⌘↵ doesn't run my code on CoderPad / LeetCode | It does now: since 1.4 Overlay uses ⌃↵, so ⌘↵ stays with the coding site. |
| Hindi / Telugu lines don't show | Listening → Language → pick the language and download the multilingual model. |
| No 🎙 on the Practice page | Voice answers use local whisper: Listening → **Local whisper**. You can always type. |
| "not listening" / no "Them" lines | Listening → allow **Screen Recording** (system audio comes through it) and **Microphone**, then restart Overlay. |
| Your own words show up as "Them" | Your speakers feed the mic. Wear headphones. |
| Resume shows "No text found" | It's a scanned image PDF. Paste the text into the box instead. |
| The popup shows in a screen share | The pill says **VISIBLE**: press ⌃⌘H, or turn hiding on in General. |

---

## Build from source

For your own personal use only (see [License](#license)). Needs Node.js 20+.

```bash
git clone https://github.com/Gaurav06120714/overlay-ai.git
cd overlay-ai
npm install
npm start          # run from source
npm run dmg        # → release/Overlay.dmg and release/Overlay.app (ad-hoc signed)
```

`scripts/build-mac.sh` packages with electron-builder, copies the app to a temp folder without extended
attributes (iCloud-synced folders like Desktop add metadata that `codesign` rejects), ad-hoc signs it, and
wraps it in a drag-to-Applications DMG with `hdiutil`.

---

## Tests

```bash
npm test               # 57 unit + live tests
npm run e2e            # 18 end-to-end checks on the real app (needs Ollama running)
RESUME=~/resume.pdf npm run test:features   # 67 checks of every feature with your resume and real speech
```

`test:features` uses a throwaway profile, uploads your resume, feeds spoken sentences through the app's real
recording pipeline (mic → "You", call audio → "Them"), checks answers use the resume, coding answers have code,
typed questions, history, copy (your clipboard is restored), screenshots (a known coding question is put on
screen and the vision model must solve it), mic mute, minimize, two-click end,
the saved session and the AI recap, shortcut clashes and hidden-from-capture, auto-answer (answers a spoken
question with no key press, ignores small talk, answers a two-sentence question once), likely questions,
practice (asks your likely questions first, scores a typed answer, writes down a spoken answer and turns the
mic off, asks new questions, speaks them, saves the run), PDF export, plus edge cases: shortcut
recording cancelled by clicking away, duplicate shortcuts, a popup position on an unplugged monitor, no call
audio, screenshots with hiding off, two interviews in the same minute, and an empty interview. It prints a
✔/◐/✖ line per feature and writes a JSON report.

| Test | Checks |
|---|---|
| `chunker.test.ts` | Phrases cut at pauses, blips and silence ignored, long speech split, WAV header, whisper tags removed |
| `shortcuts.test.ts` | Recorded keys → accelerators (⌥Space, ⌃Space, Option-letters, arrows, punctuation); bare keys refused; ⌃⌥⇧⌘ labels |
| `conflicts.test.ts` | ChatGPT's (Carbon) and macOS's (Cocoa) stored shortcuts decode correctly; **live:** finds this Mac's ChatGPT quick-bar key |
| `resume.test.ts` | Reads text, a real PDF, Word and RTF; refuses unsupported, oversized and empty files |
| `markdown.test.ts` | Model output can't inject HTML; code blocks, lists, bold, italics, headings |
| `interview-text.test.ts` | Auto-answer spots questions (with or without "?") and ignores small talk; likely questions and practice scores are read correctly |
| `ai.test.ts` | Prompt has style/name/role/company/resume/job; 24-line limit; recap prompt replaces the interview prompt; prep / practice prompts carry resume, job, question and answer; clear errors without keys; **live:** real Ollama answer, warm start under 3 s, screenshots answered by a vision model |
| `stt.test.ts` | **live:** spoken audio transcribed and labelled by speaker; answering mid-sentence keeps the last words; Hindi (Better model) and Tamil (Best model) speech from macOS voices transcribed in their own scripts |
| `update.test.ts` | Version comparison; finds the installed app; **live:** GitHub's latest release and its DMG; installs the built DMG over a throwaway app, and a wrong version leaves the old app untouched |
| `e2e.js` | Real app with a throwaway profile and the mic never opened: main window and Ready list → Start interview → popup and timer → live AI answer → minimize/expand → two-click end → session file → main window shows it → AI recap saved. `E2E_SHOTS=dir` saves the screenshots above. |

Live tests skip themselves when Ollama or whisper.cpp isn't installed.

---

## Project layout

```
electron/
  main.ts       main window + interview popup, start/end, shortcuts, menu bar, permissions, sessions, IPC
  preload.ts    the small API the pages may call
  ai.ts         providers (Ollama, Gemini/Groq/OpenRouter/OpenAI, Claude), prompts, recap, likely questions, practice, Ollama install/start/pull/delete
  stt.ts        whisper-server process, phrase queues, retry, speech-model download, Homebrew install
  chunker.ts    audio → phrases at pauses; WAV encoding; transcript cleanup
  conflicts.ts  reads ChatGPT's and macOS's shortcuts to warn about clashes
  geometry.ts   keeps the popup on a connected screen
  resume.ts     PDF (unpdf) / Word / RTF (macOS textutil) / text → plain text
  settings.ts   settings.json, default shortcuts, migration, Keychain-encrypted keys
  bridge.ts     127.0.0.1 receiver for the browser extension (pairing key, origin and host checks)
  library.ts    "Your solved problems": loads solutions + practice record, matches a question to a solution
  update.ts     update check, DMG download and install
renderer/
  home.html/js/css      the main window (incl. likely questions, PDF export)
  practice.js           the Practice page: AI interviewer, voice answers, scoring
  overlay.html/js/css   the interview popup (incl. auto-answer)
  interview-text.js     spots questions, reads likely-question lists and scores
  shortcuts.js  key press → accelerator, accelerator → ⌘⇧ label
  markdown.js   safe Markdown renderer
  pcm-worklet.js  audio → 16 kHz 16-bit PCM frames
extension/      the browser extension (Manifest V3, plain JS: content.js reads the page, background.js sends to the app)
assets/         app icon and menu bar icon
scripts/build-mac.sh   build, sign, DMG
install.sh      one-line installer
test/           unit, live and end-to-end tests
docs/           ARCHITECTURE.md, screenshots
```

---

## Limitations

- Download is for Apple Silicon Macs. The code mostly works on Windows, but transcription, system audio and
  the build are Mac-only.
- Not notarized by Apple, so a downloaded copy needs **Open Anyway** once.
- Scanned (image-only) PDF resumes have no text to read; paste the text instead.
- Local whisper finds phrases with a loudness threshold; very noisy rooms can split or merge sentences.
- Speaker labels come from the audio source (mic vs system audio), not voice recognition.
- Auto-answer decides "is this a question?" from the words (a question mark or words like *what*, *how*,
  *tell me*, *walk me through*); an unusual phrasing can be missed, so ⌃↵ still works.
- Small local models grade practice answers strictly and sometimes unevenly; Claude or a larger model gives
  steadier scores.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

**Copyright © 2026 Gaurav. All rights reserved.** See [LICENSE](LICENSE).

The source is public so you can read it, report issues and download the official app. You may use the official
Overlay app for free, and build it on your own computer for personal use, but you may not copy, modify,
republish or redistribute the code, the website or the assets without written permission.
