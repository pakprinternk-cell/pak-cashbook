/* ============================================================
   Privacy — masked Hisab/Parties amounts + PIN/fingerprint reveal
   ------------------------------------------------------------
   Amounts live behind Rs XXXXX until the owner verifies.
   Reveal state is memory-only and is cleared on app lock.
   ============================================================ */

import { icon, money, openSheet, toast } from "./ui.js";
import { Store } from "./store.js";
import { ui, rerender } from "./runtime.js";
import { bindPinPad, pinPadHTML, verifyPin } from "./pin.js";
import { biometricOn, runBiometric, cancelBiometric } from "./auth.js";

export const MASKED_AMOUNT = "Rs XXXXX";

export function amountsRevealed() {
  return !!ui.reportAmountsRevealed;
}

export function setAmountsRevealed(value) {
  ui.reportAmountsRevealed = !!value;
}

export function hideAmounts() {
  if (!amountsRevealed()) return;
  setAmountsRevealed(false);
  rerender();
}

function reveal() {
  setAmountsRevealed(true);
  rerender();
  toast("Amounts ab dikh rahe hain");
}

export function displayAmount(value) {
  return amountsRevealed() ? money(value) : MASKED_AMOUNT;
}

/** Eye button: pehle click par unlock sheet, baad mein click par hide. */
export function openAmountUnlock() {
  if (amountsRevealed()) {
    hideAmounts();
    return;
  }

  const hasPin = !!Store.state.settings.pinHash;

  if (!hasPin) {
    toast("Pehle Settings se PIN set karain", "err", 4200);
    return;
  }

  const bio = biometricOn();
  const sheet = openSheet({
    head: false,
    center: true,
    onClose: () => cancelBiometric(),
    body: `
      ${bio ? `<button class="btn ghost block" data-amount-bio>
        ${icon("fingerprint")} Fingerprint
      </button>` : ""}
      ${pinPadHTML()}`,
  });
  sheet.el.querySelector(".modal-sheet")?.classList.add("amount-unlock");

  const pad = bindPinPad(sheet.body, async (pin) => {
    const ok = await verifyPin(pin);
    if (!ok) {
      pad.error("Ghalat PIN — dobara try karain");
      return;
    }
    sheet.close();
    reveal();
  });

  sheet.body.querySelector("[data-amount-bio]")?.addEventListener("click", async () => {
    const status = await runBiometric();
    if (status === "success") {
      sheet.close();
      reveal();
      return;
    }
    if (status === "locked") {
      toast("Fingerprint lock hai — PIN se try karain", "err", 4200);
    } else if (status !== "cancel" && status !== "busy") {
      toast("Fingerprint match nahi hui — PIN se try karain", "err", 4200);
    }
  });

  const dots = sheet.body.querySelector("[data-dots]");
  if (dots) dots.setAttribute("aria-label", "4 digit PIN");
}
