/* ============================================================
   Runtime — tiny shared state + navigation hooks
   ============================================================ */

export const ui = {
  tab: "home",
  partyId: null,
  orderId: null,
  stockId: null,
  reportRange: "month",
  reportKind: "",
  reportAmountsRevealed: false,
  taskTab: "today",
  search: "",
  partyFilter: "all",
};

export const hooks = {
  startApp: () => {},
  lockApp: () => {},
};

let renderFn = () => {};

export function setRenderer(fn) {
  renderFn = fn;
}

export function rerender() {
  try {
    renderFn();
  } catch (e) {
    console.error("render failed", e);
  }
}

/** Hisab amounts are revealed only while the Hisab tab is on screen. */
function hideRevealedAmountsOnLeave() {
  if (ui.tab === "reports") ui.reportAmountsRevealed = false;
}

export function setTab(tab) {
  if (tab === "new") return false;
  hideRevealedAmountsOnLeave();
  ui.tab = tab;
  ui.partyId = null;
  ui.orderId = null;
  ui.stockId = null;
  rerender();
  window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  return true;
}

export function openParty(id) {
  hideRevealedAmountsOnLeave();
  ui.tab = "party";
  ui.partyId = id;
  rerender();
  window.scrollTo({ top: 0 });
}

export function goBackToParties() {
  hideRevealedAmountsOnLeave();
  ui.tab = "parties";
  ui.partyId = null;
  rerender();
  window.scrollTo({ top: 0 });
}

export function openOrder(id) {
  hideRevealedAmountsOnLeave();
  ui.tab = "order";
  ui.orderId = id;
  rerender();
  window.scrollTo({ top: 0 });
}

export function openStock(id) {
  hideRevealedAmountsOnLeave();
  ui.tab = "stockitem";
  ui.stockId = id;
  rerender();
  window.scrollTo({ top: 0 });
}
