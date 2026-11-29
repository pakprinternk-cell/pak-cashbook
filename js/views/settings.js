/* ============================================================
   Settings — Free sync, lock, lists, backup, install
   ============================================================ */

import { Store, todayISO } from "../store.js";
import {
  $, esc, icon, fmtDate, toast, openSheet, confirmDialog, download, pickFile,
} from "../ui.js";
import { syncNow, updateChip, disconnectScript } from "../sync.js";
import { changePinDialog, biometricSupported, runBiometric } from "../auth.js";
import { rerender } from "../runtime.js";
import { CONFIG } from "../config.js";
import * as AS from "../appsscript.js";
import { showScriptGuide } from "./scriptguide.js";

const AUTO_LOCK = [
  { v: 1, label: "1 minute" },
  { v: 3, label: "3 minutes" },
  { v: 5, label: "5 minutes" },
  { v: 10, label: "10 minutes" },
  { v: 0, label: "Kabhi nahi" },
];

function setItem({ ic, title, sub = "", action = "", chev = true, danger = false, badge = "" }) {
  return `<button class="set-item" ${action} type="button">
    <span class="set-ic" ${danger ? 'style="color:#ff7369;background:rgba(227,58,50,.1)"' : ""}>${icon(ic)}</span>
    <span class="set-main"><span class="set-title" style="display:block">${esc(title)}</span>${sub ? `<span class="set-sub" style="display:block">${sub}</span>` : ""}</span>
    ${badge ? `<span class="badge ${badge === "ON" ? "green" : "amber"}">${badge}</span>` : chev ? `<span class="set-chev">${icon("chev")}</span>` : ""}
  </button>`;
}

export function renderSettings() {
  const s = Store.state;
  const st = s.settings;
  const pending = Number(s.meta.changed || 0);
  const canInstall = !!window.__deferredInstall;
  const scriptOn = AS.scriptReady();
  const scriptActive = AS.scriptMode();
  const scriptSheet = st.scriptSheetUrl || (scriptActive ? s.meta.sheetUrl : "");
  const bioSupported = biometricSupported();
  const bioOn = !!st.biometric && bioSupported;

  return `
    <div class="section-head" style="margin-top:6px">
      <div class="section-title" style="font-size:19px;letter-spacing:-.01em">Settings</div>
      <span class="badge">v${esc(CONFIG.APP_VERSION)}</span>
    </div>

    <div class="set-group-title">Mera business</div>
    <div class="set-group profile-card">
      <div class="field">
        <label class="label">Naam</label>
        <input class="input" data-owner-name value="${esc(st.ownerName || "")}" placeholder="Aap ka naam / business" autocomplete="name" />
      </div>
      <div class="field" style="margin-bottom:10px">
        <label class="label">Mobile number</label>
        <input class="input" data-owner-phone inputmode="tel" value="${esc(st.ownerPhone || "")}" placeholder="03001234567" autocomplete="tel" />
      </div>
      <button class="btn primary block sm" data-owner-save>${icon("check")} Profile save karain</button>
      <p class="set-sub" style="margin:9px 2px 0">Yeh naam aur mobile invoice ke neechay dikhega.</p>
    </div>

    <div class="set-group-title">Google Sheet — Free sync</div>
    <div class="set-group">
      <div class="set-item" style="background:${scriptOn ? "rgba(46,212,123,.05)" : "rgba(245,165,36,.05)"}">
        <span class="set-ic" style="color:${scriptOn ? "var(--green)" : "var(--amber)"}">${icon("sheet")}</span>
        <span class="set-main">
          <span class="set-title" style="display:block">${scriptOn ? (scriptActive ? "Connected — active sync" : "Configured") : "Not connected"}</span>
          <span class="set-sub" style="display:block">${scriptOn ? "Apps Script · aap ki apni Drive" : "URL + token — koi Google login nahi"}</span>
        </span>
        <span class="badge ${scriptOn ? "green" : "amber"}">${scriptOn ? "ON" : "OFF"}</span>
      </div>

      ${
        scriptOn
          ? `${setItem({ ic: "sync", title: "Abhi sync karain", sub: pending ? `${pending} entry pending` : s.meta.lastSync ? `Aakhri sync: ${fmtDate(new Date(s.meta.lastSync).toISOString().slice(0, 10))}` : "Pehli dafa sheet banegi", action: "data-script-sync" })}
             ${scriptSheet ? setItem({ ic: "sheet", title: "Google Sheet kholein", sub: "Drive mein Cash Book", action: "data-script-open" }) : ""}
             ${setItem({ ic: "download", title: "Sheet se data wapas laain", sub: "Phone ka data sheet se replace hoga", action: "data-script-pull" })}
             ${setItem({ ic: "edit", title: "Script URL / token badlain", sub: "URL ya secret token update karein", action: "data-script-setup" })}
             ${setItem({ ic: "trash", title: "Free sync disconnect", sub: "Sheet Drive mein rahegi", action: "data-script-off", danger: true })}`
          : setItem({ ic: "plus", title: "Free sync set up karain", sub: "5 minute · URL aur token dono paste karein", action: "data-script-setup" })
      }
      ${setItem({ ic: "info", title: "Free sync guide", sub: "Apps Script kaise banayain (step by step)", action: "data-script-guide" })}
    </div>

    <div class="set-group-title">Security</div>
    <div class="set-group">
      ${setItem({
        ic: "fingerprint",
        title: "Fingerprint unlock",
        sub: bioSupported
          ? bioOn
            ? "Phone ki fingerprint se app khulti hai"
            : "Phone ki fingerprint se unlock karain"
          : "Phone par fingerprint set nahi hai",
        action: "data-biometric",
        chev: false,
        badge: bioOn ? "ON" : bioSupported ? "OFF" : "",
      })}
      ${setItem({ ic: "lock", title: "PIN change karain", sub: "4 digit app lock", action: "data-pin" })}
      ${setItem({ ic: "bell", title: "Auto lock", sub: "App background jane ke baad", action: "data-autolock" })}
    </div>

    <div class="set-group-title">Business lists</div>
    <div class="set-group">
      ${setItem({ ic: "edit", title: "Processes", sub: (st.processes || []).slice(0, 4).join(", ") + ((st.processes || []).length > 4 ? "…" : ""), action: "data-list-processes" })}
      ${setItem({ ic: "wallet", title: "Accounts", sub: st.accounts.join(" · "), action: "data-list-accounts" })}
      ${setItem({ ic: "chart", title: "Kharch categories", sub: `${st.categories.length} categories`, action: "data-list-categories" })}
      ${setItem({ ic: "inout", title: "Item names", sub: st.itemNames.slice(0, 5).join(", "), action: "data-list-items" })}
    </div>

    <div class="set-group-title">Data &amp; backup</div>
    <div class="set-group">
      ${setItem({ ic: "download", title: "Backup download (JSON)", sub: "Poora data aik file mein", action: "data-backup" })}
      ${setItem({ ic: "upload", title: "Backup restore", sub: "JSON file se data wapas", action: "data-restore" })}
      ${setItem({ ic: "sheet", title: "CSV export — entries", sub: `${Store.state.txns.length} entries`, action: "data-csv" })}
      ${setItem({ ic: "users", title: "CSV export — parties", sub: `${Store.state.parties.length} parties`, action: "data-csv-parties" })}
    </div>

    <div class="set-group-title">App</div>
    <div class="set-group">
      ${setItem({ ic: "download", title: canInstall ? "App install karain" : "App install kaise karain", sub: canInstall ? "Home screen par icon banayain" : "Android / iPhone guide", action: "data-install" })}
      ${setItem({ ic: "info", title: "About Pak Printer", sub: `Version ${CONFIG.APP_VERSION}`, action: "data-about" })}
      ${setItem({ ic: "trash", title: "Saara data delete karain", sub: "Phone ka data reset (sheet safe rahegi)", action: "data-reset", danger: true })}
    </div>

    <p style="text-align:center;font-size:10.5px;color:var(--muted-2);margin:22px 0 6px">Made for Pak Printer · Printing Material</p>`;
}

/* ------------------------------------------------------------------ */
/*  bindings                                                           */
/* ------------------------------------------------------------------ */
export function bindSettings() {
  $("[data-biometric]")?.addEventListener("click", toggleBiometric);

  $("[data-owner-save]")?.addEventListener("click", () => {
    const nameEl = $("[data-owner-name]");
    const phoneEl = $("[data-owner-phone]");
    Store.state.settings.ownerName = String(nameEl?.value || "").trim();
    Store.state.settings.ownerPhone = String(phoneEl?.value || "").trim();
    // Profile Sheet ke tabs mein nahi jata, is liye sync pending count nahi barhata.
    Store.flush();
    rerender();
    toast("Profile save ho gaya");
  });

  $("[data-script-guide]")?.addEventListener("click", showScriptGuide);
  $("[data-script-setup]")?.addEventListener("click", scriptSetupDialog);
  $("[data-script-sync]")?.addEventListener("click", async () => {
    if (!AS.scriptMode()) {
      Store.state.settings.syncMode = "script";
      Store.flush();
    }
    await syncNow({ interactive: true });
    rerender();
  });
  $("[data-script-open]")?.addEventListener("click", () => {
    const u = Store.state.settings.scriptSheetUrl || Store.state.meta.sheetUrl || "";
    if (u) window.open(u, "_blank", "noopener");
  });
  $("[data-script-pull]")?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Sheet se data laain?",
      message: "Phone ka mojooda data Sheet ke data se replace ho jayega. Pehle backup le lein.",
      ok: "Haan, laain",
      danger: true,
    });
    if (!ok) return;
    try {
      toast("Sheet se data read ho raha hai…");
      await AS.scriptPull(Store.state, (m) => toast(m));
      Store.save("import");
      Store.flush();
      rerender();
      toast("Data Sheet se wapas aa gaya");
    } catch (e) {
      toast(e.message || "Import fail", "err", 5000);
    }
  });
  $("[data-script-off]")?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Free sync disconnect?",
      message: "Sheet aap ki Drive mein safe rahegi. Sirf app ka connection hat jayega.",
      ok: "Disconnect",
      danger: true,
    });
    if (!ok) return;
    disconnectScript();
    rerender();
    toast("Free sync disconnect ho gaya");
  });
  $("[data-pin]")?.addEventListener("click", changePinDialog);

  $("[data-autolock]")?.addEventListener("click", () => {
    const cur = Store.state.settings.autoLockMinutes;
    const s = openSheet({
      title: "Auto lock",
      sub: "App background jane ke baad",
      body: `<div class="set-group" style="margin:0">${AUTO_LOCK.map(
        (o) => `<button class="set-item" data-v="${o.v}">
          <span class="set-ic">${icon("lock")}</span>
          <span class="set-main"><span class="set-title" style="display:block">${o.label}</span></span>
          ${cur === o.v ? `<span class="badge green">Selected</span>` : ""}
        </button>`
      ).join("")}</div>`,
      center: true,
    });
    s.body.querySelectorAll("[data-v]").forEach((btn) => {
      btn.onclick = () => {
        Store.state.settings.autoLockMinutes = Number(btn.dataset.v);
        Store.save("settings");
        s.close();
        rerender();
        toast("Auto lock update");
      };
    });
  });

  $("[data-list-processes]")?.addEventListener("click", () => editListDialog("Processes", "processes", "Naya process — jaise Foiling"));
  $("[data-list-accounts]")?.addEventListener("click", () => editListDialog("Accounts", "accounts", "Naya account — jaise UBL Account"));
  $("[data-list-categories]")?.addEventListener("click", () => editListDialog("Kharch categories", "categories", "Nayi category"));
  $("[data-list-items]")?.addEventListener("click", () => editListDialog("Item names", "itemNames", "Naya item — jaise Vinyl Sticker"));

  $("[data-backup]")?.addEventListener("click", () => {
    download(`pak-printer-backup-${todayISO()}.json`, Store.exportJSON());
    toast("Backup download ho gaya");
  });

  $("[data-restore]")?.addEventListener("click", async () => {
    const file = await pickFile(".json");
    if (!file) return;
    const ok = await confirmDialog({
      title: "Backup restore karain?",
      message: "Maujooda data is backup se replace ho jayega.",
      ok: "Restore",
      danger: true,
    });
    if (!ok) return;
    try {
      Store.importJSON(file.text);
      toast("Backup restore ho gaya");
      rerender();
      updateChip();
    } catch (e) {
      toast(e.message || "File galat hai", "err", 4000);
    }
  });

  $("[data-csv]")?.addEventListener("click", () => {
    download(`pak-printer-entries-${todayISO()}.csv`, "\ufeff" + Store.csv("txns"), "text/csv;charset=utf-8");
    toast("CSV download ho gayi");
  });
  $("[data-csv-parties]")?.addEventListener("click", () => {
    download(`pak-printer-parties-${todayISO()}.csv`, "\ufeff" + Store.csv("parties"), "text/csv;charset=utf-8");
    toast("CSV download ho gayi");
  });

  $("[data-install]")?.addEventListener("click", showInstallHelp);
  $("[data-about]")?.addEventListener("click", showAbout);

  $("[data-reset]")?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Saara phone data delete?",
      message: "Entries, parties aur PIN sab delete ho jayenge. Google Sheet mein data safe rahega magar app se link toot jaye ga.",
      ok: "Sab delete",
      danger: true,
    });
    if (!ok) return;
    const confirm2 = await confirmDialog({
      title: "Aakhri confirm",
      message: "Kya aap waqai sab kuch delete karna chahte hain?",
      ok: "Haan, delete",
      danger: true,
    });
    if (!confirm2) return;
    Store.reset();
    location.reload();
  });
}

/* ------------------------------------------------------------------ */
/*  fingerprint unlock                                                 */
/* ------------------------------------------------------------------ */
async function toggleBiometric() {
  if (!biometricSupported()) {
    toast("Phone par fingerprint set nahi hai. Phone Settings mein fingerprint add karain, phir try karain.", "err", 5500);
    return;
  }

  if (Store.state.settings.biometric) {
    Store.state.settings.biometric = false;
    Store.save("settings");
    rerender();
    toast("Fingerprint unlock band ho gaya");
    return;
  }

  toast("Fingerprint verify karain…");
  const status = await runBiometric({ auto: false });
  if (status === "success") {
    Store.state.settings.biometric = true;
    Store.save("settings");
    rerender();
    toast("Fingerprint unlock on ho gaya");
  } else if (status === "locked") {
    toast("Fingerprint abhi lock hai — thori dair baad try karain", "err", 4500);
  } else if (status !== "cancel" && status !== "busy") {
    toast("Fingerprint verify nahi hui", "err", 4500);
  }
}

/* ------------------------------------------------------------------ */
/*  free Apps Script sync                                              */
/* ------------------------------------------------------------------ */
function scriptSetupDialog() {
  const st = Store.state.settings;
  const s = openSheet({
    title: "Free Sheet sync",
    sub: "Apps Script Web App",
    body: `
      <div class="info-box" style="margin-bottom:14px">${icon("info")}<span>Google account login ki zaroorat nahi. Aap ke apne Google account mein deploy kiya gaya chhota script aap ki Drive mein Sheet banata hai.</span></div>
      <div class="field">
        <label class="label">Web App URL</label>
        <input class="input" data-url value="${esc(st.scriptUrl || "")}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" spellcheck="false" />
      </div>
      <div class="field">
        <label class="label">Secret token</label>
        <input class="input" data-token value="${esc(st.scriptToken || "")}" required minlength="8" autocomplete="off" spellcheck="false" />
      </div>
      <p class="auth-text" style="font-size:11.5px;margin:0 0 6px">URL ke aakhir mein <b>/exec</b> hona chahiye (…/dev nahi). Secret token ab code me nahi hai — Apps Script ke <code>var TOKEN = "..."</code> se copy karke yahan daalein. Kam az kam 8 characters zaroori hain.</p>
      <button class="btn ghost block sm" data-script-guide2>${icon("info")} Guide: script kaise banayain</button>`,
    footer: `<button class="btn ghost" data-cancel>Cancel</button><button class="btn primary" data-script-connect>Save &amp; Connect</button>`,
  });

  const url = s.body.querySelector("[data-url]");
  const token = s.body.querySelector("[data-token]");
  const btn = s.foot.querySelector("[data-script-connect]");

  s.foot.querySelector("[data-cancel]").onclick = s.close;
  s.body.querySelector("[data-script-guide2]").onclick = showScriptGuide;

  btn.onclick = async () => {
    const u = url.value.trim();
    const t = token.value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(u)) {
      return toast("Web App URL galat hai — …/exec par khatam hona chahiye", "err", 5000);
    }
    if (t.length < 8) return toast("Secret token likhain — Apps Script ke code se copy karein", "err", 4500);

    st.scriptUrl = u;
    st.scriptToken = t;
    btn.disabled = true;
    btn.textContent = "Connecting…";
    try {
      const r = await AS.scriptPing();
      st.syncMode = "script";
      st.scriptSheetUrl = r.sheetUrl || "";
      Store.state.meta.sheetId = r.sheetId || "";
      Store.state.meta.sheetUrl = r.sheetUrl || "";
      Store.state.meta.lastSync = Date.now();
      Store.state.meta.changed = 0;
      Store.flush();
      s.close();
      rerender();
      toast("Connected — Google Sheet ban gayi");
    } catch (e) {
      btn.disabled = false;
      btn.textContent = "Save & Connect";
      toast(e.message || "Connect fail", "err", 5500);
    }
  };
}

/* ------------------------------------------------------------------ */
/*  editable list                                                      */
/* ------------------------------------------------------------------ */
function editListDialog(title, key, placeholder) {
  const build = () => {
    const arr = Store.state.settings[key];
    return `<div class="list">${
      arr.length
        ? arr
            .map(
              (v, i) => `<div class="row">
                <span class="avatar">${esc((v || "?").slice(0, 2).toUpperCase())}</span>
                <span class="r-main" style="display:block"><span class="r-title" style="display:block">${esc(v)}</span></span>
                <button class="item-remove" data-del="${i}" type="button" aria-label="Delete">${icon("trash", "i-sm")}</button>
              </div>`
            )
            .join("")
        : `<div class="empty"><b>List khali hai</b></div>`
    }</div>
    <div style="display:flex;gap:8px;margin-top:12px">
      <input class="input" data-new placeholder="${esc(placeholder)}" />
      <button class="btn primary" data-add style="flex:0 0 78px">Add</button>
    </div>`;
  };

  const s = openSheet({ title, body: build() });

  const bind = () => {
    s.body.querySelectorAll("[data-del]").forEach((btn) => {
      btn.onclick = () => {
        const arr = Store.state.settings[key];
        if (arr.length <= 1) return toast("Kam az kam aik item zaroori hai", "err");
        arr.splice(Number(btn.dataset.del), 1);
        Store.save("settings");
        s.body.innerHTML = build();
        bind();
        rerender();
      };
    });
    const add = s.body.querySelector("[data-add]");
    const input = s.body.querySelector("[data-new]");
    const doAdd = () => {
      const v = input.value.trim();
      if (!v) return;
      if (Store.state.settings[key].includes(v)) return toast("Yeh pehle se mojood hai", "err");
      Store.state.settings[key].push(v);
      Store.save("settings");
      s.body.innerHTML = build();
      bind();
      rerender();
      s.body.querySelector("[data-new]")?.focus();
    };
    add.onclick = doAdd;
    input.onkeydown = (e) => {
      if (e.key === "Enter") doAdd();
    };
  };
  bind();
}

/* ------------------------------------------------------------------ */
/*  install + about                                                    */
/* ------------------------------------------------------------------ */
async function showInstallHelp() {
  if (window.__deferredInstall) {
    try {
      window.__deferredInstall.prompt();
      const choice = await window.__deferredInstall.userChoice;
      if (choice?.outcome === "accepted") toast("App install ho rahi hai…");
      window.__deferredInstall = null;
      return;
    } catch (e) {
      console.warn(e);
    }
  }

  openSheet({
    title: "App install karain",
    sub: "Home screen par icon",
    center: true,
    body: `
      <div class="steps">
        <div class="step"><b>Android (Chrome):</b> upar right ⋮ menu → <b>Add to Home screen</b> / <b>Install app</b>.</div>
        <div class="step"><b>iPhone (Safari):</b> neechay <b>Share</b> button → <b>Add to Home Screen</b>.</div>
        <div class="step">Install ke baad icon se app khulegi — bilkul normal app ki tarah, bina browser bar.</div>
      </div>
      <div class="info-box" style="margin-top:14px">${icon("info")}<span>App ko HTTPS address se kholna zaroori hai. Agar install ka option nahi aa raha to URL check karain.</span></div>`,
  });
}

function showAbout() {
  openSheet({
    title: "Pak Printer",
    sub: `Cash Book · v${CONFIG.APP_VERSION}`,
    center: true,
    body: `
      <div style="text-align:center;padding:6px 0 14px">
        <img src="assets/new-pak-printer-logo.png" alt="" style="width:88px" />
        <div style="font-size:12px;letter-spacing:.3em;font-weight:800;margin-top:10px">PAK PRINTER</div>
        <div style="font-size:10.5px;letter-spacing:.12em;color:var(--muted-2);margin-top:4px">PRINTING MATERIAL</div>
      </div>
      <div class="set-group" style="margin:0">
        <div class="set-item"><span class="set-ic">${icon("credit")}</span><span class="set-main"><span class="set-title" style="display:block">Credit</span><span class="set-sub" style="display:block">Party se wasooli</span></span></div>
        <div class="set-item"><span class="set-ic">${icon("debit")}</span><span class="set-main"><span class="set-title" style="display:block">Debit</span><span class="set-sub" style="display:block">Printer / kharach payments</span></span></div>
        <div class="set-item"><span class="set-ic">${icon("inout")}</span><span class="set-main"><span class="set-title" style="display:block">In / Out</span><span class="set-sub" style="display:block">Material + invoice + party account</span></span></div>
      </div>
      <p style="font-size:11px;color:var(--muted-2);text-align:center;margin:16px 0 0">Data: aap ki apni Google Sheet “Pak Printer Cash Book”<br/>Offline bhi chalta hai — Free sync internet par hota hai.</p>`,
  });
}
