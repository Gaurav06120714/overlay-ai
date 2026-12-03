import { contextBridge, ipcRenderer, webUtils } from "electron";

const call = (ch: string) => (...args: unknown[]) => ipcRenderer.invoke(ch, ...args);

// Everything the pages are allowed to do. They never see API keys.
contextBridge.exposeInMainWorld("overlay", {
  on: (ch: string, fn: (...args: unknown[]) => void) => ipcRenderer.on(ch, (_e, ...args) => fn(...args)),
  // windows
  setClickThrough: call("set-click-through"),
  setFocusable: call("set-focusable"),
  collapse: call("overlay:collapse"),
  resize: call("overlay:resize"),
  quit: call("quit"),
  checkUpdate: call("update:check"),
  installUpdate: call("update:install"),
  updateSeen: call("update:seen"),
  // browser extension + your solved problems
  bridgeInfo: call("bridge:info"),
  bridgeNewKey: call("bridge:new-key"),
  bridgeClear: call("bridge:clear"),
  bridgeCurrent: call("bridge:current"),
  libraryStatus: call("library:status"),
  libraryTest: call("library:test"),
  accountInfo: call("account:info"),
  signIn: call("account:sign-in"),
  signOut: call("account:sign-out"),
  restart: call("restart"),
  copy: call("copy"),
  openUrl: call("open-url"),
  // settings
  getSettings: call("settings:get"),
  setSettings: call("settings:set"),
  setKey: call("key:set"),
  applyShortcuts: call("shortcuts:apply"),
  setShortcut: call("shortcuts:set"),
  suspendShortcuts: call("shortcuts:suspend"),
  knownShortcuts: call("shortcuts:known"),
  permissions: call("permissions:get"),
  requestPermission: call("permissions:request"),
  // interview
  startInterview: call("interview:start"),
  endInterview: call("interview:end"),
  requestEnd: call("interview:request-end"),
  // resume
  pickResume: call("resume:pick"),
  readResumeFile: (file: File) => ipcRenderer.invoke("resume:read", webUtils.getPathForFile(file)),
  // AI
  ollamaModels: call("models:ollama"),
  pullModel: call("models:pull"),
  deleteModel: call("models:delete"),
  cloudModels: call("models:cloud"),
  ollamaStatus: call("ollama:status"),
  installOllama: call("ollama:install"),
  startOllama: call("ollama:start"),
  ask: call("ask"),
  task: call("ai:task"),
  screenshot: call("screenshot"),
  // transcription
  startLocalStt: call("stt:start-local"),
  stopLocalStt: call("stt:stop-local"),
  flushStt: call("stt:flush"),
  sttFrame: (who: string, buf: ArrayBuffer) => ipcRenderer.send("stt:frame", who, buf),
  speechmaticsToken: call("stt:speechmatics-token"),
  downloadSpeechModel: call("stt:download-model"),
  installWhisper: call("stt:install-whisper"),
  // sessions
  saveSession: call("session:save"),
  listSessions: call("sessions:list"),
  readSession: call("sessions:read"),
  revealSession: call("sessions:reveal"),
  trashSession: call("sessions:trash"),
  recapSession: call("sessions:recap"),
  exportPdf: call("sessions:pdf"),
  savePractice: call("practice:save"),
  recordPractice: call("practice:record"),
  practiceHistory: call("practice:history"),
  syncStatus: call("sync:status"),
});
