/* ============================================================
   Conflict-safe sync merge
   ------------------------------------------------------------
   Local data aur Google Sheet dono se records ko ID ke zariye
   compare karta hai. Jo record naya/edit hua hai wo bachta hai,
   doosre device ki nayi entry zaya nahi hoti, aur delete kiye
   gaye records dobara zinda nahi hote.
   ============================================================ */

export const SYNC_COLLECTIONS = [
  "parties",
  "txns",
  "invoices",
  "orders",
  "vendorBills",
  "vendorAdvances",
  "stock",
];

const VOLATILE_FIELDS = new Set(["createdAt", "updatedAt", "imageSyncedFp"]);

export function cloneState(state) {
  return JSON.parse(JSON.stringify(state || {}));
}

const asTime = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Edited time, with createdAt as a safe fallback for older records. */
export function recordTime(record) {
  if (!record || typeof record !== "object") return 0;
  return asTime(record.updatedAt) || asTime(record.createdAt);
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = stableValue(value[k]);
    return out;
  }
  return value === undefined ? null : value;
}

/** A stable fingerprint that ignores volatile sync timestamps. */
export function contentKey(record) {
  if (!record || typeof record !== "object") return "";
  const out = {};
  for (const k of Object.keys(record).sort()) {
    if (!VOLATILE_FIELDS.has(k)) out[k] = stableValue(record[k]);
  }
  return JSON.stringify(out);
}

export function normalizeDeletions(map) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  for (const collection of SYNC_COLLECTIONS) {
    const ids = map[collection];
    if (!ids || typeof ids !== "object") continue;
    out[collection] = {};
    for (const [id, at] of Object.entries(ids)) {
      const t = asTime(at);
      if (id && t) out[collection][id] = t;
    }
  }
  return out;
}

export function mergeDeletions(local = {}, remote = {}) {
  const out = normalizeDeletions(local);
  const r = normalizeDeletions(remote);
  for (const collection of SYNC_COLLECTIONS) {
    const target = out[collection] || (out[collection] = {});
    for (const [id, at] of Object.entries(r[collection] || {})) {
      target[id] = Math.max(asTime(target[id]), asTime(at));
    }
  }
  return out;
}

/** Keep fields the Sheet does not carry (photos, local links) without
 *  reviving a link that a newer edit intentionally cleared. */
function enrich(record, side, localEntry, remoteEntry, collection) {
  const out = { ...record };
  const winnerEntry = side === "local" ? localEntry : remoteEntry;
  const fallbackEntry = side === "local" ? remoteEntry : localEntry;
  const fallback = fallbackEntry?.rec;
  if (!fallback || typeof fallback !== "object") return out;

  // Photos are the one thing we always keep: the Sheet may hold only a Drive ID.
  if (collection === "stock") {
    if (!out.image && !out.imageFileId && fallback.image) out.image = fallback.image;
    if (!out.imageFileId && fallback.imageFileId) out.imageFileId = fallback.imageFileId;
    if (!out.imageSyncedFp && fallback.imageSyncedFp) out.imageSyncedFp = fallback.imageSyncedFp;
  }

  const restoreLinks = (winnerEntry?.time || 0) <= (fallbackEntry?.time || 0);
  if (!restoreLinks) return out;

  if (collection === "stock") {
    if (!out.orderId && fallback.orderId) out.orderId = fallback.orderId;
    if (!out.partyId && fallback.partyId) out.partyId = fallback.partyId;
  } else if (collection === "txns") {
    if (!out.partyId && fallback.partyId) out.partyId = fallback.partyId;
    if (!out.billId && fallback.billId) out.billId = fallback.billId;
  } else if (collection === "invoices") {
    if (!(out.items || []).length && (fallback.items || []).length) out.items = fallback.items;
    if (!out.partyId && fallback.partyId) out.partyId = fallback.partyId;
  } else if (collection === "orders") {
    if (!(out.processes || []).length && (fallback.processes || []).length) out.processes = fallback.processes;
    if (!out.partyId && fallback.partyId) out.partyId = fallback.partyId;
    if (!out.invoiceId && fallback.invoiceId) out.invoiceId = fallback.invoiceId;
    if (!out.stockId && fallback.stockId) out.stockId = fallback.stockId;
  } else if (collection === "vendorBills") {
    if (!out.orderId && fallback.orderId) out.orderId = fallback.orderId;
    if (!out.processId && fallback.processId) out.processId = fallback.processId;
    if (!out.ref && fallback.ref) out.ref = fallback.ref;
  }
  return out;
}

function pickWinner(a, b, lastSync) {
  // Same content: keep the local copy so extra local-only fields survive.
  if (a.key === b.key) return a.side === "local" ? a : b;

  const aDirty = a.time > lastSync;
  const bDirty = b.time > lastSync;
  if (aDirty && bDirty) return b.time > a.time ? b : a;
  if (aDirty) return a;
  if (bDirty) return b;
  return b.time > a.time ? b : a;
}

function mergeCollection(localRecords, remoteRecords, deleted, collection, lastSync) {
  const byId = new Map();

  const add = (rec, side) => {
    if (!rec || !rec.id) return;
    const id = String(rec.id);
    const entry = {
      id,
      side,
      rec,
      time: recordTime(rec),
      key: contentKey(rec),
    };
    const current = byId.get(id);
    if (!current) {
      byId.set(id, { local: side === "local" ? entry : null, remote: side === "remote" ? entry : null });
      return;
    }
    if (side === "local") current.local = entry;
    else current.remote = entry;
  };

  for (const rec of localRecords || []) add(rec, "local");
  for (const rec of remoteRecords || []) add(rec, "remote");

  const out = [];
  for (const entry of byId.values()) {
    const local = entry.local || entry.remote;
    const remote = entry.remote || entry.local;
    const winner = entry.local && entry.remote
      ? pickWinner(entry.local, entry.remote, lastSync)
      : entry.local || entry.remote;

    const id = entry.local?.id || entry.remote?.id;
    /* Tombstone ko hamesha final maante hain. Koi bhi purana/stale device
       same ID dobara bhej de to bhi deleted record wapas nahi aata. */
    if (asTime(deleted?.[collection]?.[id])) continue;

    out.push(enrich(winner.rec, winner.side, entry.local, entry.remote, collection));
  }
  return out;
}

function nextCounter(records, fallback) {
  let max = 0;
  for (const rec of records || []) {
    const m = String(rec?.no || "").match(/(\d+)\s*$/);
    if (m) max = Math.max(max, Number(m[1]) || 0);
  }
  return Math.max(asTime(fallback), max + 1, 1);
}

/** Merge a freshly pulled Sheet clone into the live local state. */
export function mergeStates(local, remote, options = {}) {
  const lastSync = asTime(options.lastSync ?? local?.meta?.lastSync);
  const out = cloneState(local);
  const localDeleted = normalizeDeletions(local?.meta?.deletedIds);
  const remoteDeleted = normalizeDeletions(remote?.meta?.deletedIds);
  const deleted = mergeDeletions(localDeleted, remoteDeleted);

  for (const collection of SYNC_COLLECTIONS) {
    out[collection] = mergeCollection(
      local?.[collection] || [],
      remote?.[collection] || [],
      deleted,
      collection,
      lastSync
    );
  }

  out.meta = out.meta || {};
  out.meta.deletedIds = deleted;
  out.meta.createdAt = Math.min(asTime(local?.meta?.createdAt) || Date.now(), asTime(remote?.meta?.createdAt) || Date.now());
  out.settings = out.settings || {};

  out.settings.invoiceCounter = nextCounter(out.invoices, Math.max(
    asTime(local?.settings?.invoiceCounter),
    asTime(remote?.settings?.invoiceCounter)
  ));
  out.settings.orderCounter = nextCounter(out.orders, Math.max(
    asTime(local?.settings?.orderCounter),
    asTime(remote?.settings?.orderCounter)
  ));

  return out;
}
