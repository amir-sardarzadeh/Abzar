// Quick answers for the window: page pictures, lengths, waveforms, previews. Runs in its own long-lived process.
import * as mupdf from 'mupdf';
import { openDoc, fields, suggestFields, pageSize } from './pdf.js';
import { readPage, pageText } from './layout.js';
import { probe, vhead } from './ff.js';
import { readImage } from './media.js';
import { parseSubs, toSRT, toVTT, wordsToCues } from './subs.js';
import { baseName, extOf, fail, text, utf8 } from './core.js';
import { readNotes, notePicture, textUnder } from './pdfnotes.js';
import { attached, details, findLinks, headings, links, outline } from './pdfpro.js';
import { certInfo, inspectSignatures, makeCert, signFields, verdict, identity } from './pdfcert.js';

// JPEG pictures always follow the old television standard, HD videos do not
const JPEG = v => `in_color_matrix=${v.hdr ? 'bt709' : v.matrix}:out_color_matrix=bt601:out_range=full`;

export function createService(P, tmp) {
  const docs = new Map(), proxies = new Map(); let serial = 0, stext = {};
  const doc = async (path, password = '') => { const s = await P.stat(path), k = path + '|' + s.mtime + '|' + password; let d = docs.get(k); if (!d) { d = openDoc(await P.read(path), password, baseName(path)); if (docs.size > 5) docs.delete(docs.keys().next().value); docs.set(k, d); } return d; };
  const PLAY = /^(h264|vp8|vp9|av1|mjpeg|png|gif)$/, HEAR = /^(aac|mp3|opus|vorbis|flac|pcm_\w+)$/;
  return {
    async pdfInfo(path, password) { let d; try { d = await doc(path, password); } catch (e) { if (/locked|password/i.test(e.message)) return { locked: true, wrong: !!password }; throw e; } const n = d.countPages(), sizes = []; for (let i = 0; i < n; i++) sizes.push(i < 400 ? pageSize(d.loadPage(i)).map(v => +v.toFixed(2)) : sizes[0]); return { pages: n, sizes, title: d.getMetaData('info:Title') || '' }; },
    async pdfPage(path, i, width, password, plain) { const d = await doc(path, password), pg = d.loadPage(i), [w, h] = pageSize(pg), s = Math.min(6, width / w); let px; if (plain) { px = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, Math.ceil(w * s), Math.ceil(h * s)], false); px.clear(255); const dev = new mupdf.DrawDevice(mupdf.Matrix.identity, px); pg.runPageContents(dev, [s, 0, 0, s, 0, 0]); pg.runPageWidgets(dev, [s, 0, 0, s, 0, 0]); dev.close(); } else px = pg.toPixmap([s, 0, 0, s, 0, 0], mupdf.ColorSpace.DeviceRGB, false, true); const b = width < 500 ? px.asJPEG(82) : px.asPNG(); px.destroy(); return b; },
    async pdfLines(path, i, password) { const d = await doc(path, password), pg = readPage(d.loadPage(i), { images: false, vectors: false }); return pg.lines.filter(l => l.flat).map(l => { const s = l.spans.find(s => s.text.trim()); return { rect: l.bbox, text: l.text.trim(), size: s.size, color: s.color, bold: s.bold, italic: s.italic, serif: s.serif, mono: s.mono, font: s.font }; }); },
    async pdfText(path, i, password) { return pageText((await doc(path, password)).loadPage(i)); },
    async pdfSearch(path, needle, password) { const d = await doc(path, password), out = []; for (let i = 0, n = d.countPages(); i < n; i++) { const pg = d.loadPage(i), [w, h] = pageSize(pg); for (const qs of pg.search(needle, 'ignore-case')) for (const q of qs) out.push({ page: i, x: q[0] / w, y: q[1] / h, w: (q[2] - q[0]) / w, h: (q[5] - q[1]) / h }); } return out; },
    async pdfFields(path, password) { return fields((await doc(path, password)).asPDF()); },
    async pdfSuggest(path, password) { const d = (await doc(path, password)).asPDF(), out = []; for (let i = 0, n = d.countPages(); i < n; i++) out.push(...suggestFields(d, i, readPage(d.loadPage(i), { images: false }))); return out; },
    // Comments, bookmarks, links, attached files, details and signatures
    async pdfNotes(path, password) { const d = (await doc(path, password)).asPDF(), out = []; for (let i = 0, n = d.countPages(); i < n; i++) out.push(...readNotes(d, i)); return out; },
    async pdfNotePic(path, i, id, scale, password) { return notePicture((await doc(path, password)).asPDF(), i, id, Math.min(6, scale)); },
    async pdfSelect(path, i, a, b, password) { const d = await doc(path, password), k = path + i + password; if (stext.k !== k || stext.d !== d) { stext = { k, d, t: d.loadPage(i).toStructuredText('') }; } return stext.t.highlight(a, b, 4000); },
    async pdfUnder(path, i, quads, password) { return textUnder(readPage((await doc(path, password)).loadPage(i), { images: false, vectors: false }), quads); },
    async pdfOutline(path, password) { return outline((await doc(path, password)).asPDF()); }, async pdfHeadings(path, password) { return headings((await doc(path, password)).asPDF()); },
    async pdfLinks(path, password) { return links((await doc(path, password)).asPDF()); }, async pdfFindLinks(path, password) { return findLinks((await doc(path, password)).asPDF()); },
    async pdfAttached(path, password) { return attached((await doc(path, password)).asPDF()); }, async pdfDetails(path, password) { return details((await doc(path, password)).asPDF()); },
    async pdfSignFields(path, password) { return signFields((await doc(path, password)).asPDF()).map(f => ({ name: f.name, page: f.page, box: f.box, signed: !!f.v })); }, async pdfSignatures(path, password) { return (await inspectSignatures(P, await P.read(path), { password })).map(r => ({ ...r, verdict: verdict(r), identity: identity(r) })); },
    certInfo: (path, password) => certInfo(P, path, password), makeCert: o => makeCert(P, o),
    async probe(path) { const i = await probe(P, path); return { duration: i.duration, video: i.video && { width: i.video.width, height: i.video.height, fps: i.video.fps, codec: i.video.codec, sar: i.video.sar, hdr: i.video.hdr }, audio: i.audio && { codec: i.audio.codec, channels: i.audio.channels, rate: i.audio.rate } }; },
    // A file the window can play: the original where possible, else a small copy
    async playable(path, hevc) {
      const s = await P.stat(path), k = path + s.mtime + (hevc ? 'h' : ''); if (proxies.has(k)) return proxies.get(k); const i = await probe(P, path), e = extOf(path), box = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'flac', 'aac'].includes(e);
      if (box && (!i.video || (PLAY.test(i.video.codec) || hevc && i.video.codec === 'hevc') && !i.video.hdr && !/10|422|444/.test(i.video.pix)) && (!i.audio || HEAR.test(i.audio.codec))) { proxies.set(k, path); return path; }
      const out = `${tmp}/proxy${++serial}.${i.video ? 'mp4' : 'm4a'}`, h = i.video ? await vhead(P, i.video) : [];
      await P.ffmpeg(['-y', '-i', path, ...(i.video ? ['-map', '0:v:0', '-vf', [...h, "scale='if(gt(iw,ih),-2,min(iw,540))':'if(gt(iw,ih),min(ih,540),-2)'", 'scale=trunc(iw/2)*2:trunc(ih/2)*2'].join(','), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-g', '15', '-pix_fmt', 'yuv420p'] : ['-vn']), '-map', '0:a:0?', '-c:a', 'aac', '-ac', '2', '-b:a', '128k', '-movflags', '+faststart', out]); proxies.set(k, out); return out;
    },
    async frame(path, at, width) { const i = await probe(P, path), h = await vhead(P, i.video), out = `${tmp}/f${++serial}.jpg`; await P.ffmpeg(['-y', '-ss', String(Math.max(0, Math.min(at, i.duration - 0.1))), '-i', path, '-frames:v', '1', '-vf', [...h, `scale='min(${width},iw)':-2:${JPEG(i.video)}`, 'format=yuvj420p'].join(','), '-q:v', '3', '-update', '1', out]); const b = await P.read(out); await P.remove(out); return b; },
    async strip(path, n, height = 54) { const i = await probe(P, path); if (!i.video) return null; const out = `${tmp}/s${++serial}.jpg`, h = await vhead(P, i.video), step = Math.max(i.duration / n, 0.04); await P.ffmpeg(['-y', ...(step > 4 ? ['-skip_frame', 'nokey'] : []), '-i', path, '-an', '-frames:v', '1', '-vf', [`fps=1/${step.toFixed(4)}:round=up`, ...h, `scale=-2:${height}:${JPEG(i.video)}`, 'format=yuvj420p', `tile=${n}x1`].join(','), '-q:v', '5', '-update', '1', out]); const b = await P.read(out); await P.remove(out); return b; },
    async peaks(path, n) { const i = await probe(P, path); if (!i.audio) return null; const raw = `${tmp}/p${++serial}.pcm`, rate = i.duration > 1200 ? 2000 : 8000; await P.ffmpeg(['-y', '-i', path, '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', raw]); const b = await P.read(raw); await P.remove(raw); const s = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1), out = new Float32Array(n), w = s.length / n; for (let k = 0; k < n; k++) { let m = 0; for (let j = Math.floor(k * w), e = Math.min(s.length, Math.ceil((k + 1) * w)); j < e; j += 2) { const v = Math.abs(s[j]); if (v > m) m = v; } out[k] = m / 32768; } return out; },
    // One picture or drawing as a page of its own size. Drawings stay sharp, and scripts in them don't run
    async picturePdf(bytes, type, w, h) { w = Math.max(8, Math.min(14000, +w || 800)); h = Math.max(8, Math.min(14000, +h || 600)); return P.htmlToPdf({ html: `<!doctype html><style>@page{size:${w}px ${h}px;margin:0}html,body{margin:0}img{display:block;width:${w}px;height:${h}px}</style><img src="data:${type === 'image/svg+xml' ? type : 'image/png'};base64,${Buffer.from(bytes).toString('base64')}">` }); },
    async picture(path, width) { const src = await readImage({ P, opt: {}, tmp: e => `${tmp}/i${++serial}.${e}` }, path), out = `${tmp}/q${++serial}.png`; await P.ffmpeg(['-y', '-i', src, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-1`, '-update', '1', out]); return out; },
    async readSubs(path) { return parseSubs(text(await P.read(path)), extOf(path)); },
    async writeSubs(path, cues) { await P.write(path, utf8(extOf(path) === 'vtt' ? toVTT(cues) : '\ufeff' + toSRT(cues))); return path; },
    cues: async (words, o) => wordsToCues(words, o), unpack: (file, dir) => P.extract(file, dir, ''),
    async copyText(path) { const b = await P.read(path); return b.length < 3e6 ? text(b).replace(/^\ufeff/, '') : null; }
  };
}
