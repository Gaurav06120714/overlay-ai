import { contextBridge, ipcRenderer } from "electron";

const call = (ch: string) => (...args: unknown[]) => ipcRenderer.invoke(ch, ...args);

// Everything the page is allowed to do. The page never sees API keys.
contextBridge.exposeInMainWorld("overlay", {
  on: (ch: string, fn: (...args: unknown[]) => void) => ipcRenderer.on(ch, (_e, ...args) => fn(...args)),
  setClickThrough: call("set-click-through"),
  setFocusable: call("set-focusable"),
  quit: call("quit"),
  restart: call("restart"),
  copy: call("copy"),
  openUrl: call("open-url"),
  getSettings: call("settings:get"),
  setSettings: call("settings:set"),
  setKey: call("key:set"),
  applyShortcuts: call("shortcuts:apply"),
  setShortcut: call("shortcuts:set"),
  suspendShortcuts: call("shortcuts:suspend"),
  permissions: call("permissions:get"),
  requestPermission: call("permissions:request"),
  ollamaModels: call("models:ollama"),
  pullModel: call("models:pull"),
  cloudModels: call("models:cloud"),
  ask: call("ask"),
  screenshot: call("screenshot"),
  startLocalStt: call("stt:start-local"),
  stopLocalStt: call("stt:stop-local"),
  flushStt: call("stt:flush"),
  sttFrame: (who: string, buf: ArrayBuffer) => ipcRenderer.send("stt:frame", who, buf),
  speechmaticsToken: call("stt:speechmatics-token"),
  downloadSpeechModel: call("stt:download-model"),
  installWhisper: call("stt:install-whisper"),
  saveSession: call("session:save"),
});
