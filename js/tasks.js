/* ============================================================
   Tasks — local-only to-do list with reminders
   ------------------------------------------------------------
   Tasks are never written to Store / Sheets. They live in their
   own localStorage key; APK reminders use native alarms.
   ============================================================ */

import { toast, fmtDateShort } from "./ui.js";
import { rerender } from "./runtime.js";

const TASKS_KEY = "pakprinter.tasks.v1";
const SCHEDULED_KEY = "pakprinter.tasks.scheduled.v1";
export const SNOOZE_MS = 5 * 60 * 1000;
const pad = (n) => String(n).padStart(2, "0");

export function todayISO(d = new Date()) {
  const t = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return t.toISOString().slice(0, 10);
}

function addDays(iso, days) {
  const [y, m, d] = String(iso).split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function loadTasks() {
  try {
    const raw = localStorage.getItem(TASKS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list)
      ? list.filter((t) => t && t.id && t.text && t.date && t.time)
      : [];
  } catch (e) {
    return [];
  }
}

export function saveTasks(list) {
  try {
    localStorage.setItem(TASKS_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (e) {
    console.warn("task save failed", e);
  }
}

export function taskDueMillis(t, now = new Date()) {
  const snooze = Number(t?.snoozeUntil) || 0;
  if (snooze > now.getTime()) return snooze;
  const [y, m, d] = String(t?.date || "").split("-").map(Number);
  const [hh, mm] = String(t?.time || "").split(":").map(Number);
  if (!y || !m || !d || !Number.isFinite(hh) || !Number.isFinite(mm)) {
    return now.getTime();
  }
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

const byDue = (a, b) => taskDueMillis(a) - taskDueMillis(b) || (a.createdAt || 0) - (b.createdAt || 0);

export function addTask({ text, date, time }) {
  const clean = String(text || "").trim();
  if (!clean) throw new Error("Task likhain");
  const task = {
    id: "task_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    text: clean,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : todayISO(),
    time: /^\d{2}:\d{2}$/.test(time || "") ? time : "09:00",
    status: "pending",
    createdAt: Date.now(),
    notifiedAt: 0,
    snoozeUntil: 0,
  };
  const list = loadTasks();
  list.push(task);
  saveTasks(list);
  scheduleAllReminders();
  return task;
}

/** Complete = hamesha ke liye remove. Koi Sheet save nahi. */
export function completeTask(id) {
  const list = loadTasks().filter((t) => t.id !== id);
  saveTasks(list);
  cancelReminder(id);
  scheduleAllReminders();
  return list;
}

/** Pending = abhi Pending tab mein; agle din apne aap Today mein aa jayega. */
export function deferTask(id) {
  const tomorrow = addDays(todayISO(), 1);
  const list = loadTasks().map((t) => {
    if (t.id !== id) return t;
    const nextDate = t.date <= todayISO() ? tomorrow : t.date;
    return { ...t, status: "pending", date: nextDate, notifiedAt: 0, snoozeUntil: 0 };
  });
  saveTasks(list);
  scheduleAllReminders();
  return list;
}

/** Container click = alarm-style snooze: notification dobara 5 min baad. */
export function snoozeTask(id, minutes = 5) {
  const at = Date.now() + (Number(minutes) > 0 ? Number(minutes) : 5) * 60 * 1000;
  const today = todayISO();
  const list = loadTasks().map((t) => {
    if (t.id !== id) return t;
    /* Snoozed task ab Today mein dikhega — alarm snooze ki tarah. */
    return { ...t, date: t.date > today ? today : t.date, snoozeUntil: at, notifiedAt: 0 };
  });
  saveTasks(list);
  scheduleAllReminders();
  return at;
}

export function todayTasks() {
  const today = todayISO();
  return loadTasks().filter((t) => t.date <= today).sort(byDue);
}

export function pendingTasks() {
  const today = todayISO();
  return loadTasks().filter((t) => t.date > today).sort(byDue);
}

export function dueTaskCount() {
  return todayTasks().length;
}

/** Sirf sabse qareeb wala ek task ring/due dikhata hai. */
export function dueSoonTaskId(list = todayTasks(), now = Date.now()) {
  const WINDOW = 30 * 60 * 1000;
  let best = null;
  let bestDiff = Infinity;
  for (const t of list) {
    const diff = Math.abs(taskDueMillis(t, new Date(now)) - now);
    if (diff <= WINDOW && diff < bestDiff) {
      best = t.id;
      bestDiff = diff;
    }
  }
  return best;
}

export function taskDateLabel(t) {
  const today = todayISO();
  if (t.date === today) return "Aaj";
  if (t.date === addDays(today, 1)) return "Kal";
  return fmtDateShort(t.date);
}

export function taskTimeLabel(t) {
  const [h, m] = String(t.time || "00:00").split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 || 12;
  return `${pad(hour)}:${pad(m || 0)} ${suffix}`;
}

/* --------------------------- reminders --------------------------- */

const webTimers = new Map();

function nativeBridge() {
  const b = typeof window !== "undefined" ? window.PakPrinterAndroid : null;
  if (!b || typeof b.scheduleReminder !== "function" || typeof b.cancelReminder !== "function") {
    return null;
  }
  return b;
}

function scheduledIds() {
  try {
    const raw = localStorage.getItem(SCHEDULED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function setScheduledIds(ids) {
  try {
    localStorage.setItem(SCHEDULED_KEY, JSON.stringify(ids));
  } catch (e) {
    /* ignore */
  }
}

function cancelReminder(id) {
  const b = nativeBridge();
  if (b) {
    try { b.cancelReminder(String(id)); } catch (e) { /* ignore */ }
  }
  const timer = webTimers.get(id);
  if (timer) {
    clearTimeout(timer);
    webTimers.delete(id);
  }
}

function askNotificationPermission() {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return;
  try {
    const p = Notification.requestPermission();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch (e) {
    /* ignore */
  }
}

async function fireReminder(id) {
  webTimers.delete(id);
  const task = loadTasks().find((t) => t.id === id);
  if (!task || task.notifiedAt) return;

  const list = loadTasks().map((t) => (t.id === id ? { ...t, notifiedAt: Date.now(), snoozeUntil: 0 } : t));
  saveTasks(list);

  const body = `${task.text} · ${taskDateLabel(task)} ${taskTimeLabel(task)}`;
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      const options = {
        body,
        tag: `pp-task-${task.id}`,
        requireInteraction: true,
        vibrate: [220, 90, 220],
      };
      if (navigator.serviceWorker?.ready) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification("Pak Printer — Reminder", options);
      } else {
        new Notification("Pak Printer — Reminder", options);
      }
    }
  } catch (e) {
    /* in-app toast below is the fallback */
  }

  try { navigator.vibrate?.([200, 100, 200]); } catch (e) { /* ignore */ }
  toast(`${task.text} — reminder`, "info", 7000);
  rerender();
}

function scheduleWeb(task) {
  if (task.notifiedAt) return;
  const delay = taskDueMillis(task) - Date.now();
  if (delay <= 0 || delay > 2147483000) return;
  const timer = setTimeout(() => fireReminder(task.id), delay);
  if (typeof timer.unref === "function") timer.unref();
  webTimers.set(task.id, timer);
}

/** Call on boot, on task change, and when the app becomes visible again. */
export function scheduleAllReminders() {
  const tasks = loadTasks();
  const now = Date.now();
  const future = tasks.filter((t) => !t.notifiedAt && taskDueMillis(t, new Date(now)) > now);
  const wanted = future.map((t) => t.id);

  // cancel alarms that were removed / deferred / already notified
  for (const oldId of scheduledIds()) {
    if (!wanted.includes(oldId)) cancelReminder(oldId);
  }
  for (const [id, timer] of webTimers) {
    clearTimeout(timer);
    webTimers.delete(id);
  }

  const b = nativeBridge();
  if (b) {
    if (future.length && typeof b.requestNotifications === "function") {
      try { b.requestNotifications(); } catch (e) { /* ignore */ }
    }
    future.forEach((t) => {
      try {
        b.scheduleReminder(String(t.id), String(t.text), taskDueMillis(t, new Date(now)));
      } catch (e) {
        console.warn("native reminder failed", e);
      }
    });
  } else {
    askNotificationPermission();
    future.forEach(scheduleWeb);
  }
  setScheduledIds(wanted);
}

let listening = false;
export function initTaskReminders() {
  scheduleAllReminders();
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") scheduleAllReminders();
  });
}
