// Reads a page as people see it: paragraphs, headings, lists, tables and pictures in reading order.
import * as mupdf from 'mupdf';
import { isRTL, sum } from './core.js';
import { RTL, shapes, fixLine } from './rtl.js';

const hex = c => { const v = !c ? [0, 0, 0] : c.length === 1 ? [c[0], c[0], c[0]] : c.length === 4 ? [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3])) : c; return '#' + v.slice(0, 3).map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join(''); };
const uni = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const area = b => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const inside = (a, b, t = 0.6) => area(cut(a, b)) > t * Math.max(0.01, area(a));

export const fontName = f => f.replace(/^[A-Z]{6}\+/, '');
export function readPage(page, { images = true, vectors = true } = {}) {
  const [x0, y0, x1, y1] = page.getBounds(), W = x1 - x0, H = y1 - y0, lines = [], pics = [];
  const st = page.toStructuredText('preserve-whitespace' + (images ? ',preserve-images' : ''));
  let line = null, block = 0;
  st.walk({
    beginTextBlock() { block++; },
    beginLine(bbox, wmode, dir) { line = { bbox: [...bbox], block, dir, spans: [], n: 0 }; },
    onChar(c, origin, font, size, quad, color) {
      const name = font.getName(), key = name + '|' + size.toFixed(1) + '|' + (color || []).join(), x = [Math.min(quad[0], quad[4]), Math.min(quad[1], quad[3]), Math.max(quad[2], quad[6]), Math.max(quad[5], quad[7])];
      let s = line.spans[line.spans.length - 1];
      if (!s || s.key !== key) line.spans.push(s = { key, text: '', font: fontName(name), size, bold: font.isBold() || /bold|black|heavy|semibold/i.test(name), italic: font.isItalic() || /italic|oblique/i.test(name), mono: font.isMono(), serif: font.isSerif(), color: hex(color), bbox: x, base: origin[1] });
      s.text += c; s.bbox = uni(s.bbox, x); (s.chars ||= []).push([c, x]); line.n++;
    },
    endLine() { if (line.spans.some(s => s.text.trim())) lines.push(line); },
    onImageBlock(bbox, m, image) { if (images && area(bbox) > 60) pics.push({ type: 'image', bbox: [...bbox], image }); }
  });
  const turned = lines.filter(l => Math.abs(l.dir?.[1] || 0) < 0.1 && l.spans.some(s => RTL.test(s.text))); if (turned.length) { const g = shapes(page), urdu = /[ٹڈڑںے]/.test(turned.map(l => l.spans.map(s => s.text).join('')).join('')); for (const l of turned) fixLine(l, g, urdu); }
  for (const l of lines) { l.text = l.spans.map(s => s.text).join(''); l.size = Math.max(...l.spans.filter(s => s.text.trim()).map(s => s.size)); l.flat = Math.abs(l.dir?.[1] || 0) < 0.1; }
  return { W, H, lines, pics, rules: vectors ? readRules(page) : [], page };
}

export const pageText = page => { let b = -1, y = null, t = ''; for (const l of readPage(page, { images: false, vectors: false }).lines) { t += b < 0 ? '' : y !== null && Math.abs(l.bbox[1] - y) < 2 && Math.abs(l.bbox[3] - l.bbox[1]) > 4 ? '\t' : l.block === b ? '\n' : '\n\n'; t += l.text.trimEnd(); b = l.block; y = l.bbox[1]; } return t; };

// Straight lines and thin boxes: the frame of tables
export function readRules(page) {
  const h = [], v = [], fills = [], dots = [];
  const add = (x0, y0, x1, y1) => { if (x0 > x1) [x0, x1] = [x1, x0]; if (y0 > y1) [y0, y1] = [y1, y0]; if (y1 - y0 < 2.5 && x1 - x0 > 6) h.push([x0, (y0 + y1) / 2, x1]); else if (x1 - x0 < 2.5 && y1 - y0 > 4) v.push([(x0 + x1) / 2, y0, y1]); };
  const walk = (path, ctm, stroke, color) => {
    let cur = null, start = null, pts = []; const T = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
    const flush = () => { if (!stroke && pts.length >= 4) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; if (b[3] - b[1] < 2.5 || b[2] - b[0] < 2.5) add(...b); else if (pts.length <= 5) fills.push({ bbox: b, color: hex(color) }); else if (b[2] - b[0] < 8 && Math.abs((b[2] - b[0]) - (b[3] - b[1])) < 1) dots.push(b); } pts = []; };
    path.walk({
      moveTo(x, y) { flush(); cur = start = T(x, y); pts = [cur]; }, lineTo(x, y) { const p = T(x, y); if (stroke) add(...cur, ...p); cur = p; pts.push(p); },
      curveTo(a, b, c, d, x, y) { cur = T(x, y); pts.push(cur, cur, cur); }, closePath() { if (stroke && start) add(...cur, ...start); cur = start; }
    }); flush();
  };
  const dev = new mupdf.Device({ strokePath(p, s, ctm, cs, color, a) { if (a > 0.05) walk(p, ctm, true, color); }, fillPath(p, eo, ctm, cs, color, a) { if (a > 0.05) walk(p, ctm, false, color); } });
  page.run(dev, mupdf.Matrix.identity); dev.close();
  return { h, v, fills, dots };
}

const cluster = (a, tol) => { const s = [...a].sort((x, y) => x - y), out = []; let g = []; for (const x of s) { if (g.length && x - g[g.length - 1] > tol) { out.push(sum(g) / g.length); g = []; } g.push(x); } if (g.length) out.push(sum(g) / g.length); return out; };

// Tables drawn with lines -> [{bbox, rows:[[{text,spans,colspan,rowspan,fill}|null]], xs, ys}]
export function ruledTables(pg) {
  const { h, v, fills } = pg.rules; if (h.length < 2 || v.length < 2) return [];
  // Lines that touch belong to the same table
  const segs = [...h.map(([x0, y, x1]) => ({ b: [x0 - 2, y - 2, x1 + 2, y + 2], h: [x0, y, x1] })), ...v.map(([x, y0, y1]) => ({ b: [x - 2, y0 - 2, x + 2, y1 + 2], v: [x, y0, y1] }))].slice(0, 6000), par = segs.map((_, i) => i);
  const find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const order = segs.map((_, i) => i).sort((a, b) => segs[a].b[1] - segs[b].b[1]);
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) { const a = segs[order[i]].b, b = segs[order[j]].b; if (b[1] > a[3]) break; if (a[0] <= b[2] && b[0] <= a[2]) par[find(order[i])] = find(order[j]); }
  const groups = new Map(); segs.forEach((s, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(s); });
  const out = [];
  for (const g of groups.values()) {
    const hs = g.filter(s => s.h).map(s => s.h), vs = g.filter(s => s.v).map(s => s.v), ys = cluster(hs.map(s => s[1]), 3), xs = cluster(vs.map(s => s[0]), 3);
    if (ys.length < 2 || xs.length < 2 || (ys.length === 2 && xs.length === 2)) continue;
    const R = ys.length - 1, C = xs.length - 1, hasV = (x, a, b) => vs.some(s => Math.abs(s[0] - x) < 3 && s[1] < a + (b - a) * 0.3 && s[2] > b - (b - a) * 0.3), hasH = (y, a, b) => hs.some(s => Math.abs(s[1] - y) < 3 && s[0] < a + (b - a) * 0.3 && s[2] > b - (b - a) * 0.3);
    const seen = Array.from({ length: R }, () => Array(C).fill(false)), rows = Array.from({ length: R }, () => Array(C).fill(null));
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (seen[r][c]) continue; let cs = 1, rs = 1;
      while (c + cs < C && !hasV(xs[c + cs], ys[r], ys[r + 1]) && !seen[r][c + cs]) cs++;
      while (r + rs < R && !hasH(ys[r + rs], xs[c], xs[c + cs])) rs++;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) seen[r + i][c + j] = true;
      const bbox = [xs[c], ys[r], xs[c + cs], ys[r + rs]], f = fills.filter(f => inside(bbox, f.bbox, 0.7)).pop();
      rows[r][c] = { bbox, colspan: cs, rowspan: rs, lines: [], fill: f && f.color !== '#ffffff' ? f.color : null };
    }
    out.push({ type: 'table', bbox: [xs[0], ys[0], xs[C], ys[R]], rows, xs, ys });
  }
  // The biggest table first; one inside another is only a cell with a frame
  return out.sort((a, b) => area(b.bbox) - area(a.bbox)).filter((t, i, a) => !a.slice(0, i).some(o => inside(t.bbox, o.bbox, 0.9)));
}

// A line that runs across several cells is cut at the cell borders
function cutLine(l, xs) {
  const parts = [];
  for (const s of l.spans) for (const [c, b] of s.chars || []) { const mid = (b[0] + b[2]) / 2; let k = xs.findIndex((x, i) => mid >= x - 1 && mid < (xs[i + 1] ?? Infinity)); if (k < 0) k = 0; let p = parts[k]; if (!p) p = parts[k] = { ...l, spans: [], bbox: [...b] }; let q = p.spans[p.spans.length - 1]; if (!q || q.key !== s.key) p.spans.push(q = { ...s, text: '', chars: [], bbox: [...b] }); q.text += c; q.chars.push([c, b]); q.bbox = uni(q.bbox, b); p.bbox = uni(p.bbox, b); }
  return parts.filter(Boolean).map(p => ({ ...p, text: p.spans.map(s => s.text).join('') })).filter(p => p.text.trim());
}

const join = lines => { const out = []; for (const l of lines) { if (out.length) { const last = out[out.length - 1]; if (/\w-$/.test(last.text) && /^[a-z]/.test(l.text.trim())) last.text = last.text.slice(0, -1); else if (!/\s$/.test(last.text)) last.text += ' '; } l.spans.forEach((s, i) => { const t = i === 0 && out.length ? s.text.trimStart() : s.text, p = out[out.length - 1]; if (p && p.bold === s.bold && p.italic === s.italic && p.color === s.color && Math.abs(p.size - s.size) < 0.6 && p.font === s.font) p.text += t; else out.push({ text: t, bold: s.bold, italic: s.italic, color: s.color, size: s.size, font: s.font, mono: s.mono, serif: s.serif }); }); } return out; };
const BULLET = /^\s*([•●○▪■◦‣·\-–—*]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|[۰-۹]{1,3}[.)\-])\s+/;

export function analyse(pg, body) {
  const { W, H } = pg, tables = ruledTables(pg); let lines = pg.lines.filter(l => l.flat);
  // The points of lists are often drawn as small circles or squares, not written
  for (const b of [...(pg.rules.dots || []), ...(pg.rules.fills || []).map(f => f.bbox).filter(b => b[2] - b[0] < 8 && b[3] - b[1] < 8)]) { const y = (b[1] + b[3]) / 2, l = lines.find(l => y > l.bbox[1] && y < l.bbox[3] && b[3] - b[1] < l.size * 0.6 && (isRTL(l.text) ? b[0] - l.bbox[2] > 1 && b[0] - l.bbox[2] < l.size * 2 : l.bbox[0] - b[2] > 1 && l.bbox[0] - b[2] < l.size * 2)); if (l && !BULLET.test(l.text)) { l.spans[0] = { ...l.spans[0], text: '• ' + l.spans[0].text }; l.text = '• ' + l.text; } }
  for (const t of tables) {
    const rest = [];
    for (const l of lines) {
      if (!inside(l.bbox, t.bbox, 0.5)) { rest.push(l); continue; }
      for (const p of cutLine(l, t.xs.slice(0, -1))) { let cell = null; for (const r of t.rows) for (const c of r) if (c) { const b = c.bbox, cx = (p.bbox[0] + p.bbox[2]) / 2, cy = (p.bbox[1] + p.bbox[3]) / 2; if (cx >= b[0] - 1 && cx <= b[2] + 1 && cy >= b[1] - 1 && cy <= b[3] + 1) cell = c; } (cell || t.rows.flat().find(Boolean)).lines.push(p); }
    }
    lines = rest;
    for (const r of t.rows) for (const c of r) if (c) { c.lines.sort((a, b) => Math.abs(a.bbox[1] - b.bbox[1]) > 3 ? a.bbox[1] - b.bbox[1] : a.bbox[0] - b.bbox[0]); c.spans = join(c.lines); c.text = c.spans.map(s => s.text).join('').trim(); }
  }
  const real = tables.filter(t => t.rows.flat().filter(c => c?.text).length >= 2 || tables.length === 1 && t.rows.flat().some(c => c?.text));
  for (const t of tables) if (!real.includes(t)) lines.push(...t.rows.flat().filter(Boolean).flatMap(c => c.lines));
  // Pieces of one visual line come as several lines when the gaps are wide
  lines.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  const paras = []; let p = null;
  // In right to left text the reader starts a new block at every line that ends early, although the paragraph goes on
  const ends = new Map(), side = l => Math.round(l.bbox[2] / 4); for (const l of lines) if (isRTL(l.text)) for (const k of [side(l) - 1, side(l), side(l) + 1]) ends.set(k, Math.min(ends.get(k) ?? Infinity, l.bbox[0]));
  const flows = (a, b) => isRTL(a.text) && isRTL(b.text) && Math.abs(a.bbox[2] - b.bbox[2]) < a.size * 0.4 && a.bbox[0] - ends.get(side(a)) < (a.bbox[2] - ends.get(side(a))) * 0.12 && b.bbox[1] - a.bbox[3] < a.size * 0.8 && b.bbox[1] > a.bbox[1] + 2;
  for (const l of [...lines].sort((a, b) => a.block - b.block || a.bbox[1] - b.bbox[1])) {
    const last = p?.lines[p.lines.length - 1], same = last && (last.block === l.block || flows(last, l)), gap = last ? l.bbox[1] - last.bbox[3] : 0;
    const row = same && Math.abs(l.bbox[1] - last.bbox[1]) < 2 && l.bbox[0] > last.bbox[2] - 2;
    const go = same && !row && Math.abs(l.size - last.size) < 1.2 && gap < l.size * 0.9 && gap > -l.size * 0.6 && !BULLET.test(l.text) && !(last.bbox[2] < p.bbox[2] - 0.22 * (p.bbox[2] - p.bbox[0]) && p.lines.length > 1 && /[.:!?؟]\s*$/.test(last.text)) && !(isBold(l) !== isBold(last));
    if (row) { last.spans.push({ ...l.spans[0], text: '  ' }, ...l.spans); last.text += '  ' + l.text; last.bbox = uni(last.bbox, l.bbox); p.bbox = uni(p.bbox, l.bbox); } else if (go) { p.lines.push(l); p.bbox = uni(p.bbox, l.bbox); } else paras.push(p = { type: 'p', lines: [l], bbox: [...l.bbox] });
  }
  for (const q of paras) {
    q.spans = join(q.lines); q.text = q.spans.map(s => s.text).join('').trim(); q.size = Math.max(...q.lines.map(l => l.size)); q.rtl = isRTL(q.text); q.bold = q.lines.every(isBold);
    const m = BULLET.exec(q.text); if (m && q.text.length > m[0].length) q.list = { mark: m[1], ordered: /[\da-zA-Z۰-۹]/.test(m[1]), len: m[0].length };
    if (body && q.text.length < 160 && !q.list) q.level = q.size > body * 1.6 ? 1 : q.size > body * 1.28 ? 2 : q.size > body * 1.1 || (q.bold && q.lines.length === 1 && q.text.length < 90 && !/[.,;:،]$/.test(q.text)) ? 3 : 0;
  }
  const items = [...paras, ...real, ...pg.pics.filter(i => !real.some(t => inside(i.bbox, t.bbox, 0.95)))].filter(i => i.type !== 'p' || i.text);
  const ordered = readingOrder(items, W);
  const text = paras.length ? [Math.min(...paras.map(q => q.bbox[0])), Math.max(...paras.map(q => q.bbox[2]))] : [W * 0.1, W * 0.9];
  for (const q of paras) { const [l, r] = q.span || text, a = q.bbox[0] - l, b = r - q.bbox[2], w = r - l; q.align = Math.abs(a - b) < w * 0.04 && a > w * 0.06 ? 'center' : q.rtl ? 'right' : a > w * 0.35 && b < w * 0.03 && q.lines.length < 3 ? 'right' : q.lines.length > 2 && q.lines.slice(0, -1).every(x => Math.abs(x.bbox[2] - q.bbox[2]) < 2) ? 'justify' : 'left'; q.indent = Math.max(0, a); }
  return { W, H, items: ordered, tables: real, margins: [text[0], W - text[1]] };
}
const isBold = l => { const t = l.spans.filter(s => s.text.trim()); return t.length > 0 && t.every(s => s.bold); };

// Top to bottom, and column by column where the page has columns (right to left ones for Persian and Arabic)
function readingOrder(items, W) {
  const s = [...items].sort((a, b) => a.bbox[1] - b.bbox[1]), out = []; let band = [];
  const rtl = items.filter(i => i.rtl).length > items.filter(i => i.type === 'p').length / 2, wide = i => i.bbox[2] - i.bbox[0] > W * 0.55 || (i.bbox[0] < W * 0.42 && i.bbox[2] > W * 0.58);
  const flush = () => {
    const L = band.filter(i => (i.bbox[0] + i.bbox[2]) / 2 < W / 2), R = band.filter(i => (i.bbox[0] + i.bbox[2]) / 2 >= W / 2), hgt = a => a.length ? Math.max(...a.map(i => i.bbox[3])) - Math.min(...a.map(i => i.bbox[1])) : 0;
    const chars = a => sum(a.map(i => i.text?.length || 0));
    if (L.length && R.length && hgt(L) > 60 && hgt(R) > 60 && chars(L) > 150 && chars(R) > 150) { const e = [L, R].map(a => [Math.min(...a.map(i => i.bbox[0])), Math.max(...a.map(i => i.bbox[2]))]); L.forEach(i => { i.span = e[0]; i.col = 1; }); R.forEach(i => { i.span = e[1]; i.col = 2; }); out.push(...(rtl ? [...R, ...L] : [...L, ...R])); } else out.push(...band);
    band = [];
  };
  for (const i of s) if (wide(i)) { flush(); out.push(i); } else band.push(i);
  flush(); return out;
}

// The size most of the text is written in
export function bodySize(pages) { const m = new Map(); for (const p of pages) for (const l of p.lines) for (const s of l.spans) { const k = Math.round(s.size * 2) / 2; m.set(k, (m.get(k) || 0) + s.text.length); } let b = 11, n = 0; for (const [k, c] of m) if (c > n) { n = c; b = k; } return b; }

// Everything on the page as rows and columns, for tables without lines
export function looseGrid(pg) {
  const words = []; for (const l of pg.lines) if (l.flat) { let w = null; for (const s of l.spans) for (const [c, b] of s.chars) { const gap = w ? Math.max(b[0] - w.bbox[2], w.bbox[0] - b[2]) : 0; if (w && gap > s.size * 0.9) { words.push(w); w = null; } if (!w) { if (!c.trim()) continue; w = { text: '', bbox: [...b], bold: s.bold }; } w.text += c; if (c.trim()) w.bbox = uni(w.bbox, b); } if (w) words.push(w); }
  if (!words.length) return [];
  words.sort((a, b) => a.bbox[1] - b.bbox[1]); const rows = []; for (const w of words) { const r = rows.find(r => Math.abs((r.y0 + r.y1) / 2 - (w.bbox[1] + w.bbox[3]) / 2) < (r.y1 - r.y0) * 0.5); if (r) { r.words.push(w); r.y0 = Math.min(r.y0, w.bbox[1]); r.y1 = Math.max(r.y1, w.bbox[3]); } else rows.push({ y0: w.bbox[1], y1: w.bbox[3], words: [w] }); }
  // Columns: stretches of the page's width that text covers in the rows with several pieces
  const multi = rows.filter(r => r.words.length > 1), iv = (multi.length ? multi : rows).flatMap(r => r.words.map(w => [w.bbox[0], w.bbox[2]])).sort((a, b) => a[0] - b[0]), cols = []; for (const [a, b] of iv) { const c = cols[cols.length - 1]; if (c && a < c[1] + 2) c[1] = Math.max(c[1], b); else cols.push([a, b]); }
  return rows.sort((a, b) => a.y0 - b.y0).map(r => { const out = Array(cols.length).fill(''); for (const w of r.words.sort((a, b) => a.bbox[0] - b.bbox[0])) { let k = 0, bd = Infinity; cols.forEach((c, i) => { const d = Math.max(0, c[0] - w.bbox[2], w.bbox[0] - c[1]) + Math.abs(c[0] - w.bbox[0]) * 0.001; if (d < bd) { bd = d; k = i; } }); out[k] += (out[k] ? ' ' : '') + w.text.trim(); } return out; });
}
