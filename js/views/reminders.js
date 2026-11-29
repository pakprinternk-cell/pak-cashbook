/* ============================================================
   Reminders — order process reminders + payment reminders
   ============================================================ */

import { Store } from "../store.js";
import {
  esc, icon, money, fmtDate, initials, openSheet, relDay,
} from "../ui.js";
import { openParty, openOrder, rerender } from "../runtime.js";
import {
  completeTask, deferTask, todayTasks, taskDateLabel, taskTimeLabel, dueSoonTaskId,
} from "../tasks.js";

export function reminderCounts() {
  const order = Store.orderProcessReminders();
  const pay = Store.paymentReminders();
  const tasks = todayTasks().length;
  return {
    order: order.length,
    payment: pay.total,
    tasks,
    total: order.length + pay.total + tasks,
  };
}

export function updateReminderBadge() {
  if (typeof document === "undefined") return;
  const badge = document.getElementById("remBadge");
  const btn = document.getElementById("reminderBtn");
  if (!badge) return;
  const counts = reminderCounts();
  const total = counts.total;
  badge.textContent = total > 99 ? "99+" : String(total);
  badge.classList.toggle("hidden", !total);
  if (btn) {
    btn.classList.toggle("alert", total > 0);
    btn.setAttribute("aria-label", total ? `Reminders — ${total}` : "Reminders");
    btn.title = total ? `${total} reminder` : "Reminders";
  }
}

function orderRow(r) {
  return `<button class="row" data-open-order="${esc(r.orderId)}" type="button">
    <span class="avatar ${r.overdue ? "red" : "amber"}">${icon("edit", "i")}</span>
    <span class="row-main">
      <b class="row-title">${esc(r.orderTitle)} · ${esc(r.processName)}</b>
      <small class="row-sub">${esc(r.orderNo)} · ${esc(r.partyName)}${r.startDate ? " · " + relDay(r.startDate) : ""}</small>
    </span>
    <span class="row-right">
      <span class="badge ${r.overdue ? "red" : "amber"}">${r.overdue ? "Overdue" : "Pending"}</span>
      <small>${r.days} din</small>
    </span>
  </button>`;
}

function payRow(r, type) {
  const isVendor = type === "vendor";
  const meta = r.lastDate
    ? `${r.days} din se ${isVendor ? "payment" : "wasooli"} nahi · last ${fmtDate(r.lastDate, "d MMM")}`
    : `Kabhi ${isVendor ? "payment" : "wasooli"} nahi · ${r.days} din se`;
  return `<button class="row" data-open-party="${esc(r.id)}" type="button">
    <span class="avatar ${isVendor ? "red" : "green"}">${esc(initials(r.name))}</span>
    <span class="row-main">
      <b class="row-title">${esc(r.name)}</b>
      <small class="row-sub">${esc(meta)}</small>
    </span>
    <span class="row-right">
      <b class="${isVendor ? "amt-out" : "amt-due"}">${money(r.balance)}</b>
      <small>${isVendor ? "Dena hai" : "Lena hai"}</small>
    </span>
  </button>`;
}

export function openReminders() {
  const orders = Store.orderProcessReminders();
  const pay = Store.paymentReminders();
  const counts = reminderCounts();

  const orderSection = orders.length
    ? `<div class="list">${orders.map(orderRow).join("")}</div>`
    : `<div class="empty" style="padding:18px 10px">${icon("check")}<b>Koi pending process nahi</b><span>Sab orders time par hain.</span></div>`;

  const custSection = pay.customers.length
    ? `<div class="list">${pay.customers.map((r) => payRow(r, "customer")).join("")}</div>`
    : `<div class="empty" style="padding:16px 10px"><span>Koi customer payment reminder nahi.</span></div>`;

  const vendSection = pay.vendors.length
    ? `<div class="list">${pay.vendors.map((r) => payRow(r, "vendor")).join("")}</div>`
    : `<div class="empty" style="padding:16px 10px"><span>Koi vendor payment reminder nahi.</span></div>`;

  const tasks = todayTasks();
  const dueId = dueSoonTaskId(tasks);
  const taskSection = tasks.length
    ? `<div class="section" style="margin-top:0">
        <div class="section-head"><h3>Aaj ke tasks</h3><small>${tasks.length}</small></div>
        <div class="list">${tasks.map((t) => `<div class="row ${t.id === dueId ? "hl" : ""}">
          <span class="row-main">
            <b class="row-title">${esc(t.text)}</b>
            <small class="row-sub">${esc(taskDateLabel(t))} · ${esc(taskTimeLabel(t))}${t.id === dueId ? " · Abhi" : ""}</small>
          </span>
          <span class="row-right">
            <button class="todo-btn done" data-rem-task-done="${esc(t.id)}">Complete</button>
            <button class="todo-btn pend" data-rem-task-pending="${esc(t.id)}">Pending</button>
          </span>
        </div>`).join("")}</div>
      </div>`
    : "";

  const body = counts.total === 0
    ? `<div class="empty" style="padding:28px 10px">${icon("bell")}<b>Koi reminder nahi</b><span>Pending processes aur 7+ din ki payment reminders yahan dikhen gi.</span></div>`
    : `
      ${taskSection}
      <div class="section" style="margin-top:0">
        <div class="section-head"><h3>Order processes</h3><small>${orders.length}</small></div>
        <div class="info-box" style="margin-bottom:10px">${icon("info")}<span>Pending process turant dikhta hai, 1 din baad overdue.</span></div>
        ${orderSection}
      </div>
      <div class="section">
        <div class="section-head"><h3>Customer wasooli</h3><small>${pay.customers.length}</small></div>
        ${custSection}
      </div>
      <div class="section">
        <div class="section-head"><h3>Vendor payment</h3><small>${pay.vendors.length}</small></div>
        ${vendSection}
      </div>`;

  const sheet = openSheet({
    title: "Reminders",
    sub: counts.total ? `${counts.total} items` : "Sab clear",
    body,
  });

  sheet.body.querySelectorAll("[data-open-party]").forEach((el) => {
    el.onclick = () => { sheet.close(); openParty(el.dataset.openParty); };
  });
  sheet.body.querySelectorAll("[data-open-order]").forEach((el) => {
    el.onclick = () => { sheet.close(); openOrder(el.dataset.openOrder); };
  });
  sheet.body.querySelectorAll("[data-rem-task-done]").forEach((el) => {
    el.onclick = () => {
      completeTask(el.dataset.remTaskDone);
      sheet.close();
      rerender();
    };
  });
  sheet.body.querySelectorAll("[data-rem-task-pending]").forEach((el) => {
    el.onclick = () => {
      deferTask(el.dataset.remTaskPending);
      sheet.close();
      rerender();
    };
  });
}
