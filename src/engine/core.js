// Shared helpers of the engine. Nothing in src/engine may import Node, Electron or browser modules directly:
// everything that depends on the machine goes through P, the platform object (see src/desktop/platform.js).
// That is what lets the same engine run in an Android app later, with another P.

export const norm = p => p.replace(/\\/g, '/');
export const baseName = p => norm(p).replace(/\/+$/, '').split('/').pop();
export const dirName = p => norm(p).split('/').slice(0, -1).join('/') || '/';
export const extOf = p => { const m = /\.([^.\/\\]+)$/.exec(baseName(p)); return m ? m[1].toLowerCase() : ''; };
export const stem = p => { const b = baseName(p); return b.replace(/\.(tar\.\w+|[^.]+)$/i, '') || b; };
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const sum = a => a.reduce((x, y) => x + y, 0);
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const utf8 = s => new TextEncoder().encode(s);
export const text = b => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u); }
  // Old Persian and Arabic subtitle files are usually in Windows-1256
  catch { return new TextDecoder('windows-1256').decode(u); }
};
export const isRTL = s => {
  const r = (s.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g) || []).length;
  return r > 0 && r >= (s.match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff]/g) || []).length;
};
export const human = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB'
  : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';

// An error whose message is written for the person using the app
export class UserError extends Error {}
export const fail = m => { throw new UserError(m); };

// "1-3, 5, 8-" -> [0,1,2,4,7,8,...] in the order written; empty means every page
export function parsePages(spec, count) {
  const all = [...Array(count).keys()];
  const s = String(spec ?? '').trim().toLowerCase();
  if (!s || s === 'all') return all;
  if (s === 'odd') return all.filter(i => i % 2 === 0);
  if (s === 'even') return all.filter(i => i % 2 === 1);
  const out = [];
  for (const part of s.split(/[,;،\s]+/).filter(Boolean)) {
    const m = /^(\d+|last)?(-)?(\d+|last)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) fail(`I don't understand the page range "${part}". Write it like 1-3, 5, 8-10.`);
    const n = x => x === 'last' ? count : +x;
    const a = m[1] ? n(m[1]) : 1, b = m[2] ? (m[3] ? n(m[3]) : count) : a;
    if (a < 1 || b < 1 || a > count || b > count) fail(`Page range "${part}" is outside this document, which has ${count} page${count === 1 ? '' : 's'}.`);
    if (a <= b) for (let i = a; i <= b; i++) out.push(i - 1); else for (let i = a; i >= b; i--) out.push(i - 1);
  }
  return out;
}

export function parseTime(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim();
  if (!s) return 0;
  const p = s.split(':').map(Number);
  if (p.some(Number.isNaN)) fail(`I don't understand the time "${s}". Write it like 1:23.5`);
  return p.reduce((a, b) => a * 60 + b, 0);
}

export function fmtTime(t, sep = '.') {
  const ms = Math.max(0, Math.round(t * 1000)), p = (n, k = 2) => String(n).padStart(k, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
}

export const hexRGB = h => { const m = /^#?([0-9a-f]{6})/i.exec(h || '#000000'); const n = parseInt(m ? m[1] : '0', 16); return [n >> 16, (n >> 8) & 255, n & 255]; };

// Runs fn over items, at most n at a time, keeping the order of the results
export async function pool(items, n, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// A library loaded late: its functions sit on the module or on its default, depending on how it was packed
export const lib = async p => { const m = await p, d = m.default; return d && typeof d === 'object' ? { ...d, ...m } : m; };
