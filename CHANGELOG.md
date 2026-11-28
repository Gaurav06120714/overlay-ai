# Changelog

## 1.2.0 (2026-11-28)

- **Main app window** to get ready: name, role, company, interview type, resume upload (PDF, Word, RTF, ODT,
  HTML, text) and job description, with a "Ready?" checklist.
- **Interview-only popup**: *Start interview* opens it; a two-click ✕ ends it; – minimizes it to a bar;
  a timer shows elapsed time.
- **Microphone only during interviews**; the mic button turns the microphone fully off mid-call.
- **Separate from ChatGPT**: show/hide defaults to ⌃Space (the ChatGPT app's quick bar uses ⌥Space).
  Overlay reads ChatGPT's and macOS's shortcut settings and warns about clashes; existing ⌥Space installs are
  moved once. Interview shortcuts are only active while an interview runs.
- **Ollama manager**: install with Homebrew, start, download, choose and delete models, with free-disk checks.
- **Sessions page** with **AI recap** (questions asked, stronger answers, what to work on).
- Answers use your name, role and company.
- Build script signs outside iCloud-synced folders.
- 30 unit/live tests + an 18-step end-to-end test of the real app.

## 1.1.0 (2026-11-28)

- App icon and menu bar icon.
- First-run setup with shortcut choice, permissions and one-click installs.
- Every shortcut customizable.
- Faster answers: Ollama model warmed at startup (first word ~0.15 s).
- Answering mid-sentence includes the last words; transcription retries instead of dropping a phrase.
- DMG build with ad-hoc signing and a one-line installer.

## 1.0.0 (2026-11-28)

- Floating panel hidden from screen share and recording, click-through, above full-screen apps.
- Answers from Ollama, Gemini / Groq / OpenRouter free tiers, or Claude.
- Local whisper.cpp or Speechmatics transcription, screenshot answers, answer styles, history,
  saved sessions, Keychain-encrypted API keys.
