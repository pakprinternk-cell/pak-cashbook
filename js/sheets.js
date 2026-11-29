/* ============================================================
   Google — OAuth (GIS token client) + Google Sheets backend
   Local data is the source of truth; this mirrors it to a sheet.
   ============================================================ */

import { todayISO } from "./ui.js";
import { SYNC_COLLECTIONS } from "./merge.js";

const SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
].join(" ");

const SHEET_NAME = "Pak Printer Cash Book";
const TABS = [
  "Transactions", "Invoices", "InvoiceItems", "Parties",
  "Orders", "OrderProcesses", "VendorBills", "VendorAdvances", "Stock", "StockImages", "Summary",
];

export const sheetUrl = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

/* --------------------------- GIS loader --------------------------- */
let gisPromise = null;

export function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error("Google sign-in load nahi hua. Internet connection check karain."));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/* --------------------------- OAuth token --------------------------- */
let tokenCache = { token: "", exp: 0, clientId: "" };
let clientCache = { key: "", client: null };
let popupTimer = null;

function mapOAuthError(err) {
  const e = String(err || "").toLowerCase();
  if (e.includes("popup") || e.includes("closed")) return "Google window band ho gayi — dobara try karain.";
  if (e.includes("access_denied")) return "Aap ne permission nahi di.";
  if (e.includes("origin")) return "Yeh website Google Console mein authorized nahi hai. Authorized JavaScript origin add karain.";
  if (e.includes("idpiframe") || e.includes("third")) return "Browser ne Google popup block kiya — popup allow karain.";
  return "Google sign-in fail: " + (err || "unknown error");
}

/**
 * Get an access token.
 * interactive=false tries silently (no consent screen) — still needs a recent user gesture.
 */
export async function requestToken(clientId, { interactive = true, loginHint = "" } = {}) {
  if (!clientId) throw new Error("Google Client ID set nahi hai (Settings).");

  if (!interactive && tokenCache.token && tokenCache.exp > Date.now() + 60000 && tokenCache.clientId === clientId) {
    return tokenCache.token;
  }
  if (tokenCache.token && tokenCache.exp > Date.now() + 60000 && tokenCache.clientId === clientId) {
    return tokenCache.token;
  }

  await loadGis();

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      if (popupTimer) { clearTimeout(popupTimer); popupTimer = null; }
      fn(val);
    };

    const key = clientId + "|" + interactive;
    if (clientCache.key !== key) {
      clientCache = {
        key,
        client: window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPES,
          include_granted_scopes: true,
          login_hint: loginHint || undefined,
          callback: (resp) => {
            if (resp.error) return finish(reject, new Error(mapOAuthError(resp.error)));
            tokenCache = {
              token: resp.access_token,
              exp: Date.now() + (Number(resp.expires_in) || 3500) * 1000,
              clientId,
            };
            finish(resolve, resp.access_token);
          },
          error_callback: (err) => finish(reject, new Error(mapOAuthError(err?.message || err?.type))),
        }),
      };
    }

    try {
      clientCache.client.requestAccessToken({
        prompt: interactive ? "" : "none",
      });
    } catch (e) {
      return finish(reject, new Error(mapOAuthError(e?.message || e)));
    }

    popupTimer = setTimeout(() => {
      finish(reject, new Error("Google ka jawab nahi aaya. Dobara try karain."));
    }, 60000);
  });
}

export function hasFreshToken() {
  return !!tokenCache.token && tokenCache.exp > Date.now() + 30000;
}

export function clearToken() {
  tokenCache = { token: "", exp: 0, clientId: "" };
}

export async function fetchUserInfo(token) {
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Google account ki detail nahi mili");
  return res.json();
}

/* --------------------------- REST helper --------------------------- */
async function gfetch(token, url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j?.error?.message || "";
    } catch {
      try { detail = await res.text(); } catch {}
    }
    const err = new Error(
      res.status === 401
        ? "Google session expire ho gaya — dobara sign in karain."
        : res.status === 403
        ? "Google permission nahi mili. Dobara sign in karain."
        : res.status === 404
        ? "Google Sheet nahi mili (delete ho gayi hogi)."
        : res.status === 429
        ? "Bohat zyada requests — thori dair baad try karain."
        : `Google error (${res.status}) ${detail}`.slice(0, 240)
    );
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

/* --------------------------- spreadsheet setup --------------------------- */
export async function findSpreadsheet(token) {
  const q = encodeURIComponent(
    `name = '${SHEET_NAME}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=5`;
  try {
    const data = await gfetch(token, url);
    return data.files?.[0]?.id || null;
  } catch (e) {
    // drive.file scope may not be granted yet — that is fine, we can still create
    console.warn("drive search failed", e);
    return null;
  }
}

export async function createSpreadsheet(token) {
  const body = {
    properties: { title: SHEET_NAME, locale: "en_US", timeZone: "Asia/Karachi" },
    sheets: TABS.map((t) => ({
      properties: {
        title: t,
        gridProperties: { rowCount: t === "Summary" ? 40 : 1000, columnCount: t === "Summary" ? 4 : 12, frozenRowCount: 1 },
      },
    })),
  };
  const data = await gfetch(token, "https://sheets.googleapis.com/v4/spreadsheets", {
    method: "POST",
    body: JSON.stringify(body),
  });

  // header rows + summary formulas
  await gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${data.spreadsheetId}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "RAW",
      data: [
        { range: "Transactions!A1", values: [["ID", "Date", "Type", "Party", "Category", "Description", "Account", "Amount", "Reference", "Created At"]] },
        { range: "Invoices!A1", values: [["ID", "Invoice No", "Date", "Party", "Items", "Subtotal", "Discount", "Total", "Notes", "Created At"]] },
        { range: "InvoiceItems!A1", values: [["Invoice No", "Date", "Party", "Item", "Unit Price", "Qty", "Line Total"]] },
        { range: "Parties!A1", values: [["ID", "Name", "Phone", "Type", "Opening Balance", "Notes", "Created At"]] },
        { range: "Orders!A1", values: [["ID", "Order No", "Date", "Party", "Title", "Qty", "Sale Rate", "Discount", "Advance", "Status", "Ready Date", "Delivery Date", "Invoice ID", "Stock ID", "Notes", "Created At"]] },
        { range: "OrderProcesses!A1", values: [["ID", "Order No", "Process", "Status", "Vendor", "Start Date", "Date", "Unit Price", "Qty", "Total", "Skipped", "Created At"]] },
        { range: "VendorBills!A1", values: [["ID", "Order No", "Order", "Vendor", "Process", "Date", "Unit Price", "Qty", "Amount", "Notes", "Created At"]] },
        { range: "VendorAdvances!A1", values: [["ID", "Vendor", "Date", "Type", "Amount", "Account", "Bill ID", "Notes", "Created At"]] },
        { range: "Stock!A1", values: [["ID", "Name", "Qty", "Cost Price", "Sale Price", "Date", "Notes", "Source", "Order No", "Party", "Status", "Delivered Qty", "Created At"]] },
        { range: "StockImages!A1", values: [["Stock ID", "Item", "File ID / Data", "Part", "Of", "Chunk (base64)"]] },
        {
          range: "Summary!A1",
          values: [
            ["PAK PRINTER — CASH BOOK", ""],
            ["Auto summary · app se update hota hai", ""],
            ["", ""],
            ["TOTAL RECEIVED", '=SUMIF(Transactions!C:C,"Credit",Transactions!H:H)'],
            ["TOTAL PAID", '=SUMIF(Transactions!C:C,"Debit",Transactions!H:H)'],
            ["NET CASH", "=B4-B5"],
            ["", ""],
            ["TOTAL PARTIES", "=COUNTA(Parties!B2:B)"],
            ["TOTAL INVOICES", "=COUNTA(Invoices!B2:B)"],
            ["INVOICE VALUE", "=SUM(Invoices!H2:H)"],
            ["", ""],
            ["Last app sync", "=TEXT(NOW(),\"dd mmm yyyy hh:mm\")"],
          ],
        },
      ],
    }),
  });

  await formatSpreadsheet(token, data.spreadsheetId);
  return data.spreadsheetId;
}

async function formatSpreadsheet(token, id) {
  const reqs = [];
  // bold header row + dark header for data tabs
  for (const t of ["Transactions", "Invoices", "InvoiceItems", "Parties", "Orders", "OrderProcesses", "VendorBills", "Stock"]) {
    reqs.push({
      repeatCell: {
        range: { sheetId: TABS.indexOf(t), startRowIndex: 0, endRowIndex: 1 },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.16, green: 0.18, blue: 0.21 },
            textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
          },
        },
        fields: "userEnteredFormat(backgroundColor,textFormat)",
      },
    });
    reqs.push({
      autoResizeDimensions: {
        dimensions: { sheetId: TABS.indexOf(t), dimension: "COLUMNS", startIndex: 0, endIndex: 10 },
      },
    });
  }
  // amount column number format
  reqs.push({
    repeatCell: {
      range: { sheetId: 0, startRowIndex: 1, startColumnIndex: 7, endColumnIndex: 8 },
      cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "\"Rs\"#,##0.00" } } },
      fields: "userEnteredFormat.numberFormat",
    },
  });
  reqs.push({
    repeatCell: {
      range: { sheetId: 1, startRowIndex: 1, startColumnIndex: 5, endColumnIndex: 8 },
      cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "\"Rs\"#,##0.00" } } },
      fields: "userEnteredFormat.numberFormat",
    },
  });
  reqs.push({
    repeatCell: {
      range: { sheetId: 2, startRowIndex: 1, startColumnIndex: 4, endColumnIndex: 7 },
      cell: { userEnteredFormat: { numberFormat: { type: "CURRENCY", pattern: "\"Rs\"#,##0.00" } } },
      fields: "userEnteredFormat.numberFormat",
    },
  });

  try {
    await gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ requests: reqs }),
    });
  } catch (e) {
    console.warn("sheet format skipped", e);
  }
}

/* --------------------------- push / pull --------------------------- */
const stamp = (ms) => (ms ? new Date(ms).toISOString() : "");

/** Old sheets have no Updated At column — fall back to Created At. */
function parseStamp(value, fallback = 0) {
  const s = String(value ?? "").trim();
  if (!s) return fallback;
  const ms = Date.parse(s);
  if (Number.isFinite(ms)) return ms;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/* Deleted IDs travel inside the StockImages tab so the already-deployed
   Apps Script (which only reads its existing tabs) can return them too.
   Transactions stays clean — no “Deleted” marker rows for the user to see. */
const DELETE_PREFIX = "~del~|";
function deleteMarker(row) {
  const cell = String(row?.[0] || "");
  if (!cell.startsWith(DELETE_PREFIX)) return null;
  const parts = cell.split("|");
  if (parts.length < 4) return null;
  const collection = parts[1];
  const id = parts.slice(2, -1).join("|");
  const at = Number(parts[parts.length - 1]) || parseStamp(row[1]) || parseStamp(row[9]);
  if (!SYNC_COLLECTIONS.includes(collection) || !id || !at) return null;
  return { collection, id, at };
}

function deletionRows(state) {
  const rows = [];
  const all = state.meta?.deletedIds || {};
  for (const collection of SYNC_COLLECTIONS) {
    for (const [id, rawAt] of Object.entries(all[collection] || {})) {
      const at = Number(rawAt) || 0;
      if (!id || !at) continue;
      rows.push([
        `${DELETE_PREFIX}${collection}|${id}|${at}`, stamp(at), "Deleted", "", "", stamp(at),
      ]);
    }
  }
  return rows;
}

export function buildValues(state) {
  const parties = [...state.parties].sort((a, b) => a.name.localeCompare(b.name));
  const txns = [...state.txns].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt));
  const invoices = [...state.invoices].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt));
  const orders = [...(state.orders || [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt));

  const txnRows = txns.map((t) => [
    t.id, t.date, t.kind === "credit" ? "Credit" : "Debit", t.partyName || "", t.category || "",
    t.description || "", t.account || "", t.amount, t.ref || "", stamp(t.createdAt),
    stamp(t.updatedAt || t.createdAt),
  ]);

  const invRows = invoices.map((i) => [
    i.id, i.no, i.date, i.partyName || "",
    i.items.map((x) => `${x.name} x${x.qty}`).join(" | "),
    i.subtotal, i.discount, i.total, i.notes || "", stamp(i.createdAt),
    stamp(i.updatedAt || i.createdAt),
  ]);

  const itemRows = [];
  for (const i of invoices) {
    for (const it of i.items) {
      itemRows.push([i.no, i.date, i.partyName || "", it.name, it.unitPrice, it.qty, it.unitPrice * it.qty]);
    }
  }

  const partyRows = parties.map((p) => [p.id, p.name, p.phone || "", p.type || "customer", p.opening || 0, p.notes || "", stamp(p.createdAt), stamp(p.updatedAt || p.createdAt)]);

  const orderRows = orders.map((o) => [
    o.id, o.no, o.date, o.partyName || "", o.title || "", o.qty, o.saleRate, o.discount || 0,
    o.advance || 0, o.status || "active", o.readyDate || "", o.deliveryDate || "",
    o.invoiceId || "", o.stockId || "", o.notes || "", stamp(o.createdAt),
    stamp(o.updatedAt || o.createdAt),
  ]);

  const processRows = [];
  for (const o of orders) {
    for (const p of o.processes || []) {
      processRows.push([
        p.id, o.no, p.name, p.status || "pending", p.vendorName || "",
        p.startDate || "", p.date || "", p.unitPrice || 0, p.qty || 0, p.total || 0,
        p.skipped ? "Yes" : "", stamp(p.completedAt || o.createdAt),
        stamp(p.updatedAt || p.completedAt || o.updatedAt || o.createdAt),
      ]);
    }
  }

  const billRows = [...(state.vendorBills || [])]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))
    .map((b) => [
      b.id, b.orderNo || "", b.orderTitle || "", b.vendorName || "", b.processName || "",
      b.date, b.unitPrice || 0, b.qty || 0, b.amount || 0, b.notes || "", stamp(b.createdAt),
      b.ref || "", stamp(b.updatedAt || b.createdAt),
    ]);

  const stockRows = [...(state.stock || [])]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))
    .map((s) => [
      s.id, s.name || "", s.qty || 0, s.costPrice || 0, s.salePrice || 0, s.date, s.notes || "",
      s.source || "manual", s.orderNo || "", s.partyName || "", s.status || "in",
      s.deliveredQty || 0, stamp(s.createdAt), stamp(s.updatedAt || s.createdAt),
    ]);

  /* Images ko kabhi aik cell mein nahi rakhte — Google Sheets ka 50k
     character limit hota hai. Drive file ID chhota hota hai; purane
     script ke liye base64 ko 40k ke chunks mein tod dete hain. */
  const IMG_CHUNK = 40000;
  const stockImageRows = [];
  for (const s of state.stock || []) {
    if (s.imageFileId) {
      stockImageRows.push([s.id, s.name || "", s.imageFileId, "", "", ""]);
      continue;
    }
    if (!s.image) continue;
    const data = String(s.image);
    for (let i = 0, part = 1; i < data.length; i += IMG_CHUNK, part++) {
      stockImageRows.push([
        s.id, s.name || "", "", part,
        Math.ceil(data.length / IMG_CHUNK),
        data.slice(i, i + IMG_CHUNK),
      ]);
    }
  }
  stockImageRows.push(...deletionRows(state));

  const advanceRows = [];
  for (const a of state.vendorAdvances || []) {
    advanceRows.push([
      a.id, a.vendorName || "", a.date || "", "Advance", a.amount || 0,
      a.account || "", "", a.notes || "", stamp(a.createdAt),
      stamp(a.updatedAt || a.createdAt),
    ]);
    for (const r of a.returns || []) {
      advanceRows.push([
        a.id, a.vendorName || "", r.date || "", "Return", r.amount || 0,
        r.account || "", "", r.notes || "", stamp(Date.parse(r.date) || a.createdAt),
        stamp(a.updatedAt || a.createdAt),
      ]);
    }
    for (const adj of a.adjustments || []) {
      advanceRows.push([
        a.id, a.vendorName || "", adj.date || "", "Adjust", adj.amount || 0,
        "", adj.billId || "", [adj.billTitle, adj.notes].filter(Boolean).join(" · "),
        stamp(Date.parse(adj.date) || a.createdAt), stamp(a.updatedAt || a.createdAt),
      ]);
    }
  }

  return [
    { range: "Transactions!A1", values: [["ID", "Date", "Type", "Party", "Category", "Description", "Account", "Amount", "Reference", "Created At", "Updated At"], ...txnRows] },
    { range: "Invoices!A1", values: [["ID", "Invoice No", "Date", "Party", "Items", "Subtotal", "Discount", "Total", "Notes", "Created At", "Updated At"], ...invRows] },
    { range: "InvoiceItems!A1", values: [["Invoice No", "Date", "Party", "Item", "Unit Price", "Qty", "Line Total"], ...itemRows] },
    { range: "Parties!A1", values: [["ID", "Name", "Phone", "Type", "Opening Balance", "Notes", "Created At", "Updated At"], ...partyRows] },
    { range: "Orders!A1", values: [["ID", "Order No", "Date", "Party", "Title", "Qty", "Sale Rate", "Discount", "Advance", "Status", "Ready Date", "Delivery Date", "Invoice ID", "Stock ID", "Notes", "Created At", "Updated At"], ...orderRows] },
    { range: "OrderProcesses!A1", values: [["ID", "Order No", "Process", "Status", "Vendor", "Start Date", "Date", "Unit Price", "Qty", "Total", "Skipped", "Created At", "Updated At"], ...processRows] },
    { range: "VendorBills!A1", values: [["ID", "Order No", "Order", "Vendor", "Process", "Date", "Unit Price", "Qty", "Amount", "Notes", "Created At", "Stock ID", "Updated At"], ...billRows] },
    { range: "VendorAdvances!A1", values: [["ID", "Vendor", "Date", "Type", "Amount", "Account", "Bill ID", "Notes", "Created At", "Updated At"], ...advanceRows] },
    { range: "Stock!A1", values: [["ID", "Name", "Qty", "Cost Price", "Sale Price", "Date", "Notes", "Source", "Order No", "Party", "Status", "Delivered Qty", "Created At", "Updated At"], ...stockRows] },
    { range: "StockImages!A1", values: [["Stock ID", "Item", "File ID / Data", "Part", "Of", "Chunk (base64)"], ...stockImageRows] },
  ];
}

/**
 * Mirror everything to the sheet. Creates the sheet if needed.
 * onStep(text) optional progress callback.
 */
export async function pushAll(token, state, onStep = () => {}) {
  let id = state.meta.sheetId;

  if (id) {
    try {
      await gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=spreadsheetId`);
    } catch (e) {
      if (e.status === 404 || e.status === 403) id = "";
      else throw e;
    }
  }

  if (!id) {
    onStep("Google Sheet dhoonda ja raha hai…");
    id = await findSpreadsheet(token);
  }

  if (!id) {
    onStep("Nayi Google Sheet ban rahi hai…");
    id = await createSpreadsheet(token);
  }
  state.meta.sheetId = id;
  state.meta.sheetUrl = sheetUrl(id);

  onStep("Data save ho raha hai…");
  const data = buildValues(state);

  await gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchClear`, {
    method: "POST",
    body: JSON.stringify({ ranges: data.map((d) => d.range.split("!")[0] + "!A2:Z100000") }),
  });

  await gfetch(token, `https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "RAW", data }),
  });

  state.meta.lastSync = Date.now();
  state.meta.changed = 0;
  return id;
}

/** Read the sheet into plain arrays — used for import. */
export async function readSheet(token, sheetId) {
  const ranges = [
    "Transactions!A1:J", "Invoices!A1:J", "Parties!A1:G",
    "Orders!A1:P", "OrderProcesses!A1:L", "VendorBills!A1:L", "VendorAdvances!A1:I", "Stock!A1:M", "StockImages!A1:F",
  ];
  const qs = ranges.map((r) => "ranges=" + encodeURIComponent(r)).join("&");
  const data = await gfetch(
    token,
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values:batchGet?${qs}&valueRenderOption=FORMATTED_VALUE`
  );
  const val = (i) => data.valueRanges?.[i]?.values || [];
  return {
    txns: val(0), invoices: val(1), parties: val(2),
    orders: val(3), orderProcesses: val(4), vendorBills: val(5),
    vendorAdvances: val(6), stock: val(7), stockImages: val(8),
  };
}

export function remoteHasData(sheets) {
  return ["txns", "invoices", "parties"].some((k) => (sheets[k]?.length || 0) > 1);
}

/** Sheet dates can arrive as "2026-11-12" or a full Date ISO timestamp. */
export function sheetDate(value, fallback = todayISO()) {
  const s = String(value ?? "").trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return todayISO(d);
  return fallback;
}

/** Replace local state with sheet contents. */
export function applySheetImport(state, sheets) {
  const rows = (arr) => (Array.isArray(arr) ? arr : []).slice(1).filter((r) => r && r[0]);
  const num = (v) => Number(String(v ?? "0").replace(/[^0-9.\-]/g, "")) || 0;
  const created = (v) => Date.parse(v) || Date.now();

  const importedDeleted = {};
  const collectDeleted = (r) => {
    const marker = deleteMarker(r);
    if (!marker) return false;
    const ids = importedDeleted[marker.collection] || (importedDeleted[marker.collection] = {});
    ids[marker.id] = marker.at;
    return true;
  };

  /* Purane sheets me markers Transactions me the — unhe bhi padhte hain.
     Naye sheets me markers StockImages me hote hain, Transactions saaf rehta hai. */
  const txnRows = rows(sheets.txns).filter((r) => !collectDeleted(r));
  for (const r of rows(sheets.stockImages)) collectDeleted(r);
  if (Object.keys(importedDeleted).length) {
    state.meta = state.meta || {};
    state.meta.deletedIds = importedDeleted;
  }

  state.txns = txnRows.map((r) => {
    const at = created(r[9]);
    return {
      id: r[0],
      date: sheetDate(r[1]),
      kind: String(r[2] || "").toLowerCase().startsWith("deb") ? "debit" : "credit",
      partyName: r[3] || "",
      category: r[4] || "",
      description: r[5] || "",
      account: r[6] || "Cash",
      amount: Number(String(r[7] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
      ref: r[8] || "",
      createdAt: at,
      updatedAt: parseStamp(r[10], at),
    };
  });

  state.invoices = rows(sheets.invoices).map((r) => {
    const at = created(r[9]);
    return {
      id: r[0],
      no: r[1] || "",
      date: sheetDate(r[2]),
      partyName: r[3] || "",
      partyId: "",
      items: [],
      subtotal: Number(String(r[5] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
      discount: Number(String(r[6] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
      total: Number(String(r[7] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
      notes: r[8] || "",
      createdAt: at,
      updatedAt: parseStamp(r[10], at),
    };
  });

  state.parties = rows(sheets.parties).map((r) => {
    const at = created(r[6]);
    return {
      id: r[0],
      name: r[1] || "Party",
      phone: r[2] || "",
      type: r[3] || "customer",
      opening: Number(String(r[4] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
      notes: r[5] || "",
      createdAt: at,
      updatedAt: parseStamp(r[7], at),
    };
  });

  // invoice items (line details) — grouped by invoice number
  const itemRows = rows(sheets.items || []);
  const itemsByNo = new Map();
  for (const r of itemRows) {
    const key = String(r[0] || "").trim();
    if (!key) continue;
    const list = itemsByNo.get(key) || [];
    list.push({
      name: r[3] || "Item",
      unitPrice: Number(String(r[4] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
      qty: Number(String(r[5] ?? "0").replace(/[^0-9.\-]/g, "")) || 0,
    });
    itemsByNo.set(key, list);
  }
  for (const inv of state.invoices) {
    inv.items = itemsByNo.get(String(inv.no || "").trim()) || [];
  }

  // link invoices/txns to party ids by name
  const byName = new Map(state.parties.map((p) => [p.name.trim().toLowerCase(), p.id]));
  for (const inv of state.invoices) inv.partyId = byName.get(String(inv.partyName).trim().toLowerCase()) || "";
  for (const t of state.txns) t.partyId = byName.get(String(t.partyName).trim().toLowerCase()) || "";

  /* ---- orders / processes / vendor bills / stock (new tabs, optional) ---- */
  const hasOrders = Array.isArray(sheets.orders);
  const processByOrder = new Map();
  for (const r of rows(Array.isArray(sheets.orderProcesses) ? sheets.orderProcesses : [])) {
    const key = String(r[1] || "").trim();
    if (!key) continue;
    const list = processByOrder.get(key) || [];
    list.push({
      id: r[0] || "",
      name: r[2] || "Process",
      status: String(r[3] || "pending").toLowerCase() === "done" ? "done" : "pending",
      vendorName: r[4] || "",
      startDate: sheetDate(r[5], ""),
      date: sheetDate(r[6], ""),
      unitPrice: num(r[7]),
      qty: num(r[8]),
      total: num(r[9]),
      skipped: String(r[10] || "").toLowerCase() === "yes",
      billId: "",
      completedAt: Date.parse(r[11]) || 0,
      updatedAt: parseStamp(r[12], Date.parse(r[11]) || 0),
    });
    processByOrder.set(key, list);
  }

  if (hasOrders) {
    state.orders = rows(sheets.orders).map((r) => {
      const no = r[1] || "";
      const partyName = r[3] || "";
      const at = created(r[15]);
      return {
        id: r[0] || "",
        no,
        date: sheetDate(r[2]),
        partyId: byName.get(String(partyName).trim().toLowerCase()) || "",
        partyName,
        title: r[4] || "Order",
        qty: num(r[5]),
        saleRate: num(r[6]),
        discount: num(r[7]),
        advance: num(r[8]),
        status: ["active", "ready", "delivered"].includes(String(r[9] || "").toLowerCase()) ? String(r[9]).toLowerCase() : "active",
        readyDate: sheetDate(r[10], ""),
        deliveryDate: sheetDate(r[11], ""),
        invoiceId: r[12] || "",
        stockId: r[13] || "",
        notes: r[14] || "",
        processes: processByOrder.get(String(no).trim()) || [],
        createdAt: at,
        updatedAt: parseStamp(r[16], at),
      };
    });

    // link vendor ids on process rows + bills
    const vendorByInv = new Map(
      rows(Array.isArray(sheets.vendorBills) ? sheets.vendorBills : []).map((r) => [String(r[0] || ""), r[3] || ""])
    );
    for (const o of state.orders) {
      for (const p of o.processes || []) {
        const vendorName = p.vendorName || "";
        p.vendorId = vendorName && vendorName !== "Self / No vendor" && vendorName !== "Skipped"
          ? byName.get(vendorName.trim().toLowerCase()) || ""
          : "";
      }
    }
    void vendorByInv;
  }

  if (Array.isArray(sheets.vendorBills)) {
    state.vendorBills = rows(sheets.vendorBills).map((r) => {
      const orderNo = r[1] || "";
      const at = created(r[10]);
      return {
        id: r[0] || "",
        orderId: "",
        orderNo,
        orderTitle: r[2] || "",
        processId: "",
        vendorId: byName.get(String(r[3] || "").trim().toLowerCase()) || "",
        vendorName: r[3] || "",
        processName: r[4] || "",
        date: sheetDate(r[5]),
        unitPrice: num(r[6]),
        qty: num(r[7]),
        amount: num(r[8]),
        notes: r[9] || "",
        source: orderNo ? "" : "purchase",
        ref: r[11] || "",
        createdAt: at,
        updatedAt: parseStamp(r[12], at),
      };
    });
    // keep the process.billId link after import
    for (const o of state.orders) {
      for (const p of o.processes || []) {
        const bill = state.vendorBills.find((b) => b.orderNo === o.no && b.processName === p.name && b.vendorName === p.vendorName);
        if (bill) p.billId = bill.id;
      }
    }
  }

  if (Array.isArray(sheets.vendorAdvances)) {
    const byId = new Map();
    for (const r of rows(sheets.vendorAdvances)) {
      const id = String(r[0] || "");
      if (!id) continue;
      const type = String(r[3] || "").toLowerCase();
      const date = sheetDate(r[2]);
      const amount = num(r[4]);
      const vendorName = r[1] || "";
      const vendorId = byName.get(String(vendorName).trim().toLowerCase()) || "";
      const at = created(r[8]);
      let a = byId.get(id);
      if (!a) {
        a = {
          id, vendorId, vendorName, amount: 0, date, account: r[5] || "Cash",
          notes: "", returns: [], adjustments: [],
          createdAt: at, updatedAt: parseStamp(r[9], at),
        };
        byId.set(id, a);
      }
      a.updatedAt = Math.max(a.updatedAt || 0, parseStamp(r[9], at));
      if (type === "return") {
        a.returns.push({
          id: `vr_${id}_${a.returns.length + 1}`, date, amount,
          account: r[5] || a.account, notes: r[7] || "",
        });
      } else if (type === "adjust") {
        a.adjustments.push({
          id: `vj_${id}_${a.adjustments.length + 1}`, date, amount,
          billId: r[6] || "", billTitle: r[7] || "", notes: "",
        });
      } else {
        a.amount = amount;
        a.date = date;
        a.account = r[5] || a.account;
        a.notes = r[7] || "";
      }
    }
    state.vendorAdvances = [...byId.values()];
  }

  const oldStockImages = new Map(
    (state.stock || []).map((s) => [s.id, { image: s.image || "", imageFileId: s.imageFileId || "" }])
  );

  if (Array.isArray(sheets.stock)) {
    state.stock = rows(sheets.stock).map((r) => {
      const at = created(r[12]);
      const old = oldStockImages.get(r[0]) || {};
      return {
        id: r[0] || "",
        name: r[1] || "Stock",
        qty: num(r[2]),
        costPrice: num(r[3]),
        salePrice: num(r[4]),
        date: sheetDate(r[5]),
        notes: r[6] || "",
        source: r[7] || "manual",
        orderNo: r[8] || "",
        partyName: r[9] || "",
        partyId: byName.get(String(r[9] || "").trim().toLowerCase()) || "",
        status: String(r[10] || "in").toLowerCase() === "delivered" ? "delivered" : "in",
        deliveredQty: num(r[11]),
        image: old.image || "",
        imageFileId: old.imageFileId || "",
        imageSyncedFp: old.image
          ? String(old.image).length + ":" + String(old.image).slice(-40)
          : "",
        createdAt: at,
        updatedAt: parseStamp(r[13], at),
      };
    });
    for (const s of state.stock) {
      const o = s.orderNo ? state.orders.find((x) => x.no === s.orderNo) : null;
      s.orderId = o ? o.id : "";
    }
    if (Array.isArray(sheets.stockImages)) {
      const byId = new Map();
      for (const r of rows(sheets.stockImages)) {
        if (deleteMarker(r)) continue;
        const id = String(r[0] || "").trim();
        if (!id) continue;
        const rec = byId.get(id) || { fileId: "", parts: [] };
        const cell = String(r[2] || "").trim();
        if (cell.startsWith("data:")) {
          /* purana format: poori image aik cell mein */
          rec.parts.push({ part: 1, text: cell });
        } else if (cell) {
          rec.fileId = cell;
        }
        const chunk = String(r[5] || "");
        if (chunk) rec.parts.push({ part: num(r[3]), text: chunk });
        byId.set(id, rec);
      }
      for (const s of state.stock) {
        const rec = byId.get(s.id);
        if (!rec) continue;
        if (rec.fileId) s.imageFileId = rec.fileId;
        if (rec.parts.length) {
          rec.parts.sort((a, b) => a.part - b.part);
          const data = rec.parts.map((p) => p.text).join("");
          if (data.startsWith("data:")) {
            s.image = data;
            s.imageSyncedFp = String(data).length + ":" + String(data).slice(-40);
          }
        }
      }
    }
  }

  const maxOrders = state.orders.reduce((max, o) => {
    const m = String(o.no).match(/(\d+)\s*$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  if (maxOrders) state.settings.orderCounter = maxOrders + 1;

  // invoice counter
  const maxNo = state.invoices.reduce((max, i) => {
    const m = String(i.no).match(/(\d+)\s*$/);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  state.settings.invoiceCounter = maxNo + 1;
  state.meta.changed = 0;
  state.meta.lastSync = Date.now();
}
