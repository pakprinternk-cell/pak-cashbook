/* ============================================================
   Apps Script sync — free Google Sheet mirror without OAuth
   ------------------------------------------------------------
   Aap apne Google account mein aik chhota Apps Script deploy
   karte hain. App us ke URL par data bhejti hai, script aap ki
   Drive mein "Pak Printer Cash Book" Sheet update karta hai.
   Koi Client ID / Google sign-in zaroori nahi.
   ============================================================ */

import { Store } from "./store.js";
import { buildValues, applySheetImport } from "./sheets.js";

export function scriptConf() {
  const s = Store.state.settings;
  return {
    url: String(s.scriptUrl || "").trim(),
    token: String(s.scriptToken || "").trim(),
  };
}

export function scriptReady() {
  const c = scriptConf();
  return /^https?:\/\/\S+\/exec(?:\?\S*)?$/.test(c.url) && c.token.length >= 8;
}

export function scriptMode() {
  return Store.state.settings.syncMode === "script";
}

async function call(action, extra = {}) {
  const c = scriptConf();
  if (!scriptReady()) {
    throw new Error("Pehle Apps Script Web App URL aur token save karain.");
  }
  let res;
  try {
    res = await fetch(c.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token: c.token, action, ...extra }),
      redirect: "follow",
    });
  } catch (e) {
    throw new Error("Script se rabta nahi hua. Internet aur URL check karain.");
  }
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error("Script ka jawab ghalat aaya. Web App URL (…/exec) dobara check karain.");
  }
  if (!data || data.ok !== true) {
    throw new Error((data && data.error) || "Sync fail ho gaya.");
  }
  return data;
}

export async function scriptPing() {
  return call("ping");
}

/* Image ki chhoti fingerprint — same photo dobara upload na ho */
const imageFp = (url) => {
  const s = String(url || "");
  return s.length + ":" + s.slice(-40);
};

/** Photo ko deployer ki Drive me file ke taur par save/update karo */
export async function scriptPutImage(id, name, dataUrl) {
  return call("putImage", {
    id: String(id || ""),
    name: String(name || "stock"),
    data: String(dataUrl || ""),
  });
}

/** Zarurat par photo wapas laain (naye device par) */
export async function scriptGetImage(fileId) {
  const r = await call("getImage", { fileId: String(fileId || "") });
  return r.data || "";
}

export async function scriptPush(state, onStep = () => {}) {
  /* Pehle pictures Drive me bhejein — sheet me sirf chhota file ID jayega.
     Purana script 'putImage' na samjhe to base64 ko chunks mein bhejenge. */
  const photos = (state.stock || []).filter((s) => s.image);
  for (let i = 0; i < photos.length; i++) {
    const s = photos[i];
    const fp = imageFp(s.image);
    if (s.imageFileId && s.imageSyncedFp === fp) continue;
    onStep(`Pictures save ho rahi hain… ${i + 1}/${photos.length}`);
    try {
      const r = await scriptPutImage(s.id, s.name, s.image);
      s.imageFileId = r.fileId || "";
      s.imageSyncedFp = s.imageFileId ? fp : "";
    } catch (e) {
      /* old script / network issue — chunked fallback in the sheet tab */
      break;
    }
  }

  onStep("Sheet mein save ho raha hai…");
  const tabs = buildValues(state).map((t) => ({
    name: t.range.split("!")[0],
    values: t.values,
  }));
  const r = await call("push", { tabs });
  state.meta.sheetId = r.sheetId || state.meta.sheetId || "";
  state.meta.sheetUrl = r.sheetUrl || state.meta.sheetUrl || "";
  state.settings.scriptSheetUrl = r.sheetUrl || state.settings.scriptSheetUrl || "";
  state.meta.lastSync = Date.now();
  state.meta.changed = 0;
  return r;
}

export async function scriptPull(state, onStep = () => {}) {
  onStep("Sheet se data read ho raha hai…");
  const r = await call("pull");
  const sheets = {
    txns: r.txns || [],
    invoices: r.invoices || [],
    items: r.items || [],
    parties: r.parties || [],
    orders: r.orders || [],
    orderProcesses: r.orderProcesses || [],
    vendorBills: r.vendorBills || [],
    vendorAdvances: r.vendorAdvances || [],
    stock: r.stock || [],
    stockImages: r.stockImages || [],
  };
  applySheetImport(state, sheets);
  state.meta.lastSync = Date.now();
  state.meta.changed = 0;
  return sheets;
}
