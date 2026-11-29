/* ============================================================
   Theme — dark / light toggle (settings me save hota hai)
   Dark  → Sun icon  (tap par light)
   Light → Moon icon (tap par dark)
   ============================================================ */

import { Store } from "./store.js";

export function currentTheme() {
  return Store.state?.settings?.theme === "light" ? "light" : "dark";
}

export function applyTheme(theme = currentTheme()) {
  const mode = theme === "light" ? "light" : "dark";
  if (typeof document === "undefined") return mode;

  document.documentElement.dataset.theme = mode;

  const btn = document.getElementById("themeBtn");
  if (btn) {
    const use = btn.querySelector("use");
    if (use) use.setAttribute("href", mode === "light" ? "#i-moon" : "#i-sun");
    const label = mode === "light" ? "Dark theme" : "Light theme";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
  }

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", mode === "light" ? "#F4F7FA" : "#080A0D");
  return mode;
}

export function toggleTheme() {
  const next = currentTheme() === "light" ? "dark" : "light";
  Store.state.settings.theme = next;
  Store.flush();
  return applyTheme(next);
}

export function initTheme() {
  return applyTheme(currentTheme());
}
