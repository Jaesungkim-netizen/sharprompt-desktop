// 자동 업데이트 점검: 설치된 옛 버전 앱을 켜서 새 버전을 받고, 막대의 버튼 → '다시 시작'을 눌러 새 버전으로 다시 켜지는지 본다.
// node tools/qa-update.cjs <앱 실행 파일> <새 설치 파일이 있는 폴더> <새 버전>
// 옛 버전은 받는 곳이 http://localhost:8124 인 점검용 빌드여야 한다(qa.yml). 안내는 실제 www.sharprompt.com/desktop.json 을 읽는다.
const http = require("http"), fs = require("fs"), path = require("path"), { spawn, execSync } = require("child_process");
const [exe, dir, want] = process.argv.slice(2), PORT = 9333, mac = process.platform === "darwin";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = n => { try { execSync(mac ? `screencapture -x shots/mac-${n}.png` : `powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('shots/win-${n}.png')"`); } catch (e) { console.log("그림 실패", e.message); } };
http.createServer((q, r) => {
  const f = path.join(dir, path.basename(new URL(q.url, "http://x").pathname)); console.log("받기", q.url, q.headers.range || "");
  if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-length", fs.statSync(f).size); fs.createReadStream(f).pipe(r);
}).listen(8124);
async function evalIn(page, js){      // 앱 안 화면(shell.html·dialog.html)에서 실행
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.url.endsWith(page)); if (!t) return null;
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  const out = new Promise(ok => { ws.onmessage = m => ok(JSON.parse(m.data).result?.result?.value ?? null); });
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: js } }));
  const v = await Promise.race([out, sleep(5000).then(() => null)]); ws.close(); return v;
}
async function until(what, sec, fn){ for (const end = Date.now() + sec * 1e3; Date.now() < end; await sleep(1000)) { const v = await fn().catch(() => null); if (v) { console.log("확인:", what, "→", v); return v; } } shot("update-fail"); try { console.log("그때 버전", version(), "실행 중", running()); } catch {} throw new Error("시간 초과: " + what); }
const version = () => mac ? execSync(`defaults read "${path.resolve(exe, "../../Info.plist")}" CFBundleShortVersionString`).toString().trim() : execSync(`powershell -NoProfile -Command "(Get-Item '${exe}').VersionInfo.ProductVersion"`).toString().trim().split(".").slice(0, 3).join(".");      // 1.2.0.0 → 1.2.0
const running = () => { try { return execSync(mac ? "pgrep -x SharPrompt" : 'tasklist /FI "IMAGENAME eq SharPrompt.exe" /NH').toString().match(/\d+/)?.[0]; } catch { return null; } };
(async () => {
  const before = version(); console.log("지금 버전", before); if (before === want) throw new Error("이미 새 버전");
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, "--remote-allow-origins=*", ...(mac ? ["-AppleLanguages", "(ko)"] : ["--lang=ko"])], { detached: true, stdio: "ignore" }); child.unref();
  await until("막대 버튼", 180, () => evalIn("shell.html", "(b=>b.hidden?null:b.textContent)(document.getElementById('update'))"));
  await sleep(1000); shot("11-update-button");
  if (!/^새 버전/.test(await evalIn("shell.html", "document.getElementById('update').textContent"))) throw new Error("버튼 글자");
  await evalIn("shell.html", "document.getElementById('update').click()");
  await until("안내창", 15, () => evalIn("dialog.html", "/준비됐습니다/.test(document.body.innerText)&&document.body.innerText"));
  await sleep(1000); shot("12-update-ready");
  const pid = running(); await evalIn("dialog.html", "document.querySelector('.btn-primary').click()");
  await until("새 버전으로 바뀜", 180, async () => version() === want && want);
  await until("앱이 다시 켜짐", 90, async () => { const p = running(); return p && p !== pid && p; });
  await sleep(12000); shot("13-updated"); console.log("자동 업데이트 통과", before, "→", want); process.exit(0);
})().catch(e => { console.error("::error::" + e.message); process.exit(1); });
