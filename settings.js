/* Pengaturan: tema dan panel info. Berdiri sendiri, tidak bergantung pada Firebase. */
(function () {
  var root = document.documentElement;
  var sheet = document.getElementById("sheet");
  var panel = document.getElementById("panel");
  if (!sheet || !panel) return;
  var lastFocus = null;

  function getTheme() {
    try {
      var t = localStorage.getItem("inout.theme");
      return t === "light" || t === "dark" ? t : "system";
    } catch (e) { return "system"; }
  }

  function markTheme(t) {
    document.querySelectorAll("[data-theme-opt]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-theme-opt") === t ? "true" : "false");
    });
  }

  function applyTheme(t) {
    if (t === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", t);
    try {
      if (t === "system") localStorage.removeItem("inout.theme");
      else localStorage.setItem("inout.theme", t);
    } catch (e) {}
    markTheme(t);
  }

  function openSheet(trigger) {
    lastFocus = trigger || document.activeElement;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    panel.focus();
  }

  function closeSheet() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    document.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  markTheme(getTheme());

  document.querySelectorAll("[data-theme-opt]").forEach(function (b) {
    b.addEventListener("click", function () { applyTheme(b.getAttribute("data-theme-opt")); });
  });
  document.querySelectorAll("[data-open-settings]").forEach(function (b) {
    b.addEventListener("click", function () { openSheet(b); });
  });
  sheet.querySelectorAll("[data-close]").forEach(function (b) {
    b.addEventListener("click", closeSheet);
  });

  document.addEventListener("keydown", function (e) {
    if (sheet.hidden) return;
    if (e.key === "Escape") { closeSheet(); return; }
    if (e.key !== "Tab") return;
    var items = panel.querySelectorAll("button, a[href], summary, input, select");
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
})();
