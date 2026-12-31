// Comments in PDFs: highlights, sticky notes, shapes, stamps, replies and states, stored the standard way,
// so that Acrobat, Foxit, Okular, Edge and phone apps can read, answer and change them.
import * as mupdf from 'mupdf';
import { baseName, clamp, esc, fail, hexRGB, isRTL, stem, utf8 } from './core.js';
import { openPdf, save, fromBytes, pageSize } from './pdf.js';
import { overlayDoc } from './overlay.js';
import { MARKS, NAME, STATES, noteHtml, threads } from './notes.js';
import { readPage } from './layout.js';

const { Matrix } = mupdf, RGB = mupdf.ColorSpace.DeviceRGB;
const KINDS = [...MARKS, 'Text', 'FreeText', 'Ink', 'Line', 'Square', 'Circle', 'Stamp', 'Polygon', 'PolyLine', 'Caret', 'FileAttachment'];
const hex = c => !c?.length ? '' : '#' + (c.length === 1 ? [c[0], c[0], c[0]] : c.length === 4 ? [0, 1, 2].map(i => (1 - c[i]) * (1 - c[3])) : c).map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
const rgb = h => hexRGB(h).map(v => v / 255), idOf = (a, page, k) => a.getObject().asIndirect() || -(page * 100000 + k + 1);
const quiet = (f, d) => { try { return f() ?? d; } catch { return d; } }, str = o => o.isString() ? o.asString() : o.isName() ? o.asName() : '';

// A changed copy of a signed file must keep every byte of the original, or its signatures would break
export const signedDoc = d => { const f = d.getTrailer().get('Root').get('AcroForm'), n = f.isDictionary() ? f.get('SigFlags') : null; return !!n && n.isNumber() && (n.asNumber() & 1) === 1; };
export async function saveKeep(ctx, d, suffix) { if (signedDoc(d) && d.canBeSavedIncrementally()) { ctx.note('The signatures of this file were kept.'); return save(ctx, d, suffix, 'incremental'); } return save(ctx, d, suffix); }

// Prints pieces of HTML and returns them as drawings that can become the look of a comment, a field or a signature
export async function htmlForms(ctx, doc, list) { // list: [{w,h,html,turn}], turn: how far the page is turned
  if (!list.length) return [];
  const src = fromBytes(await ctx.P.htmlToPdf({ html: overlayDoc(list.map(b => ({ w: Math.max(b.w, 80), h: Math.max(b.h, 80), html: `<div style="position:absolute;left:0;top:0;width:${b.w.toFixed(2)}pt;height:${b.h.toFixed(2)}pt;overflow:hidden">${b.html}</div>` }))) })), map = doc.newGraftMap(), arr = l => { const a = doc.newArray(); l.forEach(v => a.push(v)); return a; };
  if (src.countPages() !== list.length) throw new Error('printed ' + src.countPages() + ' instead of ' + list.length);
  return list.map((b, k) => {
    const so = src.findPage(k), [, , pw, ph] = src.loadPage(k).getBounds(), c = so.get('Contents'), buf = new mupdf.Buffer(); if (c.isArray()) c.forEach(x => { buf.writeBuffer(x.readStream()); buf.writeLine(''); }); else buf.writeBuffer(c.readStream());
    const x = doc.addStream(buf, {}); x.put('Type', doc.newName('XObject')); x.put('Subtype', doc.newName('Form')); x.put('BBox', arr([0, 0, pw, ph])); x.put('Resources', map.graftObject(so.getInheritable('Resources')));
    const ap = doc.addStream(`q 1 0 0 1 0 ${(b.h - ph).toFixed(3)} cm /AbzarF Do Q\n`, {}), res = doc.newDictionary(), xo = doc.newDictionary(), t = { 90: [0, 1, -1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, -1, 1, 0, 0, 0] }[((b.turn || 0) % 360 + 360) % 360];
    xo.put('AbzarF', x); res.put('XObject', xo); ap.put('Type', doc.newName('XObject')); ap.put('Subtype', doc.newName('Form')); ap.put('BBox', arr([0, 0, b.w, b.h])); if (t) ap.put('Matrix', arr(t)); ap.put('Resources', res); return ap;
  });
}
export const setLook = (doc, obj, ap) => { const n = doc.newDictionary(); n.put('N', ap); obj.put('AP', n); obj.delete('AS'); };
export const turnOf = (doc, i) => { const r = doc.findPage(i).getInheritable('Rotate'); return r.isNumber() ? r.asNumber() : 0; };

export function readNotes(doc, i) {
  const pg = doc.loadPage(i), out = [];
  pg.getAnnotations().forEach((a, k) => {
    const type = a.getType(); if (!KINDS.includes(type)) return; const o = a.getObject(), irt = o.get('IRT'), n = { id: idOf(a, i, k), page: i, type, rect: quiet(() => a.getRect(), null) || a.getBounds(), text: quiet(() => a.getContents(), '') || '', author: str(o.get('T')), subject: str(o.get('Subj')), date: +quiet(() => a.getModificationDate(), 0) || +quiet(() => a.getCreationDate(), 0) || 0, color: hex(quiet(() => a.getColor(), [])), opacity: quiet(() => a.getOpacity(), 1), hidden: (a.getFlags() & 34) !== 0 };
    if (irt.isDictionary()) { n.irt = irt.asIndirect(); n.group = str(o.get('RT')) === 'Group'; } if (o.get('State').isString()) { n.state = o.get('State').asString(); n.model = str(o.get('StateModel')); }
    if (MARKS.includes(type)) n.quads = quiet(() => a.getQuadPoints(), []); if (type === 'Ink') n.ink = quiet(() => a.getInkList(), []); if (type === 'Line') { n.line = quiet(() => a.getLine(), null); n.ends = quiet(() => a.getLineEndingStyles(), null); }
    if (['Ink', 'Line', 'Square', 'Circle'].includes(type)) n.width = quiet(() => a.getBorderWidth(), 1); if (['Square', 'Circle'].includes(type)) n.fill = hex(quiet(() => a.getInteriorColor(), []));
    if (type === 'FreeText') { const f = quiet(() => a.getDefaultAppearance(), null); n.size = f?.size || 12; n.color = hex(f?.color) || '#000000'; n.fill = hex(quiet(() => a.getColor(), [])); } out.push(n);
  }); return out;
}
// The words a highlight or a line through covers
export function textUnder(pg, quads) {
  const boxes = quads.map(q => [Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])]), parts = [];
  for (const l of pg.lines) { let t = ''; for (const s of l.spans) for (const [c, b] of s.chars || []) { const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2; if (boxes.some(q => x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3])) t += c; } if (t.trim()) parts.push(t.trim()); } return parts.join(' ').replace(/\s+/g, ' ');
}
export const notePicture = (doc, i, id, s) => { let r = null; doc.loadPage(i).getAnnotations().forEach((a, k) => { if (!r && idOf(a, i, k) === id) { const px = a.toPixmap([s, 0, 0, s, 0, 0], RGB, true); r = { png: px.asPNG(), x: px.getX() / s, y: px.getY() / s, w: px.getWidth() / s, h: px.getHeight() / s }; px.destroy(); } }); return r; };

function write(doc, a, n, fresh) {
  const o = a.getObject(), t = n.type;
  if (MARKS.includes(t)) { if (n.quads?.length) a.setQuadPoints(n.quads.map(q => q.map(Number))); } else if (t === 'Ink') a.setInkList(n.ink); else if (t === 'Line') { a.setLine(n.line[0], n.line[1]); a.setLineEndingStyles(n.ends?.start || 'None', n.ends?.end || 'None'); } else if (t === 'Text') { if (fresh) { a.setFlags(28); a.setIcon('Comment'); } a.setRect([n.rect[0], n.rect[1], n.rect[0] + 20, n.rect[1] + 20]); } else if (n.rect) a.setRect(n.rect);
  if (['Ink', 'Line', 'Square', 'Circle'].includes(t)) a.setBorderWidth(+n.width || 1);
  if (t === 'FreeText') { if (fresh) a.setBorderWidth(0); a.setDefaultAppearance('Helv', +n.size || 12, rgb(n.color)); a.setColor(n.fill ? rgb(n.fill) : []); o.delete('RC'); o.delete('DS'); } else { if (n.color && t !== 'Stamp') a.setColor(rgb(n.color)); if (['Square', 'Circle'].includes(t)) a.setInteriorColor(n.fill ? rgb(n.fill) : []); }
  a.setContents(n.text || ''); if (o.get('RC').isString()) o.delete('RC'); if (n.opacity != null && n.opacity < 1 || a.getOpacity() < 1) a.setOpacity(n.opacity ?? 1);
  if (fresh) { if (!MARKS.includes(t)) a.setFlags(t === 'Text' ? 28 : 4); if (n.author) a.setAuthor(n.author); a.setCreationDate(new Date()); o.put('NM', doc.newString(crypto.randomUUID())); if (t === 'Stamp') o.put('Name', doc.newName('Abzar')); } a.setModificationDate(new Date()); a.update();
}
export async function comment(ctx) {
  const { opt } = ctx, { add = [], change = [], remove = [] } = opt.notes || {}, d = await openPdf(ctx), pages = new Map(), gone = new Set(remove), made = new Map(), looks = [];
  const page = i => { let p = pages.get(i); if (!p) { const pg = d.loadPage(i), ids = new Map(); pg.getAnnotations().forEach((a, k) => ids.set(idOf(a, i, k), a)); pages.set(i, p = { pg, ids }); } return p; };
  if (gone.size) for (let i = 0, n = d.countPages(); i < n; i++) page(i);
  for (let more = true; more;) { more = false; for (const { ids } of pages.values()) for (const [id, a] of ids) { const r = a.getObject().get('IRT'); if (!gone.has(id) && r.isDictionary() && gone.has(r.asIndirect())) { gone.add(id); more = true; } } }
  for (const n of change) { const a = page(n.page).ids.get(n.id); if (!a || gone.has(n.id)) continue; if (n.type !== a.getType()) continue; write(d, a, n, false); if (n.type === 'FreeText') looks.push([a, n]); made.set(n.id, [a, n.page]); }
  for (const n of add.filter(n => !n.irt && !n.state)) { const a = page(n.page).pg.createAnnotation(n.type); write(d, a, n, true); if (['FreeText', 'Stamp'].includes(n.type)) looks.push([a, n]); made.set(n.id, [a, n.page]); }
  // Replies and states belong to a comment, and have no look of their own on the page
  for (const n of add.filter(n => n.irt || n.state)) {
    const [par, pi] = made.get(n.irt) || [page(n.page).ids.get(n.irt), n.page]; if (!par || gone.has(n.irt)) continue; const b = par.getBounds(), a = page(pi).pg.createAnnotation('Text'); write(d, a, { type: 'Text', rect: b, text: n.text || (n.state ? `${n.state} set by ${n.author || 'someone'}` : ''), author: n.author, color: '#ffd000' }, true); const o = a.getObject();
    o.put('IRT', par.getObject()); if (n.state) { o.put('State', d.newString(n.state)); o.put('StateModel', d.newString('Review')); a.setFlags(30); } else o.put('RT', d.newName('R')); const e = d.addStream('\n', {}); e.put('Type', d.newName('XObject')); e.put('Subtype', d.newName('Form')); const z = d.newArray(); [0, 0, 20, 20].forEach(v => z.push(v)); e.put('BBox', z); setLook(d, o, e); made.set(n.id, [a, pi]);
  }
  const forms = await htmlForms(ctx, d, looks.map(([, n]) => ({ w: n.rect[2] - n.rect[0], h: n.rect[3] - n.rect[1], html: noteHtml(n), turn: turnOf(d, n.page) }))); looks.forEach(([a, n], k) => { const f = forms[k]; if (n.opacity < 1) { const r = f.get('Resources'), g = d.newDictionary(), s = d.newDictionary(); s.put('ca', +n.opacity); s.put('CA', +n.opacity); g.put('A', s); r.put('ExtGState', g); f.writeStream('/A gs ' + f.readStream().asString()); } setLook(d, a.getObject(), f); const q = mupdf.Rect.transform(n.rect, Matrix.invert(d.loadPage(n.page).getTransform())), box = d.newArray(); [Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])].forEach(v => box.push(+v.toFixed(3))); a.getObject().put('Rect', box); });
  for (const { pg, ids } of pages.values()) for (const [id, a] of ids) if (gone.has(id)) pg.deleteAnnotation(a);
  if (opt.flatten) { const re = fromBytes(d.saveToBuffer('garbage=1').asUint8Array()); re.bake(true, false); await save(ctx, re, 'comments fixed'); return; }
  await saveKeep(ctx, d, 'comments');
}

// ---- a table of all comments

const day = ms => { if (!ms) return ''; const d = new Date(ms), p = v => String(v).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
export async function commentList(ctx) {
  const { P, opt } = ctx, d = await openPdf(ctx), rows = []; let total = 0;
  for (let i = 0, n = d.countPages(); i < n; i++) { ctx.progress(i / n * 0.8); const l = threads(readNotes(d, i)); if (!l.length) continue; const pg = l.some(t => t.quads) ? readPage(d.loadPage(i), { images: false, vectors: false }) : null; for (const t of l) { total += 1 + t.replies.length; const base = { page: i + 1, kind: NAME[t.type] || t.type, quote: t.quads && pg ? textUnder(pg, t.quads) : '' }; rows.push({ ...base, author: t.author, date: day(t.date), text: t.text, state: STATES[t.status] ?? t.status }); for (const r of t.replies) rows.push({ page: i + 1, kind: 'Reply', quote: '', author: r.author, date: day(r.date), text: r.text, state: '' }); } }
  if (!rows.length) fail('There are no comments in this PDF.'); ctx.note(`${total} comment${total === 1 ? '' : 's'}`); const H = ['Page', 'Kind', 'Words on the page', 'Comment', 'Name', 'Date', 'State'], V = r => [r.page, r.kind, r.quote, r.text, r.author, r.date, r.state];
  if (opt.format === 'csv') { const q = v => /[",\n;]/.test(v = String(v ?? '')) || /^[=+@-]/.test(v) ? `"${(/^[=+@-]/.test(v) ? "'" : '') + v.replace(/"/g, '""')}"` : v; return P.write(await ctx.out('comments', 'csv'), utf8('\ufeff' + [H, ...rows.map(V)].map(r => r.map(q).join(',')).join('\r\n'))); }
  if (opt.format === 'txt') return P.write(await ctx.out('comments', 'txt'), utf8('\ufeff' + rows.map(r => `${r.kind === 'Reply' ? '    ' : ''}Page ${r.page}, ${r.kind}${r.author ? ', ' + r.author : ''}${r.date ? ', ' + r.date : ''}${r.state ? ', ' + r.state : ''}\n${r.quote ? `    "${r.quote}"\n` : ''}${r.text ? '    ' + r.text.replace(/\n/g, '\n    ') + '\n' : ''}`).join('\n')));
  const c = v => { const s = String(v ?? ''); return `<td dir="${isRTL(s) ? 'rtl' : 'ltr'}">${esc(s).replace(/\n/g, '<br>')}</td>`; };
  await P.write(await ctx.out('comments', 'pdf'), await P.htmlToPdf({ html: `<!doctype html><meta charset="utf-8"><style>@page{size:A4 landscape;margin:14mm}body{font:9.5pt/1.45 Arial,Tahoma,sans-serif;color:#111}h1{font-size:15pt;margin:0 0 4pt}table{border-collapse:collapse;width:100%}td,th{border:.5pt solid #999;padding:4pt 6pt;vertical-align:top;overflow-wrap:anywhere}th{background:#e8efee;text-align:left}tr{break-inside:avoid}td:nth-child(3){color:#555;max-width:70mm}td:nth-child(6){white-space:nowrap}</style><h1 dir="auto">${esc(stem(baseName(ctx.file)))}</h1><p>${total} comment${total === 1 ? '' : 's'}</p><table><thead><tr>${H.map(x => `<th>${x}</th>`).join('')}</tr></thead>${rows.map(r => `<tr>${V(r).map(c).join('')}</tr>`).join('')}</table>` }));
}
export { pageSize, Matrix };
