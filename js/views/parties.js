/* ============================================================
   Parties — list + party ledger / statement
   ============================================================ */

import { Store, todayISO } from "../store.js";
import {
  $, $$, esc, icon, money, fmtDate, relDay, initials, avatarColor, toast,
  openSheet, confirmDialog, shareText, sharePdf,
} from "../ui.js";
import { createPdf, createStatementPdf } from "../pdf.js";
import { newPartyDialog, openTxnModal, openInvoiceModal, openEntryDetail, openAdvanceDialog, openAdvanceDetail, openAdvanceReturnForVendor } from "./entries.js";
import { ui, rerender, openParty, goBackToParties } from "../runtime.js";
import { amountsRevealed, displayAmount, openAmountUnlock } from "../privacy.js";
import { scheduleSync } from "../sync.js";

function dueLabel(due, type = "customer") {
  if (Math.abs(due) < 0.5) return { cls: "amt-zero", text: "Clear", sub: "Hisab barabar" };
  if (type === "vendor") {
    if (due < 0) return { cls: "amt-due", text: money(-due), sub: "Dena hai" };
    return { cls: "amt-in", text: money(due), sub: "Advance diya" };
  }
  if (due > 0) return { cls: "amt-due", text: money(due), sub: "Baqi hai" };
  return { cls: "amt-in", text: money(-due), sub: "Advance" };
}

function partyCard(p) {
  const st = Store.partyStats(p.id);
  const d = dueLabel(st.due, p.type);
  return `<button class="party-card" data-party-id="${esc(p.id)}">
    <span class="avatar ${avatarColor(p.name)}">${esc(initials(p.name))}</span>
    <span class="p-main" style="display:block">
      <span class="p-name" style="display:block">${esc(p.name)}</span>
      <span class="p-meta" style="display:flex">${esc(p.type === "vendor" ? "Vendor" : "Customer")}${p.phone ? " · " + esc(p.phone) : ""} · ${st.count} entries</span>
    </span>
    <span class="p-amt"><b class="${d.cls}">${d.text}</b><small>${d.sub}</small></span>
  </button>`;
}

function visibleParties() {
  const q = ui.search.trim().toLowerCase();
  let list = Store.state.parties.filter((p) => {
    const okType = ui.partyFilter === "all" || p.type === ui.partyFilter;
    const okText = !q || p.name.toLowerCase().includes(q) || String(p.phone || "").includes(q);
    return okType && okText;
  });
  list.sort((a, b) => {
    const da = Store.partyStats(a.id).due;
    const db = Store.partyStats(b.id).due;
    if (Math.abs(db) !== Math.abs(da)) return Math.abs(db) - Math.abs(da);
    return a.name.localeCompare(b.name);
  });
  return list;
}

function listHTML() {
  const list = visibleParties();
  if (!list.length) {
    return `<div class="empty">${icon("users")}<b>${ui.search ? "Koi party nahi mili" : "Abhi koi party nahi"}</b><span>${
      ui.search ? "Doosra naam try karain" : "Upar + button se pehli party add karain"
    }</span></div>`;
  }
  return list.map(partyCard).join("");
}

export function renderParties() {
  const due = Store.totalReceivable();
  const payable = Store.totalPayable();
  const customers = Store.state.parties.filter((p) => p.type !== "vendor").length;
  const vendors = Store.state.parties.length - customers;

  return `
    <div class="section-head" style="margin-top:6px">
      <div>
        <div class="section-title" style="font-size:19px;letter-spacing:-.01em">Parties</div>
        <div class="section-title" style="font-size:11px;font-weight:500;color:var(--muted-2);margin-top:2px">${customers} customers · ${vendors} vendors</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <button class="bc-eye ${amountsRevealed() ? "on" : ""}" data-reveal-amounts type="button"
                aria-label="${amountsRevealed() ? "Amounts chupayain" : "Amounts dikhain"}"
                title="${amountsRevealed() ? "Amounts chupayain" : "PIN / fingerprint se dikhain"}">
          ${icon(amountsRevealed() ? "eye-off" : "eye")}
        </button>
        <button class="icon-btn" data-add-party aria-label="Nayi party" style="color:#ff8b82;background:var(--red-soft);border-color:rgba(227,58,50,.28)">${icon("plus")}</button>
      </div>
    </div>

    <div class="stat-grid" style="margin-bottom:12px">
      <div class="stat"><div class="s-top">${icon("users")} Wasooli baqi</div><b class="${due > 0 ? "amt-due" : ""}">${displayAmount(due)}</b></div>
      <div class="stat"><div class="s-top">${icon("wallet")} Dena baqi</div><b class="${payable > 0 ? "amt-out" : ""}">${displayAmount(payable)}</b></div>
    </div>

    <div class="search-wrap">${icon("search")}<input class="input" data-search placeholder="Party ka naam ya number search karain" value="${esc(ui.search)}" autocomplete="off" /></div>

    <div class="chip-row" data-filters style="margin-bottom:12px">
      <button class="chip ${ui.partyFilter === "all" ? "active" : ""}" data-filter="all">Sab</button>
      <button class="chip ${ui.partyFilter === "customer" ? "active" : ""}" data-filter="customer">Customers</button>
      <button class="chip ${ui.partyFilter === "vendor" ? "active" : ""}" data-filter="vendor">Vendors</button>
    </div>

    <div id="partyList">${listHTML()}</div>`;
}

export function bindParties() {
  const add = $("[data-add-party]");
  if (add)
    add.onclick = async () => {
      const p = await newPartyDialog();
      if (p) {
        scheduleSync();
        rerender();
        openParty(p.id);
      }
    };

  $("[data-reveal-amounts]")?.addEventListener("click", openAmountUnlock);

  const search = $("[data-search]");
  if (search) {
    search.oninput = () => {
      ui.search = search.value;
      const box = $("#partyList");
      if (box) {
        box.innerHTML = listHTML();
        bindCards();
      }
    };
  }

  const filters = $("[data-filters]");
  if (filters) {
    filters.querySelectorAll("[data-filter]").forEach((btn) => {
      btn.onclick = () => {
        ui.partyFilter = btn.dataset.filter;
        rerender();
      };
    });
  }

  bindCards();
}

function bindCards() {
  $$("[data-party-id]").forEach((btn) => {
    btn.onclick = () => openParty(btn.dataset.partyId);
  });
}

/* ------------------------------------------------------------------ */
/*  party detail                                                       */
/* ------------------------------------------------------------------ */
export function renderParty(id) {
  const p = Store.party(id);
  if (!p) {
    return `<div class="empty">${icon("users")}<b>Party nahi mili</b><span>Yeh party delete ho gayi hai</span></div>`;
  }

  const st = Store.partyStats(p.id);
  const isVendor = p.type === "vendor";
  const adv = isVendor ? Store.vendorAdvanceStats(p.id) : { open: 0, count: 0 };
  const advances = isVendor ? Store.vendorAdvances(p.id) : [];
  const d = dueLabel(st.due, p.type);
  const ledger = Store.ledger(p.id);
  const dueTitle = isVendor
    ? st.due > 0.5 ? "Advance diya" : st.due < -0.5 ? "Dena hai (payable)" : "Hisab clear"
    : st.due > 0 ? "Baqi (receivable)" : "Advance";

  return `
    <div class="detail-head">
      <button class="back-btn" data-back>${icon("back")} Parties</button>
      <div class="detail-hero">
        <div class="dh-top">
          <span class="avatar ${avatarColor(p.name)}" style="width:50px;height:50px;border-radius:16px;font-size:17px">${esc(initials(p.name))}</span>
          <div style="flex:1;min-width:0">
            <div class="dh-name">${esc(p.name)}</div>
            <div class="dh-meta">
              <span class="badge ${isVendor ? "amber" : "teal"}">${isVendor ? "Vendor" : "Customer"}</span>
              ${p.phone ? `<a href="tel:${esc(p.phone)}" style="display:inline-flex;align-items:center;gap:3px">${icon("phone", "i-sm")} ${esc(p.phone)}</a>` : ""}
            </div>
          </div>
          <button class="icon-btn" data-edit aria-label="Edit">${icon("edit")}</button>
        </div>

        <div class="dh-due">
          <div><span>${dueTitle}</span><b class="${d.cls}">${d.text}</b></div>
          <div style="text-align:right">
            <span>${isVendor ? "Total bills" : "Total invoice"}</span>
            <div style="font-size:13.5px;font-weight:650;margin-top:4px">${money(isVendor ? (st.billsTotal || 0) : st.invoiced)}</div>
            ${isVendor ? `<div style="font-size:11px;color:var(--muted);margin-top:2px">Bills paid ${money(st.billsPaid || 0)}</div>` : ""}
            ${isVendor && adv.open > 0.5 ? `<div style="font-size:11px;color:var(--muted);margin-top:2px">Advance baqi ${money(adv.open)}</div>` : ""}
          </div>
        </div>
      </div>

      <div class="detail-actions">
        <button class="btn primary" data-wasooli>${icon("credit")} ${isVendor ? "Advance wasool" : "Wasooli"}</button>
        ${isVendor ? `<button class="btn teal" data-advance>${icon("debit")} Advance diya</button>` : ""}
        ${!isVendor ? `<button class="btn teal" data-new-inv>${icon("inout")} Naya In/Out</button>` : ""}
        <button class="btn ghost sm" data-statement>${icon("share")} Statement share</button>
        <button class="btn ghost sm" data-create-pdf>${icon("sheet")} Create PDF</button>
      </div>

      ${
        isVendor
          ? `<div class="section">
              <div class="section-head">
                <div class="section-title">Advance <small>· ${adv.count}</small></div>
                ${adv.open > 0.5 ? `<span class="badge amber">${money(adv.open)} baqi</span>` : ""}
              </div>
              ${
                advances.length
                  ? `<div class="list">${advances.map((a) => {
                      const s = Store.advanceStats(a);
                      return `<button class="row" data-advance-id="${esc(a.id)}" type="button">
                        <span class="avatar amber">${icon("debit", "i")}</span>
                        <span class="row-main"><b class="row-title">Advance diya</b>
                          <small class="row-sub">${fmtDate(a.date, "d MMM")}${a.notes ? " · " + esc(a.notes) : ""}</small></span>
                        <span class="row-right"><b>${money(a.amount)}</b><small>${s.open > 0.5 ? "Baqi " + money(s.open) : "Settle"}</small></span>
                      </button>`;
                    }).join("")}</div>`
                  : `<div class="card pad"><div class="empty">${icon("wallet")}<b>Abhi koi advance nahi</b><span>Vendor ko emergency mein paisy diye hain to yahan dikhega</span></div></div>`
              }
            </div>`
          : ""
      }

    <div class="section">
      <div class="section-head">
        <div class="section-title">Account detail <small>· ${ledger.length} entries</small></div>
        ${p.opening ? `<span class="badge">Opening ${money(p.opening)}</span>` : ""}
      </div>
      ${
        ledger.length
          ? `<div class="timeline">${ledger.map(ledgerRow).join("")}</div>`
          : `<div class="card pad"><div class="empty">${icon("inout")}<b>Koi entry nahi</b><span>Invoice banayain ya wasooli likhain</span></div></div>`
      }
    </div>`;
}

function ledgerRow(r) {
  const isInv = r.type === "invoice";
  const isBill = r.type === "bill";
  const isAdvance = String(r.type || "").startsWith("advance");
  const isAdjust = r.type === "advance_adjust";
  const credit = r.type === "credit" || r.type === "advance_return";
  const entryType = isInv ? "invoice" : isBill ? "bill" : isAdvance ? "advance" : "txn";
  return `<button class="tl-item ${isInv ? "invoice" : credit ? "credit" : ""}" data-entry="${entryType}" data-id="${esc(r.id)}" style="width:100%;text-align:left;background:none;border:0">
    <div class="tl-body">
      <div class="tl-main">
        <div class="tl-title">${esc(r.title)}</div>
        <div class="tl-sub">${esc(relDay(r.date))}${r.sub ? " · " + esc(r.sub) : ""}</div>
      </div>
      <div class="tl-amt ${isAdjust ? "amt-zero" : credit ? "amt-in" : "amt-out"}">${isAdjust ? "= " : credit ? "+ " : ""}${money(r.amount)}</div>
    </div>
  </button>`;
}

export function bindParty() {
  $("[data-back]")?.addEventListener("click", goBackToParties);

  const p = Store.party(ui.partyId);
  if (!p) return;

  $("[data-wasooli]")?.addEventListener("click", () => {
    if (p.type === "vendor") openAdvanceReturnForVendor(p.id);
    else openTxnModal({ kind: "credit", party: p });
  });
  $("[data-advance]")?.addEventListener("click", () => openAdvanceDialog(p));
  $$("[data-advance-id]").forEach((row) => {
    row.onclick = () => openAdvanceDetail(row.dataset.advanceId);
  });
  $("[data-new-inv]")?.addEventListener("click", () => openInvoiceModal({ party: p }));
  $("[data-edit]")?.addEventListener("click", () => editPartyDialog(p));

  $("[data-statement]")?.addEventListener("click", () => openStatementDialog(p));
  $("[data-create-pdf]")?.addEventListener("click", () => openStatementDialog(p));

  $$("[data-entry]").forEach((row) => {
    row.addEventListener("click", () => openEntryDetail(row.dataset.entry, row.dataset.id));
  });
}

/** item lines for one invoice / bill row — text aur PDF donon mein yahi dikhte hain */
function entryDetailLines(r) {
  const ref = r?.ref;
  const items = ref?.items;
  const lines = [];
  if (Array.isArray(items)) {
    items.filter((it) => it && it.name).forEach((it) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.unitPrice) || 0;
      lines.push(`${it.name}  ${qty} × ${money(rate, { bare: true })} = ${money(qty * rate)}`);
    });
  }
  // discount bhi dikhao, warna item total aur invoice total ka farq samajh nahi aata
  const discount = Math.abs(Number(ref?.discount) || 0);
  if (discount > 0.005) lines.push(`Discount: -${money(discount)}`);
  return lines;
}

/* ---------------------- statement date range ---------------------- */
let lastStatementRange = null;

function normalizeRange(range) {
  if (!range) return null;
  const from = String(range.from || "");
  const to = String(range.to || "");
  if (!from && !to) return null;
  return {
    from,
    to,
    days: Number(range.days) || 0,
    label: String(range.label || `${from || "Shuru"} se ${to || "Aaj"}`),
  };
}

function rangeForDays(days) {
  const n = Math.max(1, Number(days) || 1);
  const d = new Date();
  d.setDate(d.getDate() - n + 1);
  return { from: todayISO(d), to: todayISO(), days: n, label: `Pichhle ${n} din` };
}

export function statementRangeLabel(range) {
  const r = normalizeRange(range);
  if (!r) return "Poori statement";
  return `${r.label} · ${r.from || "shuru"} se ${r.to || "aaj"}`;
}

export function filterStatementLedger(rows, range) {
  const r = normalizeRange(range);
  if (!r) return [...rows];
  return rows.filter((row) => {
    const d = String(row.date || "");
    return (!r.from || d >= r.from) && (!r.to || d <= r.to);
  });
}

function openStatementDialog(p) {
  let range = lastStatementRange ? { ...lastStatementRange } : null;

  const sheet = openSheet({
    title: "Statement date range",
    sub: `${p.name} · marzi ke din ya poora hisab`,
    center: true,
    body: `<div class="seg" data-stmt-presets style="margin-bottom:12px">
        <button type="button" data-preset="7">7 din</button>
        <button type="button" data-preset="30">30 din</button>
        <button type="button" data-preset="90">90 din</button>
        <button type="button" data-preset="all">Poori statement</button>
      </div>
      <div class="field"><label class="label">Se</label><input class="input" type="date" data-stmt-from /></div>
      <div class="field" style="margin-bottom:8px"><label class="label">Tak</label><input class="input" type="date" data-stmt-to /></div>
      <div class="info-box" data-stmt-preview>${icon("calendar")}<span></span></div>`,
    footer: `<button class="btn" data-stmt-text>${icon("share")} Text share</button>
             <button class="btn primary" data-stmt-pdf>${icon("sheet")} PDF banayain</button>`,
  });

  const fromEl = sheet.body.querySelector("[data-stmt-from]");
  const toEl = sheet.body.querySelector("[data-stmt-to]");
  const preview = sheet.body.querySelector("[data-stmt-preview] span");

  const paint = () => {
    fromEl.value = range?.from || "";
    toEl.value = range?.to || "";
    sheet.body.querySelectorAll("[data-preset]").forEach((btn) => {
      const on = btn.dataset.preset === "all"
        ? !range
        : !!range && Number(range.days) === Number(btn.dataset.preset);
      btn.classList.toggle("on", on);
    });
    const n = filterStatementLedger(Store.ledger(p.id), range).length;
    preview.textContent = `${statementRangeLabel(range)} · ${n} entries`;
  };

  sheet.body.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.onclick = () => {
      const days = btn.dataset.preset === "all" ? 0 : Number(btn.dataset.preset);
      range = days ? rangeForDays(days) : null;
      lastStatementRange = range;
      paint();
    };
  });

  const onDate = () => {
    const next = { from: fromEl.value, to: toEl.value, label: "Marzi ka range" };
    range = normalizeRange(next);
    lastStatementRange = range;
    paint();
  };
  fromEl.onchange = onDate;
  toEl.onchange = onDate;

  sheet.foot.querySelector("[data-stmt-text]").onclick = () => {
    lastStatementRange = range;
    sheet.close();
    shareText(statementText(p, range), `${p.name} — Statement`);
  };

  sheet.foot.querySelector("[data-stmt-pdf]").onclick = async () => {
    lastStatementRange = range;
    sheet.close();
    try {
      const base = String(p.name || "party").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "") || "party";
      const blob = createStatementPdf(statementPdfData(p, range));
      await sharePdf(blob, `${base}-statement.pdf`);
    } catch (e) {
      toast("PDF nahi ban saka", "err");
    }
  };

  paint();
}

/** Statement ki sab lines — share text aur PDF isi se bante hain */
export function statementLines(p, range = null) {
  const st = Store.partyStats(p.id);
  const owner = Store.ownerInfo();
  const stSet = Store.state.settings;
  const hasOwner = !!(String(stSet.ownerName || "").trim() || String(stSet.ownerPhone || "").trim());
  const ledger = filterStatementLedger(Store.ledger(p.id), range)
    .filter((r) => r.type !== "advance_adjust")
    .reverse();
  const isVendor = p.type === "vendor";
  const inColumn = (r) => isVendor
    ? (r.type === "invoice" || r.type === "bill" || r.type === "advance_return" || r.dir === "credit")
    : r.dir === "credit";
  const periodIn = ledger.reduce((s, r) => s + (inColumn(r) ? Number(r.amount) || 0 : 0), 0);
  const periodOut = ledger.reduce((s, r) => s + (!inColumn(r) ? Number(r.amount) || 0 : 0), 0);
  const lines = [];
  for (const r of ledger) {
    const tag = r.type === "invoice" ? "Invoice"
      : r.type === "credit" ? "Received"
      : r.type === "bill" ? "Bill"
      : r.type === "advance" ? "Advance diya"
      : r.type === "advance_return" ? "Advance wasool"
      : r.type === "advance_adjust" ? "Bill sy katwa"
      : "Paid";
    const extra = r.type === "invoice" || r.type === "bill" ? (r.title ? " · " + r.title : "") : "";
    lines.push(`${fmtDate(r.date)} · ${tag} · ${money(r.amount)}${extra}`);
    // har invoice / bill number ke neeche uski detail
    lines.push(...entryDetailLines(r));
  }
  const balanceLine =
    p.type === "vendor"
      ? st.due <= 0
        ? `*Dena hai: ${money(-st.due)}*`
        : `*Advance diya: ${money(st.due)}*`
      : st.due >= 0
      ? `*Baqi: ${money(st.due)}*`
      : `*Advance: ${money(-st.due)}*`;
  const totals = p.type === "vendor"
    ? [
        `Total bills: ${money(st.billsTotal || 0)}`,
        `Bills paid: ${money(st.billsPaid || 0)}`,
        st.advance > 0.5 ? `Advance baqi: ${money(st.advance)}` : "",
        st.received > 0.5 ? `Total received: ${money(st.received)}` : "",
      ].filter(Boolean)
    : [
        `Total invoice: ${money(st.invoiced)}`,
        `Total wasool: ${money(st.received)}`,
      ];
  return [
    "*PAK PRINTER*",
    "Party Statement",
    `Party: ${p.name}`,
    p.phone ? `Phone: ${p.phone}` : "",
    `Period: ${statementRangeLabel(range)}`,
    `Opening balance: ${money(Number(p.opening) || 0)}`,
    `Entries: ${ledger.length} · Is period mein IN ${money(periodIn)} / OUT ${money(periodOut)}`,
    "--------------------------------",
    ...lines,
    "--------------------------------",
    ...totals,
    balanceLine,
    `Date: ${fmtDate(new Date().toISOString().slice(0, 10))}`,
    ...(hasOwner ? ["", `*${owner.name}*`, owner.phone ? `Mobile: ${owner.phone}` : ""] : []),
  ].filter(Boolean);
}

export function statementText(p, range = null) {
  return statementLines(p, range).join("\n");
}

/** PDF ke liye bold (*) markers hata dete hain */
export function statementPdfLines(p, range = null) {
  return statementLines(p, range).map((line) => String(line).replace(/\*/g, ""));
}

/** Designed PDF ke liye fixed-width date: 01 AUG 2026 (sample ki tarah). */
function statementPdfDate(iso) {
  const s = String(iso || "");
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return fmtDate(iso).toUpperCase();
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const mon = months[Number(m[2]) - 1] || "";
  return `${m[3]} ${mon} ${m[1]}`.trim();
}

/** Designed PDF ka heading — sample ki tarah uppercase date range. */
export function statementPdfPeriod(range = null) {
  const r = normalizeRange(range);
  if (!r) return "POORI STATEMENT";
  const from = r.from ? statementPdfDate(r.from) : "SHURU";
  const to = r.to ? statementPdfDate(r.to) : "AAJ";
  return `${from} TO ${to}`;
}

/** Statement PDF ke balance column ke liye har row ka asar. */
function statementRowSign(r, partyType) {
  if (r.type === "invoice" || r.type === "bill") return 1;
  if (r.type === "advance_adjust") return 0;
  if (partyType === "vendor") {
    // vendor: invoice/bill payable barhate hain; payment/advance kam karte hain;
    // advance wapas aur credit entries payable wapis barhate hain
    if (r.type === "advance") return -1;
    if (r.type === "advance_return") return 1;
    return r.dir === "credit" ? 1 : -1;
  }
  // customer: invoice barhata hai; wasooli aur refund dono baqi kam karte hain
  return -1;
}

/** Designed PDF ke liye structured rows — text share se alag layout. */
export function statementPdfData(p, range = null) {
  const st = Store.partyStats(p.id);
  const owner = Store.ownerInfo();
  const stSet = Store.state.settings;
  const hasOwner = !!(String(stSet.ownerName || "").trim() || String(stSet.ownerPhone || "").trim());
  const ledger = filterStatementLedger(Store.ledger(p.id), range)
    .filter((r) => r.type !== "advance_adjust")
    .reverse();
  const isVendor = p.type === "vendor";
  const inColumn = (r) => isVendor
    ? (r.type === "invoice" || r.type === "bill" || r.type === "advance_return" || r.dir === "credit")
    : r.dir === "credit";
  const periodIn = ledger.reduce((s, r) => s + (inColumn(r) ? Number(r.amount) || 0 : 0), 0);
  const periodOut = ledger.reduce((s, r) => s + (!inColumn(r) ? Number(r.amount) || 0 : 0), 0);
  let running = Number(p.opening) || 0;

  const rows = ledger.map((r) => {
    const tag = r.type === "invoice" ? "Invoice"
      : r.type === "credit" ? (isVendor ? "Received" : "Received")
      : r.type === "bill" ? "Bill"
      : r.type === "advance" ? "Advance diya"
      : r.type === "advance_return" ? "Advance wasool"
      : r.type === "advance_adjust" ? "Bill sy katwa"
      : "Paid";
    const amount = Number(r.amount) || 0;
    const isIn = inColumn(r);
    running += statementRowSign(r, p.type) * amount;
    const hasItems = r.type === "invoice" || r.type === "bill";
    return {
      date: r.date ? statementPdfDate(r.date) : "",
      tag,
      title: r.title || "",
      sub: hasItems ? "" : String(r.sub || ""),
      out: isIn ? "" : money(amount),
      in: isIn ? money(amount) : "",
      balance: money(running),
      details: hasItems ? entryDetailLines(r) : [],
    };
  });

  let balanceLabel = "Baqi";
  let balanceValue = money(st.due);
  if (p.type === "vendor") {
    if (st.due <= 0) { balanceLabel = "Dena hai"; balanceValue = money(-st.due); }
    else { balanceLabel = "Advance diya"; balanceValue = money(st.due); }
  } else if (st.due < 0) {
    balanceLabel = "Advance";
    balanceValue = money(-st.due);
  }

  return {
    partyName: p.name,
    phone: p.phone || "",
    periodLabel: statementPdfPeriod(range),
    generatedOn: `Date: ${fmtDate(todayISO())}`,
    ownerName: hasOwner ? owner.name : "",
    ownerPhone: hasOwner ? owner.phone : "",
    rows,
    opening: Number(p.opening) || 0,
    openingLabel: "Opening balance",
    openingValue: money(Number(p.opening) || 0),
    totals: { out: money(periodOut), in: money(periodIn) },
    outLabel: isVendor ? "PAID OUT" : "OUT",
    inLabel: isVendor ? "BILL IN" : "IN",
    balanceLabel,
    balanceValue,
  };
}

/* ------------------------------------------------------------------ */
/*  edit party                                                         */
/* ------------------------------------------------------------------ */
export function editPartyDialog(p) {
  const sheet = openSheet({
    title: "Party edit karain",
    center: true,
    body: `
      <div class="field"><label class="label">Naam</label><input class="input" data-name value="${esc(p.name)}" /></div>
      <div class="field"><label class="label">Phone</label><input class="input" data-phone inputmode="tel" value="${esc(p.phone || "")}" /></div>
      <div class="field">
        <label class="label">Type</label>
        <select class="select" data-type>
          <option value="customer" ${p.type !== "vendor" ? "selected" : ""}>Customer</option>
          <option value="vendor" ${p.type === "vendor" ? "selected" : ""}>Vendor / Printer</option>
        </select>
      </div>
      <div class="field" style="margin-bottom:0"><label class="label" data-opening-label>Opening balance</label><input class="input" data-opening inputmode="decimal" value="${p.opening || ""}" /></div>`,
    footer: `<button class="btn danger" data-del style="flex:0 0 54px">${icon("trash")}</button><button class="btn primary" data-save>Save</button>`,
  });

  const typeEl = sheet.body.querySelector("[data-type]");
  const openingLabel = sheet.body.querySelector("[data-opening-label]");
  const paintOpening = () => {
    if (openingLabel) openingLabel.textContent = typeEl.value === "vendor" ? "Purana dena (printer ko)" : "Purana baqi (party se lena)";
  };
  typeEl.onchange = paintOpening;
  paintOpening();

  sheet.foot.querySelector("[data-save]").onclick = () => {
    const name = sheet.body.querySelector("[data-name]").value.trim();
    if (!name) return toast("Naam likhain", "err");
    Store.updateParty(p.id, {
      name,
      phone: sheet.body.querySelector("[data-phone]").value.trim(),
      type: sheet.body.querySelector("[data-type]").value,
      opening: Number(sheet.body.querySelector("[data-opening]").value) || 0,
    });
    sheet.close();
    scheduleSync();
    rerender();
    toast("Party update ho gayi");
  };

  sheet.foot.querySelector("[data-del]").onclick = async () => {
    const hasDocs = Store.partyHasDocs(p.id);
    const ok = await confirmDialog({
      title: "Party delete karain?",
      message: hasDocs
        ? `${p.name} ki tamam entries bhi delete ho jayengi. Yeh wapas nahi aayengi.`
        : `${p.name} party hatayi jayegi. Iski wasooli/kharch entries Hisab mein reh jayengi.`,
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteParty(p.id);
    sheet.close();
    scheduleSync();
    goBackToParties();
    toast(hasDocs ? "Party delete ho gayi" : "Party hatayi — entries Hisab mein hain");
  };
}
