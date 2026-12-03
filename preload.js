// 화면(www.sharprompt.com)에 SPDesktop 을 노출한다. 다른 사이트에서는 아무것도 노출하지 않는다.
const { contextBridge, ipcRenderer } = require("electron");
// (로컬 개발 서버도 노출하지만, 앱 쪽 IPC 가 보낸 화면의 주소를 다시 확인하므로 배포본에서는 www 만 통한다)
if (location.origin === "https://www.sharprompt.com" || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin)) {
  contextBridge.exposeInMainWorld("SPDesktop", {
    info: () => ipcRenderer.invoke("sp:info"),
    beginLogin: () => ipcRenderer.invoke("sp:beginLogin"),
    takeHandoff: () => ipcRenderer.invoke("sp:takeHandoff"),
    openExternal: url => ipcRenderer.invoke("sp:openExternal", String(url))
  });
}
