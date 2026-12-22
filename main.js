// SharPrompt 데스크톱 앱 (맥·윈도우)
// 첨삭·슬라이드·기록·계정은 앱에서, 결제는 웹에서.
//
// 앱은 www.sharprompt.com 의 앱 화면(/app·/history·/account·/guide·/feedback·/login)을 창 안에 띄운다.
// 화면 코드는 웹과 같아서 웹을 배포하면 앱도 같이 바뀐다(앱을 다시 깔 필요 없음).
// 앱 안에 들어 있는 화면은 ui/ 네 가지: 창 틀·시작(shell) · 오프라인(offline) · 안내창(dialog). 색·글꼴은 웹 디자인과 같다.
// 창 = shell.html(위 40px 막대 + 시작 화면) 위에 사이트 화면(site)을 얹은 구조.
// 그 밖의 주소(요금제·결제·소개·블로그·약관 등)는 앱 안에서 열지 않고 기본 브라우저로 넘긴다 → 결제는 항상 웹에서.
// 로그인: 비밀번호 로그인은 앱 안에서, Google·이메일 링크 로그인은 브라우저에서 하고 sharprompt:// 로 돌아온다
//   (PKCE: verifier 는 이 프로세스 밖으로 나가지 않는다. 서버 쪽은 supabase/functions/desktop-auth).

const { app, BrowserWindow, WebContentsView, Menu, shell, ipcMain, net, session, nativeTheme, screen } = require("electron");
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

let win = null;                  // 창 (창 틀·시작 화면)
let site = null;                 // 그 안의 www.sharprompt.com 화면 (WebContentsView)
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
      nav("/login?desktop_return=1");
    }
  } else if (kind === "open") {
    const p = u.searchParams.get("path") || "/app";
    if (IN_APP.test(p.split(/[?#]/)[0])) nav(p);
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
    if (b.width >= 420 && b.height >= 500 && b.x < area.x + area.width && b.y < area.y + area.height) return b;
  } catch {}
  return { width: 1280, height: 860 };
}
function saveBounds(){ try { if (win && !win.isMinimized() && !win.isFullScreen()) fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getBounds(), max: win.isMaximized() })); } catch {} }

// ---------------------------------------------------------------- 모양 (테마·언어)
// 웹에서 고른 테마(계정 › 화면 테마)와 언어를 preload 가 알려 준다. 다음에 켤 때 첫 화면부터 맞도록 파일에 적어 둔다.
const BAR = 40;
const lookFile = () => path.join(app.getPath("userData"), "look.json");
let look = { source: "system", lang: "" };
const EN = () => look.lang ? look.lang !== "ko" : !/^ko/i.test(app.getLocale() || "ko");
const L = (ko, en) => EN() ? en : ko;
const colors = () => nativeTheme.shouldUseDarkColors ? { bg: "#051C2C", ink: "#B9CCDB", dim: "#031621" } : { bg: "#E9F0F6", ink: "#3C5468", dim: "#96A1AC" };   // dim = 안내창이 떠서 어두워진 막대
function loadLook(){
  try { const j = JSON.parse(fs.readFileSync(lookFile(), "utf8")); if (["system", "dark", "light"].includes(j.source)) look.source = j.source; if (/^[a-z]{2}$/.test(j.lang)) look.lang = j.lang; } catch {}
  nativeTheme.themeSource = look.source;
}
function setLook(j){
  const theme = j.theme === "light" || j.theme === "dark" ? j.theme : "";
  const next = {
    source: j.mode === "dark" || j.mode === "light" ? j.mode : j.mode === "auto" && theme ? theme : "system",   // auto = 시간대별(웹이 정한 값)
    lang: /^[a-z]{2}/.test(j.lang) ? j.lang.slice(0, 2) : look.lang
  };
  if (next.source === look.source && next.lang === look.lang) return;
  const relabel = next.lang !== look.lang;
  look = next;
  if (nativeTheme.themeSource !== look.source) nativeTheme.themeSource = look.source;
  if (relabel) buildMenu();
  try { fs.writeFileSync(lookFile(), JSON.stringify(look)); } catch {}
  paint(); pushState();
}
function paint(){
  if (!win) return;
  const c = colors();
  win.setBackgroundColor(c.bg);
  if (site) site.setBackgroundColor(c.bg);
  if (!IS_MAC) try { win.setTitleBarOverlay({ color: dlg ? c.dim : c.bg, symbolColor: c.ink, height: BAR - 1 }); } catch {}
}
nativeTheme.on("updated", paint);

// ---------------------------------------------------------------- 창 틀 ↔ 앱
const PAGE = { app: ["만들기", "Create"], history: ["기록", "History"], account: ["내 계정", "Account"], guide: ["사용 가이드", "Guide"], feedback: ["기능 제안", "Feedback"], login: ["로그인", "Sign in"], admin: ["관리", "Admin"] };
function pageTitle(){
  let p = ""; try { const u = new URL(site.webContents.getURL()); if (u.origin === ORIGIN) p = (IN_APP.exec(u.pathname) || [])[1] || ""; } catch {}
  return PAGE[p] ? L(...PAGE[p]) : "SharPrompt";
}
function pushState(){
  if (!win || !site) return;
  win.webContents.send("sh:state", {
    mac: IS_MAC, full: win.isFullScreen(), focus: win.isFocused() || site.webContents.isFocused(), lang: EN() ? "en" : "ko", title: pageTitle(), back: site.webContents.navigationHistory.canGoBack(),
    update: upd && upd.state !== "loading" ? L("새 버전 ", "Update to ") + upd.version : "",
    t: { tag: L("전략가의 AI 프롬프트 첨삭", "Your strategist's AI prompt editor"), loading: L("여는 중", "Opening"), menu: L("메뉴", "Menu"), back: L("뒤로", "Back"), reload: L("새로 고침", "Reload") }
  });
}
function layout(){
  if (!win) return;
  const { width, height } = win.getContentBounds(), top = win.isFullScreen() ? 0 : BAR;
  if (site) site.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  if (dlg) dlg.view.setBounds({ x: 0, y: 0, width, height });
}
function nav(p){ if (site) site.webContents.loadURL(SITE + p); }
function reload(){ if (site) { if (site.webContents.getURL().startsWith("file:")) site.webContents.executeJavaScript("go()").catch(() => {}); else site.webContents.reload(); } }
function zoom(d){ if (site) { const w = site.webContents; w.setZoomLevel(d ? Math.max(-4, Math.min(5, w.getZoomLevel() + d)) : 0); } }
function popMenu(){ if (win && !dlg) Menu.getApplicationMenu()?.popup({ window: win, x: 8, y: win.isFullScreen() ? 8 : BAR - 2 }); }
ipcMain.on("sp:look", (e, j) => { if (site && e.sender === site.webContents && fromSite(e) && j && typeof j === "object") setLook(j); });
ipcMain.on("sh:cmd", (e, cmd, arg) => {
  if (dlg && e.sender === dlg.view.webContents) {
    if (cmd === "ready") { e.sender.send("sh:state", dlg.data); e.sender.focus(); }
    else if (cmd === "answer") closeDialog(arg);
    return;
  }
  if (!win || e.sender !== win.webContents) return;
  if (cmd === "ready") pushState();
  else if (cmd === "menu") popMenu();
  else if (cmd === "back" && site) site.webContents.navigationHistory.goBack();
  else if (cmd === "reload") reload();
  else if (cmd === "update") askUpdate();
});

// ---------------------------------------------------------------- 안내창 (새 버전·정보): 창 안에 같은 디자인으로 띄운다
let dlg = null;                  // { view, data, done }
function showDialog(title, body, buttons){
  if (!win) createWindow();
  if (dlg) closeDialog(-1);
  return new Promise(done => {
    const view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, "ui", "preload.js"), contextIsolation: true, sandbox: true, transparent: true } });
    view.setBackgroundColor("#00000000");
    dlg = { view, done, data: { dialog: true, lang: EN() ? "en" : "ko", title, body, buttons } };
    win.contentView.addChildView(view); layout(); paint();
    view.webContents.loadFile(path.join(__dirname, "ui", "dialog.html"));
    if (win.isMinimized()) win.restore();
  });
}
function closeDialog(n){
  const d = dlg; if (!d) return; dlg = null;
  if (win) { win.contentView.removeChildView(d.view); paint(); if (site) site.webContents.focus(); }
  d.view.webContents.close(); d.done(typeof n === "number" ? n : -1);
}

// ---------------------------------------------------------------- 창
function createWindow(){
  const b = loadBounds(), c = colors();
  win = new BrowserWindow({
    ...b, minWidth: 420, minHeight: 560, show: false, title: "SharPrompt",
    backgroundColor: c.bg, icon: IS_MAC ? undefined : path.join(__dirname, "ui", "icon.png"),
    titleBarStyle: "hidden", ...(IS_MAC ? { trafficLightPosition: { x: 14, y: 13 } } : { titleBarOverlay: { color: c.bg, symbolColor: c.ink, height: BAR - 1 } }),
    webPreferences: { preload: path.join(__dirname, "ui", "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  if (b.max) win.maximize();
  win.once("ready-to-show", () => win.show());
  ["resize", "move", "close"].forEach(ev => win.on(ev, saveBounds));
  ["resize", "enter-full-screen", "leave-full-screen", "maximize", "unmaximize", "restore"].forEach(ev => win.on(ev, () => { layout(); pushState(); }));
  ["focus", "blur"].forEach(ev => win.on(ev, () => setTimeout(pushState, 30)));
  win.on("focus", () => { if (dlg) dlg.view.webContents.focus(); else if (site) site.webContents.focus(); });
  const v = site = new WebContentsView({ webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, plugins: true } });
  win.on("closed", () => { const d = dlg; dlg = null; win = null; site = null; v.webContents.close(); if (d) { d.view.webContents.close(); d.done(-1); } });
  win.webContents.loadFile(path.join(__dirname, "ui", "shell.html"));
  site.setBackgroundColor(c.bg);

  const wc = site.webContents;
  wc.setUserAgent(wc.getUserAgent().replace(/\s*Electron\/\S+/, "") + ` SharPromptDesktop/${app.getVersion()} (${IS_MAC ? "macOS" : "Windows"})`);
  // 시작 화면은 사이트가 그려질 준비가 되면 걷는다 (빈 화면이 번쩍이지 않게)
  let shown = false;
  const reveal = () => { if (shown || !win || site !== v) return; shown = true; win.contentView.addChildView(v, 0); layout(); if (!dlg) wc.focus(); };
  wc.on("dom-ready", () => {
    // 윈도우의 두꺼운 기본 스크롤 막대를 화면 색에 맞춰 얇게 (맥은 원래 겹쳐 뜨는 막대라 그대로)
    if (!IS_MAC) wc.insertCSS("*{scrollbar-width:thin;scrollbar-color:var(--line-2,#8BA5B9) transparent}").catch(() => {});
    setTimeout(reveal, 350);
  });
  ["did-navigate", "did-navigate-in-page", "did-finish-load"].forEach(ev => wc.on(ev, pushState));
  // 윈도우: 메뉴 막대를 숨긴 대신 왼쪽 Alt 를 눌렀다 떼거나 F10 이면 메뉴가 열린다 (오른쪽 Alt 는 한/영 키라 제외)
  if (!IS_MAC) {
    let alt = false;
    wc.on("before-input-event", (e, i) => {
      if (i.type === "keyDown") { alt = i.code === "AltLeft" && !i.control && !i.shift; if (i.key === "F10" && !i.shift) { e.preventDefault(); popMenu(); } }
      else if (i.type === "keyUp" && i.code === "AltLeft" && alt) { alt = false; popMenu(); }
    });
  }
  wc.setWindowOpenHandler(({ url }) => {
    // 빈 창(PDF 미리보기 등)은 앱 창으로, 앱 화면은 같은 창 규칙, 그 밖은 브라우저
    if (url === "about:blank" || url === "") return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: IS_MAC ? undefined : path.join(__dirname, "ui", "icon.png"), webPreferences: { sandbox: true, contextIsolation: true } } };
    if (classify(url) === "allow") { wc.loadURL(url); return { action: "deny" }; }
    openExternal(url); return { action: "deny" };
  });
  wc.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (!isMain || code === -3) return;      // -3 = 사용자가 멈춤/다른 곳으로 이동
    wc.loadFile(path.join(__dirname, "ui", "offline.html"), { query: { u: url && url.startsWith(ORIGIN) ? url : SITE + "/app", lang: EN() ? "en" : "ko", down: net.isOnline() ? "1" : "0" } });
  });
  wc.on("context-menu", (_e, p) => {
    const items = [];
    if (p.misspelledWord && p.dictionarySuggestions.length) {
      p.dictionarySuggestions.slice(0, 5).forEach(s => items.push({ label: s, click: () => wc.replaceMisspelling(s) }));
      items.push({ type: "separator" });
    }
    if (p.isEditable) items.push({ role: "undo", label: L("실행 취소", "Undo") }, { role: "redo", label: L("다시 실행", "Redo") }, { type: "separator" }, { role: "cut", label: L("잘라내기", "Cut") }, { role: "copy", label: L("복사", "Copy") }, { role: "paste", label: L("붙여넣기", "Paste") }, { role: "selectAll", label: L("모두 선택", "Select All") });
    else if (p.selectionText) items.push({ role: "copy", label: L("복사", "Copy") });
    if (p.linkURL && /^https?:/.test(p.linkURL)) items.push({ type: "separator" }, { label: L("브라우저에서 열기", "Open in Browser"), click: () => openExternal(p.linkURL) }, { label: L("링크 주소 복사", "Copy Link"), click: () => require("electron").clipboard.writeText(p.linkURL) });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  const first = pendingUrl; pendingUrl = null;
  nav("/app");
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
// 확대·새로 고침은 role 을 쓰면 창 틀에 걸리므로 사이트 화면(site)에 직접 건다.
function buildMenu(){
  const go = p => () => { if (!win) createWindow(); nav(p); };
  const web = p => () => openExternal(SITE + p);
  const sep = { type: "separator" };
  const tpl = [
    ...(IS_MAC ? [{ label: "SharPrompt", submenu: [
      { label: L("SharPrompt 정보", "About SharPrompt"), click: about }, { label: L("업데이트 확인", "Check for Updates"), click: () => checkUpdate(true) }, sep,
      { label: L("요금제·결제 (브라우저)", "Plans & Billing (browser)"), click: web("/pricing") }, sep,
      { role: "services", label: L("서비스", "Services") }, sep,
      { role: "hide", label: L("SharPrompt 가리기", "Hide SharPrompt") }, { role: "hideOthers", label: L("기타 가리기", "Hide Others") }, { role: "unhide", label: L("모두 보기", "Show All") }, sep,
      { role: "quit", label: L("SharPrompt 종료", "Quit SharPrompt") }] }] : []),
    { label: L("파일", "File"), submenu: [
      { label: L("만들기", "Create"), accelerator: "CmdOrCtrl+1", click: go("/app") },
      { label: L("기록", "History"), accelerator: "CmdOrCtrl+2", click: go("/history") },
      { label: L("내 계정", "Account"), accelerator: "CmdOrCtrl+3", click: go("/account") }, sep,
      IS_MAC ? { role: "close", label: L("창 닫기", "Close Window") } : { role: "quit", label: L("끝내기", "Exit") }] },
    { label: L("편집", "Edit"), submenu: [
      { role: "undo", label: L("실행 취소", "Undo") }, { role: "redo", label: L("다시 실행", "Redo") }, sep,
      { role: "cut", label: L("잘라내기", "Cut") }, { role: "copy", label: L("복사", "Copy") }, { role: "paste", label: L("붙여넣기", "Paste") },
      { role: "pasteAndMatchStyle", label: L("서식 없이 붙여넣기", "Paste Without Formatting") }, { role: "selectAll", label: L("모두 선택", "Select All") }] },
    { label: L("보기", "View"), submenu: [
      { label: L("뒤로", "Back"), accelerator: IS_MAC ? "Cmd+[" : "Alt+Left", click: () => site && site.webContents.navigationHistory.goBack() },
      { label: L("새로 고침", "Reload"), accelerator: "CmdOrCtrl+R", click: reload }, sep,
      { label: L("실제 크기", "Actual Size"), accelerator: "CmdOrCtrl+0", click: () => zoom(0) },
      { label: L("확대", "Zoom In"), accelerator: "CmdOrCtrl+Plus", click: () => zoom(.5) }, { label: L("확대", "Zoom In"), accelerator: "CmdOrCtrl+=", visible: false, acceleratorWorksWhenHidden: true, click: () => zoom(.5) },
      { label: L("축소", "Zoom Out"), accelerator: "CmdOrCtrl+-", click: () => zoom(-.5) }, sep,
      { role: "togglefullscreen", label: L("전체 화면", "Full Screen") },
      ...(app.isPackaged ? [] : [{ label: "DevTools", accelerator: "CmdOrCtrl+Shift+I", click: () => site && site.webContents.toggleDevTools() }])] },
    { label: L("창", "Window"), submenu: [{ role: "minimize", label: L("최소화", "Minimize") }, IS_MAC ? { role: "zoom", label: L("확대/축소", "Zoom") } : { label: L("최대화", "Maximize"), click: () => win && (win.isMaximized() ? win.unmaximize() : win.maximize()) }, ...(IS_MAC ? [sep, { role: "front", label: L("모두 앞으로 가져오기", "Bring All to Front") }] : [])] },
    { label: L("도움말", "Help"), submenu: [
      { label: L("사용 가이드", "Guide"), click: go("/guide") },
      { label: L("기능 제안·문의", "Feedback & Support"), click: go("/feedback") }, sep,
      { label: L("웹사이트 열기", "Open Website"), click: web("/") },
      { label: L("요금제·결제 (브라우저)", "Plans & Billing (browser)"), click: web("/pricing") },
      ...(IS_MAC ? [] : [{ label: L("업데이트 확인", "Check for Updates"), click: () => checkUpdate(true) }, sep, { label: L("SharPrompt 정보", "About SharPrompt"), click: about }])] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}
const about = () => showDialog("SharPrompt " + app.getVersion(), L("전략가의 AI 프롬프트 첨삭\n화면은 늘 최신 웹과 같습니다.", "Your strategist's AI prompt editor\nThe screens always match the latest web version.") + "\n© JCurve Partners", [L("확인", "OK")]);

// ---------------------------------------------------------------- 새 버전 (웹의 /desktop.json → 자동 업데이트)
// 화면은 웹에서 바로 바뀌므로 앱을 다시 까는 일은 드물다. 껍데기(이 파일)가 바뀔 때만 새 버전이 나온다.
// /desktop.json 의 버전이 올라가면 GitHub Release 의 새 파일을 뒤에서 받고, 다 받으면 창 위 막대에 버튼을 띄운다.
// 누르면 다시 시작해 바꾸고, 안 누르면 앱을 끌 때 바꾼다. 쓰는 중에 저절로 다시 시작하지 않는다(만들던 덱이 멈춘다).
// 서명 없는 맥 빌드는 스스로 바꿀 수 없어서(macOS 제한) 예전처럼 받으러 가는 안내창을 띄운다.
const SELF_UPDATE = app.isPackaged && (!IS_MAC || require("./package.json").macSigned === true);
let upd = null;                  // { version, notes, state: "loading" | "ready" | "failed" }
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate(manual){
  let j;
  try { const r = await fetch(SITE + "/desktop.json", { cache: "no-store" }); if (!r.ok) throw 0; j = await r.json(); }
  catch { if (manual) showDialog(L("업데이트를 확인하지 못했습니다", "Couldn't check for updates"), L("인터넷 연결을 확인해 주세요.", "Please check your connection."), [L("확인", "OK")]); return; }
  const version = String(j.version || ""), now = app.getVersion();
  if (!/^\d+\.\d+\.\d+$/.test(version) || !newer(version, now)) { if (manual) showDialog(L("최신 버전입니다", "You're up to date"), "SharPrompt " + now, [L("확인", "OK")]); return; }
  const next = { version, notes: String((EN() ? j.notes_en : j.notes) || "").slice(0, 400), state: "loading" };
  if (!SELF_UPDATE) { if (manual || !upd) { upd = { ...next, state: "failed" }; pushState(); askUpdate(); } return; }
  if (!upd || upd.version !== version || upd.state === "failed") {
    upd = next; pushState();
    download().then(() => { next.state = "ready"; }, () => { next.state = "failed"; }).then(pushState);
  }
  if (!manual) return;
  if (upd.state === "loading") showDialog(L(`새 버전 ${version}을 받고 있습니다`, `Downloading version ${version}`), L("다 받으면 창 위쪽에 버튼이 나타납니다. 그동안 계속 쓰셔도 됩니다.", "A button will appear at the top of the window when it's ready. You can keep working."), [L("확인", "OK")]);
  else askUpdate();
}
async function download(){
  const { autoUpdater } = require("electron-updater");
  autoUpdater.autoDownload = false; autoUpdater.logger = null;
  const found = await autoUpdater.checkForUpdates();
  if (!found || !found.isUpdateAvailable) throw new Error("no update");
  // 맥은 받은 뒤 macOS 쪽(Squirrel)이 서명까지 확인해야 준비가 끝난다
  const native = IS_MAC ? new Promise((ok, no) => { const m = require("electron").autoUpdater; m.once("update-downloaded", ok); m.once("error", no); }) : null;
  await Promise.all([autoUpdater.downloadUpdate(), native]);
}
async function askUpdate(){
  const u = upd; if (!u || u.state === "loading") return;
  const notes = u.notes ? u.notes + "\n" : "", now = L("지금 버전: ", "Your version: ") + app.getVersion();
  if (u.state === "ready") {
    const n = await showDialog(L(`새 버전 ${u.version}이 준비됐습니다`, `Version ${u.version} is ready`), notes + L("다시 시작하면 바로 바뀝니다. 만드는 중인 슬라이드가 있으면 끝난 뒤에 눌러 주세요. 나중에를 누르면 앱을 끌 때 바뀝니다.", "Restart to update now. If slides are still being created, wait until they finish. Choose Later to update when you quit."), [L("다시 시작", "Restart"), L("나중에", "Later")]);
    if (n === 0) require("electron-updater").autoUpdater.quitAndInstall(true, true);
  } else {
    const n = await showDialog(L(`새 버전 ${u.version}이 나왔습니다`, `Version ${u.version} is available`), notes + now, [L("받으러 가기", "Download"), L("나중에", "Later")]);
    if (n === 0) openExternal(SITE + L("/#download", "/en#download"));
  }
}

// ---------------------------------------------------------------- 시작
if (process.platform === "win32") app.setAppUserModelId("ai.jcurvepartners.sharprompt");      // 알림에 앱 이름·아이콘이 나오게 (설치 바로 가기와 같은 값)
app.setAboutPanelOptions?.({ applicationName: "SharPrompt", applicationVersion: app.getVersion(), copyright: "© JCurve Partners", website: SITE });
app.whenReady().then(() => {
  // 다른 사이트로 가는 권한 요청(카메라·위치 등)은 모두 거절. 알림만 허용(슬라이드 완료 알림)
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    let ok = false; try { ok = new URL(details.requestingUrl).origin === ORIGIN && ["notifications", "clipboard-sanitized-write", "fullscreen"].includes(perm); } catch {}
    cb(ok);
  });
  // 파일 받기(PPTX·PDF·이미지): 저장 위치를 묻는다 (Chromium 기본 동작) — 다운로드 폴더를 기본으로
  session.defaultSession.on("will-download", (_e, item) => {
    item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
  });
  loadLook();
  buildMenu();
  createWindow();
  if (!IS_MAC) { const url = process.argv.find(a => a.startsWith(SCHEME + "://")); if (url) site.webContents.once("did-finish-load", () => handleDeepLink(url)); }
  setTimeout(() => checkUpdate(false), 8000);
  setInterval(() => checkUpdate(false), 6 * 3600e3);      // 며칠씩 켜 두는 경우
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
