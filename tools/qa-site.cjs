// 화면 점검용 가짜 사이트: 새 버전 안내창을 띄워 보려고 desktop.json 에 높은 버전을 준다 (qa.yml 에서만 씀)
require("http").createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  if (p === "/desktop.json") { r.setHeader("content-type", "application/json"); return r.end(JSON.stringify({ version: "9.9.9", notes: "점검용 안내입니다.", notes_en: "QA notice." })); }
  r.setHeader("content-type", "text/html; charset=utf-8");
  r.end(`<!doctype html><html lang="ko"><script>localStorage.setItem("sp_theme","${process.argv[2] || "dark"}");document.documentElement.dataset.theme="${process.argv[2] || "dark"}"</script><body style="margin:0;background:${process.argv[2] === "light" ? "#E9F0F6" : "#051C2C"}"></body></html>`);
}).listen(8123);
