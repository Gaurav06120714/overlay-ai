import { contextBridge, ipcRenderer, webUtils } from "electron";

const call = (ch: string) => (...args: unknown[]) => ipcRenderer.invoke(ch, ...args);

// Everything the pages are allowed to do. They never see API keys.
contextBridge.exposeInMainWorld("overlay", {
  on: (ch: string, fn: (...args: unknown[]) => void) => ipcRenderer.on(ch, (_e, ...args) => fn(...args)),
  // app
  quit: call("quit"),
  checkUpdate: call("update:check"),
  installUpdate: call("update:install"),
  updateSeen: call("update:seen"),
  // account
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
  permissions: call("permissions:get"),
  requestPermission: call("permissions:request"),
  // mock interview
  startInterview: call("interview:start"),
  endInterview: call("interview:end"),
  downloadVoice: call("voice:download"),
  voiceSample: call("voice:sample"),
  roomConfig: call("room:config"),
  roomPrepare: call("room:prepare"),
  roomTurn: call("room:turn"),
  roomSave: call("room:save"),
  // the review after a mock interview
  getReview: call("review:get"),
  writeReview: call("review:write"),
  checkRoadmap: call("review:check"),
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
  task: call("ai:task"),
  // transcription
  startLocalStt: call("stt:start-local"),
  stopLocalStt: call("stt:stop-local"),
  flushStt: call("stt:flush"),
  sttFrame: (who: string, buf: ArrayBuffer) => ipcRenderer.send("stt:frame", who, buf),
  downloadSpeechModel: call("stt:download-model"),
  installWhisper: call("stt:install-whisper"),
  // sessions
  listSessions: call("sessions:list"),
  readSession: call("sessions:read"),
  revealSession: call("sessions:reveal"),
  trashSession: call("sessions:trash"),
  recapSession: call("sessions:recap"),
  exportPdf: call("sessions:pdf"),
  savePractice: call("practice:save"),
  recordPractice: call("practice:record"),
  practiceHistory: call("practice:history"),
  readiness: call("readiness:get"),
  coach: call("coach:get"),
  noteEval: call("eval:note"),
  writeCoach: call("coach:write"),
  syncStatus: call("sync:status"),
});
