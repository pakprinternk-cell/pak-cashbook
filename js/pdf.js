/* ============================================================
   PDF — chhota, dependency-free PDF writer
   Browser aur APK donon mein kaam karta hai.

   1) createPdf(lines)  → purana plain-text writer (compatibility)
   2) createStatementPdf(data) → designed statement, red theme,
      Urdu Pak Printer logo aur transactions table ke saath.
   ============================================================ */

import { PDF_LOGO } from "./pdf-logo.js";

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 42;
const LINE_H = 15;
const FONT_SIZE = 9;
const LINES_PER_PAGE = Math.floor((PAGE_H - 2 * MARGIN - 12) / LINE_H);

/* PDF string escape + WinAnsi (× ke liye \327) */
function pdfText(value) {
  return String(value ?? "")
    .split("\\").join("\\\\")
    .split("(").join("\\(")
    .split(")").join("\\)")
    .replace(/×/g, "\\327")
    .replace(/·/g, "\\267")
    .replace(/—/g, "\\227")
    .replace(/–/g, "\\226")
    .replace(/[^\x20-\x7E]/g, "?");
}

function asciiBytes(value) {
  const s = String(value);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function base64Bytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Lines se aik simple, searchable PDF banata hai (Helvetica, A4).
 * Purana API — text share / tests ke liye.
 */
export function createPdf(lines) {
  const rows = Array.isArray(lines) ? lines.map((l) => String(l ?? "")) : [String(lines ?? "")];
  const chunks = [];
  for (let i = 0; i < rows.length; i += LINES_PER_PAGE) {
    chunks.push(rows.slice(i, i + LINES_PER_PAGE));
  }
  if (!chunks.length) chunks.push([""]);

  const objs = [];
  const reserve = () => { objs.push(null); return objs.length; };
  const add = (body) => { objs.push(body); return objs.length; };
  const set = (n, body) => { objs[n - 1] = body; };

  const catalog = reserve();
  const pagesRef = reserve();
  const font = reserve();

  const pageIds = [];
  chunks.forEach((chunk) => {
    const cmds = ["BT", `/F1 ${FONT_SIZE} Tf`, `${LINE_H} TL`];
    chunk.forEach((line, idx) => {
      const y = PAGE_H - MARGIN - idx * LINE_H;
      cmds.push(`1 0 0 1 ${MARGIN} ${y} Tm`);
      cmds.push(`(${pdfText(line)}) Tj`);
    });
    cmds.push("ET");
    const stream = cmds.join("\n");
    const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(
      `<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contentId} 0 R >>`
    ));
  });

  set(catalog, `<< /Type /Catalog /Pages ${pagesRef} 0 R >>`);
  set(pagesRef, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  set(font, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);

  const header = "%PDF-1.4\n";
  let body = "";
  const offsets = [0];
  objs.forEach((obj, i) => {
    offsets[i + 1] = (header + body).length;
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = (header + body).length;
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new Blob([header + body + xref], { type: "application/pdf" });
}

/* ---------------- designed statement writer ---------------- */

const C = {
  red: "0.78 0.15 0.13",        // #C72720
  redSoft: "0.98 0.94 0.93",
  ink: "0.09 0.13 0.17",
  muted: "0.39 0.45 0.50",
  line: "0.88 0.90 0.92",
  header: "0.92 0.94 0.96",
  light: "0.96 0.97 0.98",
  white: "1 1 1",
};

/* Helvetica advance widths (1/1000 em) — right alignment ke liye approximate
   character-count se zyada sahi chahiye. */
const W = {
  " ": 278, "!": 278, '"': 355, "#": 556, "$": 556, "%": 889, "&": 667,
  "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333,
  ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584,
  "?": 556, "@": 1015, "[": 278, "\\": 278, "]": 278, "^": 469,
  _: 556, "`": 333, "{": 334, "|": 260, "}": 334, "~": 584,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722,
  I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667,
  Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667,
  Y: 667, Z: 611,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556,
  i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556,
  q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500,
  y: 500, z: 500,
};
for (let i = 0; i <= 9; i++) W[String(i)] = 556;
W["×"] = 584; W["·"] = 278; W["—"] = 1000; W["–"] = 556;

const WB = {
  ...W,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722,
  I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667,
  Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667,
  Y: 667, Z: 611,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611,
  i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611,
  q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556,
  y: 556, z: 500,
  "'": 238, '"': 408, "*": 389, "+": 584, ",": 278, "-": 333,
  ".": 278, "/": 278, ":": 333, ";": 333, "<": 584, "=": 584,
  ">": 584, "?": 611, "@": 975, "[": 333, "\\": 278, "]": 333,
  "^": 584, _: 556, "`": 333, "{": 389, "|": 280, "}": 389, "~": 584,
};

function wOf(value, size, bold = false) {
  const table = bold ? WB : W;
  let units = 0;
  for (const ch of String(value ?? "")) units += table[ch] ?? 556;
  return (units * size) / 1000;
}

function fit(s, maxW, size, bold = false) {
  let out = String(s ?? "");
  if (wOf(out, size, bold) <= maxW) return out;
  const suffix = "..";
  while (out.length > 2 && wOf(out + suffix, size, bold) > maxW) {
    out = out.slice(0, -1);
  }
  return out + suffix;
}

/* cmd helpers use top-left coordinates; PDF y is bottom-left. */
function rect(cmd, x, y, w, h, fill, stroke = "") {
  if (fill) cmd.push(`${fill} rg ${x} ${PAGE_H - y - h} ${w} ${h} re f`);
  if (stroke) cmd.push(`${stroke} RG 0.6 w ${x} ${PAGE_H - y - h} ${w} ${h} re S`);
}

function line(cmd, x1, y1, x2, y2, color = C.line, width = 0.6) {
  cmd.push(`${color} RG ${width} w ${x1} ${PAGE_H - y1} m ${x2} ${PAGE_H - y2} l S`);
}

/* Table ke column boundaries: DATE | DESCRIPTION | OUT | IN | BALANCE */
const COL_X = [MARGIN, 100, 316, 376, 440, PAGE_W - MARGIN];
function columnLines(cmd, top, height) {
  COL_X.forEach((x) => line(cmd, x, top, x, top + height, C.line, 0.4));
}

function text(cmd, x, y, value, opts = {}) {
  const size = opts.size || 9;
  const font = opts.bold ? "F2" : "F1";
  const color = opts.color || C.ink;
  const s = fit(value, opts.maxW || PAGE_W, size, !!opts.bold);
  const dx = opts.align === "right" ? -wOf(s, size, !!opts.bold)
    : opts.align === "center" ? -wOf(s, size, !!opts.bold) / 2 : 0;
  cmd.push(`${color} rg`);
  cmd.push(`BT /${font} ${size} Tf 1 0 0 1 ${x + dx} ${PAGE_H - y} Tm (${pdfText(s)}) Tj ET`);
}

function image(cmd, x, y, w, h) {
  cmd.push(`q ${w} 0 0 ${h} ${x} ${PAGE_H - y - h} cm /Im1 Do Q`);
}

function buildDesignedPdf(pages, logoBytes) {
  const objs = [];
  const reserve = () => { objs.push(null); return objs.length; };
  const add = (body) => { objs.push(body); return objs.length; };
  const set = (n, body) => { objs[n - 1] = body; };

  const catalog = reserve();
  const pagesRef = reserve();
  const f1 = reserve();
  const f2 = reserve();
  const imgId = reserve();

  const pageIds = [];
  pages.forEach((cmds) => {
    const stream = asciiBytes(cmds.join("\n"));
    const contentId = add([`<< /Length ${stream.length} >>\nstream\n`, stream, "\nendstream"]);
    pageIds.push(add(
      `<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> ` +
      `/XObject << /Im1 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
    ));
  });

  set(catalog, `<< /Type /Catalog /Pages ${pagesRef} 0 R >>`);
  set(pagesRef, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  set(f1, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`);
  set(f2, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`);
  set(imgId, [
    `<< /Type /XObject /Subtype /Image /Width ${PDF_LOGO.width} /Height ${PDF_LOGO.height} ` +
    `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`,
    logoBytes,
    "\nendstream",
  ]);

  const header = "%PDF-1.4\n";
  const chunks = [asciiBytes(header)];
  let total = header.length;
  const offsets = [0];

  objs.forEach((obj, i) => {
    offsets[i + 1] = total;
    const pre = `${i + 1} 0 obj\n`;
    chunks.push(asciiBytes(pre)); total += pre.length;
    const parts = Array.isArray(obj) ? obj : [obj];
    parts.forEach((part) => {
      const bytes = typeof part === "string" ? asciiBytes(part) : part;
      chunks.push(bytes); total += bytes.length;
    });
    const post = "\nendobj\n";
    chunks.push(asciiBytes(post)); total += post.length;
  });

  const xrefStart = total;
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  const xrefBytes = asciiBytes(xref);

  const out = new Uint8Array(total + xrefBytes.length);
  let pos = 0;
  chunks.forEach((b) => { out.set(b, pos); pos += b.length; });
  out.set(xrefBytes, pos);
  return new Blob([out], { type: "application/pdf" });
}

/**
 * Designed statement PDF.
 * data: { partyName, phone, periodLabel, generatedOn, ownerName, ownerPhone,
 *         rows: [{ date, tag, title, sub, out, in, balance, details: [] }],
 *         totals: { out, in }, balanceLabel, balanceValue }
 */
export function createStatementPdf(data = {}) {
  const d = data || {};
  const rows = Array.isArray(d.rows) ? d.rows : [];
  const period = String(d.periodLabel || "Poori statement");
  const party = String(d.partyName || "Party");
  const pages = [];
  let cmds = [];
  let y = 0;

  const outLabel = String(d.outLabel || "OUT");
  const inLabel = String(d.inLabel || "IN");
  const tableHeader = (cmd, top) => {
    rect(cmd, MARGIN, top, PAGE_W - 2 * MARGIN, 22, C.header, C.line);
    columnLines(cmd, top, 22);
    text(cmd, MARGIN + 6, top + 15, "DATE", { size: 7.5, bold: true, color: C.muted, maxW: 56 });
    text(cmd, MARGIN + 62, top + 15, "DESCRIPTION", { size: 7.5, bold: true, color: C.muted, maxW: 190 });
    text(cmd, 360, top + 15, outLabel, { size: 7.5, bold: true, color: C.muted, align: "right", maxW: 58 });
    text(cmd, 432, top + 15, inLabel, { size: 7.5, bold: true, color: C.muted, align: "right", maxW: 58 });
    text(cmd, PAGE_W - MARGIN - 6, top + 15, "BALANCE", { size: 7.5, bold: true, color: C.muted, align: "right", maxW: 70 });
  };

  const newPage = (first) => {
    cmds = [];
    rect(cmds, 0, 0, PAGE_W, 8, C.red);
    image(cmds, MARGIN, 24, first ? 38 : 28, first ? 38 : 28);
    text(cmds, MARGIN + (first ? 48 : 36), first ? 40 : 36, "PAK PRINTER", {
      size: first ? 17 : 13, bold: true, color: C.red, maxW: 250,
    });
    text(cmds, MARGIN + (first ? 49 : 37), first ? 55 : 49, "Party Statement", {
      size: 8, color: C.muted, maxW: 250,
    });
    text(cmds, PAGE_W - MARGIN, 34, "TRANSACTIONS", {
      size: 9, bold: true, color: C.red, align: "right", maxW: 150,
    });
    // Total pages yahan baad mein draw hota hai, jab pagination complete ho.
    line(cmds, MARGIN, 70, PAGE_W - MARGIN, 70, C.red, 1.1);

    if (first) {
      text(cmds, MARGIN, 90, "PARTY", { size: 7.5, bold: true, color: C.muted, maxW: 80 });
      text(cmds, MARGIN, 108, party, { size: 13, bold: true, color: C.ink, maxW: 300 });
      if (d.phone) text(cmds, MARGIN, 122, String(d.phone), { size: 8.5, color: C.muted, maxW: 300 });
      const rightY = d.phone ? 122 : 108;
      text(cmds, PAGE_W - MARGIN, rightY - 18, `Entries: ${rows.length}`, {
        size: 8.5, color: C.muted, align: "right", maxW: 180,
      });
      text(cmds, PAGE_W - MARGIN, rightY, String(d.generatedOn || ""), {
        size: 8.5, color: C.muted, align: "right", maxW: 180,
      });

      rect(cmds, MARGIN, 136, PAGE_W - 2 * MARGIN, 24, C.red);
      text(cmds, MARGIN + 10, 152, `TRANSACTIONS — ${period}`, {
        size: 10, bold: true, color: C.white, maxW: PAGE_W - 2 * MARGIN - 20,
      });
      tableHeader(cmds, 164);
      y = 190;
    } else {
      rect(cmds, MARGIN, 82, PAGE_W - 2 * MARGIN, 20, C.redSoft);
      text(cmds, MARGIN + 8, 96, `${party} ·Transactions (continued)`, {
        size: 8.5, bold: true, color: C.red, maxW: PAGE_W - 2 * MARGIN - 16,
      });
      tableHeader(cmds, 108);
      y = 134;
    }
    pages.push(cmds);
    return cmds;
  };

  const ensure = (need) => {
    if (y + need > PAGE_H - 62) newPage(false);
  };

  newPage(true);

  // Opening balance — transactions table ke sabse upar apni alag row.
  const OPEN_H = 22;
  const openingValue = String(d.openingValue ?? (d.opening != null ? `Rs ${Number(d.opening) || 0}` : ""));
  rect(cmds, MARGIN, y - 2, PAGE_W - 2 * MARGIN, OPEN_H, C.redSoft);
  columnLines(cmds, y - 2, OPEN_H);
  text(cmds, MARGIN + 6, y + 11, "OPEN", { size: 7.5, bold: true, color: C.muted, maxW: 56 });
  text(cmds, MARGIN + 62, y + 11, String(d.openingLabel || "Opening balance"), {
    size: 8.5, bold: true, maxW: 190,
  });
  text(cmds, PAGE_W - MARGIN - 6, y + 11, openingValue, {
    size: 9, bold: true, color: C.red, align: "right", maxW: 70,
  });
  line(cmds, MARGIN, y + OPEN_H - 2, PAGE_W - MARGIN, y + OPEN_H - 2, C.line, 0.4);
  y += OPEN_H;

  const ROW_BASE = 24;
  const EXTRA_H = 11;
  const MAIN_DY = 13;
  const EXTRA_DY = 26;

  rows.forEach((r, idx) => {
    const details = Array.isArray(r.details) ? r.details.filter(Boolean) : [];
    const sub = String(r.sub || "").trim();
    const extras = sub ? [...details, sub] : details;
    const h = ROW_BASE + extras.length * EXTRA_H;
    ensure(h);
    if (idx % 2 === 0) rect(cmds, MARGIN, y - 2, PAGE_W - 2 * MARGIN, h, C.light);
    columnLines(cmds, y - 2, h);

    const date = fit(r.date, 56, 8);
    const desc = fit([r.tag, r.title].filter(Boolean).join(" · "), 190, 8.5, true);
    text(cmds, MARGIN + 6, y + MAIN_DY, date, { size: 8, color: C.muted, maxW: 56 });
    text(cmds, MARGIN + 62, y + MAIN_DY, desc, { size: 8.5, bold: true, maxW: 190 });
    text(cmds, 360, y + MAIN_DY, String(r.out || ""), {
      size: 8.5, color: r.out ? C.ink : C.muted, align: "right", maxW: 58,
    });
    text(cmds, 432, y + MAIN_DY, String(r.in || ""), {
      size: 8.5, color: r.in ? C.red : C.muted, align: "right", maxW: 58,
    });
    text(cmds, PAGE_W - MARGIN - 6, y + MAIN_DY, String(r.balance || ""), {
      size: 8.5, bold: true, align: "right", maxW: 70,
    });

    extras.forEach((extra, ei) => {
      const isSub = sub && ei === details.length;
      // Discount line ko bold red rakhte hain taake item total aur invoice total ka farq saaf dikhe.
      const isDiscount = /^Discount:/i.test(String(extra).trim());
      text(cmds, MARGIN + 62, y + EXTRA_DY + ei * EXTRA_H, extra, {
        size: isDiscount ? 8 : isSub ? 7 : 7.5,
        bold: isDiscount,
        color: isDiscount ? C.red : C.muted,
        maxW: 300,
      });
    });
    line(cmds, MARGIN, y + h - 2, PAGE_W - MARGIN, y + h - 2, C.line, 0.4);
    y += h;
  });

  ensure(32);
  rect(cmds, MARGIN, y, PAGE_W - 2 * MARGIN, 28, C.redSoft, C.red);
  columnLines(cmds, y, 28);
  text(cmds, MARGIN + 8, y + 18, "Closing balance carried forward", {
    size: 9, bold: true, color: C.red, maxW: 250,
  });
  text(cmds, 360, y + 18, String(d.totals?.out || ""), {
    size: 9, bold: true, color: C.ink, align: "right", maxW: 58,
  });
  text(cmds, 432, y + 18, String(d.totals?.in || ""), {
    size: 9, bold: true, color: C.red, align: "right", maxW: 58,
  });
  text(cmds, PAGE_W - MARGIN - 6, y + 18, String(d.balanceValue || ""), {
    size: 10, bold: true, color: C.red, align: "right", maxW: 70,
  });
  // Closing row par sirf label + teen amounts — neeche koi "Baqi" text nahi.

  pages.forEach((pageCmds, idx) => {
    // TRANSACTIONS ke neeche ab date range nahi, total pages dikhte hain.
    text(pageCmds, PAGE_W - MARGIN, 48, `TOTAL PAGES: ${pages.length}`, {
      size: 7.5, color: C.muted, align: "right", maxW: 190,
    });
    line(pageCmds, MARGIN, PAGE_H - 38, PAGE_W - MARGIN, PAGE_H - 38, C.line, 0.6);
    text(pageCmds, MARGIN, PAGE_H - 24, "Pak Printer", {
      size: 7.5, color: C.muted, maxW: 260,
    });
    text(pageCmds, PAGE_W - MARGIN, PAGE_H - 24, `Page ${idx + 1} of ${pages.length}`, {
      size: 7.5, color: C.muted, align: "right", maxW: 100,
    });
  });

  return buildDesignedPdf(pages, base64Bytes(PDF_LOGO.base64));
}
