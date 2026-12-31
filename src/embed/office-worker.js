// Turns Word, Excel, PowerPoint and OpenDocument files into what the editors read, and back. The converter is x2t of ONLYOFFICE. Its script puts many names into the open, so this one keeps to itself
(() => {
const ready = new Promise((ok, no) => { self.Module = { onRuntimeInitialized: ok, onAbort: no, print() {}, printErr() {} }; }); importScripts('/x2t/x2t.js');
const FS = () => self.Module.FS, D = '/working/', wipe = p => { for (const n of FS().readdir(p)) { if (n === '.' || n === '..') continue; const q = p + '/' + n; if (FS().isDir(FS().stat(q).mode)) { wipe(q); FS().rmdir(q); } else FS().unlink(q); } }, dir = p => { try { FS().mkdir(p); } catch { /* it is there */ } };
const CSV = '<m_nCsvTxtEncoding>46</m_nCsvTxtEncoding><m_nCsvDelimiter>4</m_nCsvDelimiter>', OPEN = { csv: 'xlsx', xlsb: 'xlsx', doc: 'docx', dot: 'docx', rtf: 'docx', odt: 'docx', ott: 'docx', ods: 'xlsx', ots: 'xlsx', odp: 'pptx', otp: 'pptx' };
function step(from, to, more = '') {
  FS().writeFile(D + 'job.xml', `<?xml version="1.0" encoding="utf-8"?><TaskQueueDataConvert xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><m_sFileFrom>${D}${from}</m_sFileFrom><m_sThemeDir>${D}themes</m_sThemeDir><m_sFileTo>${D}${to}</m_sFileTo><m_bIsNoBase64>false</m_bIsNoBase64>${more}</TaskQueueDataConvert>`);
  const r = self.Module.ccall('main1', 'number', ['string'], [D + 'job.xml']); let out; try { out = FS().readFile(D + to); } catch { /* nothing came out */ } if (!out?.length) throw new Error('code ' + r); return out;
}
// from: the kind of the file, to: the wanted kind, office: docx, xlsx or pptx, whichever belongs to this editor
async function convert({ data, from, to, office, media, fonts, pages }) {
  await ready; dir('/working'); wipe('/working'); for (const d of ['media', 'fonts', 'themes']) dir(D + d);
  for (const [n, b] of Object.entries(media || {})) { const l = n.split('/'); if (l.length > 1) { let p = D.slice(0, -1); for (const d of l.slice(0, -1)) dir(p += '/' + d); FS().writeFile(D + n, b); } else FS().writeFile(D + 'media/' + n, b); }
  FS().writeFile(D + 'a.' + from, data); const csv = from === 'csv' || to === 'csv' ? CSV : '';
  if (to === 'pdf') { for (const [n, b] of Object.entries(fonts || {})) FS().writeFile(D + 'fonts/' + n, b); FS().writeFile(D + 'pdf.bin', pages); return { data: step('a.bin', 'a.pdf', `<m_sFontDir>${D}fonts/</m_sFontDir>`) }; }
  let at = 'a.' + from; const via = to === 'bin' ? OPEN[from] : from === 'bin' && to !== office ? office : null; if (via) { step(at, 'b.' + via, csv); at = 'b.' + via; }
  const out = step(at, 'c.' + to, csv), pics = {}; if (to === 'bin') for (const n of FS().readdir(D + 'media')) if (!n.startsWith('.')) pics[n] = FS().readFile(D + 'media/' + n); return { data: out, media: pics };
}
let line = Promise.resolve(); onmessage = e => { const { id, ...o } = e.data; line = line.then(() => convert(o)).then(r => postMessage({ id, ...r }), x => postMessage({ id, error: String(x?.message || x) })); };
})();
