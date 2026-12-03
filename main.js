// SharPrompt 데스크톱 앱 (맥·윈도우)
// 첨삭·슬라이드·기록·계정은 앱에서, 결제는 웹에서.
//
// 앱은 www.sharprompt.com 의 앱 화면(/app·/history·/account·/guide·/feedback·/login)을 창 안에 띄운다.
// 화면 코드는 웹과 같아서 웹을 배포하면 앱도 같이 바뀐다(앱을 다시 깔 필요 없음).
// 그 밖의 주소(요금제·결제·소개·블로그·약관 등)는 앱 안에서 열지 않고 기본 브라우저로 넘긴다 → 결제는 항상 웹에서.
// 로그인: 비밀번호 로그인은 앱 안에서, Google·이메일 링크 로그인은 브라우저에서 하고 sharprompt:// 로 돌아온다
//   (PKCE: verifier 는 이 프로세스 밖으로 나가지 않는다. 서버 쪽은 supabase/functions/desktop-auth).

const { app, BrowserWindow, Menu, shell, ipcMain, dialog, session, nativeTheme, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

// 개발 중에만 SP_SITE 로 다른 주소(로컬 서버)를 띄울 수 있다. 배포본은 항상 www.sharprompt.com.
const SITE = (!app.isPackaged && process.env.SP_SITE) || "https://www.sharprompt.com";
const ORIGIN = new URL(SITE).origin;
const SCHEME = "sharprompt";
// 앱 안에서 여는 화면. 나머지는 브라우저로.
const IN_APP = /^\/(app|history|account|guide|feedback|login|admin)(?:\.html)?\/?$/;
const IS_MAC = process.platform === "darwin";

// ---------------------------------------------------------------- single instance + deep link
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient(SCHEME);

let win = null;
let pendingUrl = null;           // 창이 뜨기 전에 들어온 sharprompt:// 주소
let login = null;                // { verifier, at } — 브라우저 로그인 대기 중
let handoff = null;              // { code, at } — 브라우저에서 돌아온 코드 (화면이 가져갈 때까지)

const b64url = buf => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function handleDeepLink(raw){
  let u; try { u = new URL(raw); } catch { return; }
  if (u.protocol !== SCHEME + ":") return;
  const kind = (u.hostname || u.pathname.replace(/^\/+/, "")).replace(/\/+$/, "");
  if (kind === "auth") {
    const code = u.searchParams.get("code") || "";
    if (/^[A-Za-z0-9_-]{43}$/.test(code) && login && Date.now() - login.at < 15 * 60e3) {
      handoff = { code, at: Date.now() };
      if (win) win.loadURL(SITE + "/login?desktop_return=1");
    }
  } else if (kind === "open") {
    const p = u.searchParams.get("path") || "/app";
    if (win && IN_APP.test(p.split(/[?#]/)[0])) win.loadURL(SITE + p);
  }
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}
app.on("open-url", (e, url) => { e.preventDefault(); if (win) handleDeepLink(url); else pendingUrl = url; });
app.on("second-instance", (_e, argv) => {
  const url = argv.find(a => a.startsWith(SCHEME + "://"));
  if (url) handleDeepLink(url);
  else if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

// ---------------------------------------------------------------- 주소 규칙
function classify(raw){
  let u; try { u = new URL(raw); } catch { return "block"; }
  if (u.protocol === "about:" ) return "allow";
  if (u.origin === ORIGIN) return IN_APP.test(u.pathname) ? "allow" : "external";
  if (u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:") return "external";
  return "block";
}
function openExternal(raw){
  let u; try { u = new URL(raw); } catch { return; }
  if (["https:", "http:", "mailto:"].includes(u.protocol)) shell.openExternal(u.href);
}

// ---------------------------------------------------------------- 창 크기 기억
const stateFile = () => path.join(app.getPath("userData"), "window.json");
function loadBounds(){
  try {
    const b = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    const area = screen.getDisplayMatching(b).workArea;
    if (b.width >= 600 && b.height >= 500 && b.x < area.x + area.width && b.y < area.y + area.height) return b;
  } catch {}
  return { width: 1280, height: 860 };
}
function saveBounds(){ try { if (win && !win.isMinimized() && !win.isFullScreen()) fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getBounds(), max: win.isMaximized() })); } catch {} }

// ---------------------------------------------------------------- 창
function createWindow(){
  const b = loadBounds();
  win = new BrowserWindow({
    ...b, minWidth: 420, minHeight: 560, show: false, title: "SharPrompt",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#07141F" : "#F4F7FA",
    icon: IS_MAC ? undefined : path.join(__dirname, "build", "icon.png"),
    autoHideMenuBar: !IS_MAC,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, plugins: true }
  });
  if (b.max) win.maximize();
  win.once("ready-to-show", () => win.show());
  ["resize", "move", "close"].forEach(ev => win.on(ev, saveBounds));
  win.on("closed", () => { win = null; });

  const wc = win.webContents;
  wc.setUserAgent(wc.getUserAgent().replace(/\s*Electron\/\S+/, "") + ` SharPromptDesktop/${app.getVersion()} (${IS_MAC ? "macOS" : "Windows"})`);
  wc.setWindowOpenHandler(({ url }) => {
    // 빈 창(PDF 미리보기 등)은 앱 창으로, 앱 화면은 같은 창 규칙, 그 밖은 브라우저
    if (url === "about:blank" || url === "") return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true } } };
    if (classify(url) === "allow") { wc.loadURL(url); return { action: "deny" }; }
    openExternal(url); return { action: "deny" };
  });
  wc.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3) return;      // -3 = 사용자가 멈춤/다른 곳으로 이동
    win.loadFile(path.join(__dirname, "offline.html"), { query: { u: url && url.startsWith(ORIGIN) ? url : SITE + "/app" } });
  });
  wc.on("context-menu", (_e, p) => {
    const items = [];
    if (p.misspelledWord && p.dictionarySuggestions.length) {
      p.dictionarySuggestions.slice(0, 5).forEach(s => items.push({ label: s, click: () => wc.replaceMisspelling(s) }));
      items.push({ type: "separator" });
    }
    if (p.isEditable) items.push({ role: "undo", label: "실행 취소" }, { role: "redo", label: "다시 실행" }, { type: "separator" }, { role: "cut", label: "잘라내기" }, { role: "copy", label: "복사" }, { role: "paste", label: "붙여넣기" }, { role: "selectAll", label: "모두 선택" });
    else if (p.selectionText) items.push({ role: "copy", label: "복사" });
    if (p.linkURL && /^https?:/.test(p.linkURL)) items.push({ type: "separator" }, { label: "브라우저에서 열기", click: () => openExternal(p.linkURL) }, { label: "링크 주소 복사", click: () => require("electron").clipboard.writeText(p.linkURL) });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  // 파일 받기(PPTX·PDF·이미지): 저장 위치를 묻는다 (Chromium 기본 동작) — 다운로드 폴더를 기본으로
  session.defaultSession.on("will-download", (_e, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
  });

  const first = pendingUrl; pendingUrl = null;
  win.loadURL(SITE + "/app");
  if (first) wc.once("did-finish-load", () => handleDeepLink(first));
}

// ---------------------------------------------------------------- 화면 ↔ 앱 (preload 가 SPDesktop 으로 노출)
const fromSite = e => { try { return new URL(e.senderFrame.url).origin === ORIGIN; } catch { return false; } };
ipcMain.handle("sp:info", e => fromSite(e) ? { version: app.getVersion(), platform: IS_MAC ? "macos" : "windows" } : null);
ipcMain.handle("sp:beginLogin", e => {
  if (!fromSite(e)) return false;
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  login = { verifier, at: Date.now() };
  shell.openExternal(`${SITE}/login?desktop=${challenge}`);
  return true;
});
ipcMain.handle("sp:takeHandoff", e => {
  if (!fromSite(e) || !handoff || !login) return null;
  const out = { code: handoff.code, verifier: login.verifier };
  if (Date.now() - handoff.at > 10 * 60e3) { handoff = null; return null; }
  handoff = null; login = null;
  return out;
});
ipcMain.handle("sp:openExternal", (e, url) => {
  if (!fromSite(e) || typeof url !== "string") return false;
  let u; try { u = new URL(url, SITE); } catch { return false; }
  openExternal(u.href); return true;
});

// ---------------------------------------------------------------- 메뉴
function buildMenu(){
  const go = p => () => win && win.loadURL(SITE + p);
  const web = p => () => openExternal(SITE + p);
  const tpl = [
    ...(IS_MAC ? [{ label: "SharPrompt", submenu: [
      { role: "about", label: "SharPrompt 정보" }, { type: "separator" },
      { label: "요금제·결제 (브라우저)", click: web("/pricing") }, { type: "separator" },
      { role: "services", label: "서비스" }, { type: "separator" },
      { role: "hide", label: "SharPrompt 가리기" }, { role: "hideOthers", label: "기타 가리기" }, { role: "unhide", label: "모두 보기" }, { type: "separator" },
      { role: "quit", label: "SharPrompt 종료" }] }] : []),
    { label: "파일", submenu: [
      { label: "첨삭", accelerator: "CmdOrCtrl+1", click: go("/app") },
      { label: "기록", accelerator: "CmdOrCtrl+2", click: go("/history") },
      { label: "계정", accelerator: "CmdOrCtrl+3", click: go("/account") },
      { type: "separator" },
      IS_MAC ? { role: "close", label: "창 닫기" } : { role: "quit", label: "끝내기" }] },
    { label: "편집", submenu: [
      { role: "undo", label: "실행 취소" }, { role: "redo", label: "다시 실행" }, { type: "separator" },
      { role: "cut", label: "잘라내기" }, { role: "copy", label: "복사" }, { role: "paste", label: "붙여넣기" },
      { role: "pasteAndMatchStyle", label: "서식 없이 붙여넣기" }, { role: "selectAll", label: "모두 선택" }] },
    { label: "보기", submenu: [
      { role: "reload", label: "새로 고침" }, { type: "separator" },
      { role: "resetZoom", label: "실제 크기" }, { role: "zoomIn", label: "확대" }, { role: "zoomOut", label: "축소" }, { type: "separator" },
      { role: "togglefullscreen", label: "전체 화면" },
      ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }])] },
    { label: "창", submenu: [{ role: "minimize", label: "최소화" }, { role: "zoom", label: "확대/축소" }, ...(IS_MAC ? [{ type: "separator" }, { role: "front", label: "모두 앞으로 가져오기" }] : [])] },
    { label: "도움말", submenu: [
      { label: "사용 가이드", click: go("/guide") },
      { label: "기능 제안·문의", click: go("/feedback") },
      { type: "separator" },
      { label: "웹사이트 열기", click: web("/") },
      { label: "요금제·결제 (브라우저)", click: web("/pricing") },
      { label: "업데이트 확인", click: () => checkUpdate(true) },
      ...(IS_MAC ? [] : [{ type: "separator" }, { label: `SharPrompt ${app.getVersion()}`, enabled: false }])] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

// ---------------------------------------------------------------- 새 버전 확인 (웹의 /desktop.json)
// 화면은 웹에서 바로 바뀌므로 앱을 다시 까는 일은 드물다. 껍데기(이 파일)가 바뀔 때만 안내한다.
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate(manual){
  try {
    const r = await fetch(SITE + "/desktop.json", { cache: "no-store" });
    const j = await r.json();
    const latest = String(j.version || "");
    if (latest && newer(latest, app.getVersion())) {
      const { response } = await dialog.showMessageBox(win, { type: "info", buttons: ["받으러 가기", "나중에"], defaultId: 0, cancelId: 1, message: `새 버전 ${latest} 이 나왔습니다.`, detail: (j.notes || "") + "\n지금 버전: " + app.getVersion() });
      if (response === 0) openExternal(SITE + "/#download");
    } else if (manual) {
      dialog.showMessageBox(win, { type: "info", buttons: ["확인"], message: "최신 버전입니다.", detail: "SharPrompt " + app.getVersion() });
    }
  } catch { if (manual) dialog.showMessageBox(win, { type: "warning", buttons: ["확인"], message: "업데이트를 확인하지 못했습니다.", detail: "인터넷 연결을 확인해 주세요." }); }
}

// ---------------------------------------------------------------- 시작
app.setAboutPanelOptions?.({ applicationName: "SharPrompt", applicationVersion: app.getVersion(), copyright: "© JCurve Partners", website: SITE });
app.whenReady().then(() => {
  // 다른 사이트로 가는 권한 요청(카메라·위치 등)은 모두 거절. 알림만 허용(슬라이드 완료 알림)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    let ok = false; try { ok = new URL(details.requestingUrl).origin === ORIGIN && ["notifications", "clipboard-sanitized-write", "fullscreen"].includes(perm); } catch {}
    cb(ok);
  });
  buildMenu();
  createWindow();
  if (!IS_MAC) { const url = process.argv.find(a => a.startsWith(SCHEME + "://")); if (url) win.webContents.once("did-finish-load", () => handleDeepLink(url)); }
  setTimeout(() => checkUpdate(false), 8000);
  app.on("activate", () => { if (!win) createWindow(); else win.show(); });
});
app.on("window-all-closed", () => { if (!IS_MAC) app.quit(); });
app.on("web-contents-created", (_e, contents) => {
  // 모든 창(PDF 미리보기 창 포함)에 같은 주소 규칙. 메인 창은 createWindow 에서 새 창 규칙을 다시 정한다.
  const guard = (e, url) => { if (url.startsWith("blob:" + ORIGIN)) return; const c = classify(url); if (c !== "allow") { e.preventDefault(); if (c === "external") openExternal(url); } };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("will-attach-webview", e => e.preventDefault());
  contents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: "deny" }; });
});
