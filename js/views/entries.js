/* ============================================================
   Entries — Credit / Debit / In-Out modals, pickers, receipts
   ============================================================ */

import { Store, todayISO } from "../store.js";
import {
  esc, icon, money, parseMoney, fmtDate, initials, avatarColor, toast,
  openSheet, openPicker, confirmDialog, shareText,
} from "../ui.js";
import { scheduleSync } from "../sync.js";
import { rerender, openParty, hooks } from "../runtime.js";

/* ------------------------------------------------------------------ */
/*  party picker                                                       */
/* ------------------------------------------------------------------ */
export function partyButtonHTML(p) {
  return `<button class="picker ${p ? "" : "empty"}" data-party type="button">
    <span class="avatar ${p ? avatarColor(p.name) : ""}">${p ? esc(initials(p.name)) : icon("users")}</span>
    <span class="picker-val">
      <b>${p ? esc(p.name) : "Party select karain"}</b>
      <small>${p ? esc([p.phone, p.type === "vendor" ? "Vendor" : "Customer"].filter(Boolean).join(" · ")) : "Tap kar ke party chunnain"}</small>
    </span>
    ${icon("chev")}
  </button>`;
}

export function pickParty(onPick, { title = "Party select karain" } = {}) {  const items = [...Store.state.parties]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => {
      const st = Store.partyStats(p.id);
      const right =
        p.type === "vendor"
          ? st.paid
            ? `<span class="amt-out">${money(st.paid)}</span>`
            : ""
          : st.due
          ? `<span class="amt-${st.due > 0 ? "due" : "in"}">${money(Math.abs(st.due))}</span>`
          : "";
      return {
        id: p.id,
        title: p.name,
        sub: [p.phone, p.type === "vendor" ? "Vendor" : "Customer", `${st.count} entries`].filter(Boolean).join(" · "),
        right,
      };
    });

  openPicker({
    title,
    items,
    placeholder: "Naam ya number se search karain",
    emptyText: "Koi party nahi mili",
    addLabel: "Nayi party add karain",
    onPick: async (it) => {
      if (it === null) {
        const p = await newPartyDialog();
        if (p) onPick?.(p);
        return;
      }
      onPick?.(Store.party(it.id));
    },
  });
}

export function pickVendor(onPick, { title = "Vendor select karain" } = {}) {
  const items = [...Store.state.parties]
    .filter((p) => p.type === "vendor")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => {
      const st = Store.partyStats(p.id);
      return {
        id: p.id,
        title: p.name,
        sub: [p.phone, "Vendor", `${st.count} entries`].filter(Boolean).join(" · "),
        right: st.due < 0 ? `<span class="amt-out">${money(-st.due)}</span>` : "",
      };
    });

  openPicker({
    title,
    items,
    placeholder: "Vendor ka naam search karain",
    emptyText: "Koi vendor nahi mila",
    addLabel: "Naya vendor add karain",
    onPick: async (it) => {
      if (it === null) {
        const p = await newPartyDialog({ type: "vendor" });
        if (p) onPick?.(p);
        return;
      }
      onPick?.(Store.party(it.id));
    },
  });
}

export function newPartyDialog(prefill = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };

    const sheet = openSheet({
      title: "Nayi party",
      sub: "Account khud ban jaye ga",
      center: true,
      body: `
        <div class="field">
          <label class="label">Naam <span class="req">*</span></label>
          <input class="input" data-name placeholder="Party ka naam" value="${esc(prefill.name || "")}" autocomplete="off" />
        </div>
        <div class="field">
          <label class="label">Phone</label>
          <input class="input" data-phone inputmode="tel" placeholder="03001234567" value="${esc(prefill.phone || "")}" />
        </div>
        <div class="field">
          <label class="label">Type</label>
          <select class="select" data-type>
            <option value="customer"${prefill.type === "customer" || !prefill.type ? " selected" : ""}>Customer — party se paise lene hain</option>
            <option value="vendor"${prefill.type === "vendor" ? " selected" : ""}>Vendor / Printer — in ko payment karni hai</option>
          </select>
        </div>
        <div class="field" style="margin-bottom:0">
          <label class="label" data-opening-label>Purana baqi — party se lena hai</label>
          <input class="input" data-opening inputmode="decimal" placeholder="0" value="" />
        </div>`,
      footer: `<button class="btn ghost" data-cancel>Cancel</button><button class="btn primary" data-save>Save</button>`,
      onClose: () => finish(null),
    });

    sheet.foot.querySelector("[data-cancel]").onclick = () => sheet.close();
    const typeEl = sheet.body.querySelector("[data-type]");
    const syncOpeningLabel = () => {
      const lbl = sheet.body.querySelector("[data-opening-label]");
      if (lbl) lbl.textContent = typeEl.value === "vendor" ? "Purana baqi — printer ko dena hai" : "Purana baqi — party se lena hai";
    };
    typeEl.onchange = syncOpeningLabel;
    syncOpeningLabel();
    sheet.foot.querySelector("[data-save]").onclick = () => {
      const name = sheet.body.querySelector("[data-name]").value.trim();
      if (!name) return toast("Naam likhain", "err");
      const p = Store.addParty({
        name,
        phone: sheet.body.querySelector("[data-phone]").value.trim(),
        type: sheet.body.querySelector("[data-type]").value,
        opening: parseMoney(sheet.body.querySelector("[data-opening]").value),
      });
      finish(p);
      sheet.close();
      scheduleSync();
      rerender();
      toast("Party add ho gayi");
    };
  });
}

/* ------------------------------------------------------------------ */
/*  action sheet                                                       */
/* ------------------------------------------------------------------ */
export function openActionSheet() {
  const sheet = openSheet({
    title: "Naya entry",
    sub: "Kya record karna hai?",
    body: `
      <div class="tile-list">
        <button class="tile" data-a="order" type="button">
          <span class="avatar amber">${icon("edit", "i-sm")}</span>
          <span class="t-main"><span class="t-title">Naya Order</span><span class="t-sub">Process tracking, vendor bills, stock</span></span>
          ${icon("chev")}
        </button>
        <button class="tile" data-a="credit" type="button">
          <span class="avatar green">${icon("credit", "i-sm")}</span>
          <span class="t-main"><span class="t-title">Credit — Wasooli</span><span class="t-sub">Party se paise receive hue</span></span>
          ${icon("chev")}
        </button>
        <button class="tile" data-a="debit" type="button">
          <span class="avatar red">${icon("debit", "i-sm")}</span>
          <span class="t-main"><span class="t-title">Debit — Kharch</span><span class="t-sub">Printer / material / daily kharach</span></span>
          ${icon("chev")}
        </button>
        <button class="tile" data-a="inout" type="button">
          <span class="avatar teal">${icon("inout", "i-sm")}</span>
          <span class="t-main"><span class="t-title">In / Out — Invoice</span><span class="t-sub">Unit price × quantity · party account</span></span>
          ${icon("chev")}
        </button>
      </div>`,
  });

  sheet.body.querySelectorAll("[data-a]").forEach((btn) => {
    btn.onclick = () => {
      const a = btn.dataset.a;
      sheet.close();
      setTimeout(() => {
        if (a === "order") hooks.openNewOrder?.();
        else if (a === "inout") openInvoiceModal();
        else openTxnModal({ kind: a });
      }, 180);
    };
  });
}

/* ------------------------------------------------------------------ */
/*  credit / debit modal                                               */
/* ------------------------------------------------------------------ */
export function openTxnModal({ kind = "credit", party = null, txn = null, amount = "", description = "", link = null } = {}) {
  let curKind = txn?.kind || kind;
  let sel = party || (txn?.partyId ? Store.party(txn.partyId) : null);
  const freeName = txn && !txn.partyId ? txn.partyName : "";

  const accounts = Store.state.settings.accounts;
  const categories = Store.state.settings.categories;

  const sheet = openSheet({
    title: txn ? "Entry edit karain" : curKind === "credit" ? "Credit — Wasooli" : "Debit — Kharch",
    sub: txn ? txn.date : "Aaj ka hisab",
    wide: true,
    body: `
      <div class="seg" data-seg>
        <button type="button" data-kind="credit" class="${curKind === "credit" ? "on" : ""}">Credit · Wasooli</button>
        <button type="button" data-kind="debit" class="${curKind === "debit" ? "on" : ""}">Debit · Kharch</button>
      </div>

      <div class="amount-hero">
        <span class="cur">Rs</span>
        <input class="money-input" data-amount inputmode="decimal" placeholder="0" value="${txn ? txn.amount : esc(amount)}" />
      </div>

      <div class="field">
        <label class="label" data-party-label>${curKind === "credit" ? "Party ya naam" : "Kharch ka naam"}</label>
        <div data-party-slot>${partyButtonHTML(sel)}</div>
        <input class="input" data-free placeholder="Jaise: Gas Bill, Car Wash, Pampers" style="margin-top:8px;${sel ? "display:none" : ""}" value="${esc(freeName)}" />
        <small style="display:block;margin-top:5px;font-size:11px;color:var(--muted-2)">Party select na karain to yeh entry sirf Hisab mein dikhegi, Parties mein nahi.</small>
      </div>

      <div class="field" data-cat-field style="${curKind === "debit" ? "" : "display:none"}">
        <label class="label">Category</label>
        <select class="select" data-category>
          ${[...new Set([...categories, ...(link?.category ? [link.category] : [])])]
            .map((c) => {
              const on = (txn?.category || link?.category) === c;
              return `<option${on ? " selected" : ""}>${esc(c)}</option>`;
            })
            .join("")}
        </select>
      </div>

      <div class="field">
        <label class="label">Account</label>
        <select class="select" data-account>
          ${accounts.map((a) => `<option ${txn && txn.account === a ? "selected" : ""}>${esc(a)}</option>`).join("")}
        </select>
      </div>

      <div class="field">
        <label class="label">Date</label>
        <input class="input" type="date" data-date value="${txn?.date || todayISO()}" max="${todayISO()}" />
      </div>

      <div class="field" style="margin-bottom:0">
        <label class="label">Tafseel (optional)</label>
        <input class="input" data-desc placeholder="Jaise: 2 din ka courier, sticker advance…" value="${esc(txn?.description || description || "")}" />
      </div>`,
    footer: `
      ${txn ? `<button class="btn danger" data-del style="flex:0 0 54px" aria-label="Delete">${icon("trash")}</button>` : ""}
      <button class="btn primary" data-save>${txn ? "Update" : "Save"}</button>`,
  });

  const body = sheet.body;
  const amountEl = body.querySelector("[data-amount]");
  const order = ["credit", "debit"];

  const retitle = () => {
    const t = sheet.el.querySelector(".modal-title");
    if (t && !txn) {
      t.firstChild.textContent = curKind === "credit" ? "Credit — Wasooli" : "Debit — Kharch";
    }
  };

  body.querySelector("[data-seg]").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-kind]");
    if (!btn) return;
    curKind = btn.dataset.kind;
    body.querySelectorAll("[data-kind]").forEach((b) => b.classList.toggle("on", b.dataset.kind === curKind));
    body.querySelector("[data-party-label]").textContent = curKind === "credit" ? "Party ya naam" : "Kharch ka naam";
    body.querySelector("[data-cat-field]").style.display = curKind === "debit" ? "" : "none";
    retitle();
  });

  const freeEl = body.querySelector("[data-free]");
  const paintParty = () => {
    body.querySelector("[data-party-slot]").innerHTML = partyButtonHTML(sel);
    body.querySelector("[data-party]").onclick = onPickParty;
    freeEl.style.display = sel ? "none" : "";
  };
  const onPickParty = () =>
    pickParty((p) => {
      sel = p;
      paintParty();
    });

  body.querySelector("[data-party]").onclick = onPickParty;

  sheet.foot.querySelector("[data-save]").onclick = () => {
    const amount = parseMoney(amountEl.value);
    if (!(amount > 0)) return toast("Amount likhain", "err");

    const name = (sel?.name || freeEl.value || "").trim();
    if (!name) return toast(curKind === "credit" ? "Party ya naam likhain" : "Kharch ka naam likhain", "err");

    // Free naam (Gas Bill, Car Wash...) kisi party se linked nahi hota —
    // yeh entry sirf Hisab ki Wasool/Kharch list mein dikhti hai.
    const partyId = sel?.id || "";

    const payload = {
      kind: curKind,
      date: body.querySelector("[data-date]").value || todayISO(),
      partyId,
      partyName: name,
      category: curKind === "debit" ? body.querySelector("[data-category]").value : "Wasooli",
      account: body.querySelector("[data-account]").value,
      amount,
      description: body.querySelector("[data-desc]").value.trim(),
      ref: link?.ref ?? txn?.ref ?? "",
      billId: link?.billId ?? txn?.billId ?? "",
    };

    try {
      if (txn) Store.updateTxn(txn.id, payload);
      else Store.addTxn(payload);
    } catch (e) {
      return toast(e.message, "err");
    }

    sheet.close();
    scheduleSync();
    rerender();
    toast(txn ? "Entry update ho gayi" : curKind === "credit" ? "Wasooli save ho gayi" : "Kharch save ho gaya");
  };

  sheet.foot.querySelector("[data-del]")?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Entry delete karain?",
      message: "Yeh entry hamesha ke liye hat jayegi.",
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteTxn(txn.id);
    sheet.close();
    scheduleSync();
    rerender();
    toast("Entry delete ho gayi");
  });
}

/* ------------------------------------------------------------------ */
/*  invoice (in / out)                                                 */
/* ------------------------------------------------------------------ */
export function openInvoiceModal({ party = null, invoice = null } = {}) {
  const editing = !!invoice;
  let sel = editing ? (Store.party(invoice.partyId) || party) : party;
  const quick = Store.state.settings.itemNames.slice(0, 6);
  const rows = editing && invoice.items?.length
    ? invoice.items.map((it) => ({ name: it.name, unitPrice: it.unitPrice, qty: it.qty }))
    : [{ name: "", unitPrice: "", qty: "1" }];

  const itemCard = (it, i) => `
    <div class="item-card" data-row="${i}">
      <input class="item-name" data-name list="pp-items" placeholder="Item — Sticker, Pad, Flex…" value="${esc(it.name)}" />
      <div class="item-line">
        <label class="mini"><span>Price</span><input data-price inputmode="decimal" placeholder="0" value="${esc(it.unitPrice)}" /></label>
        <label class="mini"><span>Qty</span><input data-qty inputmode="numeric" placeholder="0" value="${esc(it.qty)}" /></label>
        <span class="line-total" data-lt>Rs 0</span>
        <button class="item-remove" data-del type="button" aria-label="Remove">${icon("close", "i-sm")}</button>
      </div>
    </div>`;

  const sheet = openSheet({
    title: editing ? "Invoice edit karein" : "In / Out — Invoice",
    sub: editing ? `${invoice.no} · ${invoice.partyName || ""}` : "Material diya · party account",
    wide: true,
    body: `
      <div class="field">
        <label class="label">Party <span class="req">*</span></label>
        <div data-party-slot>${partyButtonHTML(sel)}</div>
      </div>

      <div class="field">
        <div class="section-head" style="margin-bottom:8px">
          <span class="label" style="margin:0">Items</span>
          <span class="badge teal">Unit price × Qty</span>
        </div>
        <div class="chip-row" data-quick style="margin-bottom:10px">
          ${quick.map((q) => `<button class="chip" type="button" data-quick-item="${esc(q)}">${esc(q)}</button>`).join("")}
        </div>
        <div class="items" data-items>${rows.map(itemCard).join("")}</div>
        <button class="btn sm block" data-add type="button" style="margin-top:9px">${icon("plus")} Item add karain</button>
      </div>

      <div class="field">
        <label class="label">Discount (Rs)</label>
        <input class="input" data-discount inputmode="decimal" placeholder="0" value="${esc(invoice?.discount || "")}" />
      </div>

      <div class="field">
        <label class="label">Date</label>
        <input class="input" type="date" data-date value="${esc(invoice?.date || todayISO())}" max="${todayISO()}" />
      </div>

      <div class="field">
        <label class="label">Note (optional)</label>
        <input class="input" data-note placeholder="Jaise: 500 stickers gloss, delivery kal" value="${esc(invoice?.notes || "")}" />
      </div>

      <div class="totals" data-totals>
        <div class="t-row"><span>Subtotal</span><b data-sub>Rs 0</b></div>
        <div class="t-row"><span>Discount</span><b data-disc>Rs 0</b></div>
        <div class="t-row grand"><span>Total</span><b data-total>Rs 0</b></div>
      </div>

      <datalist id="pp-items">${Store.state.settings.itemNames.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`,
    footer: `<button class="btn primary" data-save>${editing ? "Changes save karain" : "Save &amp; Account Generate"}</button>`,
  });

  const body = sheet.body;
  const itemsEl = body.querySelector("[data-items]");
  const discountEl = body.querySelector("[data-discount]");
  const totals = body.querySelector("[data-totals]");

  /* DOM ko hi asli data source rakhein — add/remove se pehle har input
     ki current value rows mein copy kar lein, warna purana data reset hota hai. */
  const captureRows = () =>
    Array.from(itemsEl.querySelectorAll("[data-row]")).map((r) => ({
      name: r.querySelector("[data-name]").value,
      unitPrice: r.querySelector("[data-price]").value,
      qty: r.querySelector("[data-qty]").value,
    }));

  const syncRows = () => {
    const current = captureRows();
    rows.length = 0;
    rows.push(...current);
  };

  const readRows = () =>
    captureRows().map((r) => ({
      name: r.name,
      unitPrice: parseMoney(r.unitPrice),
      qty: parseMoney(r.qty),
    }));

  const recalc = () => {
    const list = readRows();
    let subtotal = 0;
    Array.from(itemsEl.querySelectorAll("[data-row]")).forEach((r, i) => {
      const it = list[i];
      const line = Math.max(0, (it?.unitPrice || 0) * (it?.qty || 0));
      subtotal += line;
      const lt = r.querySelector("[data-lt]");
      if (lt) lt.textContent = money(line);
    });
    const disc = Math.min(parseMoney(discountEl.value), subtotal);
    totals.querySelector("[data-sub]").textContent = money(subtotal);
    totals.querySelector("[data-disc]").textContent = disc ? "− " + money(disc) : money(0);
    totals.querySelector("[data-total]").textContent = money(Math.max(0, subtotal - disc));
  };

  const paintItems = () => {
    itemsEl.innerHTML = rows.map(itemCard).join("");
    recalc();
  };

  const bindParty = () => {
    body.querySelector("[data-party]").onclick = () =>
      pickParty((p) => {
        sel = p;
        body.querySelector("[data-party-slot]").innerHTML = partyButtonHTML(sel);
        bindParty();
      });
  };
  bindParty();

  itemsEl.addEventListener("input", recalc);
  itemsEl.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del]");
    if (!del) return;
    const row = del.closest("[data-row]");
    const idx = Number(row.dataset.row);
    syncRows();
    if (rows.length === 1) {
      rows[0] = { name: "", unitPrice: "", qty: "1" };
    } else {
      rows.splice(idx, 1);
    }
    paintItems();
  });

  body.querySelector("[data-add]").onclick = () => {
    syncRows();
    rows.push({ name: "", unitPrice: "", qty: "1" });
    paintItems();
    const cards = itemsEl.querySelectorAll("[data-row]");
    cards[cards.length - 1]?.querySelector("[data-name]")?.focus();
  };

  body.querySelector("[data-quick]").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-quick-item]");
    if (!chip) return;
    const name = chip.dataset.quickItem;
    syncRows();
    const first = itemsEl.querySelector("[data-row] [data-name]");
    if (first && !first.value.trim()) {
      first.value = name;
      first.closest("[data-row]").querySelector("[data-price]")?.focus();
    } else {
      rows.push({ name, unitPrice: "", qty: "1" });
      paintItems();
      const cards = itemsEl.querySelectorAll("[data-row]");
      cards[cards.length - 1]?.querySelector("[data-price]")?.focus();
    }
    recalc();
  });

  discountEl.addEventListener("input", recalc);
  paintItems();

  sheet.foot.querySelector("[data-save]").onclick = () => {
    if (!sel) return toast("Pehle party select karain", "err");
    const list = readRows().filter((r) => r.name.trim() && r.qty > 0);
    if (!list.length) return toast("Item ka naam aur quantity daalain", "err");

    let inv;
    try {
      const data = {
        partyId: sel.id,
        partyName: sel.name,
        items: list,
        discount: parseMoney(discountEl.value),
        date: body.querySelector("[data-date]").value || todayISO(),
        notes: body.querySelector("[data-note]").value.trim(),
      };
      inv = editing ? Store.updateInvoice(invoice.id, data) : Store.addInvoice(data);
    } catch (e) {
      return toast(e.message, "err");
    }

    sel = Store.party(inv.partyId) || sel;
    sheet.close();
    scheduleSync();
    rerender();
    toast(editing ? "Invoice update ho gaya" : "Invoice save ho gaya");
    setTimeout(() => openReceipt(inv), 190);
  };
}

/* ------------------------------------------------------------------ */
/*  receipt                                                            */
/* ------------------------------------------------------------------ */
export function invoiceText(inv) {
  const p = Store.party(inv.partyId);
  const st = p ? Store.partyStats(p.id) : null;
  const owner = Store.ownerInfo();
  const stSet = Store.state.settings;
  const hasOwner = !!(String(stSet.ownerName || "").trim() || String(stSet.ownerPhone || "").trim());
  const lines = inv.items.map(
    (i) => `${i.name}  ${i.qty} × ${money(i.unitPrice, { bare: true })} = ${money(i.unitPrice * i.qty)}`
  );
  return [
    "*PAK PRINTER*",
    "Printing Material",
    "",
    `Invoice: ${inv.no}`,
    `Date: ${fmtDate(inv.date)}`,
    `Party: ${inv.partyName}`,
    "",
    ...lines,
    "",
    `Subtotal: ${money(inv.subtotal)}`,
    inv.discount ? `Discount: − ${money(inv.discount)}` : "",
    `*Total: ${money(inv.total)}*`,
    st ? `Party ka Total baqi: ${money(st.due)}` : "",
    "",
    "Shukriya!",
    ...(hasOwner ? ["", `*${owner.name}*`, owner.phone ? `Mobile: ${owner.phone}` : ""] : []),
  ]
    .filter(Boolean)
    .join("\n");
}

export function openReceipt(inv) {
  const p = Store.party(inv.partyId);
  const st = p ? Store.partyStats(p.id) : null;
  const owner = Store.ownerInfo();
  const stSet = Store.state.settings;
  const hasOwner = !!(String(stSet.ownerName || "").trim() || String(stSet.ownerPhone || "").trim());

  const sheet = openSheet({
    title: "Invoice ready",
    sub: inv.no,
    wide: true,
    body: `
      <div class="receipt">
        <div class="receipt-brand">
          <img src="assets/new-pak-printer-logo.png" alt="" />
          <b>PAK PRINTER</b>
        </div>
        <div class="rcpt-box">
          <div class="rcpt-meta">
            <div>INVOICE<b>${esc(inv.no)}</b></div>
            <div style="text-align:right">DATE<b>${esc(fmtDate(inv.date))}</b></div>
          </div>
          <div class="rcpt-meta" style="margin-bottom:6px">
            <div>PARTY<b>${esc(inv.partyName)}</b></div>
            <div style="text-align:right">ITEMS<b>${inv.items.length}</b></div>
          </div>
          ${inv.items
            .map(
              (i) => `<div class="rcpt-line">
                <span>${esc(i.name)}<i>${i.qty} × ${money(i.unitPrice)}</i></span>
                <b>${money(i.unitPrice * i.qty)}</b>
              </div>`
            )
            .join("")}
          ${inv.discount ? `<div class="rcpt-line"><span>Discount</span><b>− ${money(inv.discount)}</b></div>` : ""}
          <div class="rcpt-total"><span>Total</span><b>${money(inv.total)}</b></div>
        </div>
        ${inv.notes ? `<p style="font-size:12px;color:var(--muted-2);margin:12px 2px 0">${esc(inv.notes)}</p>` : ""}
        ${
          st
            ? `<div class="card pad" style="margin-top:12px">
                <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);padding:3px 0"><span>Party ka purana baqi</span><b style="color:var(--text)">${money(Math.max(0, st.due - inv.total))}</b></div>
                <div style="display:flex;justify-content:space-between;font-size:14px;padding:7px 0 2px;border-top:1px solid var(--line);margin-top:6px"><span>Ab Total baqi</span><b class="amt-due">${money(st.due)}</b></div>
              </div>
              <div class="info-box" style="margin-top:10px">${icon("check")}<span>Party account mein save ho gaya. “${esc(p.name)}” ki detail Parties tab mein daikh sakte hain.</span></div>`
            : ""
        }
        ${hasOwner ? `<div class="receipt-foot">
          <b>${esc(owner.name)}</b>
          ${owner.phone ? `<small>${esc(owner.phone)}</small>` : ""}
          <span>Shukriya!</span>
        </div>` : ""}
      </div>`,
    footer: `<button class="btn ghost icon-only" data-share aria-label="Share">${icon("share")}</button><button class="btn icon-only" data-edit-inv aria-label="Edit">${icon("edit")}</button><button class="btn danger icon-only" data-delete-inv aria-label="Delete">${icon("trash")}</button><button class="btn primary" data-done>Done</button>`,
  });

  sheet.foot.querySelector("[data-share]").onclick = () => shareText(invoiceText(inv), inv.no);
  sheet.foot.querySelector("[data-edit-inv]").onclick = () => {
    sheet.close();
    setTimeout(() => openInvoiceModal({ invoice: Store.invoice(inv.id) }), 180);
  };
  sheet.foot.querySelector("[data-delete-inv]").onclick = async () => {
    const ok = await confirmDialog({
      title: "Invoice delete karain?",
      message: `${inv.no} · ${money(inv.total)} ka invoice aur uska hisab hat jayega. Iss se order/stock nahi hatenge.`,
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteInvoice(inv.id);
    sheet.close();
    scheduleSync();
    rerender();
    toast("Invoice delete ho gaya");
  };
  sheet.foot.querySelector("[data-done]").onclick = () => sheet.close();
}

/* ------------------------------------------------------------------ */
/*  entry detail                                                       */
/* ------------------------------------------------------------------ */
export function openBillDetail(id) {
  const b = Store.vendorBill(id);
  if (!b) return;
  const paid = Store.billPaid(b.id);
  const amount = Number(b.amount) || 0;
  const due = Math.max(0, amount - paid);
  const sheet = openSheet({
    title: "Vendor bill",
    sub: b.orderNo || (b.source === "purchase" ? "Purchase stock" : ""),
    center: true,
    body: `
      <div style="text-align:center;padding:6px 0 14px">
        <div style="font-size:30px;font-weight:760;letter-spacing:-.02em" class="amt-out">${money(b.amount)}</div>
        <span class="kind-pill debit" style="margin-top:6px">Vendor bill</span>
      </div>
      <div class="card pad" style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);padding:3px 0"><span>Bill</span><b style="color:var(--text)">${money(amount)}</b></div>
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);padding:3px 0"><span>Paid</span><b class="amt-in">${money(paid)}</b></div>
        <div style="display:flex;justify-content:space-between;font-size:14px;padding:7px 0 2px;border-top:1px solid var(--line);margin-top:6px"><span>Baqi</span><b class="${due > 0.5 ? "amt-due" : "amt-in"}">${money(due)}</b></div>
      </div>
      <div class="set-group" style="margin:0">
        <div class="set-item"><span class="set-ic">${icon("users")}</span><div class="set-main"><div class="set-title">${esc(b.vendorName || "—")}</div><div class="set-sub">Vendor</div></div></div>
        <div class="set-item"><span class="set-ic">${icon("edit")}</span><div class="set-main"><div class="set-title">${esc(b.orderTitle || b.orderNo || "—")}</div><div class="set-sub">${b.orderNo ? "Order" : "Purchase"}</div></div></div>
        <div class="set-item"><span class="set-ic">${icon("list")}</span><div class="set-main"><div class="set-title">${esc(b.processName || "—")}</div><div class="set-sub">Process</div></div></div>
        <div class="set-item"><span class="set-ic">${icon("chart")}</span><div class="set-main"><div class="set-title">${money(b.unitPrice)} × ${esc(b.qty)} = ${money(b.amount)}</div><div class="set-sub">Rate × Qty</div></div></div>
        ${b.notes ? `<div class="set-item"><span class="set-ic">${icon("info")}</span><div class="set-main"><div class="set-title">${esc(b.notes)}</div><div class="set-sub">Note</div></div></div>` : ""}
      </div>`,
    footer: `${due > 0.5 ? `<button class="btn primary" data-pay-bill>${icon("debit")} Payment</button>` : ""}<button class="btn${due > 0.5 ? " ghost" : " primary"}" data-open-party>${icon("users")} Party</button>`,
  });
  sheet.foot.querySelector("[data-open-party]").onclick = () => {
    sheet.close();
    if (b.vendorId) openParty(b.vendorId);
  };
  const payBtn = sheet.foot.querySelector("[data-pay-bill]");
  if (payBtn) payBtn.onclick = () => {
    const vendor = b.vendorId ? Store.party(b.vendorId) : null;
    sheet.close();
    setTimeout(() => {
      openTxnModal({
        kind: "debit",
        party: vendor,
        amount: due.toFixed(2),
        description: `Bill payment — ${b.orderTitle || b.orderNo || "vendor bill"}`,
        link: {
          billId: b.id,
          ref: b.id,
          category: b.source === "purchase" ? "Stock Purchase" : "Printer Payment",
        },
      });
    }, 180);
  };
}

/* ------------------------------------------------------------------ */
/*  vendor advances                                                    */
/* ------------------------------------------------------------------ */
export function openAdvanceDialog(vendor = null) {
  let sel = vendor && vendor.type === "vendor" ? vendor : null;
  const accounts = Store.state.settings.accounts?.length ? Store.state.settings.accounts : ["Cash"];
  const sheet = openSheet({
    title: "Vendor advance",
    sub: "Emergency mein vendor ko paisy diye",
    body: `<form id="advanceForm">
      <div class="field"><label class="label">Vendor <span class="req">*</span></label>
        <div data-party-pick>${partyButtonHTML(sel)}</div>
        <input type="hidden" name="vendorId" data-vendor-id value="${sel ? esc(sel.id) : ""}" /></div>
      <div class="field"><label class="label">Amount <span class="req">*</span></label>
        <input class="input" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0" required /></div>
      <div class="grid2">
        <div class="field"><label class="label">Date</label>
          <input class="input" name="date" type="date" value="${todayISO()}" required /></div>
        <div class="field"><label class="label">Account</label>
          <select class="select" name="account">
            ${accounts.map((a) => `<option value="${esc(a)}"${a === "Cash" ? " selected" : ""}>${esc(a)}</option>`).join("")}
          </select></div>
      </div>
      <div class="field"><label class="label">Note (optional)</label>
        <input class="input" name="notes" placeholder="Emergency / reference" /></div>
      <div class="info-box" style="margin:4px 0 2px">${icon("info")}<span>Cash Kharch mein jayega aur vendor ki statement mein “Advance diya” likha aayega. Baad mein paisy wapas ya bill mein katwa sakte hain.</span></div>
      <button class="btn primary block" type="submit" style="margin-top:10px">${icon("check")} Advance save karain</button>
    </form>`,
  });

  const form = sheet.body.querySelector("#advanceForm");
  const bindPick = () => {
    const btn = form.querySelector("[data-party]");
    if (!btn) return;
    btn.onclick = () => pickVendor((p) => {
      if (!p) return;
      sel = p;
      form.querySelector("[data-vendor-id]").value = p.id;
      form.querySelector("[data-party-pick]").innerHTML = partyButtonHTML(p);
      bindPick();
    });
  };
  bindPick();

  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const a = Store.addVendorAdvance({
        vendorId: fd.get("vendorId"),
        amount: fd.get("amount"),
        date: fd.get("date"),
        account: fd.get("account"),
        notes: fd.get("notes"),
      });
      scheduleSync();
      sheet.close();
      toast("Advance save ho gaya");
      rerender();
      setTimeout(() => openAdvanceDetail(a.id), 180);
    } catch (err) {
      toast(err.message || "Advance save nahi hua", "err");
    }
  };
}

function openAdvanceAmountSheet(advanceId, mode, max, billId = "") {
  const accounts = Store.state.settings.accounts?.length ? Store.state.settings.accounts : ["Cash"];
  const isReturn = mode === "return";
  const sheet = openSheet({
    title: isReturn ? "Advance wasool" : "Bill sy katwa",
    sub: `Maximum ${money(max)}`,
    body: `<form id="advAmountForm">
      <div class="field"><label class="label">Amount</label>
        <input class="input" name="amount" type="number" min="0.01" step="0.01" value="${max.toFixed(2)}" required /></div>
      <div class="grid2">
        <div class="field"><label class="label">Date</label>
          <input class="input" name="date" type="date" value="${todayISO()}" required /></div>
        ${isReturn ? `<div class="field"><label class="label">Account</label>
          <select class="select" name="account">${accounts.map((a) => `<option value="${esc(a)}"${a === "Cash" ? " selected" : ""}>${esc(a)}</option>`).join("")}</select></div>` : ""}
      </div>
      <div class="field"><label class="label">Note (optional)</label>
        <input class="input" name="notes" placeholder="${isReturn ? "Wapas reason" : "Bill adjustment"}" /></div>
      <button class="btn primary block" type="submit" style="margin-top:6px">${icon("check")} Save</button>
    </form>`,
  });
  sheet.body.querySelector("#advAmountForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      if (isReturn) {
        Store.returnVendorAdvance(advanceId, {
          amount: fd.get("amount"), date: fd.get("date"),
          account: fd.get("account"), notes: fd.get("notes"),
        });
      } else {
        Store.adjustVendorAdvance(advanceId, {
          amount: fd.get("amount"), date: fd.get("date"),
          billId, notes: fd.get("notes"),
        });
      }
      scheduleSync();
      sheet.close();
      toast(isReturn ? "Advance wapas ho gaya" : "Bill mein kat gaya");
      rerender();
      setTimeout(() => openAdvanceDetail(advanceId), 180);
    } catch (err) {
      toast(err.message || "Save nahi hua", "err");
    }
  };
}

/** Vendor se paisy wapas lene ka shortcut — statement mein "Advance wasool" jayega. */
export function openAdvanceReturnForVendor(vendorId) {
  const list = Store.vendorAdvances(vendorId)
    .map((a) => ({ a, open: Store.advanceStats(a).open }))
    .filter((x) => x.open > 0.5);
  if (!list.length) {
    openTxnModal({ kind: "credit", party: Store.party(vendorId) });
    return;
  }
  if (list.length === 1) {
    openAdvanceAmountSheet(list[0].a.id, "return", list[0].open);
    return;
  }
  openPicker({
    title: "Advance select karain",
    items: list.map(({ a, open }) => ({
      id: a.id,
      title: money(open),
      sub: `${fmtDate(a.date)}${a.notes ? " · " + a.notes : ""}`,
      right: `<span class="amt-due">${money(open)}</span>`,
    })),
    onPick: (it) => {
      if (!it) return;
      openAdvanceAmountSheet(it.id, "return", Store.advanceStats(it.id).open);
    },
  });
}

export function openAdvanceDetail(id) {
  const a = Store.vendorAdvance(id);
  if (!a) return;
  const st = Store.advanceStats(a);
  const events = [
    { date: a.date, title: "Advance diya", sub: [a.account, a.notes].filter(Boolean).join(" · "), amount: a.amount, dir: "debit" },
    ...(a.returns || []).map((r) => ({ date: r.date, title: "Advance wasool", sub: [r.account, r.notes].filter(Boolean).join(" · "), amount: r.amount, dir: "credit" })),
    ...(a.adjustments || []).map((j) => ({ date: j.date, title: "Bill sy katwa", sub: [j.billTitle, j.notes].filter(Boolean).join(" · "), amount: j.amount, dir: "debit" })),
  ].sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));

  const sheet = openSheet({
    title: "Vendor advance",
    sub: fmtDate(a.date),
    center: true,
    body: `
      <div style="text-align:center;padding:6px 0 14px">
        <div style="font-size:30px;font-weight:760;letter-spacing:-.02em" class="amt-out">${money(a.amount)}</div>
        <span class="kind-pill debit" style="margin-top:6px">Advance diya</span>
      </div>
      <div class="card pad" style="margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);padding:3px 0"><span>Vendor</span><b style="color:var(--text)">${esc(a.vendorName || "—")}</b></div>
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);padding:3px 0"><span>Wapas mila</span><b class="amt-in">${money(st.returned)}</b></div>
        <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);padding:3px 0"><span>Bill / invoice mein katwa</span><b class="amt-in">${money(st.adjusted)}</b></div>
        <div style="display:flex;justify-content:space-between;font-size:14px;padding:7px 0 2px;border-top:1px solid var(--line);margin-top:6px"><span>Baqi advance</span><b class="${st.open > 0.5 ? "amt-due" : "amt-in"}">${money(st.open)}</b></div>
      </div>
      <div class="section-head" style="margin-bottom:4px"><div class="section-title">Tafseel <small>· ${events.length}</small></div></div>
      <div class="timeline">${events.map((ev) => `<div class="tl-item ${ev.dir}">
        <div class="tl-body"><div class="tl-main"><div class="tl-title">${esc(ev.title)}</div><div class="tl-sub">${fmtDate(ev.date)}${ev.sub ? " · " + esc(ev.sub) : ""}</div></div>
        <div class="tl-amt ${ev.dir === "credit" ? "amt-in" : "amt-out"}">${ev.dir === "credit" ? "+ " : ""}${money(ev.amount)}</div></div>
      </div>`).join("")}</div>`,
    footer: `${st.open > 0.5
      ? `<button class="btn primary" data-adv-return>${icon("credit")} Wapas</button><button class="btn" data-adv-adjust>${icon("edit")} Bill sy katwa</button>`
      : ""}<button class="btn danger" data-adv-delete>${icon("trash")} Delete</button>`,
  });

  sheet.foot.querySelector("[data-adv-return]")?.addEventListener("click", () => {
    sheet.close();
    setTimeout(() => openAdvanceAmountSheet(a.id, "return", st.open), 180);
  });
  sheet.foot.querySelector("[data-adv-adjust]")?.addEventListener("click", () => {
    sheet.close();
    setTimeout(() => {
      const bills = Store.vendorBillsFor(a.vendorId)
        .map((b) => {
          const total = Number(b.amount) || 0;
          return {
            id: b.id, kind: "bill", date: b.date, total,
            title: b.orderTitle || b.orderNo || "Vendor bill",
            due: total - Store.billPaid(b.id),
          };
        })
        .filter((x) => x.due > 0.5);
      const invoices = Store.state.invoices
        .filter((inv) => inv.partyId === a.vendorId)
        .map((inv) => {
          const total = Number(inv.total) || 0;
          return {
            id: inv.id, kind: "invoice", date: inv.date, total,
            title: inv.no || "Invoice",
            due: total - Store.invoiceAdvanceAdjusted(inv.id),
          };
        })
        .filter((x) => x.due > 0.5);
      const all = [...invoices, ...bills].sort((x, y) => (x.date === y.date ? 0 : x.date < y.date ? 1 : -1));
      if (!all.length) return toast("Is vendor ka koi baqi bill ya invoice nahi", "err");
      openPicker({
        title: "Bill ya invoice select karain",
        items: all.map((x) => ({
          id: x.id,
          title: `${x.title} · ${x.kind === "invoice" ? "Invoice" : "Bill"}`,
          sub: `${fmtDate(x.date)} · Total ${money(x.total)} · Baqi ${money(x.due)}`,
          right: `<span class="amt-due">${money(x.due)}</span>`,
        })),
        onPick: (it) => {
          if (!it) return;
          const due = Math.min(st.open, it.due);
          setTimeout(() => openAdvanceAmountSheet(a.id, "adjust", due, it.id), 180);
        },
      });
    }, 180);
  });
  sheet.foot.querySelector("[data-adv-delete]")?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Advance delete karain?",
      message: "Advance aur us se judi cash entries bhi hat jayengi.",
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteVendorAdvance(a.id);
    sheet.close();
    scheduleSync();
    rerender();
    toast("Advance delete ho gaya");
  });
}

export function openEntryDetail(type, id) {
  if (type === "invoice") {
    const inv = Store.invoice(id);
    if (inv) openReceipt(inv);
    return;
  }
  if (type === "bill") {
    openBillDetail(id);
    return;
  }
  if (type === "advance") {
    openAdvanceDetail(id);
    return;
  }
  const t = Store.state.txns.find((x) => x.id === id);
  if (!t) return;

  const sheet = openSheet({
    title: t.kind === "credit" ? "Credit entry" : "Debit entry",
    sub: fmtDate(t.date),
    center: true,
    body: `
      <div style="text-align:center;padding:6px 0 14px">
        <div style="font-size:30px;font-weight:760;letter-spacing:-.02em" class="${t.kind === "credit" ? "amt-in" : "amt-out"}">${money(t.amount)}</div>
        <span class="kind-pill ${t.kind}" style="margin-top:6px">${t.kind === "credit" ? "Credit · Wasooli" : "Debit · Kharch"}</span>
      </div>
      <div class="set-group" style="margin:0">
        <div class="set-item"><span class="set-ic">${icon("users")}</span><div class="set-main"><div class="set-title">${esc(t.partyName || "—")}</div><div class="set-sub">Party</div></div></div>
        <div class="set-item"><span class="set-ic">${icon("wallet")}</span><div class="set-main"><div class="set-title">${esc(t.account || "Cash")}</div><div class="set-sub">Account</div></div></div>
        ${t.category ? `<div class="set-item"><span class="set-ic">${icon("chart")}</span><div class="set-main"><div class="set-title">${esc(t.category)}</div><div class="set-sub">Category</div></div></div>` : ""}
        ${t.description ? `<div class="set-item"><span class="set-ic">${icon("info")}</span><div class="set-main"><div class="set-title">${esc(t.description)}</div><div class="set-sub">Tafseel</div></div></div>` : ""}
      </div>`,
    footer: `<button class="btn danger" data-del>${icon("trash")} Delete</button><button class="btn primary" data-edit>${icon("edit")} Edit</button>`,
  });

  sheet.foot.querySelector("[data-edit]").onclick = () => {
    sheet.close();
    setTimeout(() => openTxnModal({ txn: t }), 180);
  };
  sheet.foot.querySelector("[data-del]").onclick = async () => {
    const ok = await confirmDialog({
      title: "Entry delete karain?",
      message: `${money(t.amount)} ki yeh entry hat jayegi.`,
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteTxn(t.id);
    sheet.close();
    scheduleSync();
    rerender();
    toast("Entry delete ho gayi");
  };
}
