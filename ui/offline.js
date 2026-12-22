const q = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const online = q.get("down") === "1";      // 인터넷은 되는데 사이트를 열지 못한 경우
const en = q.get("lang") === "en";
if (en) document.documentElement.lang = "en";
const T = en ? { h: "You're offline", p: "SharPrompt creates edits and slides on our servers. Check your connection and try again.", r: "Try again",
  dh: "Couldn't open SharPrompt", dp: "The connection dropped or is slow. Please try again in a moment." }
  : { h: "인터넷에 연결되지 않았습니다", p: "SharPrompt는 첨삭과 슬라이드를 서버에서 만듭니다. 연결을 확인한 뒤 다시 시도해 주세요.", r: "다시 시도",
  dh: "SharPrompt를 열지 못했습니다", dp: "연결이 끊겼거나 느립니다. 잠시 뒤 다시 시도해 주세요." };
$("h").textContent = online ? T.dh : T.h; $("p").textContent = online ? T.dp : T.p; $("r").textContent = T.r;
const u = q.get("u") || "https://www.sharprompt.com/app";
const go = () => { if (u.startsWith("https://www.sharprompt.com/")) location.href = u; };
$("r").onclick = go; $("r").focus({ focusVisible: false });
addEventListener("online", go);
