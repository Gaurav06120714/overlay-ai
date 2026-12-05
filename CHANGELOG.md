# Changelog

## 2.0.5 (2026-12-05)

- **Readiness score.** Your progress opens with a 0–100 score for your target role, with the reasons behind
  it and how sure it is. Until there are enough graded answers it shows what to practise next instead of a number.
- **Your coach.** A short plan built from your own results: two or three things to work on, the scores or
  questions that show it, a 10–20 minute drill for each, and practice questions aimed at the gaps.
- **Fairer scoring.** Practice, the mock interview review and the website now grade answers the same way, with
  a rubric for each interview type. A confident answer with the wrong core idea can't score high.
- **Speaking feedback in practice.** Spoken answers show speaking time, pace, filler words and long pauses.
- **A sharper interviewer.** The mock interviewer probes thin answers, goes deeper on strong ones and moves on
  after two follow-ups.
- **Fix:** system design and HR practice rounds were saved as general questions in your progress.

## 2.0.4 (2026-12-05)

- **Progress by interview type.** Your progress shows how many answers you've given in each type and,
  after six, whether your scores are going up or down. It names your weakest type, and clicking any type
  starts practising it.
- **Updates on shared Wi-Fi.** On a college or office network, GitHub's limit on update checks is shared by
  everyone, so Overlay could miss new versions. It now falls back to the release page, which has no limit.

## 2.0.3 (2026-12-05)

- **System design and HR rounds.** Practice has two new kinds of questions: system design (a URL
  shortener, a chat app, scaling follow-ups) and the HR round (why this company, salary expectations,
  notice period, gaps in your resume).
- **Hints.** Stuck on a practice question? 💡 Hint shows what a strong answer covers and in what order,
  without writing it for you.
- **Try again.** After the feedback, answer the same question again and see the new score.
- **Your own questions.** Paste questions, one per line, and practise those first.
- **Keyboard.** ⌘↩ gets feedback, then the next question; ⌘D turns the microphone on or off.
- **A day streak** in Your progress.
- Start mock interview stays at the bottom of the window while you fill in the form, and it waits until
  the AI is ready, instead of opening full screen and failing on the first question.
- ⌘R no longer reloads the window (it could wipe an interview in progress).
- If Overlay was force-quit or crashed, its speech engine kept running in the background and holding
  memory. It's now stopped the next time Overlay listens.

## 2.0.2 (2026-12-04)

- The update bar is simpler: after an update it says which version you're on, without a link to a release page.

## 2.0.1 (2026-12-04)

- **Week plans name the question.** Tasks say which question to redo by its words, such as "the question
  'How did you make sure messages reached everyone…'", instead of "question 4".
- Day titles in the week plan drop the stray full stop, and the pace stat in the review no longer wraps.

## 2.0.0 (2026-12-04)

- **A two-person panel.** Choose **Panel** as the interviewer: Maya from HR opens and asks the behavioral
  questions, Daniel, an engineer, takes your experience and the role, and each says when they take over.
  Two voices, and the card shows who's speaking.
- **An honest review when it ends.** A score out of 100 and hire or no hire, then for every answer what you
  did well, what was missing and a stronger answer built only from your resume, with [placeholders] where a
  detail isn't known.
- **How you spoke.** Pace in words a minute, filler words, average answer length and very short answers.
- **Retake weak questions.** One click turns every answer scored 6 or lower into a practice run.
- **A plan for your week.** 7 days of tasks with checkboxes, ending with a full mock interview. Signed in,
  your score and plan show on overlayai.dev/interviews, and a Sunday mail reminds you what's next.

## 1.9.0 (2026-12-04)

- **Mock interviews with an interviewer who talks.** Paste the job description, pick 15, 30 or 45 minutes, a
  Friendly, Normal or Tough interviewer and a voice (Maya or Daniel), and press **Start mock interview**. The
  interview opens full screen and runs like a real one: introduction, your experience, the role, behavioral
  questions and your questions for them, with follow-ups on what you said.
- **Natural voices on your Mac.** The interviewer speaks with Kokoro, a voice model that runs on your Mac
  (161 MB, downloaded once with **▶ Hear the voice**). Captions show every word.
- **Answer out loud.** A 2-second pause or **Space** ends your answer; say "could you repeat that?" or press
  **Repeat** any time. Stay quiet and the interviewer checks in.
- **Full screen until it ends.** The Dock, menu bar and ⌘Tab are off during the interview, and leaving the
  window is noted in the session.
- When it ends, the session opens with the summary card and AI recap, as before.
- **Retired:** the answer popup, auto-answer, hidden-from-screen-share, screenshots, keyboard shortcuts and the
  browser extension. Overlay is now a practice tool.

## overlayai.dev (2026-12-04, 1.9.0)

- The site now describes Overlay as a mock interview app. The browser extension page redirects to What's new.

## 1.8.0 (2026-12-04)

- **A summary after every call.** When an interview ends, the AI recap writes itself and the session opens with a
  summary card: how long the call ran, the questions you were asked and what to work on.
- **Practise these questions** on the card turns the call's questions into a practice run.
- Interviews synced to overlayai.dev now carry how long the call ran.

## overlayai.dev (2026-12-04, later)

- **Interviews:** each call's recap lists the questions asked, each with a **Practise →** link that opens it on
  the Practise page with free AI feedback.

## overlayai.dev (2026-12-04)

- **Help & feedback** in the sidebar (replaces the email link). Open a support ticket with screenshots and
  follow our replies, post ideas and bug reports and vote on others, rate Overlay, copy your invite link (you
  get coins when a friend joins) and redeem promo codes for free Pro or Max days.
- A banner tells you when Overlay is in maintenance mode.

## 1.7.1 (2026-12-04)

- **Share anonymous usage stats** (General, on by default) sends counts and labels only (an interview
  started, how long it lasted, which model answered and how fast, the app and macOS version) plus crash
  reports with paths and personal details removed. Never what was said, the answers, screenshots, your resume
  or keys. Turn it off any time. See the privacy policy.

## overlayai.dev (2026-12-04)

- **Gift Pro or Max from admin.overlayai.dev.** Open a person → Actions → pick Pro or Max and how long (1, 3 or
  6 months, a year, or forever) → Gift plan. They get a notification, the sidebar shows "Pro Plan" / "Max Plan",
  and it goes back to Free by itself when the time is up (checked hourly and whenever they open the site). "Move
  back to Free" takes it back early. Every change is in the audit trail.
- New **Max** plan (includes everything in Pro). The Users filter "Pro & Max" lists both.

## 1.7.0 (2026-12-04)

- **Auto-answer catches more questions.** It now finds the question at the end of a longer line ("That's great.
  So why React?") and questions asked without a question word ("I'd love to hear about…", "I'm curious how
  you'd…", "Go ahead and write…"), while still ignoring remarks like "Which is why we moved to Go."
- **Practice → "Worth another go"** lists the questions whose latest score is 6/10 or less, so a question drops
  off once you've improved on it. "Practice these again" asks them first.

## overlayai.dev (2026-12-04)

- **Practise on the web with free AI.** Signed in, the Practise page grades your answers with Overlay cloud: no
  Gemini key needed (your own key still works if you add one). Graded answers show up on **Interviews** as
  "Web practice".
- **Practise again:** the Interviews page lists your lowest-scored questions; one click opens that question on
  the Practise page.
- **Interview readiness** on the dashboard: one score out of 100 from your coding, your recent answer scores and
  how much you practised in the last two weeks, with the next thing to do.
- **Weekly progress email** on Sundays in weeks you practise: questions answered, your average against last
  week, and one question to try again. Turn it off in Settings → Notifications → Weekly progress.
- **Install overlayai.dev as an app** from Chrome or Edge (the install button in the address bar), or Add to
  Home Screen on a phone.

## 1.6.7 (2026-12-03)

Your interview progress on the website:

- **Signed in, practice scores and interview recaps show up on overlayai.dev → Interviews**: your average score,
  a chart of practice scores over time, and every practice run (each question, its score and time) and interview
  (date, company, questions answered, the AI recap). Sent a few seconds after a practice round, an interview or a
  recap, and once at launch for anything older.
- **Never the transcript, the answers or audio.** Turn it off under General → Account ("Show my practice scores
  and interview recaps on overlayai.dev"); remove any single item on the website.

## overlayai.dev (2026-12-03, night)

- New **Interviews** page in the sidebar (see above). Your synced sessions are included in Settings → Export.
- **Emails** use a centred card like other account mail (title, a details box for sign-ins, a button), and every
  user gets one "What's new in Overlay" email per release. Turn it off in Settings → Notifications → Product updates.
- The privacy policy says exactly what the app sends when you're signed in, and what Overlay cloud does.

## 1.6.6 (2026-12-03)

Fixes from a full test pass of the app and the site:

- **Overlay cloud is its own choice** under AI models (no more digging into Cloud → preset), with a sign-in
  button right there. If Ollama isn't set up, the Ready? list and the popup offer **Use Overlay cloud (free)**.
- **Answers stream word by word** from Overlay cloud (the first word in well under a second), instead of
  arriving all at once.
- **Each answer shows its question** ("You asked: …") above it in the popup.
- **A failed answer isn't saved as an answer.** The popup shows what went wrong with a button that fixes it:
  Start Ollama, Use Overlay cloud, Sign in with Google, or Try again.
- The popup's model pill says **Overlay cloud**; the "answered by" line fits on one line with the full text on
  hover.
- **Practice:** the "Stronger answer" no longer invents projects, numbers or employers; it uses only your resume
  and your answer, with [placeholders] for details you can fill in. Reading questions aloud is now off by
  default, and the timer starts after the voice finishes instead of jumping back to 0:00.
- Buttons use sentence case everywhere; the popup opacity shows its value; Ollama's download buttons say why
  they're greyed out; the Sign in button on General matches the Google button in the sidebar.

## overlayai.dev (2026-12-03, later)

- **Emails read like a normal written email** (no banner, logo box or big button that looked like a picture),
  and include what's new and, where it fits, your solved-problem progress.
- Phones see "Use Overlay on the web" and "Sign in" links instead of a dead end; the web practice page and the
  coding hub are no longer blocked on phones, and nothing scrolls sideways at narrow widths.
- The landing and download pages mention the free Overlay cloud option; the download page has a proper title.
- No more duplicate page titles (Flash Arenas, Tournaments, Roadmap, Rewards, Study Rooms); Study Buddy's button
  no longer covers the compiler's status bar; tab titles all use "—".

## 1.6.5 (2026-12-03)

Free AI with no setup:

- **New AI option: "Overlay cloud (free)"** (Settings → AI → Cloud). Sign in with Google at the bottom of the
  sidebar and answers come from Overlay's server, which tries several free AI services in turn (Groq, Gemini,
  NVIDIA, OpenRouter, Mistral), so there's no API key to get and no Ollama to install. A typical answer takes
  about a second. Fair-use limit: 20 questions a minute, 400 a day.
- Each answer shows which AI service wrote it.
- Signed out, it says plainly to sign in instead of failing.
- Ollama and your own keys still work as before, and stay the private, on-your-Mac choice.

## overlayai.dev (2026-12-03)

- **A welcome when you sign in:** the two halves of the Overlay mark slide together, then your first name is
  written in with a cobalt layer passing over it. While Google answers, the halves line up and drift.
- **New badges that show what they mean:** code for Bronze Byte, braces for Silver Syntax, crossed swords, a
  pointer, a bug, a gear, a crown and the Overlay mark for the ranks (more laurels and a crest as the rank rises,
  dots for the rank number); the GitHub mark, layers, a target, a trophy, a flame, 100 and people for the
  achievements. Regenerate with `python3 scripts/make-badges.py`.
- **Connected platforms stay fresh:** a newly connected platform is fetched straight away, and every connected
  account is refreshed every 10 minutes (was 30).
- **admin.overlayai.dev → Activity** now also lists sign-ins and sign-outs from Overlay for Mac, and every sign-in
  and sign-out is written to the audit trail with its device and IP.

## 1.6.4 (2026-12-03)

The ask bar in the interview popup ("Type a question and press Enter"):

- **Asking again while an answer is still coming** now marks the first one "(stopped: you asked something else)"
  instead of leaving it half-written with no explanation.
- **Questions are capped at 2,000 characters**, with a small note when you reach it. A huge paste used to be sent
  whole and confuse the AI.
- **Only spaces + Enter** now clears the bar instead of leaving the spaces there.

## 1.6.3 (2026-12-03)

Fixes from a full test pass of the app and overlayai.dev:

- **Long resumes and job posts:** a note now says when the text is longer than the AI reads (the first 12,000
  characters of a resume, 6,000 of a job post), instead of silently ignoring the rest.
- **Sessions:** an interview where every answer failed (AI offline, missing key) no longer leaves an empty session
  behind. Ending in the middle of an answer still keeps what was written. The empty Sessions page explains what
  will appear there.
- **Get ready list:** "allow" links show only for permissions that aren't given yet.
- **General → Your solved problems:** once you're signed in with Google, the server address and token fields are
  hidden (your account supplies them).
- **overlayai.dev:** link previews show the real site; security headers on every page; Settings shows your real
  GitHub status, one working email setting (sign-in alerts) and readable device names, without duplicates; pricing
  says plainly that Overlay is free; email sign-in links are off (Google only).

## 1.6.2 (2026-12-03)

- **Sign in with Google from the sidebar.** The bottom of the main window's sidebar has a Sign in with Google
  button; once you're signed in it shows your name and email (click it for your account settings). Google's sign-in
  screen now shows the Overlay name and logo.
- **Full screen, resizing and minimizing behave like a proper Mac app.**
  - The main window remembers its size, position and whether it was full screen or maximized.
  - In full screen the content keeps a readable width, centred, instead of stretching edge to edge, and the space
    reserved for the window buttons goes away.
  - Narrow windows stack the cards in one column instead of squeezing two, and the window can be made smaller.
  - Closing the window while it's full screen no longer leaves a black, empty Space behind.
- **Resize the interview popup** by dragging its bottom-right corner; it opens at that size next time. Minimize and
  expand now animate smoothly and return to the size you chose.

## 1.6.1 (2026-12-03)

- **Opening Overlay no longer fills your memory.** Before, just opening the app (or changing the AI setting) loaded
  the local AI model and kept it for 30 minutes, even if you never started an interview. That's 3–6 GB of RAM
  (5.8 GB for llama3.1:8b). Now the model loads only when you start an interview, while the popup appears, and is
  released a few minutes after it ends. At rest Overlay uses about 100 MB and well under 1% CPU.
- **Smoother, cheaper streaming answers.** The popup redraws a streaming answer at most once a frame (and not at
  all while it's hidden) instead of on every word: 2–7× less drawing work per answer, depending on how fast the AI
  writes.

## 1.6.0 (2026-12-03)

- **Sign in with Google** in General → Account. Overlay opens overlayai.dev in your browser; sign in there (or
  skip it if you already are) and confirm once. Your account then connects **Your solved problems** by itself: no
  server address or token to paste. Sign out in the app or from the website (Settings → Signed-in apps and
  devices). The app never sees your Google password, and the sign-in code it receives is single-use.
- **Uses less memory and battery.** After an interview, the local AI model is released from memory a few
  minutes later (a 7B model holds about 5 GB of RAM; before, it stayed loaded for 30 minutes). The main window's
  page is freed after it has been hidden for 10 minutes, and the popup's clock stops while the popup is hidden.
- **overlayai.dev is one site with one sign-in:** the coding hub (dashboard, contests, compiler, roadmaps, public
  profile) lives next to the Overlay pages, and signing in once covers all of it. The pages have clean
  addresses: [Features](https://overlayai.dev/features), [Coding hub](https://overlayai.dev/coding-hub),
  [Download](https://overlayai.dev/download), [FAQ](https://overlayai.dev/faq).

## 1.5.1 (2026-12-02)

Better answers in the interview window, found by replaying a real session that went wrong:

- **Answers are written as what you should say**, in the first person, from your resume. Technical questions get a
  straight explanation. No more rewording the question as a list or asking the interviewer for your resume.
- **Typed questions are yours, not the interviewer's.** "What should I reply?" in the ask bar now gets the reply
  itself (before, it was treated as something the interviewer said and the answer echoed the transcript).
- **Microphone noise is ignored.** Whisper turns background sound into stock phrases ("Thank you.", "Bye!",
  "I love you."); those no longer reach the AI. The history sent is shorter (12 lines), so answers stay on topic.
- **No resume, no made-up projects.** The window says when no resume is loaded, and answers about your projects
  use [placeholders] instead of invented ones.
- **The open browser problem is used only for coding questions**, not for "tell me about yourself".
- **Better default model: qwen2.5:7b.** Tested against the old default (qwen2.5-coder:7b) and llama3.1:8b on the
  same questions: the coder model invented projects and numbers when there was no resume; llama3.1 was slower and
  missed the coding answer. Existing installs switch once if qwen2.5:7b is installed (pick another model any time).
- **Website:** new [Features](https://overlayai.dev/features.html) and
  [Extension](https://overlayai.dev/extension.html) pages.

## 1.5.0 (2026-12-02)

- **Browser extension** (Chrome, Brave, Edge): sends the coding problem you have open on LeetCode, HackerRank,
  CoderPad, Codeforces or CodeChef (title, full statement, the code in the editor) straight to Overlay, so
  answers come from the exact question with no screenshot. On any other site, select text and right-click
  **Send to Overlay**. It only talks to the app on your Mac, locked with a pairing key from General. A pill in
  the popup shows the question in use (click it to stop). HackerRank formulas are kept (the page shows them as
  pictures, so the extension reads HackerRank's own copy of the text).
- **Your solved problems**: connect your coding-practice account in General (server address + token). When
  they ask a problem you've solved before, the answer follows your own solution, in your language, without
  ever mentioning where it came from. Your practice record shapes answers, and practice asks more about your
  weakest topics. Loaded at interview start; if the server is down, Overlay answers as usual.
- **overlayai.dev on phones and tablets** shows one page: Overlay is a Mac app, open the link on your computer
  (copy or share it). Computers see the full site.

Tests: 57/57 unit (incl. the extension receiver refusing wrong keys, web pages, unknown hosts and oversized
requests), 18/18 end-to-end, 67/67 feature checks (incl. a problem sent like the extension does reaching the
popup and being answered, and your own C++ solution being used without naming its source).

## 1.4.4 (2026-12-02)

- **Ask bar in the popup**: a box above the buttons, always there. Type any question, press Enter (or *ask*)
  and the answer appears. The popup takes your keyboard only while you're typing in it; after you send (or
  press Esc, or click back into your meeting) it gives the keyboard back. ⇧⌘Space still jumps to it.
- **No more shortcut hints line** at the bottom of the popup. Each button shows its shortcut when you hover it.
- **Fixed: "Predict my questions" could list "The question?"** as a question (the model copied the format
  example). The format is described in words now, and placeholders are filtered out.

Tests: 51 unit/live, 18/18 end-to-end, 65 feature checks (64 pass, 1 partial: the room microphone misheard the
spoken test sentence; the call-audio and practice speech checks passed).

## 1.4.3 (2026-12-02)

- **The interview popup is black and see-through again**, like dark glass over your call, with white text. The
  main window stays light. Still no purple: buttons are plain, and only status uses color (red timer, green
  "hidden" / "listening" / auto). *Popup opacity* in General still sets how see-through it is.

## 1.4.2 (2026-12-02)

- **New light look.** The main window and the interview popup are light now, in the same colors as
  overlayai.dev: white cards on a soft gray, one blue for buttons and the selected page, and green, amber and
  red only for status. The black backgrounds and the purple gradient are gone.
- **Fixed: an empty bar with only "What's new"** showed at the top of the main window when there was no update.
- **Fixed: the "By interview type" bars** on the Practice page didn't fill in.

## 1.4.1 (2026-12-02)

- **New version notification**: when a new version is out, Overlay sends one macOS notification for it. Click it
  to open the main window with **Update and restart**. It waits while an interview runs, because notifications
  show up in a screen share. The menu bar menu also shows **Update to …**.
- **What's new** opens [overlayai.dev/whats-new.html](https://overlayai.dev/whats-new.html) at that version,
  listing what it added.
- **After an update** the main window says *Updated to …* with a link to what's new.

## 1.4.0 (2026-12-01)

New:
- **Updates in one click**: Overlay checks GitHub for a new version at launch and every few hours, shows a bar
  in the main window, downloads the DMG and installs it over itself, then restarts. Can be turned off in General.
- **Rewrite any answer**: shorter, more detail, simpler words or add an example, from buttons under the answer.
- **Other languages**: Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Urdu and
  more, or "detect automatically". Uses the multilingual speech model ("better", 488 MB, or "standard",
  148 MB). Answers stay in English unless you choose the interviewer's language.
- **Practice progress**: a chart of your scores over time, average answer time, scores by interview type, your
  three lowest-scoring questions with "Practice these again", and a timer on every answer.

Loopholes found in a review and fixed:
- **⌘↵ is no longer taken from coding sites.** Interview shortcuts are global, and CoderPad, LeetCode and
  HackerRank run code with ⌘↵. Answer is now ⌃↵. (Existing installs are moved once; custom keys are kept.)
- **⇧⌘P no longer toggles screen-share hiding.** It's VS Code's command palette, so pressing it could make
  Overlay visible in the share. Now ⌃⌘H.
- **Windows can't be navigated away from Overlay's own pages.** A dropped link or file could load inside a
  window that has the app's API; links now open in your browser.
- **Session files:** only `.md` names inside the sessions folder can be read, written or exported; API keys can
  only be saved under known names.
- **Non-English transcripts were thrown away**: any line without a-z letters was dropped as noise.
- Hindi is steered to Devanagari (whisper often wrote it in Urdu script).

- Answers no longer start with a "Me:" label when a small model adds one.

Tests: 51 unit/live (all pass, including real Hindi and Tamil speech and installing the update DMG),
18/18 end-to-end, 65 feature checks (64 pass, 1 partial: the screenshot check captured a nearly blank screen in
the final run; that code is unchanged since 1.2.3, where it passed).

## License change (2026-12-01)

From December 1, 2026 the code is **all rights reserved** instead of MIT: free to download, use and read, but not
to copy, modify or redistribute without permission. Copies published before that date stay under MIT.

## 1.3.1 (2026-12-01)

- **ChatGPT (OpenAI API)** is now a cloud option: AI models → Cloud API → ChatGPT, paste a key from
  platform.openai.com. Only chat models are listed (no embedding, audio or image models).
- The website moved to **[overlayai.dev](https://overlayai.dev)**, with a step-by-step setup guide for each AI
  option.
- Tests: 42 unit/live.

## 1.3.0 (2026-12-01)

Four major features:

- **Auto-answer**: the popup answers as soon as the interviewer finishes a question, with no key to press.
  Small talk ("Okay, let me share my screen") is ignored, and a question spoken as two sentences gets one
  answer. Toggle it with the new **auto** button in the popup or on the Interview page; ⌘↵ still works.
- **Likely questions**: *Predict my questions* on the Interview page writes the 10 questions you're most
  likely to get from your resume and the job description, each with talking points from your resume.
- **Practice mode**: a new Practice page runs a mock interview. The AI interviewer asks your likely questions
  first, then its own, and reads them out loud. Answer by typing or out loud (local whisper; the mic is on
  only while 🎙 is red), then get a score out of 10, what worked, what to improve and a stronger answer.
  Each run is saved to Sessions with your average score.
- **PDF export**: any session or practice run, saved as a PDF next to it.

Also: opening a session while another is still loading no longer shows the wrong one. Tests: 41 unit/live,
18 end-to-end, 55 feature checks.

## 1.2.3 (2026-11-29)

Screenshot answers tested end to end with `gemma3:4b`:

- **Faster screenshot answers**: taking a screenshot now starts loading the vision model straight away
  (loading takes ~10 s; once loaded, the first word comes in ~0.4 s).
- **Fast again after a screenshot**: Ollama keeps one model in memory on most Macs, so the text model (with your
  resume) is loaded back right after the screenshot answer instead of on your next question.
- Tests: the screenshot check now puts a coding question on screen and requires the answer to solve it; the
  vision unit test used a corrupt sample image and now uses a valid one.

## 1.2.2 (2026-11-29)

Bug hunt; every fix has a test.

- **No more lost sessions**: two interviews in the same minute for the same company used the same file name,
  so the second overwrote the first. Names are now unique (`… (2).md`).
- **Popup never opens off-screen**: a position saved on a monitor that's since been unplugged now falls
  back to the main screen.
- **Answer can't hang**: pressing answer waited without limit for whisper to finish the last sentence; now
  at most 6 s, and each transcription times out after 20 s.
- **No call audio, still listening to you**: if Screen Recording isn't allowed, your mic keeps working and
  the popup says exactly what to allow ("listening to you only"), instead of stopping everything.
- **Shortcuts**: giving two actions the same keys now says *already used for "Answer now"* instead of
  *taken by another app*; clicking away while recording a shortcut cancels it (before, all shortcuts stayed
  switched off); the show/hide shortcut now also hides the main window on a second press.
- **Screenshots with hiding off** no longer include the popup itself (it fades out for the capture).
- **Long resumes / job posts** are trimmed (12,000 / 6,000 characters) so a local model's memory can't
  overflow and silently drop your instructions; long sessions are trimmed for the AI recap.
- **Empty interview**: ending without anything said returns to the Interview page instead of
  "This session is gone".
- Only one copy of Overlay runs at a time; the mic button is hidden when listening is off.
- Tests: 36 unit/live, 18 end-to-end, 44 feature checks.

## 1.2.1 (2026-11-29)

Fixes found by a full feature test with a real resume and real speech:

- **Transcripts were garbled.** Audio was converted to 16 kHz by dropping samples, which distorted speech
  ("hash map" → "hash of macadiers"). The popup now captures at 16 kHz and lets Chromium resample properly;
  transcripts are word-perfect.
- **Typed or later questions could get the wrong answer.** Small local models drifted back to an earlier
  question. The prompt now names the latest question explicitly and asks for the answer only (no "Me:").
- **Behavioral mode now answers technical questions directly** instead of forcing a STAR story.
- **Faster first answer with a resume.** Starting an interview pre-reads the full prompt (resume, job
  description) in Ollama: first word 0.4 s instead of 5.4 s. The resume now comes before the interview-type
  instructions, so switching type mid-interview stays fast (0.6 s instead of 5.2 s).
- New `npm run test:features`: 37 checks of the real app (resume upload, recording, answers, popup, sessions).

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
