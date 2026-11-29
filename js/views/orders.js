/* ============================================================
   Orders — list, detail, new order, process completion
   ============================================================ */

import { Store, todayISO } from "../store.js";
import {
  $, $$, esc, icon, money, parseMoney, fmtDate, relDay, toast,
  openSheet, confirmDialog, openPicker, initials, avatarColor,
} from "../ui.js";
import { scheduleSync } from "../sync.js";
import { rerender, openParty, openOrder, openStock, setTab, hooks } from "../runtime.js";
import { partyButtonHTML, openEntryDetail, newPartyDialog } from "./entries.js";

hooks.openNewOrder = (...args) => openNewOrder(...args);

function statusBadge(o) {
  if (o.status === "delivered") return `<span class="badge">Delivered</span>`;
  if (o.status === "ready") return `<span class="badge green">Ready / Stock</span>`;
  return `<span class="badge amber">In process</span>`;
}

function orderCard(o) {
  const prog = Store.orderProgress(o);
  const next = prog.next;
  const nextText = next ? `${next.name}${next.startDate ? " · " + relDay(next.startDate) : ""}` : "Sab processes complete";
  return `<button class="row" data-open-order="${esc(o.id)}" type="button">
    <span class="avatar amber">${icon("edit", "i")}</span>
    <span class="row-main">
      <b class="row-title">${esc(o.title)}</b>
      <small class="row-sub">${esc(o.no)} · ${esc(o.partyName || "")} · ${fmtDate(o.date, "d MMM")}</small>
      <small class="row-sub">${next ? "Agla: " + esc(nextText) : esc(nextText)}</small>
    </span>
    <span class="row-right">
      <b>${money(Store.orderSaleTotal(o), { bare: true })}</b>
      ${statusBadge(o)}
    </span>
  </button>`;
}

/* ------------------------------------------------------------------ */
/*  list                                                                */
/* ------------------------------------------------------------------ */
export function renderOrders() {
  const all = [...Store.state.orders].sort((a, b) =>
    (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)
  );
  const c = Store.orderCounts();
  const rows = all.length
    ? `<div class="list">${all.map(orderCard).join("")}</div>`
    : `<div class="empty">${icon("edit")}<b>Abhi koi order nahi</b><span>+ dabain aur "Naya order" banain.</span></div>`;

  return `<div class="page-head" style="margin-bottom:14px">
      <div class="page-head-top"><h2 class="page-title">Orders</h2></div>
      <p class="page-sub">Process tracking, vendor bills aur stock</p>
    </div>
    <div class="seg" style="margin-bottom:12px">
      <span class="seg-on">Sab (${c.all})</span>
      <span>Active ${c.active}</span>
      <span>Ready ${c.ready}</span>
      <span>Delivered ${c.delivered}</span>
    </div>
    ${rows}`;
}

export function bindOrders(root = document) {
  root.querySelectorAll("[data-open-order]").forEach((el) => {
    el.onclick = () => openOrder(el.dataset.openOrder);
  });
}

/* ------------------------------------------------------------------ */
/*  detail                                                              */
/* ------------------------------------------------------------------ */
export function renderOrder(id) {
  const o = Store.order(id);
  if (!o) {
    return `<div class="empty" style="padding-top:60px">${icon("edit")}<b>Order nahi mila</b>
      <button class="btn" data-back-orders style="margin-top:12px">Wapas</button></div>`;
  }
  const prog = Store.orderProgress(o);
  const next = prog.next;
  const total = Store.orderSaleTotal(o);
  const cost = Store.orderVendorCost(o);
  const profit = total - cost;

  const procs = (o.processes || []).map((p, i) => {
    const isNext = next && next.id === p.id;
    const done = p.status === "done";
    const meta = done
      ? `${p.skipped ? "Skipped" : esc(p.vendorName || "Self")} · ${p.date ? fmtDate(p.date, "d MMM") : ""}${p.skipped ? "" : " · " + money(p.total)}`
      : isNext
        ? `Agla step · ${p.startDate ? relDay(p.startDate) : "aaj"}`
        : "Pending";
    const badge = done ? `<span class="badge ${p.skipped ? "" : "green"}">${p.skipped ? "Skipped" : "Done"}</span>` : isNext ? `<span class="badge amber">Pending</span>` : `<span class="badge">Queue</span>`;
    const action = isNext ? `<button class="btn primary small" data-complete-proc="${esc(p.id)}">Complete</button>` : "";
    return `<div class="row ${isNext ? "hl" : ""}" data-proc="${esc(p.id)}">
      <span class="avatar ${done ? "green" : isNext ? "amber" : ""}">${esc(String(i + 1))}</span>
      <span class="row-main"><b class="row-title">${esc(p.name)}</b><small class="row-sub">${meta}</small></span>
      <span class="row-right">${badge}${action}</span>
    </div>`;
  }).join("");

  const actions = [];
  if (o.status === "active") actions.push(`<button class="btn" data-add-proc>${icon("plus")} Process add</button>`);
  if (o.status === "ready") actions.push(`<button class="btn primary" data-deliver-order>${icon("check")} Deliver</button>`);
  if (o.invoiceId) actions.push(`<button class="btn" data-open-invoice="${esc(o.invoiceId)}">${icon("invoice")} Invoice</button>`);
  if (o.stockId) actions.push(`<button class="btn" data-open-stock="${esc(o.stockId)}">${icon("list")} Stock</button>`);
  actions.push(`<button class="btn" data-open-party="${esc(o.partyId)}">${icon("users")} Party</button>`);

  return `<div class="page-head" style="margin-bottom:12px">
      <div class="page-head-top">
        <button class="btn ghost small" data-back-orders>${icon("back")}</button>
        <h2 class="page-title" style="font-size:18px">${esc(o.title)}</h2>
      </div>
      <p class="page-sub">${esc(o.no)} · ${esc(o.partyName)} · ${fmtDate(o.date, "d MMM yyyy")}</p>
    </div>

    <div class="stats" style="margin-bottom:12px">
      <div class="stat"><span class="s-lab">Sale total</span><b>${money(total)}</b></div>
      <div class="stat"><span class="s-lab">Vendor cost</span><b class="amt-out">${money(cost)}</b></div>
      <div class="stat"><span class="s-lab">Discount</span><b>${money(o.discount)}</b></div>
      <div class="stat"><span class="s-lab">Advance</span><b class="amt-in">${money(o.advance)}</b></div>
    </div>

    <div class="card" style="padding:14px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <b>Status</b>${statusBadge(o)}
      </div>
      <div style="color:var(--muted);font-size:13px;line-height:1.6">
        Qty: <b style="color:var(--text)">${esc(o.qty)}</b> · Rate: <b style="color:var(--text)">${money(o.saleRate)}</b><br/>
        Progress: <b style="color:var(--text)">${prog.done}/${prog.total}</b> · Est. margin: <b class="${profit >= 0 ? "amt-in" : "amt-out"}">${money(profit)}</b>
        ${o.notes ? `<br/>${esc(o.notes)}` : ""}
        ${o.readyDate ? `<br/>Ready: ${fmtDate(o.readyDate, "d MMM yyyy")}` : ""}
        ${o.deliveryDate ? `<br/>Delivered: ${fmtDate(o.deliveryDate, "d MMM yyyy")}` : ""}
      </div>
      <div class="actions" style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">${actions.join("")}</div>
    </div>

    <div class="section">
      <div class="section-head"><h3>Processes</h3><small>${prog.done}/${prog.total}</small></div>
      <div class="list">${procs || `<div class="empty"><span>Koi process nahi</span></div>`}</div>
    </div>

    <button class="btn danger" data-delete-order style="margin:18px 0 8px;width:100%">Order delete karain</button>`;
}

export function bindOrder(root = document, id) {
  root.querySelectorAll("[data-back-orders]").forEach((el) => (el.onclick = () => setTab("orders")));
  root.querySelectorAll("[data-complete-proc]").forEach((el) => (el.onclick = () => openCompleteProcess(id, el.dataset.completeProc)));
  root.querySelectorAll("[data-open-party]").forEach((el) => (el.onclick = () => openParty(el.dataset.openParty)));
  root.querySelectorAll("[data-open-invoice]").forEach((el) => (el.onclick = () => openEntryDetail("invoice", el.dataset.openInvoice)));
  root.querySelectorAll("[data-open-stock]").forEach((el) => (el.onclick = () => openStock(el.dataset.openStock)));

  const add = root.querySelector("[data-add-proc]");
  if (add) add.onclick = () => openAddProcess(id);

  const deliv = root.querySelector("[data-deliver-order]");
  if (deliv) deliv.onclick = async () => {
    const o = Store.order(id);
    if (!o || !o.stockId) return;
    const stock = Store.stockItem(o.stockId);
    if (!stock || !(Number(stock.qty) > 0)) { toast("Stock pehle hi deliver ho chuki", "warn"); rerender(); return; }
    const ok = await confirmDialog({
      title: "Deliver karain?",
      body: `${o.title} (${stock.qty}) stock se deliver ho jaye ga.`,
      okLabel: "Deliver",
    });
    if (!ok) return;
    try {
      Store.deliverStock(o.stockId, stock.qty);
      scheduleSync();
      toast("Order delivered");
      rerender();
    } catch (e) { toast(e.message || "Deliver nahi hua", "err"); }
  };

  const del = root.querySelector("[data-delete-order]");
  if (del) del.onclick = async () => {
    const ok = await confirmDialog({
      title: "Order delete karain?",
      body: "Order, is ke vendor bills, auto invoice aur auto stock bhi hat jayen ge. Advance entry bhi remove ho gi.",
      okLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    Store.deleteOrder(id);
    scheduleSync();
    toast("Order delete ho gaya");
    setTab("orders");
  };
}

/* ------------------------------------------------------------------ */
/*  new order                                                           */
/* ------------------------------------------------------------------ */
function processChips(selected = []) {
  const list = Store.state.settings.processes || [];
  const sel = new Set(selected);
  return list.map((name) => {
    const on = sel.has(name);
    return `<button type="button" class="chip ${on ? "on" : ""}" data-proc-chip="${esc(name)}">${esc(name)}${on ? ' <span aria-hidden="true">×</span>' : ""}</button>`;
  }).join("");
}

function itemOptions() {
  return (Store.state.settings.itemNames || [])
    .map((n) => `<option value="${esc(n)}"></option>`)
    .join("");
}

export function openNewOrder(presetPartyId = "") {
  let selectedPartyId = presetPartyId;
  let selected = [];

  // ek baar form bharne ke baad party badalne par bhi sab values (khas kar date) waisi hi rehti hain
  const renderBody = (v = {}) => `
    <form id="orderForm" autocomplete="off">
      ${partyButtonHTML(selectedPartyId ? Store.party(selectedPartyId) : null)}
      <div class="field" style="margin-top:12px"><label class="label">Order / Item name</label>
        <input class="input" name="title" list="pp-order-items" placeholder="Catalog / Visiting Card / Flex" value="${esc(v.title || "")}" required />
        <datalist id="pp-order-items">
          ${itemOptions()}
        </datalist>
        ${Store.state.settings.itemNames?.length
          ? `<div class="chip-row" data-order-items style="margin-top:8px">
              ${Store.state.settings.itemNames.slice(0, 12).map((n) => `<button class="chip" type="button" data-order-item="${esc(n)}">${esc(n)}</button>`).join("")}
            </div>`
          : ""}
      </div>
      <div class="grid2">
        <div class="field"><label class="label">Quantity</label>
          <input class="input" name="qty" type="number" min="0" step="1" placeholder="1000" value="${esc(v.qty || "")}" required /></div>
        <div class="field"><label class="label">Sale rate (per unit)</label>
          <input class="input" name="saleRate" type="number" min="0" step="0.01" placeholder="0" value="${esc(v.saleRate || "")}" required /></div>
      </div>
      <div class="grid2">
        <div class="field"><label class="label">Date</label>
          <input class="input" name="date" type="date" value="${esc(v.date || todayISO())}" required /></div>
        <div class="field"><label class="label">Discount</label>
          <input class="input" name="discount" type="number" min="0" step="0.01" value="${esc(v.discount ?? "0")}" required /></div>
      </div>
      <div class="field"><label class="label">Advance received</label>
        <input class="input" name="advance" type="number" min="0" step="0.01" value="${esc(v.advance ?? "0")}" required /></div>
      <div class="field"><label class="label">Processes (order ke mutabiq select karain)</label>
        <div class="chip-wrap" data-proc-wrap style="display:flex;flex-wrap:wrap;gap:8px">${processChips(selected)}</div>
      </div>
      <div class="field"><label class="label">Notes (optional)</label>
        <input class="input" name="notes" placeholder="size, material, delivery note" value="${esc(v.notes || "")}" /></div>
      <button class="btn primary block" type="submit" style="margin-top:6px">${icon("plus")} Order save karain</button>
    </form>`;

  const sheet = openSheet({ title: "Naya order", sub: "Process tracking ke sath", body: renderBody() });

  const bind = () => {
    const form = sheet.body.querySelector("#orderForm");
    const wrap = sheet.body.querySelector("[data-proc-wrap]");
    const partyBtn = sheet.body.querySelector("[data-party]");
    if (partyBtn) partyBtn.onclick = () => {
      openPicker({
        title: "Party select karain",
        items: (Store.state.parties || []).map((p) => ({
          id: p.id,
          title: p.name || "",
          sub: [p.type === "vendor" ? "Vendor" : "Customer", p.phone].filter(Boolean).join(" • "),
        })),
        onPick: (p) => {
          if (!p) return;
          const form = sheet.body.querySelector("#orderForm");
          const values = form ? Object.fromEntries(new FormData(form).entries()) : {};
          selectedPartyId = p.id;
          sheet.setContent(renderBody(values));
          bind();
        },
      });
    };
    const bindChips = () => {
      if (!wrap) return;
      wrap.querySelectorAll("[data-proc-chip]").forEach((btn) => {
        btn.onclick = () => {
          const name = btn.dataset.procChip;
          if (selected.includes(name)) selected = selected.filter((x) => x !== name);
          else selected.push(name);
          wrap.innerHTML = processChips(selected);
          bindChips();
        };
      });
    };
    bindChips();
    sheet.body.querySelectorAll("[data-order-item]").forEach((btn) => {
      btn.onclick = () => {
        const titleEl = sheet.body.querySelector('[name="title"]');
        if (titleEl) {
          titleEl.value = btn.dataset.orderItem;
          titleEl.focus();
        }
      };
    });
    if (!form) return;
    form.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        const order = Store.addOrder({
          partyId: selectedPartyId,
          title: fd.get("title"),
          qty: fd.get("qty"),
          saleRate: fd.get("saleRate"),
          date: fd.get("date"),
          discount: fd.get("discount"),
          advance: fd.get("advance"),
          notes: fd.get("notes"),
          processes: selected,
        });
        scheduleSync();
        toast("Order save ho gaya");
        sheet.close();
        setTab("orders");
        openOrder(order.id);
      } catch (err) {
        toast(err.message || "Order save nahi hua", "err", 3500);
      }
    };
  };
  bind();
}

/* ------------------------------------------------------------------ */
/*  complete process                                                    */
/* ------------------------------------------------------------------ */
function openCompleteProcess(orderId, processId) {
  const order = Store.order(orderId);
  const proc = order?.processes?.find((p) => p.id === processId);
  if (!order || !proc) return;

  let vendorId = "";
  let selfWork = false;
  const vendors = Store.state.parties.filter((p) => p.type === "vendor");

  const render = () => {
    const vendor = vendorId ? Store.party(vendorId) : null;
    return `<form id="procForm" autocomplete="off">
      <div class="info-box" style="margin-bottom:12px">${icon("info")}<span><b>${esc(proc.name)}</b> · ${esc(order.no)} · ${esc(order.title)}</span></div>
      <label class="check-row" style="margin-bottom:10px"><input type="checkbox" name="selfWork" ${selfWork ? "checked" : ""}/> <span>Self / No vendor (apna kaam)</span></label>
      <div data-vendor-wrap style="${selfWork ? "display:none" : ""}">
        <button class="picker ${vendor ? "" : "empty"}" data-vendor type="button">
          <span class="avatar ${vendor ? avatarColor(vendor.name) : ""}">${vendor ? esc(initials(vendor.name)) : icon("users")}</span>
          <span class="picker-val"><b>${vendor ? esc(vendor.name) : "Vendor select karain"}</b><small>Vendor bill isi ke statement mein jayega</small></span>
        </button>
      </div>
      <div class="grid2" style="margin-top:10px">
        <div class="field"><label class="label">Date</label>
          <input class="input" name="date" type="date" value="${todayISO()}" required /></div>
        <div class="field"><label class="label">Quantity</label>
          <input class="input" name="qty" type="number" min="0" step="0.01" value="${esc(order.qty)}" required /></div>
      </div>
      <div class="field"><label class="label">Unit price (vendor ko)</label>
        <input class="input" name="unitPrice" type="number" min="0" step="0.01" value="0" ${selfWork ? "" : "required"} /></div>
      <div class="actions" style="display:flex;gap:8px;margin-top:8px">
        <button class="btn" type="button" data-skip style="flex:1">Skip</button>
        <button class="btn primary" type="submit" style="flex:1">Complete</button>
      </div>
    </form>`;
  };

  const sheet = openSheet({ title: proc.name + " complete", sub: order.title, body: render() });

  const bind = () => {
    const form = sheet.body.querySelector("#procForm");
    const self = form.querySelector('[name="selfWork"]');
    const vendorWrap = sheet.body.querySelector("[data-vendor-wrap]");
    const vbtn = sheet.body.querySelector("[data-vendor]");
    if (self) self.onchange = () => {
      selfWork = self.checked;
      if (selfWork) vendorId = "";
      sheet.setContent(render());
      bind();
    };
    if (vbtn) vbtn.onclick = () => openPicker({
      title: "Vendor select karain",
      items: (vendors || []).map((p) => ({
        id: p.id,
        title: p.name || "",
        sub: [p.phone, "Vendor"].filter(Boolean).join(" • "),
      })),
      addLabel: "Naya vendor",
      onAdd: () => {
        newPartyDialog("vendor", (p) => { if (p) { vendorId = p.id; sheet.setContent(render()); bind(); } });
      },
      onPick: (p) => { if (p) { vendorId = p.id; sheet.setContent(render()); bind(); } },
    });

    form.querySelector("[data-skip]").onclick = async () => {
      const ok = await confirmDialog({ title: "Process skip karain?", body: "Yeh process skip mark ho jaye ga (koi vendor bill nahi).", okLabel: "Skip" });
      if (!ok) return;
      try {
        Store.completeProcess(orderId, processId, { skip: true, date: form.date.value || todayISO() });
        scheduleSync(); toast("Process skipped"); sheet.close(); rerender();
      } catch (err) { toast(err.message || "Nahi hua", "err"); }
    };

    form.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      try {
        Store.completeProcess(orderId, processId, {
          vendorId: selfWork ? "" : vendorId,
          date: fd.get("date") || todayISO(),
          qty: fd.get("qty"),
          unitPrice: fd.get("unitPrice"),
        });
        scheduleSync(); toast("Process complete"); sheet.close(); rerender();
      } catch (err) { toast(err.message || "Complete nahi hua", "err", 3500); }
    };
  };
  bind();
}

function openAddProcess(orderId) {
  const sheet = openSheet({
    title: "Process add karain",
    body: `<form id="addProcForm">
      <div class="field"><label class="label">Process ka naam</label>
        <input class="input" name="name" placeholder="Masalan: Foiling" required /></div>
      <button class="btn primary block" type="submit">Add</button>
    </form>`,
  });
  sheet.body.querySelector("#addProcForm").onsubmit = (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get("name");
    try {
      Store.addOrderProcess(orderId, name);
      scheduleSync(); toast("Process add ho gaya"); sheet.close(); rerender();
    } catch (err) { toast(err.message || "Add nahi hua", "err"); }
  };
}
