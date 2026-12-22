// 앱 안내창(새 버전·정보). 버튼 번호를 돌려준다. 0 = 주 버튼, -1 = Esc 로 닫음
SPShell.on(d => {
  if (!d.dialog) return;
  document.documentElement.lang = d.lang;
  document.getElementById("h").textContent = d.title;
  document.getElementById("p").textContent = d.body;
  const row = document.getElementById("row"); row.textContent = "";
  d.buttons.forEach((label, i) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.className = i ? "btn" : "btn btn-primary"; b.onclick = () => SPShell.send("answer", i);
    if (i) row.prepend(b); else { row.append(b); b.focus({ focusVisible: false }); }
  });
});
addEventListener("keydown", e => { if (e.key === "Escape") SPShell.send("answer", -1); });
SPShell.send("ready");
