// 앱 안에 들어 있는 화면(창 틀·안내창)과 main.js 사이. 웹 화면에는 붙이지 않는다.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("SPShell", {
  send: (cmd, arg) => ipcRenderer.send("sh:cmd", String(cmd), typeof arg === "number" ? arg : null),
  on: fn => ipcRenderer.on("sh:state", (_e, s) => fn(s))
});
