// PDF tools, built on MuPDF.
import * as mupdf from 'mupdf';
import { clamp, esc, extOf, fail, hexRGB, human, isRTL, lib, parsePages, stem, baseName, UserError, utf8 } from './core.js';
import { objectHtml, overlayDoc } from './overlay.js';
import { readImage } from './media.js';
import { analyse, pageText } from './layout.js';
import { formatJs, parse, namesIn, readCalc, readFormat, recalc, show, toJs, value } from './calc.js';
import { saveKeep } from './pdfnotes.js';

const { Matrix } = mupdf, RGB = mupdf.ColorSpace.DeviceRGB, GRAY = mupdf.ColorSpace.DeviceGray;
const SAVE = 'garbage=4,compress,objstms';

export function openDoc(bytes, password, name = 'x.pdf') {
  let d; try { d = mupdf.Document.openDocument(bytes, name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : name); } catch (e) { fail('This file could not be opened. It may be damaged, or it may not be what its name says. ' + (extOf(name) === 'pdf' ? 'Try Repair PDF.' : '')); }
  if (d.needsPassword() && !(password && d.authenticatePassword(password))) fail(password ? 'This password is not right.' : 'This PDF is locked with a password. Use Unlock PDF first.');
  return d;
}
// Among many files the message says which one it was
export async function openPdf(ctx, file = ctx.file, password = ctx.opt?.password) { let d; try { d = openDoc(await ctx.P.read(file), password, baseName(file)); } catch (e) { if (ctx.files?.length > 1 && !e.message.includes(baseName(file))) e.message = `${baseName(file)}: ${e.message}`; throw e; } const p = d.asPDF(); if (!p) fail(`${baseName(file)} is not a PDF.`); return p; }
export const save = async (ctx, doc, suffix, opts = SAVE, ext = 'pdf') => { const p = await ctx.out(suffix, ext); await ctx.P.write(p, doc.saveToBuffer(opts).asUint8Array()); return p; };
const pageSize = pg => { const [a, b, c, d] = pg.getBounds(); return [c - a, d - b]; };
export const fromBytes = b => mupdf.Document.openDocument(b, 'application/pdf').asPDF();

// ---- drawing on pages

const ownDict = (doc, obj) => { const n = doc.newDictionary(); if (obj && obj.isDictionary()) obj.forEach((v, k) => n.put(k, v)); return n; };
let stampN = 0;
// Puts page k of src over (or under) the given page, whatever its rotation or crop
export function stamp(doc, pageNo, src, k, { under = false, map, fit } = {}) {
  const page = doc.loadPage(pageNo), po = page.getObject(), so = src.findPage(k), box = src.loadPage(k), [w, h] = pageSize(box), [pw, ph] = pageSize(page);
  const contents = so.get('Contents'), parts = []; if (contents.isArray()) contents.forEach(c => parts.push(c.readStream().asUint8Array())); else if (contents.isStream()) parts.push(contents.readStream().asUint8Array());
  const buf = new mupdf.Buffer(); parts.forEach(p => { buf.writeBuffer(p); buf.writeLine(''); });
  const form = doc.addStream(buf, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h] });
  form.put('Subtype', doc.newName('Form')); form.put('Type', doc.newName('XObject')); form.put('Resources', (map || doc.newGraftMap()).graftObject(so.getInheritable('Resources')));
  if (!under) { const g = doc.newDictionary(); g.put('S', doc.newName('Transparency')); g.put('Type', doc.newName('Group')); form.put('Group', g); }
  const name = 'AbzarX' + (++stampN), res = ownDict(doc, po.getInheritable('Resources')), xo = ownDict(doc, res.get('XObject')); xo.put(name, form); res.put('XObject', xo); po.put('Resources', res);
  const s = fit ? [pw / w, ph / h] : [1, 1], inv = Matrix.invert(page.getTransform()), m = Matrix.concat([s[0], 0, 0, -s[1], 0, h * s[1]], inv);
  const draw = `q ${m.map(x => +x.toFixed(5)).join(' ')} cm /${name} Do Q\n`, old = po.get('Contents'), arr = doc.newArray();
  if (under) arr.push(doc.addStream(draw, {})); arr.push(doc.addStream('q\n', {}));
  if (old.isArray()) old.forEach(c => arr.push(c)); else if (old.isStream()) arr.push(old);
  arr.push(doc.addStream('\nQ\n' + (under ? '' : draw), {})); po.put('Contents', arr);
}
// items: [{page, html}]: draws HTML on pages. All of them are printed as one document, so fonts are stored once
export async function stampHtml(ctx, doc, items, o = {}) {
  if (!items.length) return;
  const pages = items.map(i => { const [w, h] = pageSize(doc.loadPage(i.page)); return { w, h, html: i.html }; });
  const src = fromBytes(await ctx.P.htmlToPdf({ html: overlayDoc(pages, o) })); if (src.countPages() !== items.length) throw new Error(`overlay has ${src.countPages()} pages instead of ${items.length}`);
  const map = doc.newGraftMap(); items.forEach((i, k) => stamp(doc, i.page, src, k, { ...o, map }));
}

// ---- pages: merge, split, organise, rotate

// Adds all pages of one PDF to another, with their links, notes and form fields (the plain page copy leaves these out)
function carry(d, out, at) {
  const g = out.newGraftMap(), n = d.countPages(), links = [], root = d.getTrailer().get('Root'), form = root.get('AcroForm'), each = (a, f) => { if (a && a.isArray()) for (let i = 0; i < a.length; i++) f(a.get(i), i); };
  for (let i = 0; i < n; i++) {
    for (const l of (() => { try { return d.loadPage(i).getLinks(); } catch { return []; } })()) { try { links.push([i, l.getBounds(), l.isExternal() ? l.getURI() : d.resolveLink(l)]); } catch { /* a link to nowhere */ } }
    // References from a note or a field to its page would drag the whole old file along
    each(d.findPage(i).get('Annots'), a => { if (a.isDictionary()) { a.delete('P'); a.delete('StructParent'); if (a.get('A').isDictionary() && a.get('A').get('D').isArray()) a.delete('A'); a.delete('Dest'); } });
  }
  for (let i = 0; i < n; i++) {
    g.graftPage(-1, d, i); const keep = out.newArray(), po = out.findPage(at + i); each(d.findPage(i).get('Annots'), a => { const t = a.isDictionary() ? a.get('Subtype') : null; if (t && t.isName() && t.asName() !== 'Link') { const c = g.graftObject(a); c.put('P', po); keep.push(c); } }); if (keep.length) po.put('Annots', keep);
  }
  for (const [i, r, to] of links) try { out.loadPage(at + i).createLink(r, typeof to === 'number' ? out.formatLinkURI({ type: 'Fit', chapter: 0, page: at + to }) : to); } catch { /* not worth losing the page */ }
  if (form.isDictionary()) {
    const R = out.getTrailer().get('Root'); let F = R.get('AcroForm'); if (!F.isDictionary()) { F = out.addObject(out.newDictionary()); F.put('Fields', out.newArray()); R.put('AcroForm', F); F = R.get('AcroForm'); }
    for (const k of ['DR', 'DA', 'NeedAppearances']) if (!form.get(k).isNull()) { if (F.get(k).isNull()) F.put(k, g.graftObject(form.get(k))); else if (k === 'DR') { const to = F.get('DR', 'Font'), from = form.get('DR', 'Font'); if (to.isDictionary() && from.isDictionary()) from.forEach((v, n) => { if (to.get(n).isNull()) to.put(n, g.graftObject(v)); }); } }
    const names = new Set(), list = F.get('Fields'); each(list, f => { if (f.get('T').isString()) names.add(f.get('T').asString()); });
    each(form.get('Fields'), f => { const c = g.graftObject(f), t = f.get('T').isString() ? f.get('T').asString() : ''; if (t) { let u = t, k = 2; while (names.has(u)) u = `${t} ${k++}`; names.add(u); if (u !== t) c.put('T', out.newString(u)); } list.push(c); });
  }
}
const outlineOf = d => { try { return d.loadOutline() || []; } catch { return []; } };
export async function merge(ctx) {
  const { opt } = ctx, out = new mupdf.PDFDocument(), marks = []; let at = 0;
  for (const [k, f] of ctx.files.entries()) {
    ctx.progress(k / ctx.files.length, 'Adding ' + baseName(f)); let d;
    if (extOf(f) === 'pdf') d = await openPdf(ctx, f, ''); else d = fromBytes(await imagesDoc(ctx, [f], { size: 'fit', margin: 0 }));
    const n = d.countPages(); carry(d, out, at);
    marks.push({ title: stem(f), page: at, kids: outlineOf(d) }); at += n;
  }
  if (opt.bookmarks !== false) {
    const it = out.outlineIterator(), uri = p => `#page=${p + 1}`;
    const add = (list, base) => { for (const o of list) { it.insert({ title: o.title || ' ', uri: uri(base + (o.page || 0)), open: false }); if (o.down?.length) { it.prev(); it.down(); add(o.down, base); it.up(); it.next(); } } };
    for (const m of marks) { it.insert({ title: m.title, uri: uri(m.page), open: false }); if (m.kids.length) { it.prev(); it.down(); add(m.kids, m.page); it.up(); it.next(); } }
  }
  await save(ctx, out, 'merged');
}

export async function split(ctx) {
  const { P, file, opt } = ctx, bytes = await P.read(file), n = openDoc(bytes, '', file).countPages(), groups = [];
  if (opt.mode === 'each') for (let i = 0; i < n; i++) groups.push([[i], `page ${i + 1}`]);
  else if (opt.mode === 'every') { const k = clamp(+opt.every || 2, 1, 10000); for (let i = 0; i < n; i += k) { const e = Math.min(n, i + k); groups.push([Array.from({ length: e - i }, (_, j) => i + j), `pages ${i + 1}-${e}`]); } }
  else if (opt.mode === 'extract') groups.push([parsePages(opt.pages, n), 'pages ' + String(opt.pages || 'all').replace(/[^\w, -]/g, '')]);
  else if (opt.mode === 'size') { // as many pages as fit under the limit
    const max = (+opt.megabytes || 10) * 1048576; let cur = []; const size = p => { const d = fromBytes(bytes); d.rearrangePages(p); return d.saveToBuffer(SAVE).getLength(); };
    for (let i = 0; i < n; i++) { ctx.progress(i / n * 0.8, 'Measuring'); if (cur.length && size([...cur, i]) > max) { groups.push([cur, `part ${groups.length + 1}`]); cur = []; } cur.push(i); } groups.push([cur, `part ${groups.length + 1}`]);
  } else for (const r of String(opt.pages || '').split(/[,;،]/).map(s => s.trim()).filter(Boolean)) groups.push([parsePages(r, n), 'pages ' + r]);
  if (!groups.length) fail('Write which pages to take, for example 1-3, 4-6.');
  for (const [k, [pages, name]] of groups.entries()) { ctx.progress(k / groups.length); const d = fromBytes(bytes); d.rearrangePages(pages); await save(ctx, d, name); }
}

export async function organize(ctx) { // opt.pages: [{file,page,rotate}] or {blank:true,w,h}
  const { opt } = ctx, list = opt.pages; if (!list?.length) fail('There are no pages left.');
  const files = [...new Set(list.filter(p => p.file).map(p => p.file))], first = await openPdf(ctx, files[0] || ctx.file), base = { [files[0] || ctx.file]: 0 }; let total = first.countPages();
  for (const f of files.slice(1)) { const d = extOf(f) === 'pdf' ? await openPdf(ctx, f, '') : fromBytes(await imagesDoc(ctx, [f], { size: 'fit' })); base[f] = total; carry(d, first, total); total += d.countPages(); }
  const order = list.map(p => { if (p.blank) { first.insertPage(-1, first.addPage([0, 0, p.w || 595, p.h || 842], 0, {}, '')); return total++; } return base[p.file] + p.page; });
  // The same page twice needs its own copy, or both would turn together
  const used = new Set(), idx = order.map(i => { if (!used.has(i)) { used.add(i); return i; } first.graftPage(-1, first, i); return total++; });
  first.rearrangePages(idx); list.forEach((p, k) => { if (+p.rotate) turn(first, k, +p.rotate); });
  await save(ctx, first, 'organised');
}
const turn = (doc, i, a) => { const o = doc.findPage(i), r = o.getInheritable('Rotate'); o.put('Rotate', (((r.isNumber() ? r.asNumber() : 0) + a) % 360 + 360) % 360); };
export async function rotate(ctx) { const d = await openPdf(ctx), n = d.countPages(); for (const i of new Set(parsePages(ctx.opt.pages, n))) { const [w, h] = pageSize(d.loadPage(i)); if (ctx.opt.only === 'portrait' && w > h || ctx.opt.only === 'landscape' && w <= h) continue; turn(d, i, +ctx.opt.angle || 90); } await save(ctx, d, 'rotated'); }

export async function crop(ctx) {
  const d = await openPdf(ctx), n = d.countPages(), { opt } = ctx, mm = 72 / 25.4;
  for (const i of new Set(parsePages(opt.pages, n))) {
    const pg = d.loadPage(i), [w, h] = pageSize(pg); let r;
    if (opt.boxes?.length) { const b = opt.boxes.find(b => b.page === i) || opt.boxes[0]; r = [b.x * w, b.y * h, (b.x + b.w) * w, (b.y + b.h) * h]; }
    else if (opt.mode === 'auto') { const t = pg.toDisplayList().toPixmap([1, 0, 0, 1, 0, 0], GRAY), px = t.getPixels(), W = t.getWidth(), H = t.getHeight(), S = t.getStride(); let a = W, b = H, c = 0, e = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[y * S + x] < 245) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > e) e = y; } if (c <= a) continue; const m = (+opt.margin || 5) * mm; r = [Math.max(0, a - m), Math.max(0, b - m), Math.min(w, c + 1 + m), Math.min(h, e + 1 + m)]; }
    else r = [(+opt.left || 0) * mm, (+opt.top || 0) * mm, w - (+opt.right || 0) * mm, h - (+opt.bottom || 0) * mm];
    if (r[2] - r[0] < 10 || r[3] - r[1] < 10) fail('Nothing would be left of the page.');
    if (opt.remove) { for (const q of [[0, 0, w, r[1]], [0, r[3], w, h], [0, 0, r[0], h], [r[2], 0, w, h]]) if (q[2] - q[0] > 0.5 && q[3] - q[1] > 0.5) pg.createAnnotation('Redact').setRect(q); pg.applyRedactions(false, 2, 1, 0); }
    const box = Matrix.concat ? mupdf.Rect.transform(r, Matrix.invert(d.loadPage(i).getTransform())) : r, o = d.findPage(i); o.put('CropBox', box.map(v => +v.toFixed(3)));
    for (const k of ['TrimBox', 'BleedBox', 'ArtBox']) o.delete(k);
  }
  await save(ctx, d, 'cropped');
}

// ---- text and pictures over the pages

const FA = '۰۱۲۳۴۵۶۷۸۹', digits = (s, k) => k === 'fa' ? String(s).replace(/\d/g, c => FA[c]) : String(s);
const place = (pos, w, h, m) => { const [v, a] = pos.split('-'); return `position:absolute;left:${m}pt;right:${m}pt;${v === 'top' ? `top:${m}pt` : v === 'bottom' ? `bottom:${m}pt` : 'top:50%;transform:translateY(-50%)'};text-align:${a};`; };
export async function pageNumbers(ctx) {
  const { opt } = ctx, d = await openPdf(ctx), n = d.countPages(), pages = parsePages(opt.pages, n), start = +opt.start || 1, items = [];
  pages.forEach((i, k) => {
    const [w, h] = pageSize(d.loadPage(i)), m = (+opt.margin || 10) * 72 / 25.4; let pos = opt.position || 'bottom-center';
    if (opt.mirror && k % 2) pos = pos.replace(/left|right/, x => x === 'left' ? 'right' : 'left');
    const t = digits((opt.format || '{n}').replace(/\{n\}/g, start + k).replace(/\{total\}/g, start + pages.length - 1), opt.digits);
    items.push({ page: i, html: `<div dir="auto" style="${place(pos, w, h, m)}font:${opt.bold ? 700 : 400} ${+opt.size || 11}pt '${esc(opt.font || 'Arial')}',Tahoma,sans-serif;color:${esc(opt.color || '#000')}">${esc(t)}</div>` });
  });
  await stampHtml(ctx, d, items); await save(ctx, d, 'numbered');
}
export const dataUrl = async (P, path) => { const e = extOf(path), mime = { jpg: 'jpeg', jpeg: 'jpeg', svg: 'svg+xml' }[e] || e; return `data:image/${mime};base64,` + b64(await P.read(path)); };
export function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }
export async function watermark(ctx) {
  const { opt } = ctx, d = await openPdf(ctx), a = clamp((+opt.opacity || 30) / 100, 0.02, 1), rot = +opt.rotate || 0; let inner;
  if (opt.kind === 'image') { if (!opt.image) fail('Choose a picture first.'); inner = w => `<img src="${ctx.__img}" style="width:${(w * (+opt.scale || 40) / 100).toFixed(1)}pt;display:block">`; ctx.__img = await dataUrl(ctx.P, await readImage(ctx, opt.image)); }
  else { if (!opt.text?.trim()) fail('Write the text of the watermark first.'); inner = () => `<div dir="auto" style="font:${opt.bold === false ? 400 : 700} ${+opt.size || 48}pt/1.2 '${esc(opt.font || 'Arial')}',Tahoma,sans-serif;color:${esc(opt.color || '#ff0000')};white-space:pre">${esc(opt.text)}</div>`; }
  const items = parsePages(opt.pages, d.countPages()).map(i => {
    const [w, h] = pageSize(d.loadPage(i)), one = inner(w), t = `<div style="opacity:${a};transform:rotate(${-rot}deg)">${one}</div>`; let html;
    if (opt.position === 'tile') html = `<div style="position:absolute;inset:-30%;display:grid;grid-template-columns:repeat(9,max-content);gap:${h / 9}pt ${w / 8}pt;justify-content:center;align-content:center;">${t.repeat(99)}</div>`;
    else { const [v, x] = (opt.position || 'middle-center').split('-'); html = `<div style="position:absolute;inset:18pt;display:flex;justify-content:${{ left: 'flex-start', center: 'center', right: 'flex-end' }[x]};align-items:${{ top: 'flex-start', middle: 'center', bottom: 'flex-end' }[v]}">${t}</div>`; }
    return { page: i, html };
  });
  await stampHtml(ctx, d, items, { under: opt.layer === 'under' }); await save(ctx, d, 'watermark');
}
// The editor's objects: opt.objects [{page,type,x,y,w,h,...}], and opt.remove: lines of the original text to take away
export async function edit(ctx) {
  const { opt } = ctx, d = await openPdf(ctx), by = new Map(); for (const o of opt.objects || []) { if (o.path && !o.src) o.src = await dataUrl(ctx.P, await readImage(ctx, o.path)); (by.get(o.page) || by.set(o.page, []).get(o.page)).push(o); }
  if (!by.size && !opt.remove?.length) fail('Nothing was added yet.');
  for (const [p, list] of Object.entries(Object.groupBy(opt.remove || [], r => r.page))) { const pg = d.loadPage(+p); for (const r of list) pg.createAnnotation('Redact').setRect(r.rect); pg.applyRedactions(false, 0, 0, 0); }
  await stampHtml(ctx, d, [...by].map(([page, list]) => ({ page, html: list.map(o => objectHtml(o)).join('') })), { css: '' });
  await save(ctx, d, opt.suffix || 'edited');
}

// ---- making files smaller, safer, healthier

const eachStream = function* (doc) { for (let i = 1, n = doc.countObjects(); i < n; i++) { let o; try { o = doc.newIndirect(i); if (o.isStream()) yield o; } catch { /* a damaged object */ } } };
const nameOf = o => o.isName() ? o.asName() : '';
export async function compress(ctx) {
  const { P, opt, file } = ctx, before = (await P.stat(file)).size, d = await openPdf(ctx), L = { low: [200, 85], medium: [144, 72], strong: [96, 50] }[opt.level] || [144, 72], [dpi, q] = L, n = d.countPages(), shown = new Map();
  // How large each picture is really shown decides how many pixels it needs
  for (let i = 0; i < n; i++) { ctx.progress(i / n * 0.3, 'Looking at the pages'); try { const seen = (img, m) => { const k = img.getWidth() + 'x' + img.getHeight(), s = [Math.hypot(m[0], m[1]) / 72, Math.hypot(m[2], m[3]) / 72], o = shown.get(k) || [0, 0]; shown.set(k, [Math.max(o[0], s[0]), Math.max(o[1], s[1])]); }; const dev = new mupdf.Device({ fillImage: seen }); d.loadPage(i).run(dev, Matrix.identity); dev.close(); } catch { /* a page that can't be drawn keeps its pictures */ } }
  const pics = [...eachStream(d)].filter(o => nameOf(o.get('Subtype')) === 'Image'); let saved = 0;
  for (const [k, o] of pics.entries()) {
    ctx.progress(0.3 + 0.6 * k / pics.length, 'Compressing pictures');
    try {
      const raw = o.readRawStream().getLength(), w = o.get('Width').asNumber(), h = o.get('Height').asNumber(), f = o.get('Filter'), filter = f.isArray() ? nameOf(f.get(f.length - 1)) : nameOf(f);
      if (raw < 6000 || o.get('ImageMask').isBoolean() && o.get('ImageMask').asBoolean() || ['CCITTFaxDecode', 'JBIG2Decode'].includes(filter) || (o.get('BitsPerComponent').isNumber() && o.get('BitsPerComponent').asNumber() === 1)) continue;
      const s = shown.get(w + 'x' + h), nw = s ? Math.min(w, Math.ceil(s[0] * dpi)) : w, nh = s ? Math.min(h, Math.ceil(s[1] * dpi)) : h, scale = Math.max(nw / w, nh / h), W = Math.max(1, scale > 0.85 ? w : Math.round(w * scale)), H = Math.max(1, scale > 0.85 ? h : Math.round(h * scale));
      const img = d.loadImage(o), gray = img.getColorSpace()?.isGray(), cs = gray ? GRAY : RGB, pix = new mupdf.Pixmap(cs, [0, 0, W, H], false); pix.clear(255);
      const keep = o.get('SMask'), dev = new mupdf.DrawDevice(Matrix.identity, pix), plain = keep.isStream() ? new mupdf.Image(img.toPixmap()) : img; dev.fillImage(plain, [W, 0, 0, H, 0, 0], 1); dev.close();
      const jpg = pix.asJPEG(q); if (jpg.length > raw * 0.92) continue;
      saved += raw - jpg.length; o.writeRawStream(jpg); o.put('Filter', d.newName('DCTDecode')); o.put('Width', W); o.put('Height', H); o.put('BitsPerComponent', 8); o.put('ColorSpace', d.newName(gray ? 'DeviceGray' : 'DeviceRGB')); for (const x of ['DecodeParms', 'Decode', 'Intent']) o.delete(x); if (keep.isStream()) o.put('SMask', keep);
    } catch { /* a picture in a rare format stays as it is */ }
  }
  ctx.progress(0.92, 'Saving'); for (let i = 0; i < n; i++) { const o = d.findPage(i); o.delete('Thumb'); o.delete('PieceInfo'); }
  if (opt.level !== 'low') d.getTrailer().get('Root').delete('Metadata');
  try { d.subsetFonts(); } catch { /* fonts that can't be cut down stay whole */ }
  let buf = d.saveToBuffer('garbage=4,compress,objstms,compression-effort=80').asUint8Array();
  if (buf.length >= before) { buf = await P.read(file); ctx.note('This PDF was already as small as it gets.'); } else ctx.note(`${human(before)} → ${human(buf.length)}, ${Math.round(100 - 100 * buf.length / before)}% smaller`);
  await P.write(await ctx.out('small', 'pdf'), buf);
}
export async function protect(ctx) {
  const { opt } = ctx, d = await openPdf(ctx, ctx.file, opt.old); if (!opt.newPassword) fail('Write a password first.'); if (opt.repeat !== undefined && opt.repeat !== opt.newPassword) fail('The two passwords are not the same.');
  let perm = -1; if (opt.noPrint) perm &= ~(4 | 2048); if (opt.noCopy) perm &= ~(16 | 512); if (opt.noEdit) perm &= ~(8 | 32 | 256 | 1024);
  // With limits, the owner password has to differ, or opening the file would lift them
  const owner = perm === -1 ? opt.newPassword : [...crypto.getRandomValues(new Uint8Array(18))].map(x => x.toString(36)).join('');
  await save(ctx, d, 'protected', { garbage: 4, compress: 'yes', encrypt: 'aes-256', 'user-password': opt.newPassword, 'owner-password': owner, permissions: perm });
}
export async function unlock(ctx) {
  const b = await ctx.P.read(ctx.file); let d; try { d = mupdf.Document.openDocument(b, 'application/pdf'); } catch { fail('This file could not be opened. Try Repair PDF.'); }
  if (d.needsPassword() && !d.authenticatePassword(ctx.opt.password || '')) fail(ctx.opt.password ? 'This password is not right.' : 'This PDF opens only with its password. Write it in the box, and the copy will open without one.');
  await save(ctx, d.asPDF(), 'unlocked', 'garbage=4,compress,encrypt=none');
}
export async function repair(ctx) {
  let b = await ctx.P.read(ctx.file); const s = new TextDecoder('latin1').decode(b.subarray(0, 4096)).indexOf('%PDF-'); if (s > 0) b = b.subarray(s);
  let d; try { d = mupdf.Document.openDocument(b, 'application/pdf').asPDF(); } catch { fail('Nothing readable is left in this file, so it can\'t be repaired.'); }
  if (d.needsPassword()) fail('This PDF is locked with a password. Use Unlock PDF first.');
  const good = []; for (let i = 0, n = d.countPages(); i < n; i++) { ctx.progress(i / n); try { d.loadPage(i).toDisplayList(); good.push(i); } catch { /* lost page */ } }
  if (!good.length) fail('No page of this file can be read any more.'); if (good.length < d.countPages()) { ctx.note(`${d.countPages() - good.length} damaged pages were left out.`); d.rearrangePages(good); } else ctx.note(d.wasRepaired() ? 'Damage was found and repaired.' : 'No damage was found. The file was written again from scratch.');
  await save(ctx, d, 'repaired', 'garbage=4,compress,clean');
}

export async function redact(ctx) {
  const { opt } = ctx, d = await openPdf(ctx), n = d.countPages(), terms = String(opt.words || '').split('\n').map(s => s.trim()).filter(Boolean); let hits = 0;
  const PAT = { emails: /[\w.+-]+@[\w-]+\.[\w.-]+/g, phones: /(?:\+|00)?\d[\d\s().-]{7,}\d/g, numbers: /\b(?:\d[ -]?){12,19}\b/g };
  for (let i = 0; i < n; i++) {
    ctx.progress(i / n); const pg = d.loadPage(i), [w, h] = pageSize(pg), found = new Set(terms); let any = false;
    const t = pageText(pg); for (const k of Object.keys(PAT)) if (opt[k]) for (const m of t.matchAll(PAT[k])) found.add(m[0].trim());
    const add = r => { const a = pg.createAnnotation('Redact'); a.setRect(r); hits++; any = true; };
    for (const f of found) for (const quads of pg.search(f, 'ignore-case')) for (const q of quads) add([Math.min(q[0], q[4]) - 0.5, Math.min(q[1], q[3]), Math.max(q[2], q[6]) + 0.5, Math.max(q[5], q[7])]);
    for (const b of (opt.boxes || []).filter(b => b.page === i)) add([b.x * w, b.y * h, (b.x + b.w) * w, (b.y + b.h) * h]);
    if (any) pg.applyRedactions(opt.color !== 'white', 2, 1, 0);
  }
  if (!hits) fail('Nothing was found to black out. Draw a box over what should go, or check the words.');
  const root = d.getTrailer().get('Root'); root.delete('Metadata'); d.getTrailer().delete('Info'); ctx.note(`${hits} place${hits === 1 ? '' : 's'} removed for good. The hidden file information was removed too.`);
  await save(ctx, d, 'redacted');
}

// ---- from and to pictures

export async function toImages(ctx) {
  const { P, opt, file } = ctx, d = openDoc(await P.read(file), opt.password, baseName(file)), n = d.countPages(), f = opt.format || 'jpg';
  if (opt.mode === 'extract') {
    const pdf = d.asPDF(); let k = 0; const dir = await ctx.outDir('pictures');
    for (const o of eachStream(pdf)) if (nameOf(o.get('Subtype')) === 'Image' && !(o.get('ImageMask').isBoolean() && o.get('ImageMask').asBoolean())) { try { const img = pdf.loadImage(o); if (img.getWidth() < 24 || img.getHeight() < 24) continue; const flt = o.get('Filter'), jpg = nameOf(flt) === 'DCTDecode' && !img.getColorSpace()?.isCMYK(); k++; const px = jpg ? null : img.toPixmap(); await P.write(`${dir}/${stem(file)} ${k}.${jpg ? 'jpg' : 'png'}`, jpg ? o.readRawStream().asUint8Array() : (px.getColorSpace()?.isRGB() || px.getColorSpace()?.isGray() ? px : px.convertToColorSpace(RGB)).asPNG()); } catch { /* unreadable picture */ } }
    if (!k) fail('There are no pictures in this PDF. Choose "Every page" to turn the pages into pictures.'); return ctx.note(`${k} picture${k === 1 ? '' : 's'} taken out`);
  }
  const s = (+opt.dpi || 150) / 72, pages = parsePages(opt.pages, n), dir = pages.length > 1 ? await ctx.outDir('pages') : null;
  for (const [k, i] of pages.entries()) {
    ctx.progress(k / pages.length); const px = d.loadPage(i).toPixmap([s, 0, 0, s, 0, 0], RGB, false, true); px.setResolution(Math.round(s * 72), Math.round(s * 72));
    const path = dir ? `${dir}/${stem(file)} ${String(i + 1).padStart(String(n).length, '0')}.${f}` : await ctx.out(pages.length === 1 && n > 1 ? 'page ' + (i + 1) : '', f);
    if (f === 'jpg') await P.write(path, px.asJPEG(+opt.quality || 90)); else if (f === 'png') await P.write(path, px.asPNG()); else { const t = ctx.tmp('png'); await P.write(t, px.asPNG()); await P.ffmpeg(['-y', '-i', t, ...(f === 'webp' ? ['-c:v', 'libwebp', '-quality', '88'] : []), path]); }
    px.destroy();
  }
}

const PAPER = { a4: [595.28, 841.89], a3: [841.89, 1190.55], a5: [419.53, 595.28], letter: [612, 792], legal: [612, 1008] };
function jpegTurn(b) { // the orientation a camera wrote into the photo
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1; let o = 2; const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (o < b.length - 12 && b[o] === 0xff) { const l = d.getUint16(o + 2); if (b[o + 1] === 0xe1 && b[o + 4] === 0x45 && b[o + 5] === 0x78) { const t = o + 10, le = b[t] === 0x49, i = t + d.getUint32(t + 4, le); for (let k = 0, n = d.getUint16(i, le); k < n; k++) if (d.getUint16(i + 2 + 12 * k, le) === 0x112) return d.getUint16(i + 10 + 12 * k, le); } o += 2 + l; } return 1;
}
async function imagesDoc(ctx, files, opt) {
  const { P } = ctx, d = new mupdf.PDFDocument();
  for (const [k, f] of files.entries()) {
    ctx.progress?.(k / files.length, 'Adding ' + baseName(f)); let src = await readImage(ctx, f), b = await P.read(src);
    if (!['jpg', 'jpeg', 'png'].includes(extOf(src)) && !(b[0] === 0xff && b[1] === 0xd8) && !(b[0] === 0x89 && b[1] === 0x50)) { const t = ctx.tmp('png'); await P.ffmpeg(['-y', '-i', src, '-frames:v', '1', '-update', '1', t]); b = await P.read(t); }
    let img; try { img = new mupdf.Image(b); } catch { fail(`${baseName(f)} is not a picture that can be read.`); }
    const o = jpegTurn(b), swap = o >= 5, iw = swap ? img.getHeight() : img.getWidth(), ih = swap ? img.getWidth() : img.getHeight(), m = (+opt.margin || 0) * 72 / 25.4; let W, H, w, h;
    if (!opt.size || opt.size === 'fit') { const s = Math.min(72 / 96, 14000 / Math.max(iw, ih)); w = iw * s; h = ih * s; W = w + 2 * m; H = h + 2 * m; }
    else { [W, H] = PAPER[opt.size]; if (opt.orientation === 'landscape' || (opt.orientation !== 'portrait' && iw > ih)) [W, H] = [H, W]; const s = Math.min((W - 2 * m) / iw, (H - 2 * m) / ih); w = iw * s; h = ih * s; }
    const x = (W - w) / 2, y = (H - h) / 2, T = { 1: [w, 0, 0, h, x, y], 2: [-w, 0, 0, h, x + w, y], 3: [-w, 0, 0, -h, x + w, y + h], 4: [w, 0, 0, -h, x, y + h], 5: [0, -h, -w, 0, x + w, y + h], 6: [0, -h, w, 0, x, y + h], 7: [0, h, w, 0, x, y], 8: [0, h, -w, 0, x + w, y] }[o] || [w, 0, 0, h, x, y];
    d.insertPage(-1, d.addPage([0, 0, W, H], 0, { XObject: { I: d.addImage(img) } }, `q ${T.map(v => v.toFixed(3)).join(' ')} cm /I Do Q`));
  }
  return d.saveToBuffer(SAVE).asUint8Array();
}
export async function imagesToPdf(ctx) {
  if (ctx.opt.separate && ctx.files.length > 1) { for (const f of ctx.files) await ctx.P.write(await ctx.out('', 'pdf', f), await imagesDoc(ctx, [f], ctx.opt)); return; }
  await ctx.P.write(await ctx.out(ctx.files.length > 1 ? 'pictures' : '', 'pdf'), await imagesDoc(ctx, ctx.files, ctx.opt));
}

export const OCR_LANGS = { eng: 'English', fas: 'Persian', ara: 'Arabic', kmr: 'Kurdish (Kurmanji)' };
export async function ocr(ctx) {
  const { P, opt, file } = ctx, langs = (Array.isArray(opt.langs) ? opt.langs : [opt.langs || 'eng']).join('+') || 'eng', isImg = extOf(file) !== 'pdf';
  const d = isImg ? fromBytes(await imagesDoc({ ...ctx, progress() {} }, [file], { size: 'fit' })) : await openPdf(ctx), n = d.countPages(), all = parsePages(opt.pages, n);
  const todo = all.filter(i => opt.force || d.loadPage(i).toStructuredText('').asText().replace(/\s/g, '').length < 12), text = new Array(n).fill('');
  for (const i of all) if (!todo.includes(i)) text[i] = pageText(d.loadPage(i));
  const k = clamp(Math.floor(P.cores() * 0.4), 1, 6), ws = []; let next = 0, done = 0; const dpi = 300;
  try {
    await Promise.all(Array.from({ length: Math.min(k, todo.length) }, async (_, j) => {
      const w = ws[j] = await P.worker('ocr'); await w.call('load', [langs]);
      while (next < todo.length) {
        const i = todo[next++], pg = d.loadPage(i), [W, H] = pageSize(pg), s = Math.min(dpi / 72, 5000 / Math.max(W, H)), px = pg.toPixmap([s, 0, 0, s, 0, 0], GRAY, false, true), png = px.asPNG(); px.destroy();
        const r = await w.call('read', [png, { dpi: Math.round(s * 72), pdf: opt.format !== 'txt' }]); text[i] = linesOf(r.words);
        if (r.pdf && r.words.length) stamp(d, i, fromBytes(r.pdf), 0, { fit: true }); ctx.progress(++done / todo.length * 0.95, `Reading page ${done} of ${todo.length}`);
      }
    }));
  } finally { ws.forEach(w => w?.terminate()); }
  if (!todo.length) ctx.note('Every page already had text that can be selected.'); else if (!all.some(i => text[i].trim())) ctx.note('No text was found on these pages.');
  if (opt.format === 'txt') await P.write(await ctx.out('text', 'txt'), utf8('\ufeff' + all.map(i => text[i]).join('\n\n'))); else await save(ctx, d, 'searchable');
}
const linesOf = words => { let s = '', k = ''; for (const w of words) { const q = [w.block, w.par, w.line].join(); s += (s ? (q === k ? ' ' : w.line === 1 ? '\n\n' : '\n') : '') + w.text; k = q; } return s; };

// ---- comparing two versions

const wordsOf = pg => { const out = []; let w = null; pg.toStructuredText('').walk({ beginLine() { w = null; }, onChar(c, o, f, s, q) { if (!c.trim()) { w = null; return; } const b = [Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])]; if (!w) out.push(w = { t: '', b }); w.t += c; w.b = [Math.min(w.b[0], b[0]), Math.min(w.b[1], b[1]), Math.max(w.b[2], b[2]), Math.max(w.b[3], b[3])]; }, endLine() { w = null; } }); return out; };
export function diff(a, b, key = x => x) { // Myers: which of a were removed and which of b were added
  const A = a.map(key), B = b.map(key), N = A.length, M = B.length, max = Math.min(N + M, 6000), off = max + 1; let v = new Int32Array(2 * max + 3); const trace = [];
  let end = -1; for (let d = 0; d <= max && end < 0; d++) { trace.push(v.slice()); for (let k = -d; k <= d; k += 2) { let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1, y = x - k; while (x < N && y < M && A[x] === B[y]) { x++; y++; } v[off + k] = x; if (x >= N && y >= M) { end = d; break; } } }
  const del = new Set(), add = new Set(); if (end < 0) { a.forEach((_, i) => del.add(i)); b.forEach((_, i) => add.add(i)); return { del, add }; }
  let x = N, y = M; for (let d = end; d > 0; d--) { const V = trace[d], k = x - y, pk = k === -d || (k !== d && V[off + k - 1] < V[off + k + 1]) ? k + 1 : k - 1, px = V[off + pk], py = px - pk; while (x > px && y > py) { x--; y--; } if (px === x) add.add(--y); else del.add(--x); x = px; y = py; }
  return { del, add };
}
export async function compare(ctx) {
  const docs = [await openPdf(ctx, ctx.files[0], ''), await openPdf(ctx, ctx.files[1], '')], W = docs.map(d => { const all = []; for (let i = 0, n = d.countPages(); i < n; i++) for (const w of wordsOf(d.loadPage(i))) all.push({ ...w, p: i }); return all; }), { del, add } = diff(W[0], W[1], w => w.t);
  const out = new mupdf.PDFDocument(), n = Math.max(...docs.map(d => d.countPages())), items = [], marks = [del, add].map((s, k) => Object.groupBy([...s].map(i => W[k][i]), w => w.p)), color = ['#ff4d4d', '#2fbf5b'];
  for (let i = 0; i < n; i++) {
    const sz = docs.map(d => i < d.countPages() ? pageSize(d.loadPage(i)) : [0, 0]), g = 14, top = 26, w = sz[0][0] || sz[1][0], w2 = sz[1][0] || sz[0][0], h = Math.max(sz[0][1], sz[1][1]); out.insertPage(-1, out.addPage([0, 0, w + w2 + 3 * g, h + top + g], 0, {}, '')); let html = '';
    for (const k of [0, 1]) { const x = k ? w + 2 * g : g, name = baseName(ctx.files[k]); html += `<div dir="auto" style="position:absolute;left:${x}pt;top:7pt;width:${k ? w2 : w}pt;font:700 9pt Arial,Tahoma;color:${color[k]};text-align:left;white-space:nowrap;overflow:hidden">${esc(name)}${i < docs[k].countPages() ? '' : ' (no such page)'}</div>`; if (sz[k][0]) html += `<div style="position:absolute;left:${x}pt;top:${top}pt;width:${sz[k][0]}pt;height:${sz[k][1]}pt;border:.5pt solid #999"></div>`; for (const m of marks[k][i] || []) html += `<div style="position:absolute;left:${x + m.b[0] - 1}pt;top:${top + m.b[1]}pt;width:${m.b[2] - m.b[0] + 2}pt;height:${m.b[3] - m.b[1]}pt;background:${color[k]};opacity:.35"></div>`; if (sz[k][0]) place2(out, i, docs[k], x, top, h + top + g); }
    items.push({ page: i, html });
  }
  await stampHtml(ctx, out, items); ctx.note(del.size + add.size ? `${del.size} words removed (red), ${add.size} words added (green)` : 'The text of both files is the same.');
  await save(ctx, out, 'compared');
}
const place2 = (out, i, src, x, y, H) => { const n = new mupdf.PDFDocument(), [w, h] = pageSize(src.loadPage(i)), W = pageSize(out.loadPage(i))[0]; n.insertPage(-1, n.addPage([0, 0, W, H], 0, {}, '')); const list = src.loadPage(i).toDisplayList(true), b = new mupdf.Buffer(), wr = new mupdf.DocumentWriter(b, 'pdf', 'compress'), dev = wr.beginPage([0, 0, W, H]); dev.clipPath(rectPath(x, y, w, h), false, Matrix.identity); list.run(dev, [1, 0, 0, 1, x, y]); dev.popClip(); wr.endPage(); wr.close(); stamp(out, i, fromBytes(b.asUint8Array()), 0); };
const rectPath = (x, y, w, h) => { const p = new mupdf.Path(); p.rect(x, y, x + w, y + h); return p; };

// ---- PDF/A

const xmp = (part, m) => `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>${part}</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>${m.title ? `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(m.title)}</rdf:li></rdf:Alt></dc:title>` : ''}${m.author ? `<dc:creator><rdf:Seq><rdf:li>${esc(m.author)}</rdf:li></rdf:Seq></dc:creator>` : ''}<xmp:CreateDate>${m.date}</xmp:CreateDate><xmp:ModifyDate>${m.date}</xmp:ModifyDate><pdf:Producer>Abzar</pdf:Producer></rdf:Description></rdf:RDF></x:xmpmeta>\n${' '.repeat(200)}\n<?xpacket end="w"?>`;
export async function toPdfA(ctx) {
  const { P, opt } = ctx, src = await openPdf(ctx), n = src.countPages(), part = opt.level === '3b' ? 3 : 2, meta = { title: src.getMetaData('info:Title') || stem(ctx.file), author: src.getMetaData('info:Author') || '', date: new Date().toISOString().slice(0, 19) + 'Z' };
  src.bake(true, true);
  // Drawing every page anew puts all fonts into the file, also those the original only names
  const b = new mupdf.Buffer(), w = new mupdf.DocumentWriter(b, 'pdf', 'compress'); for (let i = 0; i < n; i++) { ctx.progress(i / n * 0.8, 'Page ' + (i + 1)); const pg = src.loadPage(i), [x0, y0, x1, y1] = pg.getBounds(), dev = w.beginPage([0, 0, x1 - x0, y1 - y0]); pg.run(dev, [1, 0, 0, 1, -x0, -y0]); w.endPage(); } w.close();
  const d = fromBytes(b.asUint8Array()), root = d.getTrailer().get('Root'), icc = await P.asset('srgb.icc');
  const prof = d.addStream(icc, {}); prof.put('N', 3); const oi = d.addObject({}); oi.put('Type', d.newName('OutputIntent')); oi.put('S', d.newName('GTS_PDFA1')); oi.put('OutputConditionIdentifier', d.newString('sRGB')); oi.put('Info', d.newString('sRGB IEC61966-2.1')); oi.put('DestOutputProfile', prof); const a = d.newArray(); a.push(oi); root.put('OutputIntents', a);
  const m = d.addRawStream(utf8(xmp(part, meta)), {}); m.put('Type', d.newName('Metadata')); m.put('Subtype', d.newName('XML')); root.put('Metadata', m);
  fixFonts(d); for (const o of eachStream(d)) if (nameOf(o.get('Subtype')) === 'Image' && o.get('Interpolate').isBoolean()) o.put('Interpolate', false);
  const cmyk = [...eachStream(d)].some(o => nameOf(o.get('ColorSpace')) === 'DeviceCMYK'); d.getTrailer().delete('Info'); d.getTrailer().put('ID', d.newArray()); const id = d.newByteString([...crypto.getRandomValues(new Uint8Array(16))]); d.getTrailer().get('ID').push(id); d.getTrailer().get('ID').push(id);
  if (cmyk) ctx.note('This file uses print colours (CMYK). Some checkers may want a print colour profile.');
  await save(ctx, d, 'PDF-A', 'garbage=2,compress,regenerate-id=no');
}
// What the PDF/A rules ask of fonts beyond being in the file
function fixFonts(d) { for (let i = 1, n = d.countObjects(); i < n; i++) { let o; try { o = d.newIndirect(i); if (!o.isDictionary() || nameOf(o.get('Type')) !== 'Font') continue; } catch { continue; } if (nameOf(o.get('Subtype')) === 'CIDFontType2' && o.get('CIDToGIDMap').isNull()) o.put('CIDToGIDMap', d.newName('Identity')); } }

// ---- forms

// The script a field runs when something changes (C) or is shown (F)
const script = (o, k) => { for (let i = 0, f = o; i < 20 && f.isDictionary(); i++, f = f.get('Parent')) { const a = f.get('AA'), j = a.isDictionary() && a.get(k).isDictionary() ? a.get(k).get('JS') : null; if (j?.isString()) return j.asString(); if (j?.isStream()) return new TextDecoder().decode(j.readStream().asUint8Array()); } return ''; };
export function fields(doc) {
  const out = []; for (let i = 0, n = doc.countPages(); i < n; i++) { const pg = doc.loadPage(i), [w, h] = pageSize(pg); pg.getWidgets().forEach((f, k) => { const r = f.getBounds(); out.push({ page: i, index: k, name: f.getName(), label: f.getLabel(), kind: f.isCheckbox() ? 'check' : f.isRadioButton() ? 'radio' : f.isChoice() ? 'choice' : f.isText() ? 'text' : f.getFieldType(), value: f.isCheckbox() || f.isRadioButton() ? nameOf(f.getObject().get('AS')) !== 'Off' && nameOf(f.getObject().get('AS')) !== '' : f.getValue(), options: f.isChoice() ? f.getOptions() : null, multiline: f.isMultiline(), readOnly: f.isReadOnly(), ...(f.isText() ? { calc: readCalc(script(f.getObject(), 'C')), format: readFormat(script(f.getObject(), 'F')) } : {}), x: r[0] / w, y: r[1] / h, w: (r[2] - r[0]) / w, h: (r[3] - r[1]) / h }); }); } return out;
}
const FORMFONT = /^[\x09\x0a\x0d\x20-\x7e\xa0-\xff]*$/;
export async function form(ctx) {
  const { opt } = ctx;
  if (opt.create?.length) {
    const L = await lib(import('pdf-lib')), d = await L.PDFDocument.load(await ctx.P.read(ctx.file)), f = d.getForm(), used = new Set(f.getFields().map(x => x.getName())), font = await d.embedFont(L.StandardFonts.Helvetica), pages = d.getPages(), calcs = [];
    for (const [k, c] of opt.create.entries()) { let name = (c.name || `${c.kind} ${k + 1}`).replace(/\./g, ' '), i = 2; const b = name; while (used.has(name)) name = `${b} ${i++}`; used.add(name); const pg = pages[c.page], { width: W, height: H } = pg.getSize(), r = { x: c.x * W, y: H - (c.y + c.h) * H, width: c.w * W, height: c.h * H, borderWidth: 0.7, borderColor: L.rgb(.45, .5, .6), backgroundColor: L.rgb(.96, .97, 1), font }; if (c.kind === 'sign') { const X = d.context, box = [r.x, r.y, r.x + r.width, r.y + r.height], look = X.register(X.stream(`.96 .97 1 rg .45 .5 .6 RG .7 w [4 3] 0 d .35 .35 ${(r.width - .7).toFixed(2)} ${(r.height - .7).toFixed(2)} re B`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, r.width, r.height] })), w = X.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', F: 4, Rect: box, P: pg.ref, AP: { N: look } }); w.set(L.PDFName.of('T'), L.PDFHexString.fromText(name)); const ref = X.register(w); pg.node.addAnnot(ref); f.acroForm.addField(ref); } else if (c.kind === 'check') { const s = Math.min(r.width, r.height); f.createCheckBox(name).addToPage(pg, { ...r, width: s, height: s }); } else if (c.kind === 'choice') { const x = f.createDropdown(name); x.setOptions(String(c.options || 'Option 1\nOption 2').split('\n').map(s => s.trim()).filter(Boolean)); x.addToPage(pg, r); } else { const x = f.createTextField(name), js = s => ({ S: 'JavaScript', JS: L.PDFHexString.fromText(s) }), dec = clamp(Math.round(+(c.decimals ?? 2)), 0, 8); if (r.height > 34 && !['number', 'calc', 'date'].includes(c.kind)) x.enableMultiline(); x.addToPage(pg, r); x.setFontSize(clamp(r.height * 0.6, 8, 12)); if (['number', 'calc'].includes(c.kind)) { const a = { F: js(formatJs(dec, c.currency)), K: js(formatJs(dec, c.currency).replace('_Format', '_Keystroke')) }; if (c.kind === 'calc') { a.C = js(toJs(c.formula || '')); calcs.push({ name, ref: x.ref, uses: namesIn(parse(c.formula || '')) }); x.enableReadOnly(); } x.acroField.dict.set(L.PDFName.of('AA'), d.context.obj(a)); } if (c.kind === 'date') x.acroField.dict.set(L.PDFName.of('AA'), d.context.obj({ F: js('AFDate_FormatEx("yyyy-mm-dd");'), K: js('AFDate_KeystrokeEx("yyyy-mm-dd");') })); } }
    // Results that other results need come first
    if (calcs.length) { for (const c of calcs) for (const u of c.uses) if (!used.has(u)) fail(`The formula of "${c.name}" uses "${u}", but no field has this name.`); const order = [], add = (c, deep) => { if (order.includes(c)) return; if (deep > calcs.length) fail('Two formulas need each other, so neither can be worked out.'); for (const o of calcs) if (o !== c && c.uses.includes(o.name)) add(o, deep + 1); order.push(c); }; calcs.forEach(c => { if (c.uses.includes(c.name)) fail(`The formula of "${c.name}" uses itself.`); add(c, 0); }); f.acroForm.dict.set(L.PDFName.of('CO'), d.context.obj(order.map(c => c.ref))); }
    return ctx.P.write(await ctx.out('form', 'pdf'), await d.save());
  }
  const d = await openPdf(ctx), vals = [...(opt.values || [])], over = [], know = fields(d), key = v => v.page + ':' + v.index, meta = new Map(know.map(f => [key(f), f]));
  // Calculated fields follow the answers
  if (vals.length && know.some(f => f.calc)) { const now = new Map(know.map(f => [f.name, typeof f.value === 'string' ? f.value : ''])); for (const v of vals) if (v.kind === 'text' || v.kind === 'choice') now.set(meta.get(key(v))?.name, String(v.value)); const res = recalc(know, now); for (const f of know) if (f.calc && res.has(f.name)) { const old = vals.findIndex(v => key(v) === key(f)); if (old >= 0) vals.splice(old, 1); vals.push({ page: f.page, index: f.index, kind: 'text', value: res.get(f.name) }); } }
  for (const v of vals) { const pg = d.loadPage(v.page), f = pg.getWidgets()[v.index], raw = String(v.value), fmt = v.kind === 'text' ? meta.get(key(v))?.format : null, t = fmt && /\d|[۰-۹٠-٩]/.test(raw) ? show(value(raw, meta.get(key(v)).calc ? null : fmt), fmt) : raw; if (!f) continue; if (v.kind === 'check' || v.kind === 'radio') { const on = !['Off', ''].includes(nameOf(f.getObject().get('AS'))); if (on !== !!v.value) f.toggle(); } else if (v.kind === 'choice') f.setChoiceValue(t); else f.setTextValue(FORMFONT.test(t) ? t : ''); f.update(); if (t !== raw) { let o = f.getObject(); while (!o.get('T').isString() && o.get('Parent').isDictionary()) o = o.get('Parent'); o.put('V', d.newString(String(value(raw, meta.get(key(v)).calc ? null : fmt)))); } if (!['check', 'radio'].includes(v.kind) && !FORMFONT.test(t)) over.push({ ...v, t, r: f.getBounds() }); }
  // The built-in form font has only Latin letters. Everything else is drawn by the page printer and becomes the look of the field
  if (over.length) {
    const size = o => [o.r[2] - o.r[0], o.r[3] - o.r[1]], src = fromBytes(await ctx.P.htmlToPdf({ html: overlayDoc(over.map(o => { const [w, h] = size(o), many = d.loadPage(o.page).getWidgets()[o.index].isMultiline(), da = /(\d*\.?\d+)\s+Tf/.exec(String(d.loadPage(o.page).getWidgets()[o.index].getObject().getInheritable('DA'))), fs = +da?.[1] || (many ? 11 : clamp(h * 0.6, 6, 14)); return { w: Math.max(w, 80), h: Math.max(h, 80), html: objectHtml({ type: 'text', x: 3, y: many ? 2 : Math.max(0, (h - fs * 1.25) / 2), w: w - 6, h, text: o.t, size: fs, leading: 1.25, font: 'Arial' }) }; })) })), map = d.newGraftMap();
    over.forEach((o, k) => {
      const f = d.loadPage(o.page).getWidgets()[o.index].getObject(), [w, h] = size(o), so = src.findPage(k), ph = src.loadPage(k).getBounds()[3], c = so.get('Contents'), buf = new mupdf.Buffer(); if (c.isArray()) c.forEach(x => { buf.writeBuffer(x.readStream()); buf.writeLine(''); }); else buf.writeBuffer(c.readStream());
      const x = d.addStream(buf, {}); x.put('Type', d.newName('XObject')); x.put('Subtype', d.newName('Form')); const box = d.newArray(); [0, 0, src.loadPage(k).getBounds()[2], ph].forEach(v => box.push(v)); x.put('BBox', box); x.put('Resources', map.graftObject(so.getInheritable('Resources')));
      const old = o.kind === 'text' ? f.get('AP').get('N') : null, frame = old?.isStream() ? new TextDecoder('latin1').decode(old.readStream().asUint8Array()) : '', ap = d.addStream(`${frame}\n/Tx BMC q 0 0 ${w.toFixed(2)} ${h.toFixed(2)} re W n 1 0 0 1 0 ${(h - ph).toFixed(3)} cm /AbzarF Do Q EMC\n`, {}), res = ownDict(d, old?.isStream() ? old.get('Resources') : null), xo = ownDict(d, res.get('XObject')), bb = d.newArray(); [0, 0, w, h].forEach(v => bb.push(v));
      xo.put('AbzarF', x); res.put('XObject', xo); ap.put('Type', d.newName('XObject')); ap.put('Subtype', d.newName('Form')); ap.put('BBox', bb); ap.put('Resources', res); const n = d.newDictionary(); n.put('N', ap); f.put('AP', n);
      if (o.kind === 'text' && o.t === String(o.value)) { let t = f; while (!t.get('T').isString() && t.get('Parent').isDictionary()) t = t.get('Parent'); t.put('V', d.newString(o.t)); }
    });
  }
  if (opt.flatten) { const re = fromBytes(d.saveToBuffer('garbage=1').asUint8Array()); re.bake(true, true); await save(ctx, re, 'filled'); return; }
  await saveKeep(ctx, d, 'filled');
}
// Places that look like something to fill in: underscores, long lines and small squares
export function suggestFields(doc, i, rules) {
  const pg = doc.loadPage(i), [w, h] = pageSize(pg), out = [], add = (kind, x0, y0, x1, y1) => { if (!out.some(o => Math.abs(o.x * w - x0) < 6 && Math.abs(o.y * h - y0) < 8)) out.push({ page: i, kind, x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h }); };
  for (const l of rules.lines) for (const m of l.text.matchAll(/[_.…]{5,}/g)) { const cs = l.spans.flatMap(s => s.chars || []), a = cs[m.index], b = cs[m.index + m[0].length - 1]; if (a && b) add('text', a[1][0], l.bbox[1] - 2, b[1][2], l.bbox[3]); }
  for (const [x0, y, x1] of rules.rules.h) if (x1 - x0 > 50 && x1 - x0 < w * 0.8 && !rules.rules.v.some(v => Math.abs(v[0] - x0) < 3 && v[1] < y + 2 && v[2] > y - 2)) add('text', x0, y - 16, x1, y);
  for (const l of rules.lines) for (const s of l.spans) for (const [c, b] of s.chars || []) if (/[\u25a1\u2610\u274f\u2751\u25fb]/.test(c)) add('check', b[0], b[1] + (b[3] - b[1]) * 0.15, b[2], b[3] - (b[3] - b[1]) * 0.1);
  // Empty cells beside or under a filled one
  for (const t of analyse({ ...rules, pics: [] }).tables) for (const r of t.rows) if (r.some(c => c?.text)) for (const c of r) if (c && !c.text && c.bbox[2] - c.bbox[0] > 30 && c.bbox[3] - c.bbox[1] > 9 && c.bbox[3] - c.bbox[1] < 120) add('text', c.bbox[0] + 2, c.bbox[1] + 2, c.bbox[2] - 2, c.bbox[3] - 2);
  for (const f of rules.rules.fills) { const [a, b, c, d] = f.bbox, s = c - a; if (s > 6 && s < 20 && Math.abs(s - (d - b)) < 3) add('check', a, b, c, d); }
  return out;
}
export { imagesDoc, pageSize, eachStream, place, digits, PAPER, nameOf, ownDict, UserError };
