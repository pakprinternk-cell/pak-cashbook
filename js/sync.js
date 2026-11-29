/* ============================================================
   Sync — local data  ⇄  Google Sheet (Free sync only)
   ------------------------------------------------------------
   APK/PWA mein Google sign-in nahi hai. Data aap ke apne Google
   account mein deploy kiye gaye Apps Script Web App ke zariye
   aap ki Drive mein save hota hai.
   ============================================================ */

import { Store } from "./store.js";
import * as AS from "./appsscript.js";
import { cloneState, mergeStates } from "./merge.js";
import { rerender } from "./runtime.js";
import { toast } from "./ui.js";

export const syncState = {
  busy: false,
  error: "",
  lastMessage: "",
};

let syncTimer = null;

/** Free sync (Apps Script URL + token) ready hai? */
export function syncConfigured() {
  return AS.scriptReady();
}

/* ---------------------------- status chip ---------------------------- */
export function setChip(kind, label) {
  const chip = document.getElementById("syncChip");
  const text = document.getElementById("syncLabel");
  if (!chip) return;
  chip.className = "sync-chip " + (kind || "");
  if (text) text.textContent = String(label || "Sync").slice(0, 22);
}

export function updateChip() {
  if (syncState.busy) return;
  const s = Store.state;
  if (!syncConfigured()) {
    setChip("", "Link Sheet");
    return;
  }
  const pending = Number(s.meta.changed || 0);
  if (pending > 0) {
    setChip("pending", pending > 99 ? "99+ pending" : `${pending} pending`);
  } else if (s.meta.lastSync) {
    setChip("ok", "Synced");
  } else {
    setChip("", "Sync");
  }
}

/* ---------------------------- disconnect ---------------------------- */
export function disconnectScript() {
  const s = Store.state;
  s.settings.scriptUrl = "";
  s.settings.scriptToken = "";
  s.settings.scriptSheetUrl = "";
  if (s.settings.syncMode === "script") s.settings.syncMode = "";
  s.meta.lastSync = 0;
  Store.save("account");
  updateChip();
}

/* ---------------------------- sync ---------------------------- */
export async function syncNow({ interactive = false, silent = false } = {}) {
  if (syncState.busy) return false;
  const s = Store.state;

  if (!navigator.onLine) {
    if (!silent) toast("Internet nahi hai — data phone mein safe hai", "err");
    updateChip();
    return false;
  }

  if (!AS.scriptReady()) {
    if (!silent) toast("Pehle Settings → Free sync set up karain", "err");
    updateChip();
    return false;
  }

  if (s.settings.syncMode !== "script") {
    s.settings.syncMode = "script";
    Store.save("account");
  }

  syncState.busy = true;
  syncState.error = "";
  setChip("busy", "Sheet check ho raha hai…");
  try {
    /* Pehle Sheet se data laain — purana phone data seedha push kar ke
       doosre device ki nayi entries mitaane se bachate hain. */
    const lastSync = Number(s.meta?.lastSync) || 0;
    const remote = cloneState(s);
    await AS.scriptPull(remote, (step) => setChip("busy", step));
    const merged = mergeStates(s, remote, { lastSync });

    await AS.scriptPush(merged, (step) => setChip("busy", step));
    Store.state = merged;
    Store.flush();
    Store.emit("sync");
    rerender();
    syncState.busy = false;
    updateChip();
    if (!silent) toast("Sheet ke sath data update ho gaya");
    return true;
  } catch (e) {
    console.warn("script sync failed", e);
    syncState.busy = false;
    syncState.error = e?.message || "Sync fail";
    setChip("err", "Retry");
    if (!silent) toast(syncState.error, "err", 4200);
    return false;
  }
}

/** debounce auto-sync after a change */
export function scheduleSync() {
  updateChip();
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    if (!navigator.onLine || !syncConfigured()) {
      updateChip();
      return;
    }
    syncNow({ silent: true, interactive: false });
  }, 2200);
}
