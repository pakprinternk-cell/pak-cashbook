/* ============================================================
   PIN — keypad UI + hashing (WebCrypto PBKDF2, with fallback)
   ============================================================ */

import { Store } from "./store.js";

export const PIN_LENGTH = 4;

function keypadKeysHTML() {
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  return `
      ${digits.map((n) => `<button type="button" data-k="${n}">${n}</button>`).join("")}
      <button type="button" class="ghost" disabled></button>
      <button type="button" data-k="0">0</button>
      <button type="button" class="k-del" data-k="del" aria-label="Delete">DEL</button>`;
}

export function pinPadHTML() {
  return `
    <div class="pin-dots" data-dots>${"<i></i>".repeat(PIN_LENGTH)}</div>
    <div class="pin-error" data-err></div>
    <div class="keypad" data-pad>${keypadKeysHTML()}</div>`;
}

/**
 * Bind a keypad that already exists inside `root`.
 * root needs [data-dots], [data-err] (optional), [data-pad].
 * Safe to call repeatedly on the same root.
 */
export function bindPinPad(root, onComplete) {
  const pad = root.querySelector("[data-pad]");
  if (pad && !pad.children.length) pad.innerHTML = keypadKeysHTML();
  if (root.__pad && root.__pad.pad && root.__pad.pad.isConnected && root.__pad.pad === pad) {
    root.__pad.setHandler(onComplete);
    root.__pad.reset();
    return root.__pad;
  }

  const dots = root.querySelector("[data-dots]");
  const err = root.querySelector("[data-err]");
  let buf = "";
  let cb = onComplete;

  const sync = () =>
    Array.from(dots?.children || []).forEach((d, i) => d.classList.toggle("on", i < buf.length));

  pad?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-k]");
    if (!btn) return;
    const k = btn.dataset.k;
    if (err) err.textContent = "";
    if (k === "del") buf = buf.slice(0, -1);
    else if (/^\d$/.test(k) && buf.length < PIN_LENGTH) buf += k;
    sync();
    if (buf.length === PIN_LENGTH) {
      const value = buf;
      buf = "";
      setTimeout(() => {
        sync();
        cb?.(value);
      }, 140);
    }
  });

  const api = {
    pad,
    reset() {
      buf = "";
      if (err) err.textContent = "";
      sync();
    },
    error(msg) {
      if (err) err.textContent = msg;
      root.classList.add("shake");
      setTimeout(() => root.classList.remove("shake"), 470);
    },
    setHandler(fn) {
      cb = fn;
    },
  };
  root.__pad = api;
  return api;
}

/* ----------------------------- hashing ----------------------------- */
const enc = new TextEncoder();

function b64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function unb64(str) {
  const s = atob(String(str || ""));
  const a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}

function fnv(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function makeSalt() {
  const bytes = new Uint8Array(16);
  if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return b64(bytes);
}

export async function hashPin(pin, saltB64) {
  if (window.crypto?.subtle) {
    try {
      const key = await crypto.subtle.importKey("raw", enc.encode(pin), { name: "PBKDF2" }, false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: unb64(saltB64), iterations: 120000, hash: "SHA-256" },
        key,
        256
      );
      return "pbkdf2$" + b64(new Uint8Array(bits));
    } catch (e) {
      console.warn("pbkdf2 unavailable", e);
    }
  }
  return "fnv$" + fnv(saltB64 + "|" + pin);
}

export async function verifyPin(pin) {
  const { pinHash, pinSalt } = Store.state.settings;
  if (!pinHash) return false;
  const [method, stored] = pinHash.split("$");

  // verify with the method used at creation
  if (method === "pbkdf2" && window.crypto?.subtle) {
    const h = await hashPin(pin, pinSalt);
    if (h === pinHash) return true;
  }
  // fallback compare (also lets a PIN created over http work after switching to https)
  if (fnv(pinSalt + "|" + pin) === stored) return true;
  if (method === "fnv") return false;
  return false;
}

export async function savePin(pin) {
  const salt = makeSalt();
  const hash = await hashPin(pin, salt);
  Store.state.settings.pinSalt = salt;
  Store.state.settings.pinHash = hash;
  Store.save("pin");
}

export function clearPin() {
  Store.state.settings.pinHash = "";
  Store.state.settings.pinSalt = "";
  Store.save("pin");
}
