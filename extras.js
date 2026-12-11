/* Fungsi murni dan penggambar grafik untuk InOut. Tidak memakai Firebase. */

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const MONTH_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

const fullNum = new Intl.NumberFormat("id-ID");
let compactNum;
try { compactNum = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }); } catch (e) { compactNum = null; }

/* Sumbu: angka penuh di bawah 10.000, ringkas (5 jt, 500 rb) setelah itu. */
export function axisNum(n) {
  if (Math.abs(n) < 10000 || !compactNum) return fullNum.format(n);
  return compactNum.format(n);
}
export const rupiah = (n) => "Rp " + fullNum.format(Math.round(n));

/* ---------- label #tag di catatan ---------- */
export function tagsOf(note) {
  const m = String(note || "").match(/#[\p{L}\p{N}_]+/gu);
  return m ? Array.from(new Set(m.map((s) => s.toLowerCase()))) : [];
}

export function topExpenses(list, n) {
  return list.filter((t) => t.type === "out").slice().sort((a, b) => b.amount - a.amount || (b.ts || 0) - (a.ts || 0)).slice(0, n || 5);
}

/* Total pengeluaran per label. Transaksi dengan dua label dihitung di keduanya. */
export function tagTotals(list) {
  const map = new Map();
  let untagged = 0, total = 0;
  list.forEach((t) => {
    if (t.type !== "out") return;
    total += t.amount;
    const tags = tagsOf(t.note);
    if (!tags.length) { untagged += t.amount; return; }
    tags.forEach((g) => { map.set(g, (map.get(g) || 0) + t.amount); });
  });
  const rows = Array.from(map, ([tag, sum]) => ({ tag, total: sum })).sort((a, b) => b.total - a.total);
  return { rows, untagged, total };
}

/* ---------- deret bulanan untuk grafik ---------- */
const pad = (n) => String(n).padStart(2, "0");
export function addMonths(key, delta) {
  const y = +key.slice(0, 4), m = +key.slice(5, 7) - 1 + delta;
  const d = new Date(y, m, 1);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1);
}
export function monthDiff(a, b) { return (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)); }

export function monthSeries(all, endKey, count) {
  const sums = new Map();
  all.forEach((t) => {
    const k = t.date.slice(0, 7);
    const s = sums.get(k) || { inn: 0, out: 0 };
    if (t.type === "in") s.inn += t.amount; else s.out += t.amount;
    sums.set(k, s);
  });
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const key = addMonths(endKey, -i), s = sums.get(key) || { inn: 0, out: 0 };
    out.push({ key, y: +key.slice(0, 4), m: +key.slice(5, 7), inn: s.inn, out: s.out });
  }
  return out;
}

/* ---------- transaksi berulang ---------- */
const ymOf = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1);

/* Bulan mulai: kalau tanggalnya sudah lewat bulan ini, mulai bulan depan. */
export function recurringStart(day, today) {
  return day < today.getDate() ? addMonths(ymOf(today), 1) : ymOf(today);
}

/* Daftar bulan yang jatuh tempo dan belum dicatat. rec: {day, start, last}. */
export function recurringDue(rec, today) {
  const nowKey = ymOf(today), out = [];
  let k = rec.last ? addMonths(rec.last, 1) : rec.start, guard = 0;
  while (k <= nowKey && guard++ < 36) {
    const dim = new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate();
    const d = Math.min(rec.day, dim);
    if (k === nowKey && d > today.getDate()) break;
    out.push({ key: k, date: k + "-" + pad(d) });
    k = addMonths(k, 1);
  }
  return out;
}

/* ---------- target tabungan ---------- */
/* Setoran per bulan yang dibutuhkan; null jika tanpa tenggat, "lewat" jika tenggat sudah lewat. */
export function monthlyNeed(goal, today) {
  const rest = goal.target - goal.saved;
  if (rest <= 0 || !goal.deadline) return null;
  const p = goal.deadline.split("-");
  const dl = new Date(+p[0], +p[1] - 1, +p[2]);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (dl < t0) return "lewat";
  const months = Math.max(1, Math.ceil((dl - t0) / (30.44 * 86400000)));
  return Math.ceil(rest / months);
}

/* ---------- CSV ---------- */
export function csvCell(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah rumus di Excel/Sheets
  if (/[";\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
export function buildCsv(list, walletNameOf) {
  const rows = list.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ts || 0) - (b.ts || 0)));
  const lines = [["Tanggal", "Jenis", "Jumlah", "Dompet", "Catatan"].join(";")];
  rows.forEach((t) => {
    lines.push([t.date, t.type === "in" ? "Pemasukan" : "Pengeluaran", Math.round(t.amount), walletNameOf(t), t.note || t.cat || ""].map(csvCell).join(";"));
  });
  return "﻿" + lines.join("\r\n");
}

/* ---------- grafik tren ---------- */
const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
/* Batang: ujung data membulat 4px, dasar rata. */
function barPath(x, y, w, hgt, r) {
  if (hgt <= 0) return "";
  r = Math.min(r, hgt, w / 2);
  return "M" + x + "," + (y + hgt) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (y + hgt) + "Z";
}

/*
  renderTrend(host, series, { focusKey, onPick })
  series: [{key, y, m, inn, out}]
*/
export function renderTrend(host, series, opts) {
  opts = opts || {};
  host.textContent = "";
  const hasData = series.some((d) => d.inn > 0 || d.out > 0);
  if (!hasData) { host.appendChild(h("p", "muted", "Belum ada transaksi pada rentang ini.")); return; }

  const legend = h("div", "lg-row");
  [["in", "Pemasukan"], ["out", "Pengeluaran"]].forEach(([k, name]) => {
    const item = h("span", "lg"); item.appendChild(h("i", "sw " + k)); item.appendChild(document.createTextNode(name)); legend.appendChild(item);
  });
  host.appendChild(legend);

  const wrap = h("div", "chart");
  host.appendChild(wrap);
  const W = Math.max(260, Math.floor(wrap.clientWidth || host.clientWidth || 320)), H = 210;
  const m = { l: 46, r: 6, t: 12, b: 36 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const maxV = Math.max.apply(null, series.map((d) => Math.max(d.inn, d.out)));
  const step = niceStep(maxV / 3), yMax = step * Math.ceil(maxV / step);
  const y = (v) => m.t + ph - (v / yMax) * ph;
  const n = series.length, slot = pw / n;
  const bw = Math.max(4, Math.min(24, Math.floor((slot * 0.72 - 2) / 2)));

  const svg = s("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "group", "aria-label": "Grafik batang pemasukan dan pengeluaran per bulan" });
  for (let v = 0; v <= yMax + step / 2; v += step) {
    svg.appendChild(s("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? "ax-base" : "ax-grid" }));
    svg.appendChild(s("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "ax-tick" }, axisNum(v)));
  }
  const skip = slot < 30 ? 2 : 1;
  const tip = h("div", "tip"); tip.hidden = true;
  const cap = h("p", "chart-cap");
  const capFor = (d) => MONTH_LONG[d.m - 1] + " " + d.y + ": pemasukan " + rupiah(d.inn) + ", pengeluaran " + rupiah(d.out);

  series.forEach((d, i) => {
    const cx = m.l + slot * i + slot / 2;
    const focused = d.key === opts.focusKey;
    const g = s("g", { class: "grp" + (focused ? " focus" : "") });
    if (focused) g.appendChild(s("rect", { x: cx - slot / 2 + 1, y: m.t - 4, width: slot - 2, height: ph + 4, rx: 6, class: "focus-bg" }));
    const x1 = cx - bw - 1, x2 = cx + 1;
    if (d.inn > 0) g.appendChild(s("path", { d: barPath(x1, y(d.inn), bw, m.t + ph - y(d.inn), 4), class: "bar b-in" }));
    if (d.out > 0) g.appendChild(s("path", { d: barPath(x2, y(d.out), bw, m.t + ph - y(d.out), 4), class: "bar b-out" }));
    if ((series.length - 1 - i) % skip === 0) {
      g.appendChild(s("text", { x: cx, y: H - 18, "text-anchor": "middle", class: "ax-tick" + (focused ? " strong" : "") }, MONTH_SHORT[d.m - 1]));
      if (d.m === 1 || i === 0) g.appendChild(s("text", { x: cx, y: H - 5, "text-anchor": "middle", class: "ax-tick" }, String(d.y)));
    }
    const hit = s("rect", { x: cx - slot / 2, y: m.t - 4, width: slot, height: ph + m.b + 4, class: "hit", tabindex: "0", role: "img", "aria-label": capFor(d) });
    const show = () => {
      tip.textContent = ""; tip.hidden = false;
      tip.appendChild(h("div", "tip-h", MONTH_LONG[d.m - 1] + " " + d.y));
      [["in", "Pemasukan", d.inn], ["out", "Pengeluaran", d.out]].forEach(([k, name, v]) => {
        const row = h("div", "tip-r"); row.appendChild(h("i", "key " + k)); row.appendChild(h("span", "tip-n", name)); row.appendChild(h("b", null, rupiah(v))); tip.appendChild(row);
      });
      const tw = tip.offsetWidth || 150;
      tip.style.left = Math.max(0, Math.min(W - tw, cx - tw / 2)) + "px";
    };
    const hide = () => { tip.hidden = true; };
    hit.addEventListener("pointerenter", show); hit.addEventListener("pointermove", show);
    hit.addEventListener("pointerleave", hide); hit.addEventListener("focus", show); hit.addEventListener("blur", hide);
    if (opts.onPick) hit.addEventListener("click", () => opts.onPick(d.key));
    g.appendChild(hit);
    svg.appendChild(g);
  });
  wrap.appendChild(svg); wrap.appendChild(tip);

  const fd = series.find((d) => d.key === opts.focusKey) || series[series.length - 1];
  cap.textContent = capFor(fd);
  host.appendChild(cap);

  const det = h("details", "tbl");
  det.appendChild(h("summary", null, "Lihat sebagai tabel"));
  const tw = h("div", "tbl-wrap");
  const table = h("table");
  const head = h("tr"); ["Bulan", "Pemasukan", "Pengeluaran", "Selisih"].forEach((c) => head.appendChild(h("th", null, c))); table.appendChild(head);
  series.forEach((d) => {
    const tr = h("tr");
    [MONTH_SHORT[d.m - 1] + " " + d.y, rupiah(d.inn), rupiah(d.out), (d.inn - d.out < 0 ? "−" : "") + rupiah(Math.abs(d.inn - d.out))].forEach((c, i) => tr.appendChild(h(i === 0 ? "th" : "td", null, c)));
    table.appendChild(tr);
  });
  tw.appendChild(table); det.appendChild(tw); host.appendChild(det);
}
