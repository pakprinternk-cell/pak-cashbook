/* ============================================================
   Home — date/time + calculator + quick cards
   ============================================================ */

import { Store } from "../store.js";
import { $, $$, esc, icon, openSheet, toast, fmtDateTime } from "../ui.js";
import { hooks, ui, rerender, setTab } from "../runtime.js";
import { syncConfigured } from "../sync.js";
import {
  addTask, completeTask, deferTask, snoozeTask, todayTasks, pendingTasks, dueSoonTaskId,
  taskDateLabel, taskTimeLabel, todayISO,
} from "../tasks.js";

/* Digital Clock with Vue.js (demo 30) — declarative date/time, leading zeroes */
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const pad = (n) => String(n).padStart(2, "0");

function clockParts() {
  const d = new Date();
  let h = d.getHours();
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return {
    date: `${DAYS[d.getDay()]} ${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`,
    time: `${pad(h)}:${pad(d.getMinutes())} ${ampm}`,
  };
}

let clockTimer = null;
let lastClockDate = "";
function paintClock() {
  if (typeof document === "undefined") return;
  const parts = clockParts();
  if (lastClockDate && lastClockDate !== parts.date && ui.tab === "home") rerender();
  lastClockDate = parts.date;
  const date = document.querySelector("[data-clock-date]");
  const time = document.querySelector("[data-clock-time]");
  if (date) date.textContent = parts.date;
  if (time) time.textContent = parts.time;
}

/* --------------------------- to-do list -------------------------- */
function defaultReminderTime() {
  const d = new Date();
  return `${pad((d.getHours() + 1) % 24)}:00`;
}

const todo = {
  text: "",
  date: todayISO(),
  time: defaultReminderTime(),
  whenOpen: false,
};

function taskRowHTML(t, dueId) {
  const due = t.id === dueId;
  const snoozeLeft = Math.ceil((Number(t.snoozeUntil) - Date.now()) / 60000);
  const snoozed = snoozeLeft > 0;
  return `<div class="todo-task ${due ? "due" : ""} ${snoozed ? "snoozed" : ""}"
       data-task-snooze="${esc(t.id)}" title="Tap kar ke 5 minute snooze karein">
    <div class="todo-task-main">
      <b>${esc(t.text)}</b>
      <small>${esc(taskDateLabel(t))} · ${esc(taskTimeLabel(t))}${snoozed ? ` · Snooze ${snoozeLeft} min` : due ? " · Abhi" : ""}</small>
    </div>
    <div class="todo-actions">
      <button class="todo-btn done" type="button" data-task-complete="${esc(t.id)}">Complete</button>
      <button class="todo-btn pend" type="button" data-task-pending="${esc(t.id)}">Pending</button>
    </div>
  </div>`;
}

function renderTodo() {
  const today = todayTasks();
  const pending = pendingTasks();
  const list = ui.taskTab === "pending" ? pending : today;
  const dueId = ui.taskTab === "today" ? dueSoonTaskId(today) : null;
  const empty = ui.taskTab === "today"
    ? `${icon("check")}<b>Aaj ke tasks clear</b><span>Oop likh kar reminder set karain.</span>`
    : `${icon("calendar")}<b>Koi upcoming task nahi</b><span>Agle din ke tasks yahan dikhen ge.</span>`;

  return `<section class="todo-card" data-todo-card>
    <div class="todo-head">
      <span class="todo-title">${icon("check", "i-sm")} To Do List</span>
      <span class="todo-count">${today.length + pending.length}</span>
    </div>

    <div class="todo-compose">
      <input class="todo-input" data-todo-input type="text" maxlength="140"
             placeholder="Task"
             value="${esc(todo.text)}" autocomplete="off" />
      <button class="todo-icon add" data-todo-add type="button" aria-label="Task add karein" title="Add task">${icon("plus")}</button>
      <button class="todo-icon cal ${todo.whenOpen ? "on" : ""}" data-todo-when-toggle type="button"
              aria-label="Date aur reminder time" title="Date / reminder time">${icon("calendar")}</button>
    </div>

    <div class="todo-when ${todo.whenOpen ? "on" : ""}" data-todo-when>
      <label>Date
        <input class="input" data-todo-date type="date" value="${esc(todo.date)}" />
      </label>
      <label>Reminder time
        <input class="input" data-todo-time type="time" value="${esc(todo.time)}" />
      </label>
    </div>

    <div class="seg todo-tabs">
      <button type="button" class="${ui.taskTab === "today" ? "on" : ""}" data-todo-tab="today">
        Today’s Tasks <small>${today.length}</small>
      </button>
      <button type="button" class="${ui.taskTab === "pending" ? "on" : ""}" data-todo-tab="pending">
        Pending Tasks <small>${pending.length}</small>
      </button>
    </div>

    <div class="todo-list">
      ${list.length
        ? list.map((t) => taskRowHTML(t, dueId)).join("")
        : `<div class="empty">${empty}</div>`}
    </div>
  </section>`;
}

/* ------------------------- calculator ------------------------- */
function openCalculator() {
  let display = "0";
  let previous = null;
  let operator = null;
  let waiting = false;

  const opLabel = { "+": "+", "-": "−", "*": "×", "/": "÷" };
  const fmt = (n) => (Number.isFinite(n) ? String(Math.round(n * 1e8) / 1e8) : "Error");
  const apply = (a, b, op) => {
    if (op === "+") return a + b;
    if (op === "-") return a - b;
    if (op === "*") return a * b;
    if (op === "/") return b === 0 ? NaN : a / b;
    return b;
  };

  const keys = [
    ["C", "c", "fn"], ["⌫", "back", "fn"], ["%", "pct", "fn"], ["÷", "/", "op"],
    ["7", "7", ""], ["8", "8", ""], ["9", "9", ""], ["×", "*", "op"],
    ["4", "4", ""], ["5", "5", ""], ["6", "6", ""], ["−", "-", "op"],
    ["1", "1", ""], ["2", "2", ""], ["3", "3", ""], ["+", "+", "op"],
    ["00", "00", ""], ["0", "0", ""], [".", ".", ""], ["=", "=", "eq"],
  ];

  let sheet;
  sheet = openSheet({
    title: "Calculator",
    body: `<div class="calc-wrap">
        <div class="calc-screen">
          <div class="calc-expression" data-calc-expr></div>
          <div class="calc-display" data-calc-display>0</div>
        </div>
        <div class="calc-keys">
          ${keys.map(([label, value, cls]) =>
            `<button type="button" class="${cls}" data-calc="${esc(value)}"
               aria-label="${esc(label)}">${esc(label)}</button>`
          ).join("")}
        </div>
      </div>`,
    onClose: () => document.removeEventListener("keydown", onCalcKey),
  });

  const disp = sheet.body.querySelector("[data-calc-display]");
  const expr = sheet.body.querySelector("[data-calc-expr]");
  const render = () => {
    disp.textContent = display;
    expr.textContent = operator && previous !== null
      ? `${fmt(previous)} ${opLabel[operator] || operator}`
      : "";
  };

  const press = (key) => {
    if (key === "c") {
      display = "0"; previous = null; operator = null; waiting = false;
    } else if (key === "back") {
      display = display.length > 1 && display !== "Error" ? display.slice(0, -1) : "0";
    } else if (key === "pct") {
      const n = parseFloat(display);
      display = fmt(Number.isFinite(n) ? n / 100 : 0);
    } else if (key === ".") {
      if (waiting || display === "Error") { display = "0."; waiting = false; }
      else if (!display.includes(".")) display += ".";
    } else if (/^[0-9]+$/.test(key)) {
      if (waiting || display === "Error") {
        display = key === "00" ? "0" : key;
        waiting = false;
      } else if (display === "0") {
        display = key === "00" ? "0" : key;
      } else {
        display += key;
      }
    } else if (["+", "-", "*", "/"].includes(key)) {
      const value = parseFloat(display);
      if (operator && previous !== null && !waiting) {
        previous = apply(previous, value, operator);
        display = fmt(previous);
      } else {
        previous = Number.isFinite(value) ? value : 0;
      }
      operator = key;
      waiting = true;
    } else if (key === "=") {
      if (operator && previous !== null) {
        const value = parseFloat(display);
        display = fmt(apply(previous, Number.isFinite(value) ? value : 0, operator));
        previous = null;
        operator = null;
      }
      waiting = true;
    }
    render();
  };

  const flash = (key) => {
    sheet.body.querySelectorAll("[data-calc]").forEach((btn) => {
      if (btn.dataset.calc !== key) return;
      btn.classList.add("pressed");
      setTimeout(() => btn.classList.remove("pressed"), 110);
    });
  };

  sheet.body.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-calc]");
    if (btn) press(btn.dataset.calc);
  });

  const keyMap = {
    c: "c", Backspace: "back", Delete: "back", "%": "pct", "/": "/", "*": "*",
    "-": "-", "+": "+", ".": ".", ",": ".", "=": "=", Enter: "=",
  };
  function onCalcKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.key === "Escape") return;
    let key = keyMap[e.key];
    if (!key && /^[0-9]$/.test(e.key)) key = e.key;
    if (!key) return;
    e.preventDefault();
    press(key);
    flash(key);
  }
  document.addEventListener("keydown", onCalcKey);
}

/* --------------------------- render ---------------------------- */
export function renderHome() {
  const hasData = Store.state.txns.length || Store.state.invoices.length ||
    Store.state.parties.length || Store.state.orders.length;
  const clock = clockParts();
  const meta = Store.state.meta;
  const syncTime = meta.lastSync ? fmtDateTime(meta.lastSync) : "";
  const syncLine = !syncConfigured()
    ? "Google Sheet abhi connect nahi"
    : syncTime
    ? `Last sync: ${syncTime}`
    : "Sheet connected — pehla sync abhi hona hai";

  const ordersCount = Store.orderCounts();
  const stockTotals = Store.stockTotals();

  const onboarding = hasData
    ? ""
    : `<div class="card home-onboarding" style="padding:16px">
        <div style="display:flex;gap:12px;align-items:flex-start">
          <span class="avatar red" style="flex:none">${icon("sheet")}</span>
          <div style="flex:1">
            <b style="display:block;margin-bottom:4px">Apne data ki hifazat karain</b>
            <small style="color:var(--muted);line-height:1.55;display:block">Settings mein ja kar Google Sheet connect karain. Har entry aap ki apni Drive mein save hogi — phone badalne par data safe rahe ga.</small>
            <button class="btn primary" data-goto="settings" style="margin-top:10px;height:38px;border-radius:12px;font-size:13px">Settings kholen</button>
          </div>
        </div>
      </div>`;

  return `
    <div class="home-top">
      <div class="home-hero">
        <img src="assets/new-pak-printer-logo.png" alt="Pak Printer — app lock" class="home-logo"
             data-lock-app role="button" tabindex="0" aria-label="App lock karein" />
      </div>

      <div class="home-body">
        <div class="home-body-inner">
          <div class="vue-clock" aria-live="polite">
            <div class="vc-date" data-clock-date>${clock.date}</div>
            <div class="vc-time" data-clock-time>${clock.time}</div>
            <div class="home-sync">${icon("sync", "i-sm")}<span>${esc(syncLine)}</span></div>
          </div>

          <div class="home-cards">
            <button class="home-card" data-goto="orders" type="button">
              <span class="home-card-ic">${icon("edit")}</span>
              <b>Orders</b>
              <small>${ordersCount.active} • ${ordersCount.ready}</small>
            </button>
            <button class="home-card" data-goto="stock" type="button">
              <span class="home-card-ic">${icon("box")}</span>
              <b>Stock</b>
              <small>${stockTotals.qty} qty</small>
            </button>
            <button class="home-card" data-open-calculator type="button">
              <span class="home-card-ic">${icon("calc")}</span>
              <b>Calculator</b>
              <small>Jaldi hisaab</small>
            </button>
          </div>

          ${renderTodo()}

          ${onboarding}
        </div>
      </div>
    </div>`;
}

/* ---------------------------- bind ----------------------------- */
export function bindHome(root = document) {
  const logo = $(".home-logo[data-lock-app]", root);
  if (logo) {
    const lock = () => hooks.lockApp();
    logo.addEventListener("click", lock);
    logo.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        lock();
      }
    });
  }

  const calc = $("[data-open-calculator]", root);
  if (calc) calc.onclick = openCalculator;

  /* ------------------------- to-do bindings ------------------------ */
  const input = $("[data-todo-input]", root);
  if (input) {
    input.oninput = () => { todo.text = input.value; };
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        $("[data-todo-add]", root)?.click();
      }
    };
  }

  $("[data-todo-add]", root)?.addEventListener("click", () => {
    const text = (input?.value ?? todo.text).trim();
    if (!text) {
      toast("Task likhain", "err");
      input?.focus();
      return;
    }
    try {
      addTask({ text, date: todo.date, time: todo.time });
      todo.text = "";
      todo.whenOpen = false;
      ui.taskTab = "today";
      rerender();
      toast("Task add ho gaya — reminder set hai");
    } catch (e) {
      toast(e.message || "Task add nahi ho saka", "err");
    }
  });

  $("[data-todo-when-toggle]", root)?.addEventListener("click", () => {
    todo.whenOpen = !todo.whenOpen;
    rerender();
  });

  const dateInput = $("[data-todo-date]", root);
  if (dateInput) dateInput.onchange = () => { todo.date = dateInput.value || todayISO(); };
  const timeInput = $("[data-todo-time]", root);
  if (timeInput) timeInput.onchange = () => { todo.time = timeInput.value || "09:00"; };

  $$("[data-todo-tab]", root).forEach((btn) => {
    btn.onclick = () => {
      ui.taskTab = btn.dataset.todoTab === "pending" ? "pending" : "today";
      rerender();
    };
  });

  $$("[data-task-complete]", root).forEach((btn) => {
    btn.onclick = () => {
      completeTask(btn.dataset.taskComplete);
      rerender();
      toast("Task complete — hata diya");
    };
  });

  $$("[data-task-pending]", root).forEach((btn) => {
    btn.onclick = () => {
      deferTask(btn.dataset.taskPending);
      ui.taskTab = "pending";
      rerender();
      toast("Task Pending tab mein hai — kal dobara aayega");
    };
  });

  $$("[data-task-snooze]", root).forEach((row) => {
    row.onclick = (e) => {
      if (e.target.closest("[data-task-complete],[data-task-pending]")) return;
      snoozeTask(row.dataset.taskSnooze, 5);
      ui.taskTab = "today";
      rerender();
      toast("Snooze — 5 minute baad notification dobara aayega", "info", 4500);
    };
  });

  $$("[data-goto]", root).forEach((el) => {
    el.onclick = () => setTab(el.dataset.goto);
  });

  paintClock();
  if (!clockTimer) clockTimer = setInterval(paintClock, 1000);
}
