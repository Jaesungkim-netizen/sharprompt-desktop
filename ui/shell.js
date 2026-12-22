const $ = id => document.getElementById(id);
for (const id of ["menu", "back", "reload", "update"]) $(id).onclick = () => SPShell.send(id);
SPShell.on(s => {
  document.documentElement.lang = s.lang;
  document.body.className = [s.mac && "mac", s.full && "full", !s.focus && "blur", s.update && "upd"].filter(Boolean).join(" ");
  $("title").textContent = s.title;
  $("back").disabled = !s.back;
  $("update").textContent = s.update; $("update").hidden = !s.update;
  $("tag").textContent = s.t.tag;
  $("prog").setAttribute("aria-label", s.t.loading);
  for (const id of ["menu", "back", "reload"]) { $(id).title = s.t[id]; $(id).setAttribute("aria-label", s.t[id]); }
});
SPShell.send("ready");
