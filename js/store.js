/* ============================================================
   Store — local-first data layer (localStorage)
   All records are also mirrored to Google Sheets on sync.
   ============================================================ */

const KEY = "pakprinter.data.v1";

export const uid = (p = "x") =>
  p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const DEFAULT_ACCOUNTS = [
  "Cash",
  "HBL Account",
  "MCB Account",
  "Easypaisa",
  "JazzCash",
];

const DEFAULT_CATEGORIES = [
  "Printer Payment",
  "Material Purchase",
  "Stock Purchase",
  "Vendor Advance",
  "Advance Return",
  "Courier",
  "Transport",
  "Rent",
  "Utilities",
  "Salary",
  "Food / Chai",
  "Other",
];

const DEFAULT_ITEMS = [
  "Sticker",
  "Pad",
  "Flex",
  "Visiting Card",
  "Flyer",
  "Banner",
  "Panaflex",
  "Standee",
  "Letterhead",
  "Envelope",
];

export const DEFAULT_PROCESSES = [
  "Design",
  "Scanner",
  "Paper",
  "Printing Press",
  "UV",
  "Lamination",
  "Embossing",
  "Cutting",
  "Binding",
];

export function todayISO(d = new Date()) {
  const t = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return t.toISOString().slice(0, 10);
}

/** Stock tab sirf asli stock items dikhata hai; order se bane rows Orders mein rehte hain. */
export function isStockItem(s) {
  return !!s && s.source !== "order";
}

export function defaultState() {
  return {
    version: 1,
    meta: {
      createdAt: Date.now(),
      lastSync: 0,
      changed: 0,
      sheetId: "",
      sheetUrl: "",
      deletedIds: {},
    },
    settings: {
      clientId: "",
      ownerEmail: "",
      ownerName: "",
      ownerPhone: "",
      ownerPicture: "",
      syncMode: "",
      scriptUrl: "",
      scriptToken: "",
      scriptSheetUrl: "",
      pinHash: "",
      pinSalt: "",
      invoiceCounter: 1,
      orderCounter: 1,
      accounts: [...DEFAULT_ACCOUNTS],
      categories: [...DEFAULT_CATEGORIES],
      itemNames: [...DEFAULT_ITEMS],
      processes: [...DEFAULT_PROCESSES],
      autoLockMinutes: 3,
      biometric: false,
      theme: "dark",
    },
    parties: [],
    txns: [],
    invoices: [],
    orders: [],
    vendorBills: [],
    vendorAdvances: [],
    stock: [],
  };
}

function readRaw() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    console.warn("store read failed", e);
    return null;
  }
}

function merge(base, saved) {
  if (!saved || typeof saved !== "object") return base;
  const out = { ...base, ...saved };
  out.meta = { ...base.meta, ...(saved.meta || {}) };
  out.settings = { ...base.settings, ...(saved.settings || {}) };
  out.parties = Array.isArray(saved.parties) ? saved.parties : [];
  out.txns = Array.isArray(saved.txns) ? saved.txns : [];
  out.invoices = Array.isArray(saved.invoices) ? saved.invoices : [];
  out.orders = Array.isArray(saved.orders) ? saved.orders : [];
  out.vendorBills = Array.isArray(saved.vendorBills) ? saved.vendorBills : [];
  out.vendorAdvances = Array.isArray(saved.vendorAdvances) ? saved.vendorAdvances : [];
  out.stock = Array.isArray(saved.stock) ? saved.stock : [];
  // keep required lists non-empty
  if (!out.settings.accounts?.length) out.settings.accounts = [...DEFAULT_ACCOUNTS];
  if (!out.settings.categories?.length) out.settings.categories = [...DEFAULT_CATEGORIES];
  for (const c of ["Stock Purchase", "Vendor Advance", "Advance Return"]) {
    if (!out.settings.categories.includes(c)) out.settings.categories.push(c);
  }
  if (!out.settings.itemNames?.length) out.settings.itemNames = [...DEFAULT_ITEMS];
  if (!out.settings.processes?.length) out.settings.processes = [...DEFAULT_PROCESSES];
  return out;
}

export const Store = {
  state: defaultState(),
  listeners: new Set(),
  _saveTimer: null,
  _memoryOnly: false,

  load() {
    const saved = readRaw();
    this.state = merge(defaultState(), saved);
    return this.state;
  },

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },

  subscribe(fn) {
    return this.on(fn);
  },

  emit(reason = "change") {
    this.listeners.forEach((fn) => {
      try { fn(reason, this.state); } catch (e) { console.warn(e); }
    });
  },

  /** mark data changed + persist (debounced write) */
  save(reason = "change") {
    const s = this.state;
    s.meta.changed = (s.meta.changed || 0) + 1;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), 120);
    this.emit(reason);
  },

  flush() {
    if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch (e) {
      this._memoryOnly = true;
      console.warn("store write failed", e);
    }
  },

  /** Sync tombstones — deleted records must not come back from the Sheet. */
  markDeleted(collection, ids) {
    const meta = this.state.meta || (this.state.meta = {});
    const all = meta.deletedIds || (meta.deletedIds = {});
    const map = all[collection] || (all[collection] = {});
    const at = Date.now();
    for (const id of Array.isArray(ids) ? ids : [ids]) {
      if (!id) continue;
      map[id] = Math.max(Number(map[id]) || 0, at);
    }
    const recent = Object.entries(map).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 500);
    all[collection] = Object.fromEntries(recent);
  },

  /* ---------------- parties ---------------- */
  addParty({ name, phone = "", type = "customer", opening = 0, notes = "" }) {
    const p = {
      id: uid("p_"),
      name: String(name || "").trim(),
      phone: String(phone || "").trim(),
      type,
      opening: Number(opening) || 0,
      notes: String(notes || "").trim(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (!p.name) throw new Error("Party ka naam likhain");
    this.state.parties.push(p);
    this.save("party");
    return p;
  },

  updateParty(id, patch) {
    const p = this.state.parties.find((x) => x.id === id);
    if (!p) return null;
    Object.assign(p, patch, { updatedAt: Date.now() });
    this.save("party");
    return p;
  },

  /** Party ke paas asli documents (invoice/bill/advance/opening) hain ya nahi. */
  partyHasDocs(id) {
    const p = this.party(id);
    if (!p) return false;
    return this.state.invoices.some((i) => i.partyId === id)
      || this.state.vendorBills.some((b) => b.vendorId === id)
      || (this.state.vendorAdvances || []).some((a) => a.vendorId === id)
      || Math.abs(Number(p.opening) || 0) > 0.005;
  },

  deleteParty(id) {
    const s = this.state;
    const keepEntries = !this.partyHasDocs(id);
    const removedTxns = keepEntries ? [] : s.txns.filter((t) => t.partyId === id).map((t) => t.id);
    const removedInvoices = s.invoices.filter((i) => i.partyId === id).map((i) => i.id);
    const removedBills = s.vendorBills.filter((b) => b.vendorId === id).map((b) => b.id);
    const removedAdvances = (s.vendorAdvances || []).filter((a) => a.vendorId === id).map((a) => a.id);
    s.parties = s.parties.filter((p) => p.id !== id);
    if (keepEntries) {
      // Sirf wasooli/kharch wali "party" (jaise Gas Bill) hatayi ja rahi hai —
      // entries ka name aur amount Hisab mein rehte hain, party link hat jata hai.
      for (const t of s.txns) {
        if (t.partyId === id) { t.partyId = ""; t.updatedAt = Date.now(); }
      }
    } else {
      s.txns = s.txns.filter((t) => t.partyId !== id);
    }
    s.invoices = s.invoices.filter((i) => i.partyId !== id);
    s.vendorBills = s.vendorBills.filter((b) => b.vendorId !== id);
    s.vendorAdvances = (s.vendorAdvances || []).filter((a) => a.vendorId !== id);
    this.markDeleted("parties", id);
    this.markDeleted("txns", removedTxns);
    this.markDeleted("invoices", removedInvoices);
    this.markDeleted("vendorBills", removedBills);
    this.markDeleted("vendorAdvances", removedAdvances);
    this.save("party");
  },

  party(id) {
    return this.state.parties.find((p) => p.id === id) || null;
  },

  findPartyByName(name) {
    const n = String(name || "").trim().toLowerCase();
    if (!n) return null;
    return this.state.parties.find((p) => p.name.trim().toLowerCase() === n) || null;
  },

  /* ---------------- txns ---------------- */
  addTxn(data) {
    const t = {
      id: uid("t_"),
      date: data.date || todayISO(),
      kind: data.kind === "debit" ? "debit" : "credit",
      partyId: data.partyId || "",
      partyName: data.partyName || "",
      category: data.category || "",
      account: data.account || "Cash",
      amount: Math.round((Number(data.amount) || 0) * 100) / 100,
      description: data.description || "",
      ref: data.ref || "",
      billId: data.billId || "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    if (!(t.amount > 0)) throw new Error("Amount 0 se zyada honi chahiye");
    this.state.txns.push(t);
    this.save("txn");
    return t;
  },

  updateTxn(id, patch) {
    const t = this.state.txns.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, patch, { updatedAt: Date.now() });
    this.save("txn");
    return t;
  },

  deleteTxn(id) {
    this.state.txns = this.state.txns.filter((t) => t.id !== id);
    this.markDeleted("txns", id);
    this.save("txn");
  },

  /* ---------------- invoices ---------------- */
  nextInvoiceNo() {
    const n = this.state.settings.invoiceCounter || 1;
    const d = new Date();
    const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { no: `INV-${ym}-${String(n).padStart(3, "0")}`, counter: n + 1 };
  },

  addInvoice(data) {
    const items = (data.items || [])
      .map((it) => ({
        name: String(it.name || "").trim(),
        unitPrice: Number(it.unitPrice) || 0,
        qty: Number(it.qty) || 0,
      }))
      .filter((it) => it.name && it.qty > 0);
    if (!items.length) throw new Error("Kam az kam aik item daalain (naam + quantity)");
    const subtotal = items.reduce((a, b) => a + b.unitPrice * b.qty, 0);
    const discount = Math.max(0, Number(data.discount) || 0);
    const total = Math.max(0, subtotal - discount);
    const { no, counter } = this.nextInvoiceNo();

    const inv = {
      id: uid("i_"),
      no,
      date: data.date || todayISO(),
      partyId: data.partyId || "",
      partyName: data.partyName || "",
      items,
      subtotal,
      discount,
      total,
      notes: data.notes || "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.settings.invoiceCounter = counter;
    this.state.invoices.push(inv);
    this.save("invoice");
    return inv;
  },

  /** Edit an existing invoice in place — number and created date stay the same. */
  updateInvoice(id, data) {
    const inv = this.invoice(id);
    if (!inv) return null;
    const items = (data.items || [])
      .map((it) => ({
        name: String(it.name || "").trim(),
        unitPrice: Number(it.unitPrice) || 0,
        qty: Number(it.qty) || 0,
      }))
      .filter((it) => it.name && it.qty > 0);
    if (!items.length) throw new Error("Kam az kam aik item daalain (naam + quantity)");
    const subtotal = items.reduce((a, b) => a + b.unitPrice * b.qty, 0);
    const discount = Math.max(0, Number(data.discount) || 0);
    inv.partyId = data.partyId || inv.partyId;
    inv.partyName = data.partyName || inv.partyName;
    inv.items = items;
    inv.subtotal = subtotal;
    inv.discount = discount;
    inv.total = Math.max(0, subtotal - discount);
    inv.date = data.date || inv.date;
    inv.notes = data.notes || "";
    inv.updatedAt = Date.now();
    this.save("invoice");
    return inv;
  },

  deleteInvoice(id) {
    this.state.invoices = this.state.invoices.filter((i) => i.id !== id);
    // clear the link on any order that came from this invoice so no dangling ref remains
    for (const o of this.state.orders) {
      if (o.invoiceId === id) {
        o.invoiceId = "";
        o.updatedAt = Date.now();
      }
    }
    // is invoice ke against katwi hui advance wapas open ho jaye
    for (const a of this.state.vendorAdvances || []) {
      const before = (a.adjustments || []).length;
      a.adjustments = (a.adjustments || []).filter((adj) => adj.billId !== id);
      if (a.adjustments.length !== before) a.updatedAt = Date.now();
    }
    this.markDeleted("invoices", id);
    this.save("invoice");
  },

  invoice(id) {
    return this.state.invoices.find((i) => i.id === id) || null;
  },

  /* ---------------- orders ---------------- */
  nextOrderNo() {
    const n = this.state.settings.orderCounter || 1;
    const d = new Date();
    const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { no: `ORD-${ym}-${String(n).padStart(3, "0")}`, counter: n + 1 };
  },

  addOrder(data) {
    const party = this.party(data.partyId);
    if (!party) throw new Error("Pehle party select karain");
    const title = String(data.title || "").trim();
    if (!title) throw new Error("Order / item ka naam likhain");
    const qty = Number(data.qty) || 0;
    if (!(qty > 0)) throw new Error("Quantity 0 se zyada honi chahiye");
    const saleRate = Math.max(0, Number(data.saleRate) || 0);
    if (data.discount === "" || data.discount == null) throw new Error("Discount likhain (0 bhi chalega)");
    if (data.advance === "" || data.advance == null) throw new Error("Advance likhain (0 bhi chalega)");
    const discount = Math.max(0, Number(data.discount) || 0);
    const advance = Math.max(0, Number(data.advance) || 0);
    const names = (data.processes || []).map((s) => String(s || "").trim()).filter(Boolean);
    if (!names.length) throw new Error("Kam az kam aik process select karain");

    const date = data.date || todayISO();
    const { no, counter } = this.nextOrderNo();
    const order = {
      id: uid("o_"),
      no,
      date,
      partyId: party.id,
      partyName: party.name,
      title,
      qty,
      saleRate,
      discount,
      advance,
      notes: String(data.notes || "").trim(),
      status: "active",
      processes: names.map((name, i) => ({
        id: uid("op_"),
        name,
        status: "pending",
        startDate: i === 0 ? date : "",
        vendorId: "",
        vendorName: "",
        date: "",
        unitPrice: 0,
        qty,
        total: 0,
        skipped: false,
        billId: "",
        completedAt: 0,
      })),
      readyDate: "",
      deliveryDate: "",
      invoiceId: "",
      stockId: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.settings.orderCounter = counter;
    this.state.orders.push(order);

    if (advance > 0) {
      this.addTxn({
        kind: "credit",
        date,
        partyId: party.id,
        partyName: party.name,
        category: "Order Advance",
        account: "Cash",
        amount: advance,
        description: `Advance — ${no} · ${title}`,
        ref: order.id,
      });
    }
    this.save("order");
    return order;
  },

  updateOrder(id, patch) {
    const o = this.state.orders.find((x) => x.id === id);
    if (!o) return null;
    Object.assign(o, patch, { updatedAt: Date.now() });
    this.save("order");
    return o;
  },

  order(id) {
    return this.state.orders.find((o) => o.id === id) || null;
  },

  deleteOrder(id) {
    const o = this.order(id);
    if (!o) return false;
    const s = this.state;
    const removedBills = s.vendorBills.filter((b) => b.orderId === id).map((b) => b.id);
    const removedStock = s.stock.filter((x) => x.orderId === id).map((x) => x.id);
    const removedTxns = s.txns.filter((t) => t.ref === id && t.category === "Order Advance").map((t) => t.id);
    s.orders = s.orders.filter((x) => x.id !== id);
    s.vendorBills = s.vendorBills.filter((b) => b.orderId !== id);
    s.stock = s.stock.filter((x) => x.orderId !== id);
    if (o.invoiceId) s.invoices = s.invoices.filter((i) => i.id !== o.invoiceId);
    s.txns = s.txns.filter((t) => !(t.ref === id && t.category === "Order Advance"));
    this.markDeleted("orders", id);
    this.markDeleted("vendorBills", removedBills);
    this.markDeleted("stock", removedStock);
    this.markDeleted("txns", removedTxns);
    if (o.invoiceId) this.markDeleted("invoices", o.invoiceId);
    this.save("order");
    return true;
  },

  /** vendor cost of all completed processes of an order */
  orderVendorCost(order) {
    return (order.processes || []).reduce(
      (sum, p) => sum + (p.status === "done" && !p.skipped ? Number(p.total) || 0 : 0),
      0
    );
  },

  orderSaleTotal(order) {
    return Math.max(0, (Number(order.qty) || 0) * (Number(order.saleRate) || 0) - (Number(order.discount) || 0));
  },

  nextOrderProcess(order) {
    return (order.processes || []).find((p) => p.status === "pending") || null;
  },

  orderProgress(order) {
    const list = order.processes || [];
    const done = list.filter((p) => p.status === "done").length;
    const next = list.find((p) => p.status === "pending") || null;
    return { done, total: list.length, next, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
  },

  /** Complete (or skip) a process; creates the vendor bill and readies the order. */
  completeProcess(orderId, processId, data = {}) {
    const order = this.order(orderId);
    if (!order) throw new Error("Order nahi mila");
    const proc = (order.processes || []).find((p) => p.id === processId);
    if (!proc) throw new Error("Process nahi mila");
    if (proc.status === "done") throw new Error("Yeh process pehle hi complete hai");

    const date = data.date || todayISO();
    proc.date = date;
    proc.completedAt = Date.now();
    proc.status = "done";

    if (data.skip) {
      proc.skipped = true;
      proc.vendorId = "";
      proc.vendorName = "Skipped";
      proc.unitPrice = 0;
      proc.total = 0;
    } else {
      const vendorId = String(data.vendorId || "");
      const qty = Math.max(0, Number(data.qty) || 0);
      const unitPrice = Math.max(0, Number(data.unitPrice) || 0);
      const total = Math.round(unitPrice * qty * 100) / 100;
      if (!(qty > 0)) throw new Error("Process ki quantity likhain");
      proc.vendorId = vendorId;
      proc.vendorName = vendorId ? (this.party(vendorId)?.name || data.vendorName || "Vendor") : "Self / No vendor";
      proc.qty = qty;
      proc.unitPrice = unitPrice;
      proc.total = total;
      proc.skipped = false;

      if (vendorId && total > 0) {
        const bill = {
          id: uid("vb_"),
          orderId: order.id,
          orderNo: order.no,
          orderTitle: order.title,
          processId: proc.id,
          processName: proc.name,
          vendorId,
          vendorName: proc.vendorName,
          date,
          unitPrice,
          qty,
          amount: total,
          notes: "",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        this.state.vendorBills.push(bill);
        proc.billId = bill.id;
      }
    }

    // the next pending process starts today
    const next = this.nextOrderProcess(order);
    if (next && !next.startDate) next.startDate = date;

    this.maybeReadyOrder(order);
    this.save("order");
    return order;
  },

  /** All processes done → stock + auto invoice + party statement entry. */
  maybeReadyOrder(order) {
    if (!order || order.status !== "active") return null;
    if (this.nextOrderProcess(order)) return null;

    const readyDate = todayISO();
    order.status = "ready";
    order.readyDate = readyDate;

    if (!order.invoiceId) {
      const inv = this.addInvoice({
        partyId: order.partyId,
        partyName: order.partyName,
        items: [{ name: order.title, unitPrice: order.saleRate, qty: order.qty }],
        discount: order.discount,
        date: readyDate,
        notes: `Order ${order.no}${order.notes ? " · " + order.notes : ""}`,
      });
      order.invoiceId = inv.id;
    }

    if (!order.stockId) {
      const qty = Number(order.qty) || 0;
      const row = {
        id: uid("s_"),
        name: order.title,
        qty,
        costPrice: qty ? Math.round((this.orderVendorCost(order) / qty) * 100) / 100 : 0,
        salePrice: Number(order.saleRate) || 0,
        date: readyDate,
        notes: `Order ${order.no} · ${order.partyName}`,
        source: "order",
        orderId: order.id,
        orderNo: order.no,
        partyId: order.partyId,
        partyName: order.partyName,
        deliveredQty: 0,
        status: qty > 0 ? "in" : "delivered",
        image: "",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.state.stock.push(row);
      order.stockId = row.id;
    }
    return order;
  },

  /** add one more process to an order (repeat / extra service) */
  addOrderProcess(orderId, name) {
    const order = this.order(orderId);
    if (!order) throw new Error("Order nahi mila");
    const clean = String(name || "").trim();
    if (!clean) throw new Error("Process ka naam likhain");
    if (order.status !== "active") throw new Error("Sirf chalte order mein process add ho sakta hai");
    order.processes.push({
      id: uid("op_"),
      name: clean,
      status: "pending",
      startDate: this.nextOrderProcess(order) ? "" : todayISO(),
      vendorId: "",
      vendorName: "",
      date: "",
      unitPrice: 0,
      qty: order.qty,
      total: 0,
      skipped: false,
      billId: "",
      completedAt: 0,
    });
    this.save("order");
    return order;
  },

  /* ---------------- vendor bills ---------------- */
  vendorBillsFor(vendorId) {
    return this.state.vendorBills.filter((b) => b.vendorId === vendorId);
  },

  vendorBill(id) {
    return this.state.vendorBills.find((b) => b.id === id) || null;
  },

  /* ---------------- stock ---------------- */
  addStock({ name, qty, costPrice = 0, salePrice = 0, date, notes = "" }) {
    const clean = String(name || "").trim();
    if (!clean) throw new Error("Stock ka naam likhain");
    const q = Number(qty) || 0;
    if (!(q > 0)) throw new Error("Quantity 0 se zyada honi chahiye");
    const row = {
      id: uid("s_"),
      name: clean,
      qty: q,
      costPrice: Math.max(0, Number(costPrice) || 0),
      salePrice: Math.max(0, Number(salePrice) || 0),
      date: date || todayISO(),
      notes: String(notes || "").trim(),
      source: "manual",
      orderId: "",
      orderNo: "",
      partyId: "",
      partyName: "",
      deliveredQty: 0,
      status: "in",
      image: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.state.stock.push(row);
    this.save("stock");
    return row;
  },

  updateStock(id, patch) {
    const row = this.state.stock.find((s) => s.id === id);
    if (!row) return null;
    Object.assign(row, patch, { updatedAt: Date.now() });
    if (Object.prototype.hasOwnProperty.call(patch, "image")) {
      row.imageSyncedFp = patch.imageSyncedFp || "";
      if (!row.image) row.imageFileId = "";
    }
    if (Number(row.qty) <= 0 && row.status !== "delivered") row.status = "delivered";
    this.save("stock");
    return row;
  },

  deleteStock(id) {
    const row = this.stockItem(id);
    const isPurchase = !!row && row.source === "purchase";
    const billIds = isPurchase ? this.purchaseBills(id).map((b) => b.id) : [];
    const removedBills = isPurchase ? this.state.vendorBills.filter((b) => {
      if (b.source !== "purchase") return false;
      if (b.ref) return b.ref === id;
      return b.orderTitle === `Purchase: ${row.name}` && b.date === row.date;
    }).map((b) => b.id) : [];
    const removedTxns = isPurchase ? this.state.txns.filter((t) => {
      if (t.ref === id) return true;
      if (t.billId && billIds.includes(t.billId)) return true;
      if (t.ref && billIds.includes(t.ref)) return true;
      return false;
    }).map((t) => t.id) : [];
    this.state.stock = this.state.stock.filter((s) => s.id !== id);
    if (row && row.source === "purchase") {
      this.state.vendorBills = this.state.vendorBills.filter((b) => !removedBills.includes(b.id));
      this.state.txns = this.state.txns.filter((t) => !removedTxns.includes(t.id));
      for (const a of this.state.vendorAdvances || []) {
        a.adjustments = (a.adjustments || []).filter((adj) => !billIds.includes(adj.billId));
        a.updatedAt = Date.now();
      }
    }
    this.markDeleted("stock", id);
    this.markDeleted("vendorBills", removedBills);
    this.markDeleted("txns", removedTxns);
    this.save("stock");
  },

  /** Vendor bills created by a purchase-stock entry. */
  purchaseBills(stockId) {
    const row = this.stockItem(stockId);
    return this.state.vendorBills.filter((b) => {
      if (b.source !== "purchase") return false;
      if (b.ref) return b.ref === stockId;
      return !!row && b.orderTitle === `Purchase: ${row.name}` && b.date === row.date;
    });
  },

  /** Vendor payments recorded with a purchase-stock entry. */
  purchasePayments(stockId) {
    return this.state.txns.filter((t) => t.ref === stockId && t.category === "Stock Purchase");
  },

  /**
   * Paid amount per vendor bill.
   * Payments linked to a bill (billId / ref) count directly; the rest of a
   * vendor's debit payments are applied oldest-bill-first (FIFO), so a later
   * "Debit — Kharch" payment still shows up on the right bill and stock item.
   */
  billPaidMap() {
    const bills = [...(this.state.vendorBills || [])].sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)
    );
    const paid = new Map();
    const billById = new Map();
    const byVendor = new Map();
    for (const b of bills) {
      paid.set(b.id, 0);
      billById.set(b.id, b);
      const key = b.vendorId || "";
      if (!key) continue;
      if (!byVendor.has(key)) byVendor.set(key, []);
      byVendor.get(key).push(b);
    }

    const loose = [];
    for (const t of this.state.txns || []) {
      if (t.kind !== "debit") continue;
      if (t.category === "Vendor Advance") continue; // tracked in vendorAdvances instead
      const amt = Number(t.amount) || 0;
      if (!(amt > 0)) continue;
      const direct = [t.billId, t.ref].find((x) => x && billById.has(x));
      if (direct && billById.get(direct).vendorId === t.partyId) {
        paid.set(direct, (paid.get(direct) || 0) + amt);
      } else if (t.partyId) {
        loose.push(t);
      }
    }

    // advance amounts adjusted against a bill count as a payment on that bill
    for (const a of this.state.vendorAdvances || []) {
      for (const adj of a.adjustments || []) {
        if (!adj.billId || !billById.has(adj.billId)) continue;
        const amt = Number(adj.amount) || 0;
        if (amt > 0) paid.set(adj.billId, (paid.get(adj.billId) || 0) + amt);
      }
    }

    for (const [billId, amt] of paid) {
      const b = billById.get(billId);
      if (b) paid.set(billId, Math.min(amt, Number(b.amount) || 0));
    }

    loose.sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)
    );
    for (const t of loose) {
      let left = Number(t.amount) || 0;
      for (const b of byVendor.get(t.partyId) || []) {
        if (!(left > 0.004)) break;
        const amount = Number(b.amount) || 0;
        const already = paid.get(b.id) || 0;
        const room = amount - already;
        if (!(room > 0.004)) continue;
        const use = Math.min(room, left);
        paid.set(b.id, already + use);
        left -= use;
      }
    }
    return paid;
  },

  /** How much of one vendor bill has already been paid. */
  billPaid(billId) {
    return this.billPaidMap().get(billId) || 0;
  },

  /* ---------------- vendor advances ---------------- */

  vendorAdvances(vendorId = null) {
    return (this.state.vendorAdvances || [])
      .filter((a) => !vendorId || a.vendorId === vendorId)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
  },

  vendorAdvance(id) {
    return (this.state.vendorAdvances || []).find((a) => a.id === id) || null;
  },

  advanceStats(a) {
    if (!a) return { given: 0, returned: 0, adjusted: 0, open: 0 };
    const given = Number(a.amount) || 0;
    const returned = (a.returns || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const adjusted = (a.adjustments || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const open = Math.round((given - returned - adjusted) * 100) / 100;
    return { given, returned, adjusted, open: Math.max(0, open) };
  },

  vendorAdvanceStats(vendorId) {
    const out = { given: 0, returned: 0, adjusted: 0, open: 0, count: 0 };
    for (const a of this.vendorAdvances(vendorId)) {
      const st = this.advanceStats(a);
      out.given += st.given;
      out.returned += st.returned;
      out.adjusted += st.adjusted;
      out.open += st.open;
      out.count++;
    }
    return out;
  },

  /** Emergency advance given to a vendor — cash goes out, statement shows "Advance diya". */
  addVendorAdvance(data = {}) {
    const vendorId = String(data.vendorId || "");
    const v = this.party(vendorId);
    if (!v || v.type !== "vendor") throw new Error("Vendor select karain");
    const amount = Math.round((Number(data.amount) || 0) * 100) / 100;
    if (!(amount > 0)) throw new Error("Advance amount likhain");
    const date = data.date || todayISO();
    const account = String(data.account || "Cash").trim() || "Cash";
    const notes = String(data.notes || "").trim();
    const now = Date.now();
    const advance = {
      id: uid("va_"),
      vendorId,
      vendorName: v.name,
      amount,
      date,
      account,
      notes,
      returns: [],
      adjustments: [],
      createdAt: now,
      updatedAt: now,
    };
    const txn = this.addTxn({
      kind: "debit",
      date,
      partyId: vendorId,
      partyName: v.name,
      category: "Vendor Advance",
      account,
      amount,
      description: `Advance diya${notes ? " · " + notes : ""}`,
      ref: advance.id,
    });
    advance.txnId = txn.id;
    this.state.vendorAdvances.push(advance);
    this.save("advance");
    return advance;
  },

  /** Vendor ne paisy wapas diye — credit entry vendor statement mein bhi jati hai. */
  returnVendorAdvance(id, data = {}) {
    const a = this.vendorAdvance(id);
    if (!a) throw new Error("Advance nahi mila");
    const amount = Math.round((Number(data.amount) || 0) * 100) / 100;
    if (!(amount > 0)) throw new Error("Amount likhain");
    const open = this.advanceStats(a).open;
    if (amount > open + 0.001) throw new Error("Bachi hui advance se zyada nahi");
    const date = data.date || todayISO();
    const account = String(data.account || a.account || "Cash").trim() || "Cash";
    const notes = String(data.notes || "").trim();
    const txn = this.addTxn({
      kind: "credit",
      date,
      partyId: a.vendorId,
      partyName: a.vendorName,
      category: "Advance Return",
      account,
      amount,
      description: `Advance wasool${notes ? " · " + notes : ""}`,
      ref: a.id,
    });
    a.returns.push({ id: uid("vr_"), date, amount, account, notes, txnId: txn.id });
    a.updatedAt = Date.now();
    this.save("advance");
    return a;
  },

  /** Vendor invoice ke against kitna advance adjust ho chuka hai. */
  invoiceAdvanceAdjusted(invoiceId) {
    let n = 0;
    for (const a of this.state.vendorAdvances || []) {
      for (const adj of a.adjustments || []) {
        if (adj.billId === invoiceId) n += Number(adj.amount) || 0;
      }
    }
    return Math.round(n * 100) / 100;
  },

  /** Advance ka kuch/bhara hissa bill ya vendor invoice mein katwaya — naya cash entry nahi banta. */
  adjustVendorAdvance(id, data = {}) {
    const a = this.vendorAdvance(id);
    if (!a) throw new Error("Advance nahi mila");
    const billId = String(data.billId || "");
    const bill = this.vendorBill(billId);
    const invoice = bill ? null : this.invoice(billId);
    if (!bill && !invoice) throw new Error("Bill ya invoice select karain");
    if (bill && bill.vendorId !== a.vendorId) throw new Error("Yeh bill is vendor ka nahi hai");
    if (invoice && invoice.partyId !== a.vendorId) throw new Error("Yeh invoice is vendor ki nahi hai");
    const amount = Math.round((Number(data.amount) || 0) * 100) / 100;
    if (!(amount > 0)) throw new Error("Amount likhain");
    const open = this.advanceStats(a).open;
    if (amount > open + 0.001) throw new Error("Bachi hui advance se zyada nahi");
    const billDue = bill
      ? Math.max(0, (Number(bill.amount) || 0) - this.billPaid(bill.id))
      : Math.max(0, (Number(invoice.total) || 0) - this.invoiceAdvanceAdjusted(invoice.id));
    if (amount > billDue + 0.001) throw new Error("Bill se zyada nahi katwa sakte");
    a.adjustments.push({
      id: uid("vj_"),
      date: data.date || todayISO(),
      amount,
      billId,
      billTitle: bill
        ? (bill.orderTitle || bill.orderNo || "Vendor bill")
        : (invoice.no || "Invoice"),
      kind: bill ? "bill" : "invoice",
      notes: String(data.notes || "").trim(),
    });
    a.updatedAt = Date.now();
    this.save("advance");
    return a;
  },

  deleteVendorAdvance(id) {
    const a = this.vendorAdvance(id);
    if (!a) return;
    const ids = new Set([a.txnId, ...(a.returns || []).map((r) => r.txnId)].filter(Boolean));
    this.state.txns = this.state.txns.filter((t) => !ids.has(t.id));
    this.state.vendorAdvances = this.state.vendorAdvances.filter((x) => x.id !== id);
    this.markDeleted("vendorAdvances", id);
    this.markDeleted("txns", [...ids]);
    this.save("advance");
  },

  /**
   * Purchase / self stock — one item bought through one or more vendors.
   * Creates the stock row, a vendor bill per vendor and optional payments.
   * No customer party or fake invoice is involved.
   */
  addPurchase(data = {}) {
    const name = String(data.name || "").trim();
    if (!name) throw new Error("Item ka naam likhain");
    const qty = Number(data.qty) || 0;
    if (!(qty > 0)) throw new Error("Quantity 0 se zyada honi chahiye");
    const date = data.date || todayISO();
    const salePrice = Math.max(0, Number(data.salePrice) || 0);
    const notes = String(data.notes || "").trim();
    const account = String(data.account || "Cash").trim() || "Cash";

    const rows = (Array.isArray(data.vendors) ? data.vendors : [])
      .map((v) => {
        const vendorId = String(v.vendorId || "");
        if (!vendorId) return null;
        const vendor = this.party(vendorId);
        if (!vendor) throw new Error("Vendor nahi mila");
        if (vendor.type !== "vendor") throw new Error(`${vendor.name} vendor nahi hai`);
        const unitPrice = Math.max(0, Number(v.unitPrice) || 0);
        const vqty = Math.max(0, Number(v.qty) || 0);
        const amount = Math.round(unitPrice * vqty * 100) / 100;
        if (!(amount > 0)) throw new Error(`${vendor.name}: rate aur qty likhain`);
        const paid = Math.max(0, Number(v.paid) || 0);
        if (paid > amount + 0.001) throw new Error(`${vendor.name}: paid bill se zyada nahi ho sakta`);
        return {
          vendorId,
          vendorName: vendor.name,
          processName: String(v.description || v.processName || "Purchase").trim() || "Purchase",
          unitPrice,
          qty: vqty,
          amount,
          paid,
        };
      })
      .filter(Boolean);

    if (!rows.length) throw new Error("Kam az kam aik vendor aur bill dalein");

    const totalBills = Math.round(rows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100;
    const costPrice = Math.round((totalBills / qty) * 100) / 100;
    const now = Date.now();
    const stock = {
      id: uid("s_"),
      name,
      qty,
      costPrice,
      salePrice,
      date,
      notes,
      source: "purchase",
      orderId: "",
      orderNo: "",
      partyId: "",
      partyName: "",
      deliveredQty: 0,
      status: "in",
      image: "",
      createdAt: now,
      updatedAt: now,
    };

    const bills = rows.map((r) => {
      const bill = {
        id: uid("vb_"),
        orderId: "",
        orderNo: "",
        orderTitle: `Purchase: ${name}`,
        processId: "",
        processName: r.processName,
        vendorId: r.vendorId,
        vendorName: r.vendorName,
        date,
        unitPrice: r.unitPrice,
        qty: r.qty,
        amount: r.amount,
        notes: `Self stock purchase${notes ? " · " + notes : ""}`,
        source: "purchase",
        ref: stock.id,
        createdAt: now,
        updatedAt: now,
      };
      this.state.vendorBills.push(bill);
      return bill;
    });

    const payments = [];
    rows.forEach((r, i) => {
      if (!(r.paid > 0)) return;
      const txn = {
        id: uid("t_"),
        date,
        kind: "debit",
        partyId: r.vendorId,
        partyName: r.vendorName,
        category: "Stock Purchase",
        account,
        amount: r.paid,
        description: `Purchase payment — ${name}${r.processName ? " · " + r.processName : ""}`,
        ref: stock.id,
        billId: bills[i] ? bills[i].id : "",
        createdAt: now,
        updatedAt: now,
      };
      this.state.txns.push(txn);
      payments.push(txn);
    });

    this.state.stock.push(stock);
    this.save("purchase");
    return { stock, bills, payments };
  },

  stockItem(id) {
    return this.state.stock.find((s) => s.id === id) || null;
  },

  inStock() {
    return this.state.stock.filter((s) => Number(s.qty) > 0);
  },

  deliverStock(id, qty, opts = {}) {
    const row = this.stockItem(id);
    if (!row) throw new Error("Stock item nahi mila");
    const amount = Number(qty) || 0;
    if (!(amount > 0)) throw new Error("Delivery quantity likhain");

    // Party sale: record an invoice so the sale shows in the party statement.
    const partyId = String(opts.partyId || "");
    const party = partyId ? this.party(partyId) : null;
    const rate = party ? Math.max(0, Number(opts.saleRate ?? row.salePrice) || 0) : 0;
    if (party && !(rate > 0)) throw new Error("Sale rate likhain (per unit)");
    const date = opts.date || todayISO();

    const deduct = Math.min(amount, Number(row.qty) || 0);
    row.qty = Math.round((Number(row.qty) - deduct) * 100) / 100;
    row.deliveredQty = Math.round(((Number(row.deliveredQty) || 0) + deduct) * 100) / 100;
    row.updatedAt = Date.now();

    if (party) {
      let invoice = null;
      if (!row.orderId) {
        invoice = this.addInvoice({
          partyId: party.id,
          partyName: party.name,
          items: [{ name: row.name, unitPrice: rate, qty: deduct }],
          date,
          notes: `Stock sale${row.notes ? " — " + row.notes : ""}`,
        });
      }
      row.partyId = party.id;
      row.partyName = party.name;
      row.saleRate = rate;
      row.sales = Array.isArray(row.sales) ? row.sales : [];
      row.sales.push({
        date,
        partyId: party.id,
        partyName: party.name,
        qty: deduct,
        rate,
        amount: Math.round(rate * deduct * 100) / 100,
        invoiceId: invoice ? invoice.id : "",
        invoiceNo: invoice ? invoice.no : "",
      });
      row.lastInvoiceId = invoice ? invoice.id : row.lastInvoiceId || "";
      row.lastInvoiceNo = invoice ? invoice.no : row.lastInvoiceNo || "";
    }

    if (Number(row.qty) <= 0) {
      row.qty = 0;
      row.status = "delivered";
      if (row.orderId) {
        const o = this.order(row.orderId);
        if (o) {
          o.status = "delivered";
          o.deliveryDate = todayISO();
          o.updatedAt = Date.now();
        }
      }
    }
    this.save("stock");
    return row;
  },

  stockTotals() {
    let qty = 0;
    let cost = 0;
    let sale = 0;
    for (const s of this.state.stock) {
      if (!isStockItem(s) || !(Number(s.qty) > 0)) continue;
      qty += Number(s.qty) || 0;
      cost += (Number(s.qty) || 0) * (Number(s.costPrice) || 0);
      sale += (Number(s.qty) || 0) * (Number(s.salePrice) || 0);
    }
    return { qty, cost, sale };
  },

  /** Pending order processes — shown immediately; overdue after 1 day. */
  orderProcessReminders() {
    const rows = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysSince = (iso) => {
      if (!iso) return 0;
      const d = new Date(`${iso}T00:00:00`);
      if (isNaN(d.getTime())) return 0;
      d.setHours(0, 0, 0, 0);
      return Math.max(0, Math.floor((today.getTime() - d.getTime()) / 86400000));
    };
    for (const o of this.state.orders) {
      if (o.status !== "active") continue;
      const next = this.nextOrderProcess(o);
      if (!next) continue;
      const days = daysSince(next.startDate || o.date);
      rows.push({
        id: next.id,
        orderId: o.id,
        orderNo: o.no,
        orderTitle: o.title,
        partyName: o.partyName,
        processName: next.name,
        startDate: next.startDate || o.date,
        days,
        overdue: days >= 1,
        qty: o.qty,
      });
    }
    rows.sort((a, b) => b.days - a.days || a.orderNo.localeCompare(b.orderNo));
    return rows;
  },

  orderCounts() {
    const s = this.state.orders;
    return {
      all: s.length,
      active: s.filter((o) => o.status === "active").length,
      ready: s.filter((o) => o.status === "ready").length,
      delivered: s.filter((o) => o.status === "delivered").length,
    };
  },

  /* ---------------- owner profile ---------------- */
  ownerInfo() {
    const st = this.state.settings;
    return {
      name: String(st.ownerName || "").trim() || "PAK PRINTER",
      phone: String(st.ownerPhone || "").trim(),
    };
  },

  /* ---------------- computed ---------------- */
  /**
   * Balance convention:
   *   customer → due > 0  = party owes us (receivable)
   *              due < 0  = advance we are holding
   *   vendor   → due < 0  = we still owe the vendor (payable)
   *              due = 0  = clear (payments beyond the opening balance are
   *                         treated as normal expenses, not an advance)
   * Debit entries recorded against a customer are refunds (reduce their due).
   * Debit entries against a vendor are payments (reduce our payable).
   */
  partyStats(partyId) {
    const p = this.party(partyId);
    if (!p) return { invoiced: 0, billsTotal: 0, received: 0, paid: 0, billsPaid: 0, due: 0, count: 0, advance: 0, advanceReturned: 0 };
    let invoiced = 0;
    let received = 0;
    let paid = 0;
    let billsPaid = 0;
    let billsTotal = 0;
    let count = 0;
    for (const inv of this.state.invoices) {
      if (inv.partyId === partyId) { invoiced += inv.total; count++; }
    }
    for (const b of this.state.vendorBills) {
      if (b.vendorId === partyId) { billsTotal += b.amount; count++; }
    }
    /* Vendor ke liye In/Out → Invoice bhi bill hota hai. Warna invoice
       vendor statement mein dikhti thi magar Total bills / payable nahi badhta tha. */
    if (p.type === "vendor") billsTotal += invoiced;
    for (const t of this.state.txns) {
      if (t.partyId !== partyId) continue;
      if (t.kind === "credit") { received += t.amount; count++; }
      else {
        paid += t.amount;
        /* Vendor advance cash out hai, bill payment nahi. Usay "Advance baqi"
           mein alag dikhate hain warna wohi amount "Paid" aur "Advance baqi"
           dono jagah nazar aati thi. Bill sy katwa hone par hi "Bills paid"
           mein aata hai. */
        if (t.category !== "Vendor Advance") billsPaid += t.amount;
        count++;
      }
    }
    const advStats = p.type === "vendor"
      ? this.vendorAdvanceStats(partyId)
      : { open: 0, adjusted: 0, returned: 0 };
    billsPaid += advStats.adjusted;
    const advanceOpen = advStats.open;
    const opening = Math.max(0, Number(p.opening) || 0);
    const raw = opening + billsTotal - paid + received;
    const base = Math.max(0, raw);
    const advancePart = Math.min(Math.max(0, -raw), advanceOpen);
    const due =
      p.type === "vendor"
        ? -base + advancePart
        : opening + invoiced - received - paid;
    return {
      invoiced, billsTotal, received, paid,
      billsPaid: Math.round(billsPaid * 100) / 100,
      due: due || 0, count,
      advance: advanceOpen,
      advanceReturned: advStats.returned,
    };
  },

  /** positive => customers owe us */
  totalReceivable() {
    let total = 0;
    for (const p of this.state.parties) {
      if (p.type === "vendor") continue;
      const due = this.partyStats(p.id).due;
      if (due > 0) total += due;
    }
    return total;
  },

  /** positive => we still owe vendors */
  totalPayable() {
    let total = 0;
    for (const p of this.state.parties) {
      if (p.type !== "vendor") continue;
      const due = this.partyStats(p.id).due;
      if (due < 0) total += -due;
    }
    return total;
  },

  /**
   * Payment reminders — parties / vendors with an outstanding balance and
   * no payment on their side for 7+ days.
   * Customer: due > 0, last money received (credit) or account creation 7+ days old.
   * Vendor:   due < 0, last payment made (debit) or account creation 7+ days old.
   */
  paymentReminders({ minDays = 7 } = {}) {
    const DAY = 86400000;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const daysSince = (iso) => {
      if (!iso) return null;
      const d = new Date(`${iso}T00:00:00`);
      if (isNaN(d.getTime())) return null;
      d.setHours(0, 0, 0, 0);
      return Math.floor((today.getTime() - d.getTime()) / DAY);
    };

    const createdISO = (p) => (p.createdAt ? todayISO(new Date(p.createdAt)) : "");

    const lastPayment = (partyId, kind) => {
      let best = null;
      for (const t of this.state.txns) {
        if (t.partyId !== partyId || t.kind !== kind) continue;
        if (
          !best ||
          t.date > best.date ||
          (t.date === best.date && (t.createdAt || 0) > (best.createdAt || 0))
        ) {
          best = t;
        }
      }
      return best;
    };

    const customers = [];
    const vendors = [];

    for (const p of this.state.parties) {
      const isVendor = p.type === "vendor";
      const st = this.partyStats(p.id);

      // only parties that actually have something outstanding
      if (isVendor ? !(st.due < -0.5) : !(st.due > 0.5)) continue;

      const last = lastPayment(p.id, isVendor ? "debit" : "credit");
      const baseDate = last?.date || createdISO(p);
      const days = daysSince(baseDate);
      if (days == null || days < minDays) continue;

      const row = {
        id: p.id,
        name: p.name,
        type: isVendor ? "vendor" : "customer",
        phone: p.phone || "",
        balance: isVendor ? -st.due : st.due,
        lastAmount: last ? last.amount : 0,
        lastDate: last ? last.date : "",
        days,
      };
      (isVendor ? vendors : customers).push(row);
    }

    const sort = (a, b) =>
      b.days - a.days || b.balance - a.balance || a.name.localeCompare(b.name);

    customers.sort(sort);
    vendors.sort(sort);
    return { customers, vendors, total: customers.length + vendors.length };
  },

  totalsInRange(fromISO, toISO) {
    let credit = 0;
    let debit = 0;
    for (const t of this.state.txns) {
      if (t.date < fromISO || t.date > toISO) continue;
      if (t.kind === "credit") credit += t.amount;
      else debit += t.amount;
    }
    return { credit, debit, net: credit - debit };
  },

  allTotals() {
    let credit = 0;
    let debit = 0;
    for (const t of this.state.txns) {
      if (t.kind === "credit") credit += t.amount;
      else debit += t.amount;
    }
    return { credit, debit, net: credit - debit };
  },

  /** merged ledger, newest first */
  ledger(partyId) {
    const rows = [];
    for (const inv of this.state.invoices) {
      if (inv.partyId !== partyId) continue;
      rows.push({
        id: inv.id,
        type: "invoice",
        date: inv.date,
        at: inv.createdAt,
        title: inv.no,
        sub: inv.items.map((i) => `${i.name} ${i.qty}×${i.unitPrice}`).join(", "),
        amount: inv.total,
        dir: "debit",
        ref: inv,
      });
    }
    for (const t of this.state.txns) {
      if (t.partyId !== partyId) continue;
      if (t.category === "Vendor Advance" || t.category === "Advance Return") continue;
      rows.push({
        id: t.id,
        type: t.kind,
        date: t.date,
        at: t.createdAt,
        title: t.kind === "credit" ? "Wasooli / Credit" : "Payment / Debit",
        sub: [t.category, t.account, t.description].filter(Boolean).join(" · "),
        amount: t.amount,
        dir: t.kind === "credit" ? "credit" : "debit",
        ref: t,
      });
    }
    for (const b of this.state.vendorBills) {
      if (b.vendorId !== partyId) continue;
      rows.push({
        id: b.id,
        type: "bill",
        date: b.date,
        at: b.createdAt,
        title: b.orderTitle || b.orderNo || "Vendor bill",
        sub: [b.processName, b.orderNo].filter(Boolean).join(" · "),
        amount: b.amount,
        dir: "debit",
        ref: b,
      });
    }
    for (const a of this.vendorAdvances(partyId)) {
      const st = this.advanceStats(a);
      rows.push({
        id: a.id,
        type: "advance",
        date: a.date,
        at: a.createdAt,
        title: "Advance diya",
        sub: [a.account, a.notes, st.open > 0.005 ? `Baqi ${Math.round(st.open)}` : "Settle"].filter(Boolean).join(" · "),
        amount: a.amount,
        dir: "debit",
        ref: a,
      });
      for (const r of a.returns || []) {
        rows.push({
          id: a.id,
          eventId: r.id,
          type: "advance_return",
          date: r.date,
          at: Date.parse(r.date) || a.createdAt,
          title: "Advance wasool",
          sub: [r.account, r.notes].filter(Boolean).join(" · "),
          amount: r.amount,
          dir: "credit",
          ref: { ...r, advanceId: a.id },
        });
      }
      for (const adj of a.adjustments || []) {
        rows.push({
          id: a.id,
          eventId: adj.id,
          type: "advance_adjust",
          date: adj.date,
          at: Date.parse(adj.date) || a.createdAt,
          title: "Bill sy katwa",
          sub: [adj.billTitle, adj.notes].filter(Boolean).join(" · "),
          amount: adj.amount,
          dir: "debit",
          ref: { ...adj, advanceId: a.id },
        });
      }
    }
    rows.sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
    return rows;
  },

  recent(n = 6) {
    const rows = [];
    for (const t of this.state.txns) {
      rows.push({
        id: t.id, kind: t.kind, date: t.date, at: t.createdAt,
        title: t.partyName || t.category || (t.kind === "credit" ? "Credit" : "Debit"),
        sub: [t.category, t.account, t.description].filter(Boolean).join(" · "),
        amount: t.amount, txn: t,
      });
    }
    for (const inv of this.state.invoices) {
      rows.push({
        id: inv.id, kind: "invoice", date: inv.date, at: inv.createdAt,
        title: inv.partyName || "Invoice", sub: `${inv.no} · ${inv.items.length} item(s)`,
        amount: inv.total, invoice: inv,
      });
    }
    rows.sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
    return rows.slice(0, n);
  },

  reset() {
    try { localStorage.removeItem(KEY); } catch {}
    this.state = defaultState();
    this.flush();
  },

  /* ---------------- backup ---------------- */
  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  },

  importJSON(text) {
    const data = JSON.parse(text);
    if (!data || !Array.isArray(data.txns) || !Array.isArray(data.parties)) {
      throw new Error("Yeh valid backup file nahi hai");
    }
    this.state = merge(defaultState(), data);
    this.save("import");
    return true;
  },

  csv(kind = "txns") {
    const esc = (v) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    let rows = [];
    if (kind === "txns") {
      rows.push(["Date", "Type", "Party", "Category", "Description", "Account", "Amount"]);
      for (const t of [...this.state.txns].sort((a, b) => (a.date < b.date ? -1 : 1))) {
        rows.push([t.date, t.kind === "credit" ? "Credit" : "Debit", t.partyName, t.category, t.description, t.account, t.amount]);
      }
    } else if (kind === "invoices") {
      rows.push(["Date", "Invoice", "Party", "Items", "Subtotal", "Discount", "Total"]);
      for (const i of this.state.invoices) {
        rows.push([i.date, i.no, i.partyName, i.items.map((x) => `${x.name} x${x.qty} @${x.unitPrice}`).join(" | "), i.subtotal, i.discount, i.total]);
      }
    } else {
      rows.push(["Party", "Phone", "Type", "Opening", "Invoiced", "Received", "Due"]);
      for (const p of this.state.parties) {
        const s = this.partyStats(p.id);
        rows.push([p.name, p.phone, p.type, p.opening, s.invoiced, s.received, s.due]);
      }
    }
    return rows.map((r) => r.map(esc).join(",")).join("\r\n");
  },
};

export { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, DEFAULT_ITEMS };
