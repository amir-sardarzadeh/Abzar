// PDFs store Persian, Arabic and Hebrew letters in the order they stand on the page, from left to right, with joined letters as one shape.
// This puts one line back into the order in which it is read.
import * as mupdf from 'mupdf';

export const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const LETTER = /[\u0590-\u05ff\u0600-\u065f\u066e-\u06ef\u06fa-\u08ff]/, NUM = /[0-9\u0660-\u0669\u06f0-\u06f9]/, MARK = /\p{M}/u, JOINER = /[\u200b-\u200f]/, MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '«': '»', '»': '«', '<': '>', '>': '<', '‹': '›', '›': '‹' };

// Every shape on the page as it was drawn: [x, y, letter]
export function shapes(page) {
  const out = [], text = t => t.walk({ showGlyph(font, m, gid, u) { if (gid >= 0) out.push([m[4], m[5], u]); } });
  const w = (t, m) => { const n = out.length; text(t); for (let i = n; i < out.length; i++) { const [x, y, u] = out[i]; out[i] = [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], u]; } };
  const dev = new mupdf.Device({ fillText: w, ignoreText: w, strokeText: (t, s, m) => w(t, m), clipText: w }); page.run(dev, mupdf.Matrix.identity); dev.close(); return out;
}

export function fixLine(line, glyphs, urdu) {
  const size = Math.max(...line.spans.map(s => s.size)), base = line.spans[0].base, near = glyphs.filter(g => Math.abs(g[1] - base) < size * 0.45 && g[0] > line.bbox[0] - size && g[0] < line.bbox[2] + size), tol = size * 0.04;
  const norm = c => { const n = /[\ufb1d-\ufdff\ufe70-\ufefc]/.test(c) ? c.normalize('NFKC') : c; return urdu ? n : n.replace(/\u06be/g, '\u0647'); }, at = (x, sp) => near.some(g => Math.abs(g[0] - x) < tol && (g[2] === 32 || g[2] === 160) === sp);
  const wide = [], loose = []; let run = null;
  for (const s of line.spans) for (const [c0, b] of s.chars) {
    const c = norm(c0), w = b[2] - b[0]; if (JOINER.test(c)) { wide.push({ t: c, x0: b[0] - 0.02, x1: b[0], b, s }); run = null; continue; }
    if (w > tol / 2) { wide.push({ t: c, x0: b[0], x1: b[2], b: [...b], s, gap: c === ' ' && !at(b[0], true) }); run = null; } else { if (!run || Math.abs(run.x - b[0]) > tol) loose.push(run = { x: b[0], c: [], b, s }); run.c.push(c); }
  }
  for (const z of loose) {
    // Letters that share one shape come without a width; the reader has turned them round, and drops a letter that seems to stand there twice
    const list = [...z.c].reverse(), marks = list.filter(c => MARK.test(c)), letters = list.filter(c => !MARK.test(c)), gap = wide.find(g => g.gap && Math.abs(g.x0 - z.x) < tol * 2 && at(g.x0, false));
    if (marks.length) {
      if (letters.length) { if (gap) Object.assign(gap, { t: letters.join('') + marks.join(''), gap: false, s: z.s }); else wide.push({ t: letters.join('') + marks.join(''), x0: z.x, x1: z.x, b: z.b, s: z.s }); }
      else { const h = wide.filter(g => g.t !== ' ' && g.x0 - tol * 2 <= z.x && g.x1 + tol * 2 >= z.x).sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - z.x) - Math.abs((b.x0 + b.x1) / 2 - z.x))[0]; if (h) h.t += marks.join(''); else wide.push({ t: marks.join(''), x0: z.x, x1: z.x, b: z.b, s: z.s }); }
    } else {
      const h = wide.find(g => Math.abs(g.x1 - z.x) < tol * 2 && LETTER.test(g.t)), raw = h && near.find(g => Math.abs(g[0] - h.x0) < tol), full = raw && String.fromCodePoint(Math.max(32, raw[2])).normalize('NFKC');
      if (h) h.t = full && full.length === 1 + letters.length && [...full].sort().join('') === [h.t, ...letters].sort().join('') ? full : h.t + letters.join(''); else wide.push({ t: letters.join(''), x0: z.x, x1: z.x, b: z.b, s: z.s });
      if (gap) Object.assign(gap, { t: letters[letters.length - 1], gap: false });
    }
  }
  wide.sort((a, b) => a.x0 - b.x0); let v = wide.filter((g, i) => !(g.gap && (wide[i - 1]?.t === ' ' || wide[i + 1]?.t === ' ')));
  // A letter drawn twice at the same place to look bold
  v = v.filter((g, i) => !(i && g.t === v[i - 1].t && g.t !== ' ' && Math.abs(g.x0 - v[i - 1].x0) < tol && g.x1 > g.x0));
  v = logical(v); const spans = []; for (const g of v) { let s = spans[spans.length - 1]; if (!s || s.key !== g.s.key) spans.push(s = { ...g.s, text: '', chars: [], bbox: [...g.b] }); s.text += g.t; for (const c of g.t) s.chars.push([c, g.b]); s.bbox = [Math.min(s.bbox[0], g.b[0]), Math.min(s.bbox[1], g.b[1]), Math.max(s.bbox[2], g.b[2]), Math.max(s.bbox[3], g.b[3])]; }
  line.spans = spans; line.n = v.length;
}

// From the order on the page to the order of reading (the way back through the Unicode bidirectional algorithm)
export function logical(v) {
  const kind = t => LETTER.test(t) ? 'R' : NUM.test(t) ? 'N' : /\p{L}/u.test(t) ? 'L' : 'S', k = v.map(g => kind(g.t)), R = k.filter(x => x === 'R').length, L = k.filter(x => x === 'L').length, n = v.length;
  if (!R && !L) return v;
  if (R < L) { // a line in Latin letters with some Persian in it: only those words are turned
    const out = []; for (let i = 0; i < n;) { if (k[i] !== 'R') { out.push(v[i++]); continue; } let j = i, e = i; for (; j < n && k[j] !== 'L'; j++) if (k[j] === 'R') e = j; out.push(...turn(v.slice(i, e + 1), k.slice(i, e + 1))); i = e + 1; } return out;
  }
  return turn(v, k);
}
function turn(v, k) {
  const n = v.length, groups = [], str = (a, b) => v.slice(a, b).map(g => g.t).join('');
  for (let i = 0; i < n;) {
    if (k[i] !== 'L' && k[i] !== 'N') { const m = MIRROR[v[i].t]; groups.push([m ? { ...v[i], t: m } : v[i]]); i++; continue; }
    let e = i, latin = k[i] === 'L';
    for (;;) { let j = e + 1; while (j < n && k[j] === 'S') j++; if (j >= n || k[j] === 'R') break; const s = str(e + 1, j); if (k[j] === k[e] && !s || (latin || k[j] === 'L') && s.length < 4 && !/[()[\]{}«»]/.test(s) || k[j] === 'N' && /^[.,:\/\-\u066b\u066c\u060c]?$/.test(s) || !s) { e = j; latin ||= k[j] === 'L'; } else break; }
    while (e + 1 < n && /^[%٪°]$/.test(v[e + 1].t)) e++; let a = i; while (groups.length && a > 0 && k[a - 1] === 'S' && /^[%٪+$€£#@\-−]$/.test(v[a - 1].t)) { a--; groups.pop(); }
    groups.push(v.slice(a, e + 1)); i = e + 1;
  }
  const out = groups.reverse().flat(), t = out.map(g => g.t).join('');
  // Some programs already store the brackets turned
  for (const [a, b] of [['(', ')'], ['[', ']'], ['«', '»']]) { const i = t.indexOf(a), j = t.indexOf(b); if (j >= 0 && i > j && t.lastIndexOf(a) > t.lastIndexOf(b)) for (const g of out) if (g.t === a) g.t = b; else if (g.t === b) g.t = a; }
  return out;
}
