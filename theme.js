/* TrioForge AI — dark/light theme.
   Loaded synchronously in <head> (external file, CSP script-src 'self')
   so the right theme paints first — no flash. First visit follows the
   device (prefers-color-scheme); the toggle choice is remembered. */
(function () {
  "use strict";
  var KEY = "tf-theme";
  function stored() {
    try {
      var t = localStorage.getItem(KEY);
      return t === "dark" || t === "light" ? t : null;
    } catch (e) { return null; }
  }
  function initial() {
    return stored() ||
      (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark" : "light");
  }
  document.documentElement.dataset.theme = initial();

  function sync() {
    var dark = document.documentElement.dataset.theme === "dark";
    var btn = document.getElementById("themeToggle");
    if (btn) {
      btn.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
      btn.setAttribute("aria-pressed", dark ? "true" : "false");
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0a1710" : "#0e3b2e");
  }

  document.addEventListener("DOMContentLoaded", function () {
    sync();
    var btn = document.getElementById("themeToggle");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.classList.add("theming");
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(KEY, next); } catch (e) { /* private mode */ }
      sync();
      setTimeout(function () {
        document.documentElement.classList.remove("theming");
      }, 400);
    });
    // Follow device changes only while the user has not chosen manually.
    if (window.matchMedia) {
      var mq = matchMedia("(prefers-color-scheme: dark)");
      var onChange = function (e) {
        if (!stored()) {
          document.documentElement.dataset.theme = e.matches ? "dark" : "light";
          sync();
        }
      };
      if (mq.addEventListener) mq.addEventListener("change", onChange);
    }
  });
})();
