/* ============================================================
   Stock — list, manual entry, detail, deliver
   ============================================================ */

import { Store, todayISO, isStockItem } from "../store.js";
import {
  $, esc, icon, money, fmtDate, toast, openSheet, confirmDialog, takePicture, shareImage,
} from "../ui.js";
import { scheduleSync } from "../sync.js";
import { scriptGetImage } from "../appsscript.js";
import { rerender, setTab } from "../runtime.js";
import { partyButtonHTML, pickParty, pickVendor, openEntryDetail } from "./entries.js";

function photoHTML(s, cls = "") {
  const inDrive = !s.image && s.imageFileId;
  return `<button class="stock-photo ${cls}" type="button" data-stock-photo="${esc(s.id)}"
      aria-label="${s.image ? "Picture dekhein" : inDrive ? "Picture Drive se laain" : "Camera se picture lain"}">
    ${s.image
      ? `<img src="${esc(s.image)}" alt="${esc(s.name)} picture" />`
      : icon(inDrive ? "sync" : "camera")}
  </button>`;
}

let stockQuery = "";
let expandedStockId = "";

function stockCard(s) {
  const inQty = Number(s.qty) > 0;
  const statusLabel = inQty ? "In Stock" : "Delivered";
  const sourceLabelShort = s.source === "purchase" ? "Purchase" : "Manual";
  const expanded = expandedStockId === s.id;
  const detail = expanded
    ? `<div class="stock-card-detail" data-stock-detail="${esc(s.id)}">${stockDetailBody(s.id)}</div>`
    : "";
  return `<div class="stock-row-wrap${expanded ? " expanded" : ""}" data-stock-wrap="${esc(s.id)}">
    <div class="row stock-list-row stock-card-head" data-toggle-stock="${esc(s.id)}" role="button" tabindex="0"
         aria-expanded="${expanded ? "true" : "false"}">
      ${photoHTML(s)}
      <div class="stock-card-main">
        <b class="row-title">${esc(s.name)}</b>
        <small class="row-sub">${esc(fmtDate(s.date))}</small>
      </div>
      <div class="stock-qty"><b>${esc(s.qty)} pcs</b></div>
      <div class="stock-card-tags">
        <span class="badge ${inQty ? "green" : ""}">${statusLabel}</span>
        <span class="badge">${sourceLabelShort}</span>
      </div>
    </div>
    ${detail}
  </div>`;
}

function sortedStock() {
  /* Order se bane stock rows Orders tab ka hissa hain — yahan sirf asli stock. */
  const all = [...Store.state.stock].filter(isStockItem).sort((a, b) =>
    (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)
  );
  const q = stockQuery.trim().toLowerCase();
  if (!q) return all;
  return all.filter((s) =>
    [s.name, s.notes, s.orderNo, s.partyName, s.source]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(q)
  );
}

function stockListHTML(list) {
  if (!list.length) {
    return stockQuery.trim()
      ? `<div class="empty">${icon("search")}<b>Koi item nahi mila</b><span>Doosra naam ya note try karain</span></div>`
      : `<div class="empty">${icon("list")}<b>Stock khali hai</b><span>Manual stock add karain ya purchase karain. Orders Home ke Orders card mein hain.</span></div>`;
  }
  return `<div class="list">${list.map(stockCard).join("")}</div>`;
}

export function renderStock() {
  const list = sortedStock();
  const t = Store.stockTotals();

  return `<div class="page-head" style="margin-bottom:14px">
      <div class="page-head-top">
        <h2 class="page-title">Stock</h2>
        <span style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
          <button class="btn small" data-purchase-stock>${icon("box")} Purchase</button>
          <button class="btn primary small" data-manual-stock>${icon("plus")} Manual</button>
        </span>
      </div>
      <p class="page-sub">Sirf manual aur purchase stock · purchase se vendor bills bhi bante hain</p>
    </div>
    <div class="search-wrap">${icon("search")}<input class="input" data-stock-search placeholder="Item ka naam ya note search karain" value="${esc(stockQuery)}" autocomplete="off" /></div>
    <div class="stats" style="margin-bottom:12px">
      <div class="stat"><span class="s-lab">Qty in stock</span><b>${esc(t.qty)}</b></div>
      <div class="stat"><span class="s-lab">Cost value</span><b>${money(t.cost)}</b></div>
      <div class="stat"><span class="s-lab">Sale value</span><b class="amt-in">${money(t.sale)}</b></div>
    </div>
    <div id="stockList">${stockListHTML(list)}</div>`;
}

export function bindStock(root = document) {
  const refreshList = () => {
    const box = root.querySelector("#stockList");
    if (!box) return;
    box.innerHTML = stockListHTML(sortedStock());
    bindList();
  };

  const bindList = () => {
    root.querySelectorAll("[data-toggle-stock]").forEach((el) => {
      const toggle = () => {
        const id = el.dataset.toggleStock;
        expandedStockId = expandedStockId === id ? "" : id;
        refreshList();
      };
      el.onclick = (e) => {
        if (e.target.closest("[data-stock-photo]")) return;
        toggle();
      };
      el.onkeydown = (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        toggle();
      };
    });
    root.querySelectorAll("[data-stock-photo]").forEach((el) => (el.onclick = (e) => {
      e.stopPropagation();
      openStockPhoto(el.dataset.stockPhoto);
    }));
    const detail = [...root.querySelectorAll("[data-stock-detail]")].find(
      (el) => el.dataset.stockDetail === expandedStockId
    );
    if (detail) bindStockDetailControls(root, expandedStockId);
  };
  bindList();
  const add = root.querySelector("[data-manual-stock]");
  if (add) add.onclick = () => openManualStock();
  const purchase = root.querySelector("[data-purchase-stock]");
  if (purchase) purchase.onclick = () => openPurchaseStock();
  const search = root.querySelector("[data-stock-search]");
  if (search) search.oninput = () => {
    stockQuery = search.value;
    refreshList();
  };
}

/** Inline detail shown under a Stock row. Status/Quantity already sit in the row head. */
function stockDetailBody(id) {
  const s = Store.stockItem(id);
  if (!s) return `<div class="empty"><b>Stock item nahi mila</b></div>`;
  const inQty = Number(s.qty) > 0;
  const qtyNum = Number(s.qty) || 0;
  const costTotal = money(qtyNum * (Number(s.costPrice) || 0));
  const saleTotal = money(qtyNum * (Number(s.salePrice) || 0));
  const isPurchase = s.source === "purchase";
  const bills = isPurchase ? Store.purchaseBills(id) : [];
  const paidMap = Store.billPaidMap();
  const billsTotal = bills.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const paidTotal = bills.reduce((sum, b) => sum + (paidMap.get(b.id) || 0), 0);
  const dueTotal = Math.max(0, billsTotal - paidTotal);
  const billRows = bills
    .map((b) => {
      const paid = paidMap.get(b.id) || 0;
      const label = paid <= 0.004
        ? "Bill"
        : paid + 0.004 >= (Number(b.amount) || 0)
        ? "Paid"
        : "Paid " + money(paid);
      return `<button class="row" data-stock-bill="${esc(b.id)}" type="button">
        <span class="avatar amber">${icon("users", "i")}</span>
        <span class="row-main">
          <b class="row-title">${esc(b.vendorName || "Vendor")}</b>
          <small class="row-sub">${esc([b.processName, fmtDate(b.date, "d MMM")].filter(Boolean).join(" · "))}</small>
        </span>
        <span class="row-right">
          <b>${money(b.amount)}</b>
          <small class="${paid <= 0.004 ? "" : "amt-in"}">${label}</small>
        </span>
      </button>`;
    })
    .join("");

  return `<div class="card stock-inline-detail">
      <div class="stock-detail-rows">
        <div class="stock-detail-line">
          <span>Cost price: <b>${money(s.costPrice)}</b> / unit</span>
          <span class="stock-total"><small>Cost total</small><b>${costTotal}</b></span>
        </div>
        <div class="stock-detail-line">
          <span>Sale price: <b>${money(s.salePrice)}</b> / unit</span>
          <span class="stock-total"><small>Sale total</small><b>${saleTotal}</b></span>
        </div>
        ${s.partyName ? `<div class="stock-detail-line"><span>Party: <b>${esc(s.partyName)}</b></span><span></span></div>` : ""}
        ${s.lastInvoiceNo ? `<div class="stock-detail-line"><span>Sale invoice: <b>${esc(s.lastInvoiceNo)}</b></span><span></span></div>` : ""}
        ${s.notes ? `<div class="stock-note">Note: ${esc(String(s.notes).trim().replace(/^Note:\s*/i, ""))}</div>` : ""}
      </div>
      ${bills.length ? `<div style="display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--muted);margin-top:10px;padding-top:10px;border-top:1px solid var(--line)">
        <span>Vendor bills: <b style="color:var(--text)">${money(billsTotal)}</b></span>
        <span>Paid: <b class="amt-in">${money(paidTotal)}</b></span>
        <span>Baqi: <b class="${dueTotal > 0.5 ? "amt-due" : "amt-in"}">${money(dueTotal)}</b></span>
      </div>` : ""}
      <div class="actions" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
        ${inQty ? `<button class="btn primary" data-deliver-stock>${icon("check")} Deliver</button>` : ""}
        ${s.source === "manual" ? `<button class="btn" data-edit-stock>${icon("edit")} Edit</button>` : ""}
        ${s.source === "manual" || isPurchase ? `<button class="btn danger" data-delete-stock>${icon("trash")} Delete</button>` : ""}
      </div>
    </div>
    ${
      bills.length
        ? `<div class="section" style="margin-top:14px">
            <div class="section-head">
              <div class="section-title">Vendor bills <small>· ${bills.length}</small></div>
              <span class="badge amber">${money(billsTotal)}</span>
            </div>
            <div class="list">${billRows}</div>
          </div>`
        : ""
    }`;
}

export function renderStockItem(id) {
  const s = Store.stockItem(id);
  if (!s) return `<div class="empty" style="padding-top:60px">${icon("list")}<b>Stock item nahi mila</b>
    <button class="btn" data-back-stock style="margin-top:12px">Wapas</button></div>`;
  const subtitle = s.source === "order"
    ? "Auto from order " + esc(s.orderNo || "")
    : s.source === "purchase"
    ? "Self stock purchase"
    : "Manual stock";
  return `<div class="page-head" style="margin-bottom:12px">
      <div class="page-head-top">
        <button class="btn ghost small" data-back-stock>${icon("back")}</button>
        <h2 class="page-title" style="font-size:18px">${esc(s.name)}</h2>
      </div>
      <p class="page-sub">${subtitle} · ${fmtDate(s.date)}</p>
    </div>${stockDetailBody(id)}`;
}

function bindStockDetailControls(root, id) {
  root.querySelectorAll("[data-stock-photo]").forEach((el) => (el.onclick = (e) => {
    e.stopPropagation();
    openStockPhoto(el.dataset.stockPhoto);
  }));
  const deliver = root.querySelector("[data-deliver-stock]");
  if (deliver) deliver.onclick = () => openDeliverStock(id);
  const edit = root.querySelector("[data-edit-stock]");
  if (edit) edit.onclick = () => openManualStock(id);
  root.querySelectorAll("[data-stock-bill]").forEach((el) => {
    el.onclick = () => openEntryDetail("bill", el.dataset.stockBill);
  });
  const del = root.querySelector("[data-delete-stock]");
  if (del) del.onclick = async () => {
    const s = Store.stockItem(id);
    const isPurchase = s?.source === "purchase";
    const ok = await confirmDialog({
      title: "Stock delete karain?",
      message: isPurchase
        ? "Purchase stock, us ke vendor bills aur purchase payments bhi delete ho jayenge."
        : "Yeh manual stock entry hat jaye gi.",
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteStock(id);
    expandedStockId = "";
    scheduleSync(); toast("Stock delete ho gaya"); setTab("stock");
  };
}

export function bindStockItem(root = document, id) {
  root.querySelectorAll("[data-back-stock]").forEach((el) => (el.onclick = () => setTab("stock")));
  bindStockDetailControls(root, id);
}

async function openStockPhoto(id) {
  const s = Store.stockItem(id);
  if (!s) return;

  /* Naye device par photo sirf Drive me ho — tap par wapas laain */
  if (!s.image && s.imageFileId) {
    toast("Picture Drive se aa rahi hai…");
    try {
      const data = await scriptGetImage(s.imageFileId);
      if (data) {
        Store.updateStock(id, {
          image: data, imageFileId: s.imageFileId,
          imageSyncedFp: String(data).length + ":" + String(data).slice(-40),
        });
        rerender();
        toast("Picture aa gayi");
        return openStockPhoto(id);
      }
    } catch (e) {
      toast("Picture nahi utha saka — internet check karain", "err", 4000);
      return;
    }
  }

  /* Camera icon par pehla tap: photo le kar stock item par save karo */
  if (!s.image) {
    toast("Camera khul raha hai…");
    const url = await takePicture();
    if (!url) return toast("Picture nahi mili", "err");
    Store.updateStock(id, { image: url });
    scheduleSync();
    rerender();
    toast("Picture save ho gayi — Sheet me bhi jayegi");
    return;
  }

  /* Photo par tap: full picture + Delete / Share */
  const safe = String(s.name || "stock").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-|-$/g, "") || "stock";
  const sheet = openSheet({
    title: `${s.name} — picture`,
    sub: "Item ki photo",
    wide: true,
    body: `<div class="stock-photo-view-wrap">
        <img class="stock-photo-view" src="${esc(s.image)}" alt="${esc(s.name)} picture" />
      </div>`,
    footer: `<button class="btn danger" data-photo-del>${icon("trash")} Delete</button>
             <button class="btn primary" data-photo-share>${icon("share")} Share</button>`,
  });

  sheet.foot.querySelector("[data-photo-del]").onclick = async () => {
    const ok = await confirmDialog({
      title: "Picture delete karain?",
      message: "Yeh picture is item se hat jayegi aur camera icon wapas aa jayega.",
      ok: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.updateStock(id, { image: "" });
    sheet.close();
    scheduleSync();
    rerender();
    toast("Picture delete ho gayi");
  };

  sheet.foot.querySelector("[data-photo-share]").onclick = async () => {
    await shareImage(Store.stockItem(id)?.image || s.image, `${safe}.jpg`);
  };
}

function openDeliverStock(id) {
  const s = Store.stockItem(id);
  if (!s) return;
  const orderStock = s.source === "order" && !!s.orderId;
  let partyId = orderStock ? s.partyId || "" : "";

  const sheet = openSheet({
    title: "Deliver stock",
    sub: s.name,
    body: `<form id="deliverForm" autocomplete="off">
      <div class="info-box" style="margin-bottom:10px">${icon("info")}<span>Available: <b>${esc(s.qty)}</b></span></div>
      ${
        orderStock
          ? `<div class="info-box" style="margin-bottom:10px">${icon("inout")}<span>Is order ki sale invoice pehle hi ban chuki hai${s.partyName ? ` (${esc(s.partyName)})` : ""}. Delivery se sirf stock kam hoga.</span></div>`
          : `<div class="field"><label class="label">Party select karain (sale record)</label>
              <div data-party-wrap>${partyButtonHTML(partyId ? Store.party(partyId) : null)}</div>
              <small class="hint">Party chunnain to item ki sale us party ke statement mein invoice ban kar chali jaye gi.</small>
            </div>`
      }
      <div class="field"><label class="label">Delivery quantity</label>
        <input class="input" name="qty" type="number" min="0.01" step="0.01" max="${esc(s.qty)}" value="${esc(s.qty)}" required /></div>
      ${
        orderStock
          ? ""
          : `<div class="field"><label class="label">Sale rate (per unit)</label>
              <input class="input" name="saleRate" type="number" min="0" step="0.01" value="${esc(Number(s.salePrice) > 0 ? s.salePrice : "")}" placeholder="0" /></div>`
      }
      <button class="btn primary block" type="submit">${icon("check")} Deliver</button>
    </form>`,
  });

  const bindParty = () => {
    const btn = sheet.body.querySelector("[data-party]");
    if (!btn) return;
    btn.onclick = () => pickParty((p) => {
      if (!p) return;
      partyId = p.id;
      const wrap = sheet.body.querySelector("[data-party-wrap]");
      if (!wrap) return;
      wrap.innerHTML = partyButtonHTML(p);
      bindParty();
    });
  };
  bindParty();

  sheet.body.querySelector("#deliverForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const row = Store.deliverStock(id, fd.get("qty"), {
        partyId: orderStock ? "" : partyId,
        saleRate: fd.get("saleRate"),
      });
      scheduleSync();
      toast(row.lastInvoiceNo ? `Delivery + sale invoice ${row.lastInvoiceNo}` : "Delivery ho gayi");
      sheet.close();
      rerender();
    } catch (err) { toast(err.message || "Delivery nahi hui", "err"); }
  };
}

export function openManualStock(editId = "") {
  const s = editId ? Store.stockItem(editId) : null;
  const sheet = openSheet({
    title: s ? "Stock edit karain" : "Manual stock",
    sub: "Purana/extra stock record",
    body: `<form id="stockForm" autocomplete="off">
      <div class="field"><label class="label">Name</label>
        <input class="input" name="name" value="${esc(s?.name || "")}" placeholder="Item ka naam" required /></div>
      <div class="grid2">
        <div class="field"><label class="label">Quantity</label>
          <input class="input" name="qty" type="number" min="0.01" step="0.01" value="${esc(s?.qty || "")}" required /></div>
        <div class="field"><label class="label">Date</label>
          <input class="input" name="date" type="date" value="${esc(s?.date || todayISO())}" required /></div>
      </div>
      <div class="grid2">
        <div class="field"><label class="label">Cost price (per unit)</label>
          <input class="input" name="costPrice" type="number" min="0" step="0.01" value="${esc(s?.costPrice ?? 0)}" /></div>
        <div class="field"><label class="label">Sale price (per unit)</label>
          <input class="input" name="salePrice" type="number" min="0" step="0.01" value="${esc(s?.salePrice ?? 0)}" /></div>
      </div>
      <div class="field"><label class="label">Notes</label>
        <input class="input" name="notes" value="${esc(s?.notes || "")}" placeholder="Optional" /></div>
      <button class="btn primary block" type="submit" style="margin-top:6px">${icon("check")} ${s ? "Update" : "Save"}</button>
    </form>`,
  });
  sheet.body.querySelector("#stockForm").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      name: fd.get("name"),
      qty: fd.get("qty"),
      date: fd.get("date"),
      costPrice: fd.get("costPrice"),
      salePrice: fd.get("salePrice"),
      notes: fd.get("notes"),
    };
    try {
      if (s) Store.updateStock(s.id, { ...data, qty: Number(data.qty) || 0, costPrice: Number(data.costPrice) || 0, salePrice: Number(data.salePrice) || 0 });
      else Store.addStock(data);
      scheduleSync(); toast(s ? "Stock update ho gaya" : "Stock save ho gaya"); sheet.close(); rerender();
    } catch (err) { toast(err.message || "Save nahi hua", "err"); }
  };
}

/* ------------------------------------------------------------------ */
/*  Purchase / self stock — one item bought from one or more vendors   */
/* ------------------------------------------------------------------ */
export function openPurchaseStock() {
  const accounts = Store.state.settings.accounts?.length ? Store.state.settings.accounts : ["Cash"];
  const processes = Store.state.settings.processes || [];
  const items = Store.state.settings.itemNames || [];
  const defaultAccount = accounts.includes("Cash") ? "Cash" : accounts[0];

  const vendorRowHTML = () => `<div class="purchase-vendor" data-vendor-row>
      <div class="pv-head"><b>Vendor</b>
        <button class="icon-btn" type="button" data-remove-vendor aria-label="Remove">${icon("close")}</button>
      </div>
      <div data-vendor-pick>${partyButtonHTML(null)}</div>
      <input type="hidden" data-vendor-id value="" />
      <div class="grid2">
        <div class="field" style="margin-bottom:0">
          <label class="label">Kaam / description</label>
          <input class="input" name="v_desc" list="purchaseProcesses" placeholder="Paper / Printing" autocomplete="off" />
        </div>
        <div class="field" style="margin-bottom:0">
          <label class="label">Rate (per unit)</label>
          <input class="input" name="v_rate" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0" />
        </div>
      </div>
      <div class="grid2">
        <div class="field" style="margin-bottom:0">
          <label class="label">Qty</label>
          <input class="input" name="v_qty" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0" data-auto="1" />
        </div>
        <div class="field" style="margin-bottom:0">
          <label class="label">Abhi paid</label>
          <input class="input" name="v_paid" type="number" min="0" step="0.01" inputmode="decimal" value="0" />
        </div>
      </div>
      <div class="pv-total"><span>Bill</span><b data-v-bill>Rs 0</b></div>
    </div>`;

  const sheet = openSheet({
    title: "Purchase stock",
    sub: "Apne liye stock · ek item, multiple vendors",
    body: `<form id="purchaseForm" autocomplete="off">
      <div class="field"><label class="label">Item name <span class="req">*</span></label>
        <input class="input" name="name" list="purchaseItems" placeholder="Item ka naam" required />
        <datalist id="purchaseItems">${items.map((i) => `<option value="${esc(i)}"></option>`).join("")}</datalist>
      </div>
      <div class="grid2">
        <div class="field"><label class="label">Quantity <span class="req">*</span></label>
          <input class="input" name="qty" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0" required /></div>
        <div class="field"><label class="label">Date</label>
          <input class="input" name="date" type="date" value="${esc(todayISO())}" required /></div>
      </div>
      <div class="grid2">
        <div class="field"><label class="label">Sale price (per unit)</label>
          <input class="input" name="salePrice" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0" /></div>
        <div class="field"><label class="label">Payment account</label>
          <select class="select" name="account">
            ${accounts.map((a) => `<option value="${esc(a)}"${a === defaultAccount ? " selected" : ""}>${esc(a)}</option>`).join("")}
          </select></div>
      </div>
      <div class="field"><label class="label">Notes</label>
        <input class="input" name="notes" placeholder="Optional — party, bill no, ya tafseel" /></div>

      <div class="section" style="margin-top:6px;margin-bottom:10px">
        <div class="section-head" style="margin-bottom:8px">
          <div class="section-title">Vendors <small>· bill + payment</small></div>
        </div>
        <div class="purchase-vendors" data-vendor-rows></div>
        <button class="btn ghost block" type="button" data-add-vendor style="margin-top:10px">${icon("plus")} Aur vendor add karain</button>
      </div>

      <div class="purchase-summary" data-purchase-summary></div>
      <div class="info-box" style="margin:12px 0 4px">${icon("info")}<span>Har vendor ka bill us ki statement mein “dena hai” ban kar jayega. Koi customer invoice ya internal party nahi banegi. Paid 0 rakhain to baad mein Debit–Kharch se payment kar sakte hain.</span></div>
      <button class="btn primary block" type="submit" style="margin-top:10px">${icon("check")} Save purchase</button>
    </form>`,
  });

  const form = sheet.body.querySelector("#purchaseForm");
  const rowsEl = form.querySelector("[data-vendor-rows]");
  const summary = form.querySelector("[data-purchase-summary]");
  const mainQty = form.querySelector('[name="qty"]');
  const datalist = form.querySelector("#purchaseProcesses") || form.ownerDocument.getElementById("purchaseProcesses");
  if (!datalist) {
    form.insertAdjacentHTML(
      "beforeend",
      `<datalist id="purchaseProcesses">${processes.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>`
    );
  }

  const renumber = () => {
    const rows = [...rowsEl.querySelectorAll("[data-vendor-row]")];
    rows.forEach((row, i) => {
      const title = row.querySelector(".pv-head b");
      if (title) title.textContent = `Vendor ${i + 1}`;
      const rm = row.querySelector("[data-remove-vendor]");
      if (rm) rm.style.display = rows.length > 1 ? "" : "none";
    });
  };

  const bindVendorRow = (row) => {
    const pick = row.querySelector("[data-party]");
    if (pick) pick.onclick = () => pickVendor((p) => {
      if (!p) return;
      row.querySelector("[data-vendor-id]").value = p.id;
      const wrap = row.querySelector("[data-vendor-pick]");
      if (!wrap) return;
      wrap.innerHTML = partyButtonHTML(p);
      bindVendorRow(row);
      updateTotals();
    });

    const qtyEl = row.querySelector('[name="v_qty"]');
    if (qtyEl) qtyEl.oninput = () => { qtyEl.dataset.auto = "0"; updateTotals(); };
    row.querySelectorAll('[name="v_rate"], [name="v_paid"]').forEach((el) => {
      el.oninput = updateTotals;
    });

    const rm = row.querySelector("[data-remove-vendor]");
    if (rm) rm.onclick = () => {
      if (rowsEl.querySelectorAll("[data-vendor-row]").length <= 1) return;
      row.remove();
      renumber();
      updateTotals();
    };
  };

  const updateTotals = () => {
    let total = 0;
    let paid = 0;
    rowsEl.querySelectorAll("[data-vendor-row]").forEach((row) => {
      const rate = Number(row.querySelector('[name="v_rate"]').value) || 0;
      const q = Number(row.querySelector('[name="v_qty"]').value) || 0;
      const p = Number(row.querySelector('[name="v_paid"]').value) || 0;
      const amount = rate * q;
      total += amount;
      paid += p;
      const billEl = row.querySelector("[data-v-bill]");
      if (billEl) billEl.textContent = money(amount);
    });
    const qty = Number(mainQty.value) || 0;
    const per = qty > 0 ? total / qty : 0;
    summary.innerHTML = `
      <div><span>Vendor bills</span><b>${money(total)}</b></div>
      <div><span>Abhi paid</span><b class="amt-out">${money(paid)}</b></div>
      <div><span>Baqi (vendors)</span><b class="${total - paid > 0.5 ? "amt-due" : ""}">${money(total - paid)}</b></div>
      <div><span>Stock cost / unit</span><b>${money(per)}</b></div>`;
  };

  const addVendorRow = () => {
    rowsEl.insertAdjacentHTML("beforeend", vendorRowHTML());
    const row = rowsEl.lastElementChild;
    const qtyEl = row.querySelector('[name="v_qty"]');
    if (qtyEl && mainQty.value) qtyEl.value = mainQty.value;
    bindVendorRow(row);
    renumber();
    updateTotals();
    return row;
  };

  form.querySelector("[data-add-vendor]").onclick = () => addVendorRow();
  mainQty.oninput = () => {
    rowsEl.querySelectorAll('[name="v_qty"]').forEach((el) => {
      if (el.dataset.auto === "1") el.value = mainQty.value;
    });
    updateTotals();
  };
  form.querySelector('[name="salePrice"]').oninput = updateTotals;

  addVendorRow();
  updateTotals();

  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const vendors = [...rowsEl.querySelectorAll("[data-vendor-row]")].map((row) => ({
      vendorId: row.querySelector("[data-vendor-id]").value,
      description: row.querySelector('[name="v_desc"]').value,
      unitPrice: row.querySelector('[name="v_rate"]').value,
      qty: row.querySelector('[name="v_qty"]').value,
      paid: row.querySelector('[name="v_paid"]').value,
    }));
    try {
      const result = Store.addPurchase({
        name: fd.get("name"),
        qty: fd.get("qty"),
        date: fd.get("date"),
        salePrice: fd.get("salePrice"),
        account: fd.get("account"),
        notes: fd.get("notes"),
        vendors,
      });
      scheduleSync();
      sheet.close();
      toast(
        `Purchase stock save · ${result.bills.length} vendor bill${result.bills.length === 1 ? "" : "s"}`
      );
      expandedStockId = result.stock.id;
      rerender();
    } catch (err) {
      toast(err.message || "Purchase save nahi hui", "err");
    }
  };
}
