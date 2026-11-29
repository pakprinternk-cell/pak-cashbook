/* ============================================================
   Free sync guide — Apps Script setup (no OAuth)
   ============================================================ */

import { openSheet, toast, icon } from "../ui.js";

export const SCRIPT_CODE = `/** ============================================================
 *  PAK PRINTER - Cash Book  →  Google Sheet sync
 *  script.google.com  →  naya project  →  yeh code paste karain
 *  Deploy → New deployment → Web app
 *    Execute as: Me
 *    Who has access: Anyone
 *  Jo URL mile (…/exec) woh app mein paste karain.
 *  TOKEN neeche apna strong secret likhein (20+ chars) aur
 *  wohi token app Settings → Secret token me bhi daalein.
 *  Purana script ho to uska existing TOKEN waisa hi rakhein.
 *  ============================================================ */

var TOKEN = "YAHAN_APNA_SECRET_TOKEN_LIKHEIN";
var SHEET_NAME = "Pak Printer Cash Book";
var PROPS = PropertiesService.getScriptProperties();

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (String(body.token || "") !== TOKEN) {
      return out({ ok: false, error: "Token galat hai" });
    }

    if (body.action === "ping") {
      var ss = ensureSheet();
      return out({ ok: true, sheetId: ss.getId(), sheetUrl: ss.getUrl() });
    }

    if (body.action === "putImage") {
      var key = safeKey(body.id);
      var fileName = key + ".jpg";
      var folder = imageFolder();
      var existing = folder.getFilesByName(fileName);
      while (existing.hasNext()) {
        try { existing.next().setTrashed(true); } catch (e) {}
      }
      var raw = String(body.data || "");
      var comma = raw.indexOf("base64,");
      if (comma >= 0) raw = raw.slice(comma + 7);
      var bytes = Utilities.base64Decode(raw);
      var file = folder.createFile(Utilities.newBlob(bytes, "image/jpeg", fileName));
      return out({ ok: true, fileId: file.getId() });
    }

    if (body.action === "getImage") {
      var imgFile = DriveApp.getFileById(String(body.fileId || ""));
      var encoded = Utilities.base64Encode(imgFile.getBlob().getBytes());
      return out({ ok: true, data: "data:image/jpeg;base64," + encoded });
    }

    if (body.action === "push") {
      var book = ensureSheet();
      writeTabs(book, body.tabs || []);
      return out({
        ok: true,
        sheetId: book.getId(),
        sheetUrl: book.getUrl(),
        at: new Date().toISOString()
      });
    }

    if (body.action === "pull") {
      var book2 = ensureSheet();
      return out({
        ok: true,
        sheetId: book2.getId(),
        sheetUrl: book2.getUrl(),
        txns: readTab(book2, "Transactions"),
        invoices: readTab(book2, "Invoices"),
        items: readTab(book2, "InvoiceItems"),
        parties: readTab(book2, "Parties"),
        orders: readTab(book2, "Orders"),
        orderProcesses: readTab(book2, "OrderProcesses"),
        vendorBills: readTab(book2, "VendorBills"),
        vendorAdvances: readTab(book2, "VendorAdvances"),
        stock: readTab(book2, "Stock"),
        stockImages: readTab(book2, "StockImages")
      });
    }

    return out({ ok: false, error: "Unknown action" });
  } catch (err) {
    return out({ ok: false, error: String((err && err.message) || err) });
  }
}

function safeKey(s) {
  return String(s || "stock").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || "stock";
}

function imageFolder() {
  var folderName = "Pak Printer Stock Images";
  var folders = DriveApp.getFoldersByName(folderName);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);
}

function out(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function ensureSheet() {
  var id = PROPS.getProperty("SHEET_ID");
  if (id) {
    try {
      var old = SpreadsheetApp.openById(id);
      ensureTabs(old);
      return old;
    } catch (e) {}
  }

  var ss = null;
  var files = DriveApp.getFilesByName(SHEET_NAME);
  if (files.hasNext()) ss = SpreadsheetApp.open(files.next());
  if (!ss) ss = SpreadsheetApp.create(SHEET_NAME);

  PROPS.setProperty("SHEET_ID", ss.getId());
  ensureTabs(ss);
  return ss;
}

function ensureTabs(ss) {
  ["Transactions", "Invoices", "InvoiceItems", "Parties", "Orders", "OrderProcesses", "VendorBills", "VendorAdvances", "Stock", "StockImages"].forEach(function (name) {
    if (!ss.getSheetByName(name)) ss.insertSheet(name);
  });
}

function writeTabs(ss, tabs) {
  tabs.forEach(function (tab) {
    if (!tab || !tab.name || !Array.isArray(tab.values)) return;
    var sh = ss.getSheetByName(tab.name) || ss.insertSheet(tab.name);
    sh.clear();
    if (!tab.values.length) return;

    var cols = 1;
    tab.values.forEach(function (row) { if (row.length > cols) cols = row.length; });

    var rows = tab.values.map(function (row) {
      var copy = row.slice();
      while (copy.length < cols) copy.push("");
      return copy;
    });

    sh.getRange(1, 1, rows.length, cols).setValues(rows);
    sh.getRange(1, 1, 1, cols)
      .setFontWeight("bold")
      .setBackground("#1f2937")
      .setFontColor("#ffffff");
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, Math.min(cols, 10));
  });
}

function readTab(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 1) return [];
  var cols = Math.max(1, sh.getLastColumn());
  // getValues() keeps numbers as numbers and dates as ISO strings in JSON,
  // so the app can restore them without locale/currency formatting issues.
  return sh.getRange(1, 1, last, cols).getValues();
}
`;

function copyText(text) {
  const done = () => toast("Code copy ho gaya — script.google.com mein paste karain");
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallback());
  } else fallback();

  function fallback() {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      done();
    } catch (e) {
      toast("Copy nahi hua — code select kar ke copy karain", "err", 4000);
    }
    ta.remove();
  }
}

export function showScriptGuide() {
  const sheet = openSheet({
    title: "Free Sheet sync guide",
    sub: "5 minute · sirf aap ke Google account mein",
    wide: true,
    body: `
      <div class="steps" style="margin-bottom:14px">
        <div class="step"><b>script.google.com</b> kholein → <b>New project</b>.</div>
        <div class="step">Neeche wala code <b>Copy</b> karain aur poora purana code hata kar paste karain. <b>TOKEN</b> apna koi strong secret likhein (20+ chars); purana script chal raha ho to uska token waisa hi rakhein.</div>
        <div class="step">Save karain (💾). Project ka naam: <b>Pak Printer Sync</b>.</div>
        <div class="step"><b>Deploy</b> → <b>New deployment</b> → gear icon → <b>Web app</b>.</div>
        <div class="step"><b>Execute as:</b> Me &nbsp;·&nbsp; <b>Who has access:</b> Anyone → <b>Deploy</b>.</div>
        <div class="step"><b>Authorize access</b> → apna Google account → <b>Advanced</b> → <b>Go to Pak Printer Sync (unsafe)</b> → <b>Allow</b>.</div>
        <div class="step"><b>Web app URL</b> copy karain (…/exec par khatam hota hai).</div>
        <div class="step">App mein <b>Settings → Free sync → set up</b> → URL <b>aur token dono</b> paste → <b>Connect</b>.</div>
      </div>

      <div class="info-box" style="margin-bottom:12px">${icon("info")}<span>“Anyone” sirf is liye zaroori hai ke app bina Google login ke script ko call kar sake. Secret token ab app code ya GitHub me nahi dikhta — woh sirf aapke Apps Script aur app Settings me rehta hai. URL + token dono ke bina koi data nahi padh/write kar sakta. Sheet aap ki apni Drive mein banti hai aur stock pictures Drive mein <b>Pak Printer Stock Images</b> folder mein save hoti hain.</span></div>

      <button class="btn primary block" data-copy>${icon("sheet")} Apps Script code copy karain</button>
      <div class="field" style="margin-top:10px">
        <label class="label">Code (agar copy kaam na kare)</label>
        <textarea class="input" readonly rows="12" style="font-family:ui-monospace,Consolas,monospace;font-size:10px;line-height:1.5;height:220px" data-code>${SCRIPT_CODE.replace(/</g, "&lt;")}</textarea>
      </div>`,
  });

  sheet.body.querySelector("[data-copy]").onclick = () => copyText(SCRIPT_CODE);
}
