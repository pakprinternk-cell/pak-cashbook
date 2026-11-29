/* ============================================================
   UI helpers â€” money, dates, sheets/modals, toasts
   ============================================================ */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function icon(id, cls = "i") {
  // always keep the base .i class so the SVG inherits currentColor instead of
  // rendering with the browser's default black fill
  const classes = ["i", ...String(cls).split(/\s+/).filter((c) => c && c !== "i")].join(" ");
  return `<svg class="${classes}"><use href="#i-${id}"/></svg>`;
}

export function money(n, opts = {}) {
  const num = Number(n) || 0;
  const abs = Math.abs(num);
  const dec = Number.isInteger(abs) ? 0 : 2;
  const s = abs.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: 2 });
  const sign = num < 0 ? "-" : opts.signed && num > 0 ? "+" : "";
  return `${sign}${opts.bare ? "" : "Rs "}${s}`;
}

export function parseMoney(v) {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
  return isNaN(n) ? 0 : n;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(iso) {
  if (!iso) return "â€”";
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function fmtDateShort(iso) {
  if (!iso) return "—";
  const s = String(iso);
  const m = s.match(/^(d{4})-(d{2})-(d{2})/);
  if (m) return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  const d = new Date(s);
  if (!isNaN(d.getTime())) return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return s;
}

export function todayISO(d = new Date()) {
  const t = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return t.toISOString().slice(0, 10);
}

export function relDay(iso) {
  if (!iso) return "—";
  const s = String(iso);
  const day = s.match(/^(d{4}-d{2}-d{2})/) ? s.slice(0, 10) : (() => { const d = new Date(s); return isNaN(d.getTime()) ? "" : todayISO(d); })();
  const today = todayISO();
  const y = todayISO(new Date(Date.now() - 86400000));
  if (day === today) return "Today";
  if (day === y) return "Yesterday";
  return fmtDateShort(s);
}

export function fmtDateTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  let h = d.getHours();
  const min = String(d.getMinutes()).padStart(2, "0");
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${date}, ${h}:${min} ${ampm}`;
}

export function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

export function avatarColor(name) {
  const palette = ["red", "teal", "green", ""];
  let h = 0;
  for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

export function haptic(ms = 8) {
  try { navigator.vibrate?.(ms); } catch {}
}

/* ----------------------- camera (stock photo) ---------------------- */
const cameraWaiters = new Map();
if (typeof window !== "undefined") {
  window.__ppCameraResult = (id, dataUrl) => {
    const key = String(id || "");
    const done = cameraWaiters.get(key);
    if (!done) return;
    cameraWaiters.delete(key);
    done(String(dataUrl || "") || null);
  };
}

async function compressImage(dataUrl, max = 700, quality = 0.55) {
  return new Promise((resolve) => {
    if (!dataUrl || typeof Image === "undefined") return resolve(dataUrl || null);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      } catch (e) {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/** Android camera bridge, browser me file input fallback. */
export function takePicture() {
  return new Promise((resolve) => {
    const finish = async (url) => resolve(url ? await compressImage(url) : null);
    if (window.__ppTakePicture) {
      const id = String(Date.now()) + Math.random().toString(36).slice(2);
      cameraWaiters.set(id, finish);
      try {
        window.__ppTakePicture(id);
      } catch (e) {
        cameraWaiters.delete(id);
        resolve(null);
      }
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => finish(String(reader.result || ""));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

/* ---------------------------- toast ---------------------------- */
export function toast(msg, type = "ok", ms = 2800) {
  const host = document.getElementById("toastHost");
  if (!host) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === "err" ? "info" : "check")}<span>${esc(msg)}</span>`;
  host.appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 300);
  }, ms);
}

/* ---------------------------- modals ---------------------------- */
const layers = [];
let scrollLocked = false;

function lockScroll() {
  if (scrollLocked) return;
  scrollLocked = true;
  document.body.style.overflow = "hidden";
}

function unlockScroll() {
  if (!layers.length) {
    scrollLocked = false;
    document.body.style.overflow = "";
  }
}

/**
 * openSheet({ title, sub, body, footer, center, wide, dismissible, onClose,
 *             head = true, showClose = true, headExtra = "" })
 * body/footer: HTML string
 * returns { el, body, footer, close, setTitle }
 */
export function openSheet(opts = {}) {
  const {
    title = "", sub = "", body = "", footer = "", center = false,
    wide = false, dismissible = true, onClose = null, headExtra = "",
    head = true, showClose = true,
  } = opts;

  const layer = document.createElement("div");
  layer.className = "modal-root on";
  layer.innerHTML = `
    <div class="modal-dim"></div>
    <div class="modal-sheet ${center ? "center" : ""} ${wide ? "wide" : ""}">
      ${head ? `<div class="modal-head">
        ${center ? "" : '<div class="grab"></div>'}
        <div class="modal-title">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}</div>
        ${headExtra}
        ${showClose ? `<button class="modal-x" type="button" aria-label="Close">${icon("close")}</button>` : ""}
      </div>` : ""}
      <div class="modal-body"></div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
    </div>`;

  document.getElementById("modalRoot").appendChild(layer);
  const bodyEl = layer.querySelector(".modal-body");
  bodyEl.innerHTML = body;
  if (footer) layer.querySelector(".modal-foot").innerHTML = footer;

  const close = () => {
    const idx = layers.indexOf(handle);
    if (idx === -1) return;
    layers.splice(idx, 1);
    layer.style.transition = "opacity .18s ease";
    layer.style.opacity = "0";
    setTimeout(() => layer.remove(), 190);
    unlockScroll();
    if (onClose) onClose();
  };

  const setContent = (html) => { bodyEl.innerHTML = html == null ? "" : String(html); };
  const setFoot = (html) => { const f = layer.querySelector(".modal-foot"); if (f) f.innerHTML = html == null ? "" : String(html); };
  const handle = { el: layer, body: bodyEl, foot: layer.querySelector(".modal-foot"), close, setContent, setFoot, setBody: setContent };

  layer.querySelector(".modal-x")?.addEventListener("click", close);
  if (dismissible) {
    layer.querySelector(".modal-dim").addEventListener("click", close);
  }

  layers.push(handle);
  lockScroll();
  haptic(6);

  // focus first input on desktop only (avoid mobile keyboard jump)
  if (window.matchMedia("(min-width: 700px)").matches) {
    setTimeout(() => bodyEl.querySelector("input:not([type=hidden]), textarea")?.focus(), 220);
  }
  return handle;
}

export function closeTopSheet() {
  if (!layers.length) return false;
  layers[layers.length - 1].close();
  return true;
}

export function closeAllSheets() {
  while (layers.length) layers[layers.length - 1].close();
}

export function anySheetOpen() {
  return layers.length > 0;
}

/** confirm dialog -> Promise<boolean> */
export function confirmDialog({ title = "Confirm", message = "", ok = "Confirm", cancel = "Cancel", danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      resolve(val);
      sheet.close();
    };
    const sheet = openSheet({
      title,
      center: true,
      body: `<p style="margin:2px 2px 18px;font-size:13.5px;line-height:1.6;color:var(--muted)">${esc(message)}</p>
             <div class="btn-row">
               <button class="btn ghost" data-x="0">${esc(cancel)}</button>
               <button class="btn ${danger ? "danger" : "primary"}" data-x="1">${esc(ok)}</button>
             </div>`,
      dismissible: true,
      onClose: () => finish(false),
    });
    sheet.body.querySelector('[data-x="0"]').onclick = () => finish(false);
    sheet.body.querySelector('[data-x="1"]').onclick = () => finish(true);
  });
}

/** alert-ish info sheet */
export function infoSheet(title, html) {
  return openSheet({
    title,
    center: true,
    body: `<div style="font-size:13.5px;line-height:1.65;color:var(--muted)">${html}</div>
           <button class="btn primary block" style="margin-top:18px" data-ok>OK</button>`,
    dismissible: true,
  });
}

/**
 * Searchable picker sheet.
 * items: [{id,title,sub,badge,right}]
 */
export function openPicker({ title = "Select", sub = "", items = [], search = true, placeholder = "Search...", emptyText = "Kuch nahi mila", onPick, onAdd, addLabel = "" }) {
  const renderList = (q = "") => {
    const query = q.trim().toLowerCase();
    const list = items.filter((it) => !query || `${it.title} ${it.sub || ""}`.toLowerCase().includes(query));
    if (!list.length) {
      return `<div class="empty"><b>${esc(emptyText)}</b><span>${esc(placeholder)}</span></div>`;
    }
    return list
      .map(
        (it) => `<button class="pick-row" data-id="${esc(it.id)}" type="button">
          ${it.avatar !== false ? `<span class="avatar ${avatarColor(it.title)}">${esc(it.initial || initials(it.title))}</span>` : ""}
          <span class="pr-main">
            <span class="pr-title">${esc(it.title)}</span>
            ${it.sub ? `<span class="pr-sub">${esc(it.sub)}</span>` : ""}
          </span>
          ${it.right ? `<span class="r-amt">${it.right}</span>` : ""}
        </button>`
      )
      .join("");
  };

  const sheet = openSheet({
    title,
    sub,
    body: `
      ${search ? `<div class="search-wrap">${icon("search")}<input class="input" data-q placeholder="${esc(placeholder)}" autocomplete="off" /></div>` : ""}
      <div class="pick-list" data-list>${renderList("")}</div>
      ${addLabel ? `<button class="pick-add" data-add type="button">${icon("plus")} ${esc(addLabel)}</button>` : ""}`,
  });

  const listEl = sheet.body.querySelector("[data-list]");
  const qEl = sheet.body.querySelector("[data-q]");

  const bind = () => {
    listEl.querySelectorAll("[data-id]").forEach((btn) => {
      btn.onclick = () => {
        const item = items.find((x) => String(x.id) === btn.dataset.id);
        sheet.close();
        onPick?.(item);
      };
    });
  };
  bind();

  if (qEl) {
    qEl.addEventListener("input", () => {
      listEl.innerHTML = renderList(qEl.value);
      bind();
    });
  }
  const addBtn = sheet.body.querySelector("[data-add]");
  if (addBtn) addBtn.onclick = () => {
    sheet.close();
    if (onAdd) onAdd();
    else onPick?.(null);
  };
  return sheet;
}

/* ---------------------------- misc ---------------------------- */
export function download(filename, content, type = "application/json") {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function shareText(text, title = "Pak Printer") {
  try {
    if (navigator.share) {
      await navigator.share({ title, text });
      return true;
    }
  } catch (e) {
    if (e?.name === "AbortError") return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast("Copy ho gaya â€” WhatsApp mein paste karain");
    return true;
  } catch {
    toast("Share nahi ho saka", "err");
    return false;
  }
}

/** PDF sharing: Android bridge → Web Share API → Downloads fallback */
export async function sharePdf(blob, filename) {
  const name = String(filename || "statement.pdf");
  if (window.__ppSharePdf) {
    try {
      window.__ppSharePdf(blob, name);
      return true;
    } catch (e) {}
  }
  try {
    if (navigator.canShare && navigator.share) {
      const file = new File([blob], name, { type: "application/pdf" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return true;
      }
    }
  } catch (e) {
    if (e?.name === "AbortError") return false;
  }
  download(name, blob, "application/pdf");
  toast("PDF save ho gaya — WhatsApp se attach karain");
  return true;
}

/** Stock picture: Android share bridge → Web Share → Downloads fallback */
export async function shareImage(dataUrl, filename = "stock-photo.jpg") {
  if (!dataUrl) return false;
  const name = String(filename || "stock-photo.jpg");
  if (window.__ppShareImage) {
    try {
      window.__ppShareImage(name, dataUrl);
      return true;
    } catch (e) {}
  }
  try {
    const blob = await (await fetch(dataUrl)).blob();
    if (navigator.canShare && navigator.share) {
      const file = new File([blob], name, { type: "image/jpeg" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name });
        return true;
      }
    }
    download(name, blob, "image/jpeg");
    toast("Picture save ho gayi — WhatsApp se attach karain");
    return true;
  } catch (e) {
    if (e?.name === "AbortError") return false;
    toast("Picture share nahi ho saki", "err");
    return false;
  }
}

export function pickFile(accept = ".json") {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const r = new FileReader();
      r.onload = () => resolve({ name: f.name, text: String(r.result) });
      r.onerror = () => resolve(null);
      r.readAsText(f);
    };
    input.click();
  });
}

export function sum(arr, fn) {
  return arr.reduce((a, b) => a + fn(b), 0);
}
