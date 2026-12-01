/* ============================================================
   Hisab / Reports — period totals, chart, categories, dues
   ============================================================ */

import { Store, todayISO } from "../store.js";
import { $, $$, esc, icon, money, fmtDate, download, toast } from "../ui.js";
import { ui, rerender, openParty, setTab } from "../runtime.js";
import { openEntryDetail } from "./entries.js";
import { MASKED_AMOUNT, amountsRevealed, displayAmount, openAmountUnlock } from "../privacy.js";

const RANGES = [
  { id: "today", label: "Aaj" },
  { id: "week", label: "7 din" },
  { id: "month", label: "Is mahine" },
  { id: "all", label: "Sab" },
];

const displaySignedAmount = (value, positive) =>
  amountsRevealed() ? `${positive ? "+" : "−"}${money(value, { bare: true })}` : MASKED_AMOUNT;

function rangeBounds(id) {
  const today = todayISO();
  if (id === "today") return { from: today, to: today, label: "Aaj" };
  if (id === "week") return { from: todayISO(new Date(Date.now() - 6 * 86400000)), to: today, label: "Aakhri 7 din" };
  if (id === "month") return { from: today.slice(0, 7) + "-01", to: today, label: "Is mahine" };
  return { from: "2000-01-01", to: today, label: "Sab kuch" };
}

function chartHTML() {
  const days = Array.from({ length: 7 }, (_, i) => todayISO(new Date(Date.now() - (6 - i) * 86400000)));
  const rows = days.map((d) => ({ d, ...Store.totalsInRange(d, d) }));
  const max = Math.max(1, ...rows.map((r) => Math.max(r.credit, r.debit)));

  return `<div class="chart">
    ${rows
      .map((r) => {
        const label = new Date(r.d + "T00:00:00").toLocaleDateString("en-US", { weekday: "narrow" });
        return `<div class="bar-col">
          <div class="bars">
            <span class="bar in" style="height:${Math.max(3, (r.credit / max) * 100)}%" title="In ${displayAmount(r.credit)}"></span>
            <span class="bar out" style="height:${Math.max(3, (r.debit / max) * 100)}%" title="Out ${displayAmount(r.debit)}"></span>
          </div>
          <span class="bar-label">${esc(label)}</span>
        </div>`;
      })
      .join("")}
  </div>
  <div class="legend"><span><i style="background:#45e392"></i>Wasool</span><span><i style="background:#ff8a5c"></i>Kharch</span></div>`;
}

function reportEntriesHTML(kind, b) {
  if (kind !== "credit" && kind !== "debit" && kind !== "invoice") return "";

  const shell = (title, list, rowsHTML, total, totalCls, emptyIcon, emptyTitle, emptySub) => `<div class="section">
      <div class="section-head">
        <div class="section-title">${title} <small>${list.length}</small></div>
        <button class="section-link" data-report-close>${icon("close")} Band</button>
      </div>
      ${rowsHTML || `<div class="empty">${icon(emptyIcon)}<b>${emptyTitle}</b><span>${emptySub}</span></div>`}
      <div class="report-total">Total: <b class="${totalCls}">${displayAmount(total)}</b></div>
    </div>`;

  if (kind === "invoice") {
    const list = Store.state.invoices
      .filter((inv) => inv.date >= b.from && inv.date <= b.to)
      .sort((a, c) => (a.date === c.date ? (c.createdAt || 0) - (a.createdAt || 0) : a.date < c.date ? 1 : -1));
    const total = list.reduce((s, inv) => s + (Number(inv.total) || 0), 0);
    const rowsHTML = list.length
      ? `<div class="list">${list
          .map(
            (inv) => `<button class="row" data-report-invoice="${esc(inv.id)}" type="button">
              <span class="avatar teal">${icon("inout", "i")}</span>
              <span class="r-main">
                <span class="r-title" style="display:block">${esc(inv.partyName || "Invoice")}</span>
                <span class="r-sub" style="display:block">${esc([inv.no, `${inv.items.length} item(s)`, fmtDate(inv.date)].filter(Boolean).join(" · "))}</span>
              </span>
              <span class="r-amt">
                <b>${displayAmount(inv.total)}</b>
                <small>Invoice</small>
              </span>
            </button>`
          )
          .join("")}</div>`
      : "";
    return shell("Invoices", list, rowsHTML, total, "", "inout", "Koi invoice nahi", "Is arsay mein koi invoice nahi bani");
  }

  const isCredit = kind === "credit";
  const list = Store.state.txns
    .filter((t) => t.kind === kind && t.date >= b.from && t.date <= b.to)
    .sort((a, c) => (a.date === c.date ? (c.createdAt || 0) - (a.createdAt || 0) : a.date < c.date ? 1 : -1));
  const total = list.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const rowsHTML = list.length
    ? `<div class="list">${list
        .map(
          (t) => `<button class="row" data-report-txn="${esc(t.id)}" type="button">
            <span class="avatar ${isCredit ? "green" : "red"}">${icon(isCredit ? "credit" : "debit", "i")}</span>
            <span class="r-main">
              <span class="r-title" style="display:block">${esc(t.partyName || t.category || (isCredit ? "Wasooli" : "Kharch"))}</span>
              <span class="r-sub" style="display:block">${esc([t.category, t.account, fmtDate(t.date)].filter(Boolean).join(" · "))}</span>
            </span>
            <span class="r-amt">
              <b class="${isCredit ? "amt-in" : "amt-out"}">${displaySignedAmount(t.amount, isCredit)}</b>
              <small>${isCredit ? "Wasool" : "Kharch"}</small>
            </span>
          </button>`
        )
        .join("")}</div>`
    : "";
  return shell(
    isCredit ? "Wasool (Credit) entries" : "Kharch (Debit) entries",
    list,
    rowsHTML,
    total,
    isCredit ? "amt-in" : "amt-out",
    isCredit ? "credit" : "debit",
    "Koi entry nahi",
    `Is arsay mein koi ${isCredit ? "wasooli" : "kharch"} entry nahi`
  );
}

export function renderReports() {
  const b = rangeBounds(ui.reportRange);
  const t = Store.totalsInRange(b.from, b.to);

  const catMap = new Map();
  let invoices = 0;
  let invoiceValue = 0;
  for (const txn of Store.state.txns) {
    if (txn.date < b.from || txn.date > b.to) continue;
    if (txn.kind !== "debit") continue;
    const key = txn.category || "Other";
    catMap.set(key, (catMap.get(key) || 0) + txn.amount);
  }
  for (const inv of Store.state.invoices) {
    if (inv.date < b.from || inv.date > b.to) continue;
    invoices++;
    invoiceValue += inv.total;
  }
  const cats = [...catMap.entries()].sort((a, c) => c[1] - a[1]).slice(0, 8);
  const catMax = Math.max(1, ...cats.map((c) => c[1]));

  const dues = Store.state.parties
    .filter((p) => p.type !== "vendor")
    .map((p) => ({ p, due: Store.partyStats(p.id).due }))
    .filter((x) => x.due > 0)
    .sort((a, c) => c.due - a.due)
    .slice(0, 6);

  return `
    <div class="section-head" style="margin-top:6px">
      <div class="section-title" style="font-size:19px;letter-spacing:-.01em">Hisab</div>
      <button class="section-link" data-export>${icon("download")} CSV</button>
    </div>

    <div class="chip-row" style="margin-bottom:14px">
      ${RANGES.map((r) => `<button class="chip ${ui.reportRange === r.id ? "active" : ""}" data-range="${r.id}">${r.label}</button>`).join("")}
    </div>

    <div class="balance-card">
      <div class="bc-label">
        <span>${esc(b.label)} · Net</span>
        <button class="bc-eye ${amountsRevealed() ? "on" : ""}" data-reveal-amounts type="button"
                aria-label="${amountsRevealed() ? "Amounts chupayain" : "Amounts dikhain"}"
                title="${amountsRevealed() ? "Amounts chupayain" : "PIN / fingerprint se dikhain"}">
          ${icon(amountsRevealed() ? "eye-off" : "eye")}
        </button>
      </div>
      <div class="bc-value ${t.net < 0 ? "neg" : ""}">${displayAmount(t.net)}</div>
      <div class="bc-sub">${esc(fmtDate(b.from))}${b.from !== b.to ? " — " + esc(fmtDate(b.to)) : ""}</div>
      <div class="bc-split">
        <button class="bc-card in ${ui.reportKind === "credit" ? "on" : ""}" data-report-kind="credit" type="button">
          <span>Wasool (Credit)</span><b>${displayAmount(t.credit)}</b>
          <small>${ui.reportKind === "credit" ? "Entries neeche" : "Entries dekhein"}</small>
        </button>
        <button class="bc-card out ${ui.reportKind === "debit" ? "on" : ""}" data-report-kind="debit" type="button">
          <span>Kharch (Debit)</span><b>${displayAmount(t.debit)}</b>
          <small>${ui.reportKind === "debit" ? "Entries neeche" : "Entries dekhein"}</small>
        </button>
      </div>
    </div>

    ${reportEntriesHTML(ui.reportKind, b)}

    <div class="stat-grid" style="margin-top:10px">
      <button class="stat stat-btn ${ui.reportKind === "invoice" ? "on" : ""}" data-report-kind="invoice" type="button">
        <div class="s-top">${icon("inout")} Invoices</div><b>${invoices}</b>
        <small class="stat-hint">${ui.reportKind === "invoice" ? "List neeche" : "List dekhein"}</small>
      </button>
      <button class="stat stat-btn ${ui.reportKind === "invoice" ? "on" : ""}" data-report-kind="invoice" type="button">
        <div class="s-top">${icon("wallet")} Invoice value</div><b>${displayAmount(invoiceValue)}</b>
        <small class="stat-hint">${ui.reportKind === "invoice" ? "List neeche" : "List dekhein"}</small>
      </button>
    </div>

    <div class="section">
      <div class="section-head">
        <div class="section-title">Sab se zyada baqi</div>
        <button class="section-link" data-goto-parties>Sab dekhein ${icon("chev")}</button>
      </div>
      <div style="padding:0">
        ${
          dues.length
            ? `<div class="list">${dues
                .map(
                  ({ p, due }) => `<button class="row" data-party="${esc(p.id)}">
                    <span class="avatar ${""}">${esc(p.name.slice(0, 2).toUpperCase())}</span>
                    <span class="r-main" style="display:block"><span class="r-title" style="display:block">${esc(p.name)}</span><span class="r-sub" style="display:block">${p.phone ? esc(p.phone) : "No number"}</span></span>
                    <span class="r-amt"><b class="amt-due">${displayAmount(due)}</b><small>Baqi</small></span>
                  </button>`
                )
                .join("")}</div>`
            : `<div class="empty">${icon("check")}<b>Sab clear hai</b><span>Kisi party ka baqi nahi</span></div>`
        }
      </div>
    </div>

    <div class="section">
      <div class="section-head"><div class="section-title">Aakhri 7 din</div></div>
      <div class="card pad">${chartHTML()}</div>
    </div>

    <div class="section">
      <div class="section-head">
        <div class="section-title">Kharch ki categories</div>
        <span class="badge amber">${displayAmount(t.debit)}</span>
      </div>
      <div class="card pad" style="padding:8px 14px">
        ${
          cats.length
            ? cats
                .map(
                  ([name, val]) => `<div class="cat-row">
                    <span class="c-name">${esc(name)}</span>
                    <span class="cat-bar"><i style="width:${Math.max(4, (val / catMax) * 100)}%"></i></span>
                    <span class="c-val num">${displayAmount(val)}</span>
                  </div>`
                )
                .join("")
            : `<div class="empty">${icon("chart")}<b>Koi kharch nahi</b><span>Is arsay mein koi debit entry nahi</span></div>`
        }
      </div>
    </div>`;
}

export function bindReports() {
  $("[data-reveal-amounts]")?.addEventListener("click", openAmountUnlock);

  $$("[data-range]").forEach((btn) => {
    btn.onclick = () => {
      ui.reportRange = btn.dataset.range;
      rerender();
    };
  });

  $$("[data-report-kind]").forEach((btn) => {
    btn.onclick = () => {
      ui.reportKind = ui.reportKind === btn.dataset.reportKind ? "" : btn.dataset.reportKind;
      rerender();
    };
  });

  $("[data-report-close]")?.addEventListener("click", () => {
    ui.reportKind = "";
    rerender();
  });

  $$("[data-report-txn]").forEach((btn) => {
    btn.onclick = () => openEntryDetail("txn", btn.dataset.reportTxn);
  });

  $$("[data-report-invoice]").forEach((btn) => {
    btn.onclick = () => openEntryDetail("invoice", btn.dataset.reportInvoice);
  });

  $$("[data-party]").forEach((btn) => {
    btn.onclick = () => openParty(btn.dataset.party);
  });

  $("[data-goto-parties]")?.addEventListener("click", () => setTab("parties"));

  $("[data-export]")?.addEventListener("click", () => {
    download(`pak-printer-entries-${todayISO()}.csv`, "\ufeff" + Store.csv("txns"), "text/csv;charset=utf-8");
    toast("CSV download ho gayi");
  });
}
