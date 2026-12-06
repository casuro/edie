const { contextBridge, ipcRenderer, webUtils } = require("electron");

const on = (ch) => (fn) => {
  const h = (_e, v) => fn(v);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld("api", {
  auth: () => ipcRenderer.invoke("auth"),
  previewImage: (url) => ipcRenderer.invoke("previewImage", url),
  theme: (source) => ipcRenderer.invoke("theme", source),
  restore: () => ipcRenderer.invoke("restore"),
  open: () => ipcRenderer.invoke("open"),
  recent: () => ipcRenderer.invoke("recent"),
  openDir: (dir) => ipcRenderer.invoke("openDir", dir),
  forget: (dir) => ipcRenderer.invoke("forget", dir),
  revealDir: (dir) => ipcRenderer.invoke("revealDir", dir),
  trashBoard: (dir) => ipcRenderer.invoke("trashBoard", dir),
  close: () => ipcRenderer.invoke("close"),
  newBoard: (name, brief, sources) => ipcRenderer.invoke("newBoard", name, brief, sources),
  pathOf: (file) => webUtils.getPathForFile(file),
  pickSources: () => ipcRenderer.invoke("pickSources"),
  save: (board) => ipcRenderer.invoke("save", board),
  pending: () => ipcRenderer.invoke("pending"),
  discardPending: () => ipcRenderer.invoke("discardPending"),
  importFile: (file) => ipcRenderer.invoke("importFile", webUtils.getPathForFile(file)),
  importData: (name, bytes) => ipcRenderer.invoke("importData", { name, bytes }),
  reveal: () => ipcRenderer.invoke("reveal"),
  drafts: () => ipcRenderer.invoke("drafts"),
  revealFile: (rel) => ipcRenderer.invoke("revealFile", rel),
  onDrafts: on("drafts"),
  ask: (message, model, effort) => ipcRenderer.invoke("ask", { message, model, effort }),
  stop: () => ipcRenderer.invoke("stop"),
  onBoard: on("board"),
  onClaude: on("claude"),
  onPending: on("pending"),
});
