// Between PDF and Office, web pages, e-books, fonts and archives.
import * as mupdf from 'mupdf';
import { analyse, bodySize, looseGrid, readPage, pageText } from './layout.js';
import { b64, dataUrl, fromBytes, openDoc, openPdf, pageSize, stampHtml } from './pdf.js';
import { baseName, clamp, dirName, esc, extOf, fail, isRTL, parsePages, stem, text, utf8 } from './core.js';
import { translator, guessLang } from './speech.js';
const escH = esc;

const { Matrix } = mupdf, RGB = mupdf.ColorSpace.DeviceRGB;
const NOTEXT = 'This PDF is a scan: it holds pictures of text, not text. Run OCR on it first.';

function readAll(ctx, d, pages, opt) { const out = []; for (const [k, i] of pages.entries()) { ctx.progress(k / pages.length * 0.6, 'Reading page ' + (i + 1)); out.push(readPage(d.loadPage(i), opt)); } return out; }
// Photos become JPEG, drawings and screenshots stay sharp as PNG. Everything decoded is freed at once: long documents have hundreds of pictures
function pictureOf(img) {
  let px = img.toPixmap(); const cs = px.getColorSpace(); if (!cs?.isRGB() && !cs?.isGray()) { const q = px.convertToColorSpace(RGB); px.destroy(); px = q; }
  try {
    if (!px.getAlpha() && px.getWidth() * px.getHeight() > 40000) { const d = px.getPixels(), n = px.getNumberOfComponents(), step = Math.max(1, Math.floor(d.length / n / 8000)) * n, seen = new Set(); let k = 0; for (let i = 0; i + n <= d.length; i += step, k++) seen.add(n === 1 ? d[i] : d[i] << 16 | d[i + 1] << 8 | d[i + 2]); if (seen.size > (n === 1 ? 200 : k * 0.3)) return { type: 'jpg', data: px.asJPEG(90, false) }; }
    return { type: 'png', data: px.asPNG() };
  } finally { px.destroy(); }
}

// ---- PDF -> Word

export async function pdfToWord(ctx) {
  const { P, opt, file } = ctx, d = await openPdf(ctx), pages = parsePages(opt.pages, d.countPages());
  if (opt.engine !== 'own' && pages.length === d.countPages() && !isRTL(pages.slice(0, 4).map(i => pageText(d.loadPage(i))).join(' '))) { // Word turns a PDF into an editable document best, but it breaks Persian and Arabic
    ctx.progress(0.1, 'Converting with Microsoft Word'); const out = ctx.tmp('docx'); if (await P.office('pdf2docx', file, out)) { await P.write(await ctx.out('', 'docx'), await P.read(out)); ctx.note('Converted with Microsoft Word'); return; }
  }
  const pgs = readAll(ctx, d, pages), body = bodySize(pgs), an = pgs.map(p => analyse(p, body)); if (!an.some(a => a.items.some(i => i.type !== 'image'))) fail(NOTEXT);
  await P.write(await ctx.out('', 'docx'), await buildDocx(ctx, an, body));
}
async function buildDocx(ctx, an, body) {
  const D = await import('docx'), tw = pt => Math.round(pt * 20), hf = pt => Math.max(4, Math.round(pt * 2));
  const run = s => { const rtl = isRTL(s.text); return new D.TextRun({ text: s.text.replace(/[\x00-\x08\x0b-\x1f]/g, ''), bold: s.bold, italics: s.italic, size: hf(s.size), sizeComplexScript: hf(s.size), boldComplexScript: s.bold, color: s.color === '#000000' ? undefined : s.color.slice(1), font: fontFor(s), rightToLeft: rtl || undefined }); };
  const AL = { left: D.AlignmentType.LEFT, center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT, justify: D.AlignmentType.BOTH }, H = [null, D.HeadingLevel.HEADING_1, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3];
  const para = (q, before = 0, w) => new D.Paragraph({ children: (q.list ? trimStart(q.spans, q.list.len) : q.spans).map(run), bidirectional: q.rtl || undefined, heading: H[q.level] || undefined,
    // In a right to left paragraph Word's "left" means the start, which is the right side
    alignment: q.rtl ? (q.align === 'center' ? AL.center : q.align === 'justify' ? AL.justify : AL.left) : AL[q.align], spacing: { before: tw(clamp(before, 0, 40)), after: 0, line: 252 }, numbering: q.list ? { reference: q.list.ordered ? 'num' : 'dot', level: 0, instance: q.list.group } : undefined, indent: !q.list && q.align === 'left' && q.indent > 12 && q.indent < (w || 400) * 0.4 ? { left: tw(q.indent) } : undefined });
  let group = 0, prev = null; const sections = [];
  for (const [pi, a] of an.entries()) {
    ctx.progress(0.6 + 0.35 * pi / an.length, 'Writing page ' + (pi + 1)); const m = [clamp(a.margins[0], 28, 110), clamp(a.margins[1], 28, 110)], kids = []; let y = null, cols = 0; const parts = [];
    for (const it of a.items) {
      const c = it.col ? 2 : 1; if (cols && c !== cols) { parts.push([cols, kids.splice(0)]); y = null; } cols = c; const gap = y == null ? 0 : it.bbox[1] - y;
      if (it.type === 'p') { if (it.list) { if (!prev?.list || prev.list.ordered !== it.list.ordered) group++; it.list.group = group; } kids.push(para(it, gap > 0 ? gap : 0, a.W)); prev = it; }
      else if (it.type === 'image') { const w = Math.min(it.bbox[2] - it.bbox[0], a.W - m[0] - m[1]), s = w / (it.bbox[2] - it.bbox[0]), h = (it.bbox[3] - it.bbox[1]) * s; try { kids.push(new D.Paragraph({ alignment: Math.abs((it.bbox[0] + it.bbox[2]) / 2 - a.W / 2) < 20 ? AL.center : AL.left, children: [new D.ImageRun({ ...pictureOf(it.image), transformation: { width: Math.round(w * 96 / 72), height: Math.round(Math.min(h, a.H - 80) * 96 / 72) } })] })); } catch { /* picture in an unreadable format */ } }
      else kids.push(tableOf(D, it, para, run, tw), new D.Paragraph({ children: [], spacing: { before: 0, after: 0, line: 120 } }));
      y = it.bbox[3];
    }
    parts.push([cols || 1, kids]); const land = a.W > a.H;
    parts.forEach(([c, children], k) => sections.push({ properties: { type: k ? D.SectionType.CONTINUOUS : D.SectionType.NEXT_PAGE, column: c > 1 ? { count: 2, space: 400 } : undefined, page: { size: { width: tw(land ? a.H : a.W), height: tw(land ? a.W : a.H), orientation: land ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: { left: tw(m[0]), right: tw(m[1]), top: tw(clamp(a.items[0]?.bbox[1] ?? 56, 28, 90)), bottom: tw(36) } } }, children: children.length ? children : [new D.Paragraph('')] }));
  }
  const level = (format, text) => [{ level: 0, format, text, alignment: AL.left, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }];
  const doc = new D.Document({ creator: 'Abzar', styles: { default: { document: { run: { font: 'Arial', size: hf(body) } }, ...Object.fromEntries([1, 2, 3].map(k => ['heading' + k, { run: { color: '000000' }, paragraph: { spacing: { before: 120, after: 40 } } }])) } }, numbering: { config: [{ reference: 'dot', levels: level(D.LevelFormat.BULLET, '•') }, { reference: 'num', levels: level(D.LevelFormat.DECIMAL, '%1.') }] }, sections });
  return new Uint8Array(await (await D.Packer.toBlob(doc)).arrayBuffer());
}
const trimStart = (spans, n) => { const o = []; for (const s of spans) { if (n >= s.text.length) { n -= s.text.length; continue; } o.push({ ...s, text: s.text.slice(n) }); n = 0; } return o; };
const fontFor = s => { const f = s.font.split(/[-,]/)[0]; if (/times|roman|cmr|nimbusrom|serif(?!.*sans)/i.test(f) && !/sans/i.test(f)) return 'Times New Roman'; if (s.mono || /courier|mono|consol/i.test(f)) return 'Courier New'; if (/arial|helvet|nimbussan/i.test(f)) return 'Arial'; const m = /^(Calibri|Cambria|Georgia|Verdana|Tahoma|Garamond|Segoe|Vazir\w*|IRANSans\w*|B ?\w+|Roboto|OpenSans|Lato)/i.exec(f); return m ? f.replace(/(MT|PS)+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2') : s.serif ? 'Times New Roman' : 'Arial'; };
function tableOf(D, t, para, run, tw) {
  const line = { style: D.BorderStyle.SINGLE, size: 4, color: '808080' }, total = t.bbox[2] - t.bbox[0], rtl = t.rows.flat().filter(c => c && isRTL(c.text)).length > t.rows.flat().filter(Boolean).length / 2;
  return new D.Table({ width: { size: tw(total), type: D.WidthType.DXA }, visuallyRightToLeft: rtl || undefined, columnWidths: t.xs.slice(1).map((x, i) => tw(x - t.xs[i])), layout: D.TableLayoutType.FIXED, borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line },
    rows: t.rows.map((r, i) => { const cells = (rtl ? [...r].reverse() : r).filter(Boolean).map(c => new D.TableCell({ columnSpan: c.colspan > 1 ? c.colspan : undefined, rowSpan: c.rowspan > 1 ? c.rowspan : undefined, shading: c.fill ? { fill: c.fill.slice(1), type: D.ShadingType.CLEAR, color: 'auto' } : undefined, margins: { left: 80, right: 80, top: 30, bottom: 30 }, children: [new D.Paragraph({ children: c.spans.map(run), bidirectional: isRTL(c.text) || undefined })] })); return new D.TableRow({ height: { value: tw(t.ys[i + 1] - t.ys[i]) * 0.9 | 0, rule: D.HeightRule.ATLEAST }, children: cells.length ? cells : [new D.TableCell({ children: [new D.Paragraph('')] })] }); }) });
}
export async function textToDocx(t) {
  const D = await import('docx'); const doc = new D.Document({ creator: 'Abzar', sections: [{ children: t.replace(/^\ufeff/, '').split('\n').map(l => { const r = isRTL(l); return new D.Paragraph({ bidirectional: r || undefined, spacing: { after: 120 }, children: [new D.TextRun({ text: l, font: r ? 'Tahoma' : 'Arial', size: 24, sizeComplexScript: 24, rightToLeft: r || undefined })] }); }) }] });
  return new Uint8Array(await (await D.Packer.toBlob(doc)).arrayBuffer());
}

// ---- PDF -> PowerPoint: the page without its text as the background, the text on top as boxes that can be edited

export async function pdfToPpt(ctx) {
  const { P, opt } = ctx, d = await openPdf(ctx), pages = parsePages(opt.pages, d.countPages()), Pptx = (await import('pptxgenjs')).default, x = new Pptx(), pgs = readAll(ctx, d, pages, { vectors: false, images: false }), body = bodySize(pgs), [W, H] = [pgs[0].W, pgs[0].H];
  x.defineLayout({ name: 'P', width: W / 72, height: H / 72 }); x.layout = 'P'; x.author = 'Abzar';
  const clean = fromBytes(await P.read(ctx.file)); if (ctx.opt.password) clean.authenticatePassword(ctx.opt.password);
  for (const [k, i] of pages.entries()) {
    ctx.progress(0.6 + 0.35 * k / pages.length, 'Writing slide ' + (k + 1)); const pg = pgs[k], s = x.addSlide(), f = Math.min(W / pg.W, H / pg.H), cp = clean.loadPage(i), hasText = pg.lines.length > 0;
    if (hasText) { cp.createAnnotation('Redact').setRect([-5, -5, pg.W + 5, pg.H + 5]); cp.applyRedactions(false, 0, 0, 0); }
    const z = 2 * Math.min(1, 1400 / Math.max(pg.W, pg.H)) * 1.2, bg = clean.loadPage(i).toPixmap([z, 0, 0, z, 0, 0], RGB, false, true), px = bg.getPixels(); let blank = true; for (let j = 0; j < px.length; j += 97) if (px[j] < 250) { blank = false; break; }
    if (!blank) s.addImage({ data: 'data:image/png;base64,' + b64(bg.asPNG()), x: 0, y: 0, w: pg.W * f / 72, h: pg.H * f / 72 }); bg.destroy();
    for (const q of analyse({ ...pg, rules: { h: [], v: [], fills: [] } }, body).items) if (q.type === 'p') {
      const [a, b, c, e] = q.bbox, w = Math.min(pg.W - a, (c - a) * 1.06 + 6), extra = q.rtl ? w - (c - a) : 0;
      s.addText(q.spans.map(r => ({ text: r.text, options: { fontSize: +(r.size * f).toFixed(1), bold: r.bold, italic: r.italic, color: r.color.slice(1), fontFace: q.rtl ? 'Tahoma' : fontFor(r) } })), { x: (a - extra) * f / 72, y: (b - 1) * f / 72, w: w * f / 72, h: (e - b + 2) * f / 72, margin: 0, valign: 'top', align: q.align === 'justify' ? 'justify' : q.align, rtlMode: q.rtl || undefined, fit: 'none', wrap: q.lines.length > 1 });
    }
  }
  await P.write(await ctx.out('', 'pptx'), new Uint8Array(await x.write({ outputType: 'arraybuffer' })));
}

// ---- PDF -> Excel

const number = s => { const t = s.trim().replace(/[۰-۹]/g, c => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/٫/g, '.').replace(/[٬,]/g, ''); const m = /^\(?([-+−]?)[$€£]?\s*(\d+(?:\.\d+)?)\)?(%?)$/.exec(t); if (!m || (/^0\d/.test(m[2]) && !m[2].includes('.')) || m[2].length > 15) return null; const v = +m[2] * (/[-−]/.test(m[1]) || /^\(.*\)$/.test(t) ? -1 : 1); return m[3] ? { v: v / 100, f: '0.##%' } : { v }; };
export async function pdfToExcel(ctx) {
  const { P, opt } = ctx, d = await openPdf(ctx), pages = parsePages(opt.pages, d.countPages()), X = (await import('exceljs')).default, wb = new X.Workbook(), pgs = readAll(ctx, d, pages, { images: false }), body = bodySize(pgs); let tables = 0, one = null, row = 1;
  if (!pgs.some(p => p.lines.length)) fail(NOTEXT);
  const put = (ws, r, c, s) => { const cell = ws.getCell(r, c), n = number(s); if (n) { cell.value = n.v; if (n.f) cell.numFmt = n.f; } else cell.value = s; cell.alignment = { vertical: 'top', wrapText: s.length > 60, readingOrder: isRTL(s) ? 'rtl' : undefined }; return cell; };
  const sheet = name => { if (opt.sheets === 'one') return one ||= wb.addWorksheet('PDF'); row = 1; return wb.addWorksheet(name); };
  for (const [k, pg] of pgs.entries()) {
    const a = analyse(pg, body), name = 'Page ' + (pages[k] + 1); let ws = null;
    if (opt.what !== 'all') for (const t of a.tables) {
      tables++; ws = sheet(opt.sheets === 'one' ? '' : `${name}${a.tables.length > 1 ? ' table ' + (a.tables.indexOf(t) + 1) : ''}`); const thin = { style: 'thin', color: { argb: 'FFB0B0B0' } };
      t.rows.forEach((r, i) => r.forEach((c, j) => { if (!c) return; const cell = put(ws, row + i, j + 1, c.text); cell.border = { top: thin, bottom: thin, left: thin, right: thin }; if (c.spans.length && c.spans.every(s => s.bold || !s.text.trim())) cell.font = { bold: true }; if (c.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + c.fill.slice(1).toUpperCase() } }; if (c.colspan > 1 || c.rowspan > 1) try { ws.mergeCells(row + i, j + 1, row + i + c.rowspan - 1, j + c.colspan); } catch { /* overlapping frames */ } }));
      t.xs.slice(1).forEach((x, i) => { const col = ws.getColumn(i + 1); col.width = Math.max(col.width || 0, clamp((x - t.xs[i]) / 5.2, 8, 60)); }); row += t.rows.length + 1;
    }
    if (!ws && (opt.what === 'all' || opt.what !== 'tables')) { const g = looseGrid(pg); if (g.length) { ws = sheet(name); g.forEach((r, i) => r.forEach((s, j) => { if (s) put(ws, row + i, j + 1, s); })); (g[0] || []).forEach((_, j) => { const col = ws.getColumn(j + 1); col.width = Math.max(col.width || 0, clamp(Math.max(...g.map(r => r[j].length)) + 2, 8, 60)); }); row += g.length + 1; } }
  }
  if (!wb.worksheets.length) fail('No tables with lines were found. Choose "Everything" to get all the text in columns.');
  ctx.note(tables ? `${tables} table${tables === 1 ? '' : 's'} found` : 'No tables with lines were found, so the text was put in columns as it stands on the page.');
  await P.write(await ctx.out('', 'xlsx'), new Uint8Array(await wb.xlsx.writeBuffer()));
}

// ---- PDF -> Markdown, HTML, text

const mdEsc = s => s.replace(/([\\`*_\[\]<>|#])/g, '\\$1');
const mdSpans = (spans, plain) => { let s = ''; for (const x of spans) { const t = mdEsc(x.text), m = plain ? '' : x.bold && x.italic ? '***' : x.bold ? '**' : x.italic ? '*' : ''; if (!m || !t.trim()) { s += t; continue; } const [, a, b, c] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t); s += a + m + b + m + c; } return s.replace(/\*\*(\s*)\*\*/g, '$1').trim(); };
export async function pdfToMarkdown(ctx) {
  const { P, opt } = ctx, d = await openPdf(ctx), pages = parsePages(opt.pages, d.countPages()), pgs = readAll(ctx, d, pages, { images: !!opt.images }), body = bodySize(pgs), an = pgs.map(p => analyse(p, body)); let md = '', n = 0; const dir = opt.images && an.some(a => a.items.some(i => i.type === 'image')) ? await ctx.outDir('') : null;
  // Lines that repeat at the edge of every page are headers and footers
  const seen = new Map(); an.forEach(a => new Set(a.items.filter(i => i.type === 'p' && (i.bbox[3] < a.H * 0.09 || i.bbox[1] > a.H * 0.92)).map(i => i.text.replace(/\d+/g, '#'))).forEach(t => seen.set(t, (seen.get(t) || 0) + 1)));
  for (const a of an) for (const i of a.items) {
    if (i.type === 'p') { const edge = i.bbox[3] < a.H * 0.09 || i.bbox[1] > a.H * 0.92; if (edge && (/^\W*\d+\W*$/.test(i.text) || an.length > 2 && seen.get(i.text.replace(/\d+/g, '#')) > an.length / 2)) continue; md += i.level ? `${'#'.repeat(i.level)} ${mdSpans(i.spans, true)}\n\n` : i.list ? `${i.list.ordered ? (/\d/.test(i.list.mark) ? i.list.mark.replace(/[()]/g, '').replace(/[.)]?$/, '.') : '1.') : '-'} ${mdSpans(trimStart(i.spans, i.list.len))}\n` : `${mdSpans(i.spans)}\n\n`; }
    else if (i.type === 'table') { const C = i.xs.length - 1, line = r => '| ' + r.join(' | ') + ' |\n'; i.rows.forEach((r, k) => { md += line(Array.from({ length: C }, (_, j) => r[j] ? mdSpans(r[j].spans, k === 0).replace(/\n/g, ' ') : '')); if (!k) md += line(Array(C).fill('---')); }); md += '\n'; }
    else if (dir) { try { const q = pictureOf(i.image), f = `picture-${++n}.${q.type}`; await P.write(`${dir}/${f}`, q.data); md += `![](${f})\n\n`; } catch { /* unreadable */ } }
  }
  md = md.replace(/(\n(?:-|\d+\.) .*\n)(?!(?:-|\d+\.) |\n)/g, '$1\n').replace(/\n{3,}/g, '\n\n').trim(); if (!md) fail(NOTEXT);
  await P.write(dir ? `${dir}/${stem(ctx.file)}.md` : await ctx.out('', 'md'), utf8(md + '\n'));
}
export async function pdfToHtml(ctx) {
  const { P, opt } = ctx, d = await openPdf(ctx), pages = parsePages(opt.pages, d.countPages());
  if (opt.format === 'txt') { const t = pages.map(i => pageText(d.loadPage(i))).join('\n\n'); if (!t.trim()) fail(NOTEXT); return P.write(await ctx.out('', 'txt'), utf8('\ufeff' + t)); }
  if (opt.look === 'flow') { const pgs = readAll(ctx, d, pages), body = bodySize(pgs), docx = await buildDocx(ctx, pgs.map(p => analyse(p, body)), body), r = await pandoc(P, { from: 'docx', to: 'html5', standalone: true, 'embed-resources': true, metadata: { title: stem(ctx.file) } }, null, { 'in.docx': docx }, 'in.docx'); return P.write(await ctx.out('', 'html'), utf8(r.stdout)); }
  const parts = pages.map((i, k) => { ctx.progress(k / pages.length); const pg = d.loadPage(i); return pg.toStructuredText('preserve-images,preserve-ligatures').asHTML(k + 1); });
  await P.write(await ctx.out('', 'html'), utf8(`<!doctype html><html><head><meta charset="utf-8"><title>${escH(stem(ctx.file))}</title><style>body{background:#eee;margin:0;padding:16px 0}body>div{background:#fff;margin:16px auto;position:relative;box-shadow:0 1px 6px #0003;overflow:hidden}p{margin:0;white-space:pre;position:absolute}</style></head><body>${parts.join('\n')}</body></html>`));
}

// ---- anything -> PDF

const WORD = ['doc', 'docx', 'docm', 'rtf', 'odt', 'dot', 'dotx'], EXCEL = ['xls', 'xlsx', 'xlsm', 'xlsb', 'xltx', 'ods', 'csv'], PPT = ['ppt', 'pptx', 'pptm', 'pps', 'ppsx', 'potx', 'odp'], OWN = ['docx', 'rtf', 'odt', 'xlsx', 'xlsm', 'csv', 'pptx'];
export async function officeToPdf(ctx) { await ctx.P.write(await ctx.out('', 'pdf'), await toPdfBytes(ctx, ctx.file)); }
export async function toPdfBytes(ctx, file) {
  const { P } = ctx; let e = extOf(file); const kind = WORD.includes(e) ? 'word' : EXCEL.includes(e) ? 'excel' : PPT.includes(e) ? 'ppt' : ''; if (!kind) fail(`I can't read .${e} files here.`);
  ctx.progress(0.1, 'Converting'); const out = ctx.tmp('pdf'), via = ctx.opt.engine === 'own' ? null : await P.office(kind, file, out); if (via) { ctx.note('Converted with ' + via); return P.read(out); }
  ctx.note('Converted with the built-in reader. With Microsoft Office or the free LibreOffice installed, the result looks closer to the original.');
  if (!OWN.includes(e)) { const to = { word: 'docx', excel: 'xlsx', ppt: 'pptx' }[kind], t = ctx.tmp(to); await P.write(t, await P.modern(await P.read(file), e, to)); file = t; e = to; }
  if (kind === 'word' && e === 'docx') return P.htmlToPdf({ render: 'docx', data: await P.read(file) });
  if (kind === 'ppt' && e === 'pptx') return P.htmlToPdf({ render: 'pptx', data: await P.read(file) });
  if (kind === 'word' && ['rtf', 'odt'].includes(e)) return P.htmlToPdf({ html: page((await pandoc(P, { from: e, to: 'html5', 'embed-resources': true, standalone: true, metadata: { title: ' ' } }, null, { ['in.' + e]: await P.read(file) }, 'in.' + e)).stdout), size: 'a4', margin: 18 });
  if (kind === 'excel' && ['xlsx', 'xlsm', 'csv'].includes(e)) return P.htmlToPdf({ html: await sheetHtml(ctx, file), size: 'a4', margin: 10, landscape: true });
  fail(`I can't read .${e} files here.`);
}
export async function workbook(P, file) {
  const X = (await import('exceljs')).default, wb = new X.Workbook(), b = await P.read(file);
  if (extOf(file) === 'csv') { const ws = wb.addWorksheet('Sheet'); csv(text(b)).forEach(r => ws.addRow(r)); } else await wb.xlsx.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); return wb;
}
export function csv(s) { s = s.replace(/^\ufeff/, ''); const head = s.split('\n')[0], sep = [',', ';', '\t', '|'].map(c => [head.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1], rows = [[]]; let f = '', q = false; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"' && !f) q = true; else if (c === sep) { rows[rows.length - 1].push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; rows[rows.length - 1].push(f); f = ''; rows.push([]); } else f += c; } if (f || rows[rows.length - 1].length) rows[rows.length - 1].push(f); return rows.filter(r => r.some(x => x !== '')); }
// A number the way the sheet shows it: the common formats, not every last one
export function showNumber(x) {
  const raw = x.value?.result !== undefined ? x.value.result : x.value, f = String(x.numFmt || '').split(';')[0].replace(/\[[^\]]*\]|"([^"]*)"|\\(.)|_.|\*./g, (m, a, b) => a ?? b ?? ''); if (raw instanceof Date) return raw.toISOString().slice(0, 10); if (typeof raw !== 'number') return raw?.error || (raw !== x.value ? String(raw ?? '') : x.text);
  const p = /%/.test(f), m = /[#0,]*[#0]\.?([#0]*)/.exec(f); if (!m || /[ymdhs]/i.test(f) || /^general$/i.test(f)) return String(+raw.toPrecision(12)); if (/E\+/i.test(f)) return raw.toExponential(m[1].length); const min = (m[1].match(/0/g) || []).length;
  return f.slice(0, m.index) + (raw * (p ? 100 : 1)).toLocaleString('en-US', { useGrouping: /,/.test(m[0]), minimumFractionDigits: min, maximumFractionDigits: m[1].length }) + f.slice(m.index + m[0].length);
}
async function sheetHtml(ctx, file) {
  const wb = await workbook(ctx.P, file), col = c => c?.argb && c.argb.length === 8 ? '#' + c.argb.slice(2) : ''; let h = '';
  for (const ws of wb.worksheets) {
    if (ws.state && ws.state !== 'visible') continue; const skip = new Set(), span = {}; for (const m of ws.model.merges || []) { const [a, b] = m.split(':').map(x => ws.getCell(x)); span[a.address] = [b.row - a.row + 1, b.col - a.col + 1]; for (let r = a.row; r <= b.row; r++) for (let c = a.col; c <= b.col; c++) if (r !== a.row || c !== a.col) skip.add(r + ',' + c); }
    h += `<h2>${esc(ws.name)}</h2><table dir="${ws.views?.[0]?.rightToLeft ? 'rtl' : 'ltr'}">`; const C = ws.actualColumnCount ? ws.columnCount : 0;
    for (let r = 1; r <= ws.rowCount; r++) { h += '<tr>'; for (let c = 1; c <= C; c++) { if (skip.has(r + ',' + c)) continue; const x = ws.getCell(r, c), f = x.font || {}, bg = x.fill?.fgColor && x.fill.pattern !== 'none' ? col(x.fill.fgColor) : '', sp = span[x.address]; let v = ''; try { v = x.value instanceof Date ? x.value.toISOString().slice(0, 10) : showNumber(x); } catch { v = ''; } h += `<td${sp ? ` rowspan="${sp[0]}" colspan="${sp[1]}"` : ''} style="${f.bold ? 'font-weight:700;' : ''}${f.italic ? 'font-style:italic;' : ''}${col(f.color) ? `color:${col(f.color)};` : ''}${bg ? `background:${bg};` : ''}text-align:${x.alignment?.horizontal || (typeof x.value === 'number' ? 'right' : 'start')}">${esc(v ?? '')}</td>`; } h += '</tr>'; } h += '</table>';
  }
  return page(h);
}
const page = body => /<html/i.test(body) ? body : `<!doctype html><meta charset="utf-8"><style>body{font:11pt/1.45 Arial,Tahoma,sans-serif;color:#111}table{border-collapse:collapse;font-size:9pt}td,th{border:1px solid #bbb;padding:3px 6px;vertical-align:top}h2{font-size:12pt;margin:12pt 0 6pt}tr{break-inside:avoid}img{max-width:100%}pre{white-space:pre-wrap}</style><body>${body}`;

export async function htmlToPdf(ctx) {
  const { P, opt } = ctx, o = { size: opt.size || 'a4', margin: +(opt.margin ?? 10), landscape: opt.orientation === 'landscape', background: opt.background !== false, single: opt.size === 'single' };
  // One long page: printing can need a little more height than the screen
  const long = async a => { for (const k of a.single ? [1, 1.12, 1.35, 1.8] : [0]) { const b = await P.htmlToPdf({ ...a, single: k }); if (!k || k > 1.7 || openDoc(b).countPages() === 1) return b; } };
  let url = String(opt.url || '').trim(); if (ctx.file) return P.write(await ctx.out('', 'pdf'), await long({ file: ctx.file, ...o }));
  if (!url) fail('Write the address of a web page, or add an HTML file.'); if (!/^https?:\/\//i.test(url)) url = 'https://' + url; let u; try { u = new URL(url); } catch { fail('This is not a web address.'); }
  ctx.progress(0.2, 'Loading the page'); const b = await long({ url: u.href, ...o }); await P.write(await ctx.out('', 'pdf', (u.hostname + u.pathname).replace(/^www\./, '').replace(/[^\p{L}\p{N}.-]+/gu, ' ').trim().slice(0, 80) + '.x'), b);
}

// ---- documents and e-books, through Pandoc

export async function pandoc(P, options, stdin, files = {}, input) {
  const { convert } = await P.module('pandoc'), f = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : new Blob([v])]));
  const r = await convert({ ...options, ...(input ? { 'input-files': [input] } : {}) }, stdin, f); if (r.stderr && /error|couldn't|unknown/i.test(r.stderr) && !r.stdout && !r.files?.[options['output-file']]) throw new Error(r.stderr.slice(0, 400)); return r;
}
const FROM = { docx: 'docx', odt: 'odt', rtf: 'rtf', html: 'html', htm: 'html', md: 'markdown', markdown: 'markdown', txt: 'plain', epub: 'epub', fb2: 'fb2', tex: 'latex', rst: 'rst', ipynb: 'ipynb', org: 'org', csv: 'csv', tsv: 'tsv', pptx: 'pptx', xlsx: 'xlsx', typ: 'typst', wiki: 'mediawiki' };
const TO = { docx: 'docx', odt: 'odt', rtf: 'rtf', html: 'html5', md: 'gfm', txt: 'plain', epub: 'epub3', fb2: 'fb2', tex: 'latex', pptx: 'pptx' };
const BIN = ['docx', 'odt', 'epub', 'pptx'];
const plainToMd = t => t.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim() ? mdEsc(l).replace(/^(\s*)([-+]|\d+[.)])(\s)/, '$1\\$2$3').replace(/^\s+/, '') : '').join('\n').replace(/([^\n])\n(?=[^\n])/g, '$1\\\n');

export async function documentConvert(ctx) {
  const { P, file, opt } = ctx, e = extOf(file), to = opt.format; let from = e;
  if (to === 'pdf') return P.write(await ctx.out('', 'pdf'), await anyToPdf(ctx, file));
  let input = await P.read(file), md = null;
  if (e === 'pdf') { const t = ctx.tmp('docx'), sub = { ...ctx, out: async () => t, note() {} }; await pdfToWord({ ...sub, opt: { engine: opt.engine } }); input = await P.read(t); from = 'docx'; if (to === 'docx') return P.write(await ctx.out('', 'docx'), input); }
  else if (['mobi', 'azw', 'azw3', 'prc', 'xps', 'cbz'].includes(e)) { input = utf8(bookHtml(input, file)); from = 'html'; }
  else if (['doc', 'dot', 'docm', 'dotx', 'ppt', 'pps', 'ppsx', 'odp'].includes(e)) { from = WORD.includes(e) ? 'docx' : 'pptx'; const t = ctx.tmp(from); input = from === 'docx' && opt.engine !== 'own' && await P.office('docx', file, t) ? await P.read(t) : await P.modern(input, e, from); if (to === from) return P.write(await ctx.out('', to), input); }
  if (from === 'txt') { md = plainToMd(text(input)); from = 'markdown'; } else if (!FROM[from]) fail(`I can't read .${e} files.`);
  const title = stem(file), rtl = md != null && isRTL(md), o = { from: FROM[from] || from, to: TO[to] || fail('Unknown format'), standalone: true, metadata: { title, ...(rtl ? { dir: 'rtl', lang: guessLang(md) } : {}) }, ...(to === 'html' ? { 'embed-resources': true } : {}), ...(BIN.includes(to) ? { 'output-file': 'out.' + to } : {}), ...(to === 'txt' || to === 'md' ? { wrap: 'none' } : {}) };
  if (['docx', 'odt', 'rtf'].includes(to)) { o.metadata = rtl ? { dir: 'rtl' } : {}; }
  const r = md != null ? await pandoc(P, o, md) : await pandoc(P, o, null, { ['in.' + from]: input }, 'in.' + from);
  await P.write(await ctx.out('', to), BIN.includes(to) ? new Uint8Array(await r.files['out.' + to].arrayBuffer()) : utf8((to === 'txt' ? '\ufeff' : '') + r.stdout));
}
function bookHtml(b, file) { const d = openDoc(b, '', baseName(file)); let h = ''; for (let i = 0, n = d.countPages(); i < n; i++) { let blocks = ''; d.loadPage(i).toStructuredText('preserve-images').walk({ beginTextBlock() { blocks += '<p>'; }, onChar(c) { blocks += esc(c); }, endLine() { blocks += ' '; }, endTextBlock() { blocks += '</p>\n'; }, onImageBlock(bb, m, img) { try { const q = pictureOf(img); blocks += `<img src="data:image/${q.type === 'jpg' ? 'jpeg' : 'png'};base64,${b64(q.data)}">`; } catch { /* unreadable */ } } }); h += blocks; } return `<html><body>${h}</body></html>`; }
export async function anyToPdf(ctx, file) {
  const { P } = ctx, e = extOf(file); if (e === 'pdf') return P.read(file); if ([...WORD, ...EXCEL, ...PPT].includes(e)) return toPdfBytes(ctx, file);
  if (['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'heic', 'heif', 'avif', 'svg'].includes(e)) { const { imagesDoc } = await import('./pdf.js'); return imagesDoc(ctx, [file], { size: 'fit' }); }
  if (['html', 'htm', 'mhtml'].includes(e)) return P.htmlToPdf({ file, size: 'a4', margin: 12 });
  if (e === 'txt') { const t = text(await P.read(file)).replace(/^\ufeff/, ''); return P.htmlToPdf({ html: page(t.split(/\r?\n/).map(l => `<div dir="auto" style="white-space:pre-wrap;min-height:1.45em">${esc(l)}</div>`).join('')), size: 'a4', margin: 18 }); }
  if (['epub', 'mobi', 'azw', 'azw3', 'prc', 'xps', 'oxps', 'cbz'].includes(e) && !['epub'].includes(e)) { const d = openDoc(await P.read(file), '', baseName(file)); if (!['xps', 'oxps', 'cbz'].includes(e)) d.layout(420, 595, 11); const b = new mupdf.Buffer(), w = new mupdf.DocumentWriter(b, 'pdf', 'compress'); for (let i = 0, n = d.countPages(); i < n; i++) { ctx.progress(i / n); const pg = d.loadPage(i), s = pageSize(pg), dev = w.beginPage([0, 0, ...s]); pg.run(dev, Matrix.identity); w.endPage(); } w.close(); return b.asUint8Array(); }
  if (!FROM[e]) fail(`I can't read .${e} files.`);
  const r = await pandoc(P, { from: FROM[e], to: 'html5', standalone: true, 'embed-resources': true, metadata: { title: stem(file) } }, null, { ['in.' + e]: await P.read(file) }, 'in.' + e); return P.htmlToPdf({ html: r.stdout.replace('</head>', '<style>html{font-size:11pt}body{max-width:none!important;padding:0!important}img{max-width:100%}#title-block-header{display:none}</style></head>').replace(/<(p|h\d|li|td|th|blockquote)(?=[ >])/g, '<$1 dir="auto"'), size: 'a4', margin: 18 });
}
export async function anyText(ctx, file) {
  const { P } = ctx, e = extOf(file); if (['txt', 'md'].includes(e)) return text(await P.read(file)); if (e === 'pdf') { const d = await openPdf(ctx, file, ''), pgs = []; for (let i = 0, n = d.countPages(); i < n; i++) pgs.push(readPage(d.loadPage(i), { images: false })); const b = bodySize(pgs); return pgs.flatMap(p => analyse(p, b).items.map(i => i.type === 'table' ? i.rows.map(r => r.filter(Boolean).map(c => c.text).join(' ')).join('\n') : i.text || '')).join('\n\n'); }
  if (['srt', 'vtt', 'ass'].includes(e)) { const { parseSubs } = await import('./subs.js'); return parseSubs(text(await P.read(file)), e).map(c => c.text.replace(/\n/g, ' ')).join('\n'); } if (!FROM[e]) fail(`I can't read .${e} files.`);
  return (await pandoc(P, { from: FROM[e], to: 'plain', wrap: 'none' }, null, { ['in.' + e]: await P.read(file) }, 'in.' + e)).stdout;
}

// ---- summary and translation

export async function summarize(ctx) {
  const { P, opt } = ctx, t = (await anyText(ctx, ctx.file)).replace(/[ \t]+/g, ' '); if (t.replace(/\s/g, '').length < 200) fail(extOf(ctx.file) === 'pdf' ? 'There is too little text here to summarise. If this is a scan, run OCR first.' : 'There is too little text here to summarise.');
  const s = summary(t, clamp(+opt.sentences || 7, 2, 40)), f = opt.format || 'txt', body = (isRTL(t) ? 'خلاصه: ' : 'Summary: ') + stem(ctx.file) + '\n\n' + s.map(x => '• ' + x).join('\n\n') + '\n'; ctx.data({ text: s.join('\n\n') });
  await P.write(await ctx.out('summary', f), f === 'docx' ? await textToDocx(body) : utf8('\ufeff' + body));
}
// Picks the sentences that share the most with the rest of the text (TextRank); it quotes, it does not rewrite
export function summary(t, n) {
  const Seg = new Intl.Segmenter(undefined, { granularity: 'sentence' }), sents = [...new Set(t.split(/\n{2,}/).flatMap(p => [...Seg.segment(p.replace(/\n/g, ' '))].map(x => x.segment.trim())))].filter(x => x.length > 35 && x.length < 600 && (x.match(/\p{L}/gu) || []).length > x.length * 0.55).slice(0, 1500);
  const words = sents.map(x => [...new Set(x.toLowerCase().match(/[\p{L}\u200c]{3,}/gu) || [])]), df = new Map(); words.forEach(w => w.forEach(x => df.set(x, (df.get(x) || 0) + 1))); const N = sents.length, idf = w => Math.log(1 + N / df.get(w)) * (df.get(w) > N * 0.3 ? 0.1 : 1), inv = new Map(); words.forEach((w, i) => w.forEach(x => (inv.get(x) || inv.set(x, []).get(x)).push(i)));
  const edge = sents.map(() => new Map()); for (const [w, list] of inv) if (list.length > 1 && list.length < 80) for (const i of list) for (const j of list) if (i !== j) edge[i].set(j, (edge[i].get(j) || 0) + idf(w)); edge.forEach((m, i) => m.forEach((v, j) => m.set(j, v / (Math.log(2 + words[i].length) + Math.log(2 + words[j].length)))));
  let r = new Float64Array(N).fill(1 / N); const tot = edge.map(m => [...m.values()].reduce((a, b) => a + b, 0)); for (let k = 0; k < 30; k++) { const q = new Float64Array(N).fill(0.15 / N); edge.forEach((m, i) => m.forEach((v, j) => { q[j] += 0.85 * r[i] * v / tot[i]; })); r = q; }
  const score = [...r].map((v, i) => v * (1 + 0.5 * Math.exp(-i / (N * 0.08 + 1)))), order = [...score.keys()].sort((a, b) => score[b] - score[a]), pick = [];
  for (const i of order) { if (pick.length >= n) break; if (pick.every(j => { const a = new Set(words[i]), c = words[j].filter(w => a.has(w)).length; return c < 0.5 * Math.min(words[i].length, words[j].length); })) pick.push(i); } return pick.sort((a, b) => a - b).map(i => sents[i]);
}

export async function pdfTranslate(ctx) {
  const { P, opt } = ctx, d = await openPdf(ctx), n = d.countPages(), pages = parsePages(opt.pages, n), pgs = readAll({ ...ctx, progress: (f, m) => ctx.progress(f * 0.2, m) }, d, pages, { images: false }), body = bodySize(pgs), an = pgs.map(p => analyse(p, body)), blocks = [];
  an.forEach((a, k) => a.items.forEach(i => { if (i.type === 'p') blocks.push({ page: pages[k], W: a.W, H: a.H, text: i.text, bbox: i.bbox, lines: i.lines, s: i.spans[0], size: i.size, bold: i.bold, align: i.align, right: i.span?.[1] ?? a.W - a.margins[1], left: i.span?.[0] ?? a.margins[0] }); else if (i.type === 'table') i.rows.flat().forEach(c => { if (c?.text) blocks.push({ page: pages[k], text: c.text, bbox: [c.bbox[0] + 2, Math.min(...c.lines.map(l => l.bbox[1])), c.bbox[2] - 2, c.bbox[3]], lines: c.lines, s: c.spans[0], size: Math.max(...c.lines.map(l => l.size)), bold: c.spans[0]?.bold, align: 'left', cell: true }); }); }));
  const all = blocks.map(b => b.text).join(' '); if (!all.trim()) fail(NOTEXT); const from = opt.from === 'auto' || !opt.from ? guessLang(all) : opt.from, to = opt.to; if (from === to) fail('The text is already in this language.');
  const todo = blocks.filter(b => /\p{L}{2,}/u.test(b.text) || to === 'en' && /[٠-٩۰-۹]/.test(b.text)), tr = await translator(P, from, to); let out; try { out = await tr.t(todo.map(b => b.text), f => ctx.progress(0.2 + f * 0.6, 'Translating')); } finally { tr.close(); }
  const rtl = to !== 'en', by = Object.groupBy(todo.map((b, i) => ({ ...b, out: out[i] })), b => b.page), items = [];
  for (const [p, list] of Object.entries(by)) {
    const pg = d.loadPage(+p); for (const b of list) for (const l of b.lines) pg.createAnnotation('Redact').setRect([l.bbox[0] - 0.5, l.bbox[1] + 0.5, l.bbox[2] + 0.5, l.bbox[3] - 0.5]); pg.applyRedactions(false, 0, 0, 0);
    items.push({ page: +p, html: list.map(b => { let [x0, y0, x1, y1] = b.bbox; if (!b.cell && b.align !== 'center') { if (b.lines.length === 1) { x0 = Math.min(x0, b.left); x1 = Math.max(x1, b.right); } } return `<div class="t" dir="${rtl ? 'rtl' : 'ltr'}" style="position:absolute;left:${x0}pt;top:${y0 - 1}pt;width:${Math.max(24, x1 - x0)}pt;height:${y1 - y0 + 3}pt;font:${b.bold ? 700 : 400} ${b.size}pt/1.32 ${rtl ? 'Tahoma,"Segoe UI","Noto Naskh Arabic","Geeza Pro"' : 'Arial'},sans-serif;color:${b.s?.color || '#000'};text-align:${b.align === 'center' ? 'center' : 'start'};">${esc(b.out)}</div>`; }).join('') });
  }
  // Each text shrinks until it fits the place of the original
  await stampHtml(ctx, d, items, { script: 'document.querySelectorAll(".t").forEach(e=>{let s=parseFloat(getComputedStyle(e).fontSize),m=s*.45;while(s>m&&(e.scrollHeight>e.clientHeight+1||e.scrollWidth>e.clientWidth+1)){s*=.96;e.style.fontSize=s+"px"}})' });
  await P.write(await ctx.out(to, 'pdf'), d.saveToBuffer('garbage=4,compress,objstms').asUint8Array());
}

// ---- fonts and archives

export async function fontConvert(ctx) {
  const { P, file, opt } = ctx, M = await P.module('fonts'), e = extOf(file), b = await P.read(file); if (!['ttf', 'otf', 'woff', 'woff2', 'eot', 'svg'].includes(e)) fail(`I can't read .${e} fonts.`);
  const F = M.Font || M.default.Font;
  const src = e === 'svg' ? text(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), f = F.create(src, { type: e, hinting: true, compound2simple: false }), r = f.write({ type: opt.format, hinting: true, toBuffer: false });
  await P.write(await ctx.out('', opt.format), typeof r === 'string' ? utf8(r) : new Uint8Array(r));
}
const TWO = { 'tar.gz': 'gzip', 'tar.bz2': 'bzip2', 'tar.xz': 'xz' };
export async function archiveExtract(ctx) {
  const { P, file, opt } = ctx, dir = await ctx.outDir(''); await P.extract(file, dir, opt.password || '', ctx.progress);
  const inner = (await P.list(dir)).filter(x => x.endsWith('.tar')); if (inner.length === 1 && (await P.list(dir)).length === 1) { await P.extract(`${dir}/${inner[0]}`, dir, '', ctx.progress); await P.remove(`${dir}/${inner[0]}`); }
  ctx.note(`${(await P.list(dir, true)).length} files taken out`);
}
export async function archiveCreate(ctx) { await pack(ctx, ctx.files, ctx.opt, ctx.files.length > 1 ? stem(dirName(ctx.files[0])) || 'Archive' : stem(ctx.files[0])); }
export async function archiveConvert(ctx) {
  const { P, file, opt } = ctx, dir = ctx.tmp('d'); await P.mkdir(dir); await P.extract(file, dir, opt.old || '', f => ctx.progress(f * 0.5)); const l = await P.list(dir); if (l.length === 1 && l[0].endsWith('.tar')) { await P.extract(`${dir}/${l[0]}`, dir, '', () => {}); await P.remove(`${dir}/${l[0]}`); }
  await pack({ ...ctx, progress: f => ctx.progress(0.5 + f * 0.5) }, (await P.list(dir)).map(x => `${dir}/${x}`), opt, stem(file));
}
async function pack(ctx, files, opt, name) {
  const { P } = ctx, f = opt.format || 'zip', pw = opt.password || ''; if (pw && !['zip', '7z'].includes(f)) fail('Only zip and 7z archives can have a password.'); if (pw && f === 'zip' && /[^\x20-\x7e]/.test(pw)) fail('A ZIP password can only have English letters, digits and signs. For other letters choose 7Z.'); const out = await ctx.out('', f, name + '.x');
  if (TWO[f]) { const t = ctx.tmp('d'); await P.mkdir(t); const tar = `${t}/${name}.tar`; await P.compress(files, tar, { type: 'tar' }, x => ctx.progress(x * 0.5)); await P.compress([tar], out, { type: TWO[f], level: opt.level }, x => ctx.progress(0.5 + x * 0.5)); }
  else await P.compress(files, out, { type: f, level: opt.level, password: pw }, ctx.progress);
}
