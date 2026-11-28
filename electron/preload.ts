import { contextBridge, ipcRenderer } from "electron";

// Everything the page is allowed to do. The page never sees API keys.
contextBridge.exposeInMainWorld("overlay", {
  on: (ch: string, fn: (...args: unknown[]) => void) => ipcRenderer.on(ch, (_e, ...args) => fn(...args)),
  setClickThrough: (on: boolean) => ipcRenderer.invoke("set-click-through", on),
  setFocusable: (on: boolean) => ipcRenderer.invoke("set-focusable", on),
  quit: () => ipcRenderer.invoke("quit"),
  copy: (text: string) => ipcRenderer.invoke("copy", text),
  openUrl: (url: string) => ipcRenderer.invoke("open-url", url),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  setSettings: (patch: object) => ipcRenderer.invoke("settings:set", patch),
  setKey: (name: string, value: string) => ipcRenderer.invoke("key:set", name, value),
  ollamaModels: () => ipcRenderer.invoke("models:ollama"),
  cloudModels: (preset: string) => ipcRenderer.invoke("models:cloud", preset),
  ask: (req: object) => ipcRenderer.invoke("ask", req),
  screenshot: (): Promise<string | null> => ipcRenderer.invoke("screenshot"),
  startLocalStt: () => ipcRenderer.invoke("stt:start-local"),
  stopLocalStt: () => ipcRenderer.invoke("stt:stop-local"),
  sttFrame: (who: string, buf: ArrayBuffer) => ipcRenderer.send("stt:frame", who, buf),
  speechmaticsToken: () => ipcRenderer.invoke("stt:speechmatics-token"),
  saveSession: (name: string, markdown: string) => ipcRenderer.invoke("session:save", name, markdown),
});
