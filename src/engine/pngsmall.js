// Makes PNG pictures small the way TinyPNG does: at most 256 well chosen colours, transparency included, and fine dithering.
import { zlibSync } from 'fflate';

// px: RGBA bytes. Returns a finished PNG file
export function smallPng(px, w, h, colours = 256) {
  const n = w * h, KEY = (r, g, b, a) => (r >> 3) << 13 | (g >> 3) << 8 | (b >> 3) << 3 | a >> 5, bins = new Map();
  for (let i = 0; i < n * 4; i += 4) { const a = px[i + 3]; if (!a) { px[i] = px[i + 1] = px[i + 2] = 0; } const k = KEY(px[i], px[i + 1], px[i + 2], a); let b = bins.get(k); if (!b) bins.set(k, b = [0, 0, 0, 0, 0]); b[0] += px[i]; b[1] += px[i + 1]; b[2] += px[i + 2]; b[3] += a; b[4]++; }
  // Boxes of colours are cut in two where they spread most
  const pts = [...bins.values()].map(b => [b[0] / b[4], b[1] / b[4], b[2] / b[4], b[3] / b[4], b[4]]), W = [0.55, 1, 0.4, 1];
  const box = l => { let t = 0; const m = [0, 0, 0, 0], v = [0, 0, 0, 0]; for (const p of l) { t += p[4]; for (let c = 0; c < 4; c++) m[c] += p[c] * p[4]; } for (let c = 0; c < 4; c++) m[c] /= t; for (const p of l) for (let c = 0; c < 4; c++) v[c] += (p[c] - m[c]) ** 2 * p[4] * W[c]; const ch = v.indexOf(Math.max(...v)); return { l, m, ch, s: l.length > 1 ? v[ch] : 0 }; };
  const boxes = [box(pts)]; while (boxes.length < colours) { let k = 0; for (let i = 1; i < boxes.length; i++) if (boxes[i].s > boxes[k].s) k = i; const b = boxes[k]; if (!b.s) break; const lo = [], hi = []; for (const p of b.l) (p[b.ch] <= b.m[b.ch] ? lo : hi).push(p); if (!lo.length || !hi.length) { b.s = 0; continue; } boxes.splice(k, 1, box(lo), box(hi)); }
  let pal = boxes.map(b => b.m); const near = (r, g, b, a) => { let best = 0, bd = Infinity; for (let i = 0; i < pal.length; i++) { const p = pal[i], d = (p[0] - r) ** 2 * 0.55 + (p[1] - g) ** 2 + (p[2] - b) ** 2 * 0.4 + (p[3] - a) ** 2; if (d < bd) { bd = d; best = i; } } return best; };
  for (let t = 0; t < 3; t++) { const s = pal.map(() => [0, 0, 0, 0, 0]); for (const p of pts) { const q = s[near(p[0], p[1], p[2], p[3])]; for (let c = 0; c < 4; c++) q[c] += p[c] * p[4]; q[4] += p[4]; } pal = pal.map((p, i) => s[i][4] ? s[i].slice(0, 4).map(v => v / s[i][4]) : p); }
  pal = pal.map(p => p.map(Math.round)).sort((a, b) => a[3] - b[3]); // see-through colours first keeps their table short
  const few = pts.length <= colours, out = new Uint8Array((w + 1) * h), cache = new Int16Array(1 << 18).fill(-1), clip = v => v < 0 ? 0 : v > 255 ? 255 : v; let e0 = new Float32Array((w + 2) * 4), e1 = new Float32Array((w + 2) * 4);
  for (let y = 0; y < h; y++) {
    e1.fill(0); for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, k = (x + 1) * 4, a0 = px[i + 3], r = clip(px[i] + e0[k]), g = clip(px[i + 1] + e0[k + 1]), b = clip(px[i + 2] + e0[k + 2]), a = a0 === 0 || a0 === 255 ? a0 : clip(a0 + e0[k + 3]), q = KEY(r, g, b, a); let c = cache[q]; if (c < 0) c = cache[q] = near(few ? px[i] : r, few ? px[i + 1] : g, few ? px[i + 2] : b, few ? a0 : a);
      out[y * (w + 1) + 1 + x] = c; if (few || !a0) continue; const p = pal[c]; for (let j = 0; j < 4; j++) { const d = ((j === 0 ? r : j === 1 ? g : j === 2 ? b : a) - p[j]) * 0.8 / 16; e0[k + 4 + j] += d * 7; e1[k - 4 + j] += d * 3; e1[k + j] += d * 5; e1[k + 4 + j] += d; }
    } [e0, e1] = [e1, e0];
  }
  const T = new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ i >>> 1 : i >>> 1; return i; }), part = (type, d) => { const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); o.set(d, 8); let c = -1; for (let i = 4; i < 8 + d.length; i++) c = T[(c ^ o[i]) & 255] ^ c >>> 8; v.setUint32(8 + d.length, ~c >>> 0); return o; };
  const head = new Uint8Array(13), hv = new DataView(head.buffer); hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = 3; const see = pal.filter(p => p[3] < 255).length;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('PLTE', new Uint8Array(pal.flatMap(p => p.slice(0, 3)))), ...(see ? [part('tRNS', new Uint8Array(pal.slice(0, see).map(p => p[3])))] : []), part('IDAT', zlibSync(out, { level: 9, mem: 10 })), part('IEND', new Uint8Array())], all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return all;
}
