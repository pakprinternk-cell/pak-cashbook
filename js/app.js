/* ============================================================
   PAK PRINTER — Cash Book
   App shell, routing, global bindings, sync wiring
   ============================================================ */

import { Store } from "./store.js";
import { $, $$, toast, closeTopSheet, anySheetOpen, icon } from "./ui.js";
import { hooks, ui, setRenderer, setTab } from "./runtime.js";
import { bootAuth, bindLockScreen, lockApp } from "./auth.js";
import { initTheme, toggleTheme } from "./theme.js";
import { updateChip, syncNow, scheduleSync, syncConfigured } from "./sync.js";
import { renderHome, bindHome } from "./views/home.js";
import { renderParties, bindParties, renderParty, bindParty } from "./views/parties.js";
import { renderReports, bindReports } from "./views/reports.js";
import { renderSettings, bindSettings } from "./views/settings.js";
import { openActionSheet } from "./views/entries.js";
import { openReminders, updateReminderBadge } from "./views/reminders.js";
import { initTaskReminders } from "./tasks.js";
import { renderOrders, bindOrders, renderOrder, bindOrder } from "./views/orders.js";
import { renderStock, bindStock, renderStockItem, bindStockItem } from "./views/stock.js";

let hiddenAt = 0;

/* ------------------------------------------------------------------ */
/*  routing / render                                                   */
/* ------------------------------------------------------------------ */
function syncTabbar() {
  $$(".tab").forEach((tab) => {
    const active = tab.dataset.tab === ui.tab;
    tab.classList.toggle("active", active);
    if (active) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
}

function render() {
  try {
    const view = $("#view") || $("#app");
    if (!view) return;

    let html = "";
    if (ui.tab === "home") html = renderHome();
    else if (ui.tab === "parties") html = renderParties();
    else if (ui.tab === "party") html = renderParty(ui.partyId);
    else if (ui.tab === "reports") html = renderReports();
    else if (ui.tab === "settings") html = renderSettings();
    else if (ui.tab === "orders") html = renderOrders();
    else if (ui.tab === "order") html = renderOrder(ui.orderId);
    else if (ui.tab === "stock") html = renderStock();
    else if (ui.tab === "stockitem") html = renderStockItem(ui.stockId);
    else html = renderHome();

    view.innerHTML = html;
    syncTabbar();

    if (ui.tab === "home") bindHome(view);
    else if (ui.tab === "parties") bindParties(view);
    else if (ui.tab === "party") bindParty(view);
    else if (ui.tab === "reports") bindReports(view);
    else if (ui.tab === "settings") bindSettings(view);
    else if (ui.tab === "orders") bindOrders(view);
    else if (ui.tab === "order") bindOrder(view, ui.orderId);
    else if (ui.tab === "stock") bindStock(view);
    else if (ui.tab === "stockitem") bindStockItem(view, ui.stockId);

    updateChip();
    updateReminderBadge();
  } catch (e) {
    console.error(e);
    showFatal(e);
  }
}

function startApp() {
  $("#lock")?.classList.add("hidden");
  $("#setup")?.classList.add("hidden");
  const boot = $("#boot");
  if (boot) {
    boot.classList.add("out", "gone");
    boot.classList.add("hidden");
  }
  $("#app")?.classList.remove("hidden");
  render();
  initTaskReminders();
  if (syncConfigured()) syncNow({ silent: true });
}

/* ------------------------------------------------------------------ */
/*  bindings                                                           */
/* ------------------------------------------------------------------ */
function onKey(e) {
  if (e.key === "Escape" && anySheetOpen()) {
    e.preventDefault();
    closeTopSheet();
  }
}

function onVis() {
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    Store.flush();
  } else if (document.visibilityState === "visible") {
    const lock = $("#lock");
    const appHidden = $("#app")?.classList.contains("hidden");
    if ((!lock || lock.classList.contains("hidden")) && !appHidden) {
      const mins = Store.state.settings.autoLockMinutes || 0;
      if (mins > 0 && hiddenAt && Date.now() - hiddenAt > mins * 60000) {
        lockApp();
        return;
      }
      render();
      updateReminderBadge();
      if (syncConfigured()) syncNow({ silent: true });
    }
  }
}

async function onBack(e) {
  if (anySheetOpen()) {
    e.preventDefault?.();
    history.pushState({ pp: 1 }, "");
    closeTopSheet();
    return;
  }
  if (ui.tab === "order") { history.pushState({ pp: 1 }, ""); setTab("orders"); return; }
  if (ui.tab === "stockitem") { history.pushState({ pp: 1 }, ""); setTab("stock"); return; }
  if (ui.tab === "party") { history.pushState({ pp: 1 }, ""); setTab("parties"); return; }
  if (ui.tab !== "home") { history.pushState({ pp: 1 }, ""); setTab("home"); return; }
}

function bindGlobal() {
  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const t = tab.dataset.tab;
      if (t === "new") openActionSheet();
      else setTab(t);
    });
  });

  const syncBtn = $("#syncChip");
  if (syncBtn) syncBtn.onclick = () => syncNow();

  const reminderBtn = $("#reminderBtn");
  if (reminderBtn) reminderBtn.onclick = () => openReminders();

  const themeBtn = $("#themeBtn");
  if (themeBtn) themeBtn.onclick = () => toggleTheme();

  window.addEventListener("keydown", onKey);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pagehide", () => Store.flush());

  try {
    history.replaceState({ pp: 1 }, "");
    history.pushState({ pp: 1 }, "");
    window.addEventListener("popstate", onBack);
  } catch {}
}

function showFatal(err) {
  try {
    const msg = err && (err.stack || err.message || String(err)) || "Unknown error";
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;inset:0;z-index:99999;background:#0b0f14;color:#f3f5f7;padding:18px;overflow:auto;font:13px/1.5 monospace;white-space:pre-wrap";
    box.textContent = "App error:\\n\\n" + msg;
    document.body.appendChild(box);
  } catch {}
}

window.addEventListener("error", (e) => showFatal(e.error || e.message));
window.addEventListener("unhandledrejection", (e) => showFatal(e.reason || e));

/* ------------------------------------------------------------------ */
/*  boot                                                               */
/* ------------------------------------------------------------------ */
async function boot() {
  Store.load();
  initTheme();
  hooks.startApp = startApp;
  hooks.lockApp = lockApp;

  setRenderer(render);
  Store.subscribe(() => {
    try {
      updateChip();
      updateReminderBadge();
    } catch (e) { showFatal(e); }
  });

  bindLockScreen();
  bindGlobal();

  try {
    await bootAuth();
  } catch (e) {
    console.error(e);
    showFatal(e);
  }
}

function pwa() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

boot();
pwa();
