/* ============================================================
   Auth — first-run setup wizard + PIN lock screen + biometrics
   ============================================================ */

import { Store } from "./store.js";
import { $, icon, toast, openSheet, confirmDialog } from "./ui.js";
import { bindPinPad, pinPadHTML, savePin, verifyPin } from "./pin.js";
import { hooks, ui } from "./runtime.js";

function hideBoot() {
  const b = $("#boot");
  if (b) b.classList.add("out", "gone", "hidden");
}

const setup = { step: 0, tempPin: "", mode: "new" };
let lockPad = null;

/* ------------------------------------------------------------------ */
/*  biometric bridge (Android APK only)                                */
/* ------------------------------------------------------------------ */
let bioWaiter = null;
let bioBusy = false;

function bioBridge() {
  const b = window.PakPrinterAndroid;
  if (!b) return null;
  if (typeof b.isBiometricAvailable !== "function") return null;
  if (typeof b.startBiometric !== "function") return null;
  return b;
}

export function biometricSupported() {
  const b = bioBridge();
  if (!b) return false;
  try {
    return !!b.isBiometricAvailable();
  } catch (e) {
    return false;
  }
}

export function biometricOn() {
  return !!Store.state.settings.biometric && biometricSupported();
}

function bioResult(status, message) {
  const fn = bioWaiter;
  bioWaiter = null;
  bioBusy = false;
  if (fn) fn(String(status || "error"), message || "");
}

if (typeof window !== "undefined") {
  window.__ppBioResult = bioResult;
}

export function runBiometric({ auto = false } = {}) {
  const b = bioBridge();
  if (!b) return Promise.resolve("unavailable");
  if (bioBusy) return Promise.resolve("busy");
  bioBusy = true;
  return new Promise((resolve) => {
    bioWaiter = (status) => resolve(status);
    try {
      b.startBiometric(
        "Pak Printer",
        auto ? "Fingerprint se unlock karain" : "Fingerprint verify karain",
        "PIN se kholein"
      );
    } catch (e) {
      bioBusy = false;
      bioWaiter = null;
      resolve("error");
    }
  });
}

export function cancelBiometric() {
  const b = bioBridge();
  if (!b || typeof b.cancelBiometric !== "function") return;
  try {
    b.cancelBiometric();
  } catch (e) {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/*  boot                                                               */
/* ------------------------------------------------------------------ */
export function bootAuth() {
  if (!Store.state.settings.pinHash) startSetup(0);
  else showLock();
}

/* ------------------------------------------------------------------ */
/*  setup wizard                                                       */
/* ------------------------------------------------------------------ */
export function startSetup(step = 0) {
  setup.step = step;
  setup.tempPin = "";
  setup.mode = "new";
  hideBoot();
  $("#app")?.classList.add("hidden");
  $("#lock")?.classList.add("hidden");
  $("#setup")?.classList.remove("hidden");
  renderSetup();
}

function dotsHTML() {
  return [0, 1]
    .map((i) => `<span class="${i <= setup.step ? "on" : ""}"></span>`)
    .join("");
}

function renderSetup() {
  const body = $("#setupBody");
  const dots = $("#setupDots");
  if (!body) return;

  if (setup.step === 0) {
    body.innerHTML = `
      <h1 class="auth-title">Apna hisab, apni Sheet</h1>
      <p class="auth-text">Printing material ka pura record — <b>wasooli</b>, <b>kharch</b> aur <b>party accounts</b>. Har entry pehle isi phone mein save hoti hai; Google Sheet sync ke liye baad mein Settings → <b>Free sync</b> set karain.</p>
      <div class="tile-list" style="margin-bottom:16px">
        <div class="tile"><span class="avatar green">${icon("credit", "i-sm")}</span><span class="t-main"><span class="t-title">Credit — Wasooli</span><span class="t-sub">Party se paise receive hue</span></span></div>
        <div class="tile"><span class="avatar red">${icon("debit", "i-sm")}</span><span class="t-main"><span class="t-title">Debit — Kharch</span><span class="t-sub">Printer, material, daily kharach</span></span></div>
        <div class="tile"><span class="avatar teal">${icon("inout", "i-sm")}</span><span class="t-main"><span class="t-title">In / Out — Invoice</span><span class="t-sub">Unit price × quantity, party account</span></span></div>
      </div>
      <button class="btn primary block" data-next>Shuru karain</button>
      <p class="auth-text" style="font-size:11px;text-align:center;margin:12px 0 0">Data sirf aap ke phone aur aap ki apni Google Sheet mein rehta hai.</p>`;
  }

  if (setup.step === 1) {
    body.innerHTML = `
      <h1 class="auth-title">${setup.mode === "confirm" ? "PIN dobara daalain" : "Apna PIN banayain"}</h1>
      <p class="auth-text">${setup.mode === "confirm" ? "Confirm karne ke liye wahi 4 digit dobara daalain." : "Har baar app kholne par yeh 4-digit PIN lagega. Baad mein Settings se fingerprint bhi on kar sakte hain."}</p>
      ${pinPadHTML()}
      <div style="text-align:center;margin-top:16px"><button class="link" data-skip>PIN ke baghair continue</button></div>`;
  }

  if (dots) dots.innerHTML = setup.step < 2 ? dotsHTML() : "";

  /* ---------------- bindings ---------------- */
  body.querySelector("[data-next]")?.addEventListener("click", () => {
    if (setup.step === 0) {
      setup.step = 1;
      renderSetup();
    }
  });

  body.querySelector("[data-skip]")?.addEventListener("click", () => finishSetup());

  if (setup.step === 1) {
    bindPinPad($("#setup"), async (pin) => {
      if (setup.mode === "new") {
        setup.tempPin = pin;
        setup.mode = "confirm";
        renderSetup();
        return;
      }
      if (pin !== setup.tempPin) {
        setup.mode = "new";
        setup.tempPin = "";
        renderSetup();
        $("#setup")?.classList.add("shake");
        setTimeout(() => {
          $("#setup")?.classList.remove("shake");
          const err = $("#setupBody")?.querySelector("[data-err]");
          if (err) err.textContent = "PIN match nahi hua — dobara shuru karain";
        }, 60);
        return;
      }
      await savePin(pin);
      finishSetup();
    });
  }
}

async function finishSetup() {
  Store.flush();
  $("#setup")?.classList.add("hidden");
  hooks.startApp();
  toast("Welcome to Pak Printer");
  offerBiometric();
}

async function offerBiometric() {
  if (!Store.state.settings.pinHash) return;
  if (!biometricSupported() || Store.state.settings.biometric) return;

  const ok = await confirmDialog({
    title: "Fingerprint unlock?",
    message: "Agli baar app kholte hi fingerprint se khul jaye gi. 4-digit PIN hamesha fallback rahega.",
    ok: "Haan, on karain",
    cancel: "Baad mein",
  });
  if (!ok) return;

  const status = await runBiometric({ auto: false });
  if (status === "success") {
    Store.state.settings.biometric = true;
    Store.save("settings");
    toast("Fingerprint unlock on ho gaya");
  } else if (status === "locked") {
    toast("Fingerprint abhi lock hai — baad mein Settings se on karain", "err", 4500);
  } else if (status !== "cancel" && status !== "busy") {
    toast("Fingerprint verify nahi hui — baad mein Settings se on karain", "err", 4500);
  }
}

/* ------------------------------------------------------------------ */
/*  lock screen                                                        */
/* ------------------------------------------------------------------ */
export function showLock() {
  hideBoot();
  $("#setup")?.classList.add("hidden");
  $("#app")?.classList.add("hidden");
  $("#lock")?.classList.remove("hidden");

  const name = (Store.state.settings.ownerName || "").split(" ")[0];
  const sub = $("#lockSub");
  if (sub) sub.textContent = name ? `${name}, apna PIN daalain` : "Apna PIN daalain";

  const bioBtn = $("#bioUnlock");
  const showBio = biometricOn();
  if (bioBtn) bioBtn.classList.toggle("hidden", !showBio);

  lockPad = bindPinPad($("#lock"), handlePin);
  lockPad.reset();

  if (showBio) {
    setTimeout(() => {
      if ($("#lock")?.classList.contains("hidden")) return;
      if (!biometricOn()) return;
      bioUnlock({ auto: true });
    }, 500);
  }
}

async function bioUnlock({ auto = false } = {}) {
  if (!biometricOn()) return false;
  const btn = $("#bioUnlock");
  if (btn) btn.classList.add("busy");

  const status = await runBiometric({ auto });
  if (btn) btn.classList.remove("busy");

  if (status === "success") {
    unlock();
    return true;
  }
  if (status === "busy") return false;
  if (status === "locked") {
    toast("Fingerprint bohat dafa ghalat lagi — phone thori dair ke liye lock hai. PIN se kholein.", "err", 5200);
  } else if (status === "unavailable") {
    if (btn) btn.classList.add("hidden");
    toast("Phone par fingerprint set nahi hai — PIN se kholein", "err", 5000);
  } else if (status === "fail" && !auto) {
    toast("Fingerprint match nahi hui — dobara try karain ya PIN daalain", "err", 4200);
  }
  return false;
}

async function handlePin(pin) {
  const ok = await verifyPin(pin);
  if (!ok) {
    lockPad.error("Ghalat PIN — dobara try karain");
    return;
  }
  unlock();
}

export function unlock() {
  cancelBiometric();
  $("#lock")?.classList.add("hidden");
  hooks.startApp();
}

export function lockApp() {
  if (!Store.state.settings.pinHash) return;
  ui.reportAmountsRevealed = false;
  document.querySelectorAll(".modal-root").forEach((n) => n.remove());
  document.body.style.overflow = "";
  showLock();
}

/* ------------------------------------------------------------------ */
/*  lock screen bindings (called once by app)                          */
/* ------------------------------------------------------------------ */
export function bindLockScreen() {
  window.__ppBioResult = bioResult;

  $("#bioUnlock")?.addEventListener("click", () => bioUnlock({ auto: false }));
}

/* ------------------------------------------------------------------ */
/*  change PIN (from settings)                                         */
/* ------------------------------------------------------------------ */
export function changePinDialog() {
  const s = openSheet({
    title: "PIN change karain",
    sub: "Naya 4 digit PIN",
    center: true,
    body: `
      <div data-phase="new">
        <p class="auth-text" style="text-align:center">Naya 4 digit PIN daalain</p>
        ${pinPadHTML()}
      </div>`,
  });

  let first = "";
  let phase = "new";
  const sub = s.el.querySelector(".modal-title small");

  bindPinPad(s.body, async (pin) => {
    if (phase === "new") {
      first = pin;
      phase = "confirm";
      if (sub) sub.textContent = "Wahi PIN dobara daalain";
      const err = s.body.querySelector("[data-err]");
      if (err) err.textContent = "Confirm karne ke liye dobara daalain";
      return;
    }
    if (pin !== first) {
      phase = "new";
      first = "";
      if (sub) sub.textContent = "Naya 4 digit PIN";
      const err = s.body.querySelector("[data-err]");
      if (err) err.textContent = "Match nahi hua — dobara shuru karain";
      s.body.classList.add("shake");
      setTimeout(() => s.body.classList.remove("shake"), 460);
      return;
    }
    await savePin(pin);
    s.close();
    toast("PIN change ho gaya");
  });
}
