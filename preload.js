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
// 화면 테마·언어를 앱에 알린다 → 창 틀·메뉴·저장 창·시작 화면이 계정에서 고른 테마를 따라간다(기본은 기기 설정).
if (location.origin === "https://www.sharprompt.com" || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin)) {
  const tell = () => {
    const root = document.documentElement; if (!root) return;
    let mode = "system"; try { mode = localStorage.getItem("sp_theme") || "system"; } catch {}
    ipcRenderer.send("sp:look", { mode, theme: root.getAttribute("data-theme") || "", lang: root.lang || "" });
  };
  addEventListener("DOMContentLoaded", () => {
    tell();
    new MutationObserver(tell).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "lang"] });
  });
}
