// Documents, spreadsheets, presentations, diagrams and the whiteboard. The editors are programs of others that run in a frame (src/embed); opening, saving and drafts are done here.
import { h, clear, button, iconBtn, icon, call, ask, base, stem, ext, menu, toast, bad, dialog, confirm, dropPaths, pickFiles, localUrl, blobUrl, TOOL_ICON } from './dom.js'; import { pic } from './files.js'; import { tabs, show, close } from './tabs.js'; import { askAgain } from './parts.js';
// kinds: what can be saved. A real kind is written back into the opened file; the others are copies for passing on
const K = {
  documents: { at: 'app://office', kind: 'word', main: 'docx', rtl: true, noun: 'Document', real: ['docx', 'odt', 'rtf', 'txt'], kinds: [['docx', 'Word (DOCX)'], ['odt', 'OpenDocument (ODT)'], ['rtf', 'RTF'], ['txt', 'Plain text, without its looks'], '-', ['pdf', 'PDF']] },
  spreadsheets: { at: 'app://office', kind: 'cell', main: 'xlsx', rtl: true, noun: 'Spreadsheet', real: ['xlsx', 'ods', 'csv'], kinds: [['xlsx', 'Excel (XLSX)'], ['ods', 'OpenDocument (ODS)'], ['csv', 'CSV, only the values of this sheet'], '-', ['pdf', 'PDF']] },
  presentations: { at: 'app://office', kind: 'slide', main: 'pptx', rtl: true, noun: 'Presentation', real: ['pptx', 'odp'], kinds: [['pptx', 'PowerPoint (PPTX)'], ['odp', 'OpenDocument (ODP)'], '-', ['pdf', 'PDF']] },
  diagrams: { at: 'app://diagram', q: 'embed=1&proto=json&offline=1&stealth=1&spin=0&noSaveBtn=1&noExitBtn=1&saveAndExit=0&libraries=1&lang=en&', main: 'drawio', noun: 'Diagram', real: ['drawio'], open: ['svg', 'png', 'xml'], kinds: [['drawio', 'Diagram (DRAWIO)'], '-', ['pdf', 'PDF'], ['svg', 'SVG, sharp at every size'], ['png', 'PNG, a picture']] },
  whiteboard: { at: 'app://board', main: 'excalidraw', noun: 'Whiteboard', real: ['excalidraw'], open: ['svg', 'png'], kinds: [['excalidraw', 'Whiteboard (EXCALIDRAW)'], '-', ['pdf', 'PDF'], ['svg', 'SVG, sharp at every size'], ['png', 'PNG, a picture']] }
};
const LOSSY = { txt: 'As plain text, only the words are kept.', csv: 'As CSV, only the values of the sheet you see are kept.', rtf: 'RTF does not keep everything.', odt: '', ods: '', odp: '' }, recent = id => { try { return JSON.parse(localStorage.getItem('opened:' + id)) || []; } catch { return []; } };
let serial = 0;

export function officePage(tool, files, go) {
  const k = K[tool.id], body = h('div', { class: 'studiob' }), file = h('div', { class: 'offn' }), acts = h('div', { class: 'row' }), accept = [...tool.accept, ...(k.open || [])], id = 'd' + Date.now().toString(36) + ++serial, theme = document.documentElement.dataset.theme || 'light';
  let frame = null, ready = null, up = null, fail = null, n = 0, changed = false, busy = false, gone = false, src = null, path = null, kind = null, name = '', sure = false, drafted = 0, cost = 0; const asked = new Map();

  // ---- talking to the editor
  const start = () => { if (ready) return ready; askAgain(); frame = h('iframe', { class: 'studio', title: tool.name, allow: 'clipboard-read; clipboard-write', src: `${k.at}/index.html?${k.q || ''}${k.kind ? `kind=${k.kind}&` : ''}theme=${theme}` }); clear(body, frame); veil('Opening…'); acts.hidden = false; ready = new Promise((r, no) => { up = r; fail = no; }); ready.catch(() => {}); return ready; };
  const say = (what, o = {}) => start().then(() => new Promise((ok, no) => { asked.set(++n, { ok, no }); frame.contentWindow.postMessage({ abzar: n, do: what, ...o }, k.at); }));
  const veil = t => { body.querySelector('.wait')?.remove(); if (t) body.append(h('p', { class: 'wait' }, h('i', { class: 'spin' }), ' ', t)); };
  const hear = e => { if (!frame || e.source !== frame.contentWindow || e.origin !== k.at) return; const m = e.data || {}; if (m.abzar === 'ready') up(); else if (m.abzar === 'missing') fail(Object.assign(new Error(`This needs a part that is not on this computer yet: ${m.what}.`), { again: true })); else if (m.abzar === 'changed') { changed = m.value; note(); } else if (m.abzar === 'save') (m.as ? choose() : save()).catch(bad); else if (m.abzar === 'link') link(m.url); else if (m.abzar === 'print') print(m.blob).catch(bad); else if (m.abzar === 'file') give(m).catch(bad); else if (m.abzar === 'drag') over(); else if (asked.has(m.abzar)) { const a = asked.get(m.abzar); asked.delete(m.abzar); m.error ? a.no(new Error(m.error)) : a.ok(m.value); } };
  addEventListener('message', hear); const alone = f => async (...a) => { if (busy) return; busy = true; note(); try { return await f(...a); } finally { busy = false; note(); } };
  const link = async u => { if (/^(https?:|mailto:)/i.test(u) && await dialog({ title: 'Open this address?', body: h('p', { class: 'sel', dir: 'ltr' }, u), buttons: [['Cancel', null], ['Open in the browser', true, 'main']] })) call('visit', u); };
  const print = async b => { const p = await call('tempFile', { ext: 'pdf', data: new Uint8Array(await b.arrayBuffer()), name: name || k.noun }); await call('open', p); toast('The pages are open as a PDF. Print them from there'); };
  const give = async m => { const e = ext(m.name || '') || 'bin', p = await call('pickSave', { name: m.name || `${name || k.noun}.${e}`, ext: e }); if (p) { await call('writeFile', { path: p, data: new Uint8Array(await m.blob.arrayBuffer()) }); saved(p); } };

  // ---- open
  async function open(p, draft) {
    const twin = tabs.find(t => t.el !== page.parentNode && t.page?.path && t.page.path() === p && !draft); if (twin) { const mine = tabs.find(t => t.el === page.parentNode); show(twin); if (mine && !frame) close(mine, true); return; }
    if (frame) { go.aside(tool.id, [p]); return; }
    const e = draft ? draft.ext : ext(p); src = draft ? null : p; name = draft ? draft.name : stem(p); path = !draft && k.real.includes(e) ? p : null; kind = path ? e : null; note(); start(); veil('Opening…');
    try { const r = await fetch(localUrl(p)); if (!r.ok) throw new Error('This file could not be opened.'); await say('open', { blob: await r.blob(), name: draft ? 'x.' + e : base(p) }); if (draft) { changed = true; await say('unsaved'); await keep(); if (drafted) await call('dropDraft', draft.id); } } catch (x) { if (gone) return; stop(); hello(x.message, x.again && (() => open(p, draft).catch(bad))); return; }
    if (!draft) localStorage.setItem('opened:' + tool.id, JSON.stringify([p, ...recent(tool.id).filter(x => x !== p)].slice(0, 12))); veil(); note(); frame.focus();
  }
  const stop = () => { frame?.remove(); frame = ready = null; asked.clear(); src = path = kind = null; name = ''; changed = false; acts.hidden = true; note(); };
  async function fresh(lang) { start(); if (k.kind) await say('new', { lang }); else await say('saved'); veil(); note(); frame.focus(); }
  const take = async l => { const ok = l.filter(p => accept.includes(ext(p))), pics = l.filter(p => ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg'].includes(ext(p))); if (frame && pics.length && pics.length === l.length) { for (const p of pics) await say('add', { blob: await (await fetch(localUrl(p))).blob(), name: base(p) }); frame.focus(); return; } if (!ok.length) { toast(`${tool.name} does not take ${l.length === 1 ? ext(l[0]).toUpperCase() + ' files' : 'these files'}`, 'bad'); return; } const [first, ...more] = ok; if (frame) go.aside(tool.id, [first]); else await open(first); for (const p of more) go.aside(tool.id, [p]); };
  const pick = async () => { const l = await pickFiles(accept, true, 'Open'); if (l.length) await take(l); };

  // ---- save
  async function make(type) {
    if (type !== 'pdf' || k.kind) return say('export', { type }); const b = await say('export', { type: 'svg' }), im = new Image(); im.src = blobUrl(b, 'image/svg+xml'); await im.decode().catch(() => { throw new Error('This could not be turned into a PDF.'); }); return new Blob([await ask('picturePdf', new Uint8Array(await b.arrayBuffer()), 'image/svg+xml', im.naturalWidth, im.naturalHeight)], { type: 'application/pdf' });
  }
  const saved = p => toast('Saved: ' + base(p), 'good', { label: 'Show in folder', do: () => call('reveal', p) });
  const write = alone(async (p, type) => { const b = await make(type); if (!b?.size) throw new Error('This could not be saved.'); await call('writeFile', { path: p, data: new Uint8Array(await b.arrayBuffer()) }); if (k.real.includes(type)) { if (p !== path) sure = true; path = src = p; kind = type; name = stem(p); await say('saved'); changed = false; clearDraft(); toast('Saved: ' + base(p)); } else saved(p); return p; });
  const as = async type => { const p = await call('pickSave', { name: `${name || k.noun}.${type}`, ext: type }); if (p) return write(p, type); };
  // The first time, before the file somebody opened is written over
  async function save() {
    if (!frame || busy) return; if (!path) return as(k.main); if (!sure) { const r = await dialog({ title: 'Save into the file you opened?', body: h('div', h('p', { dir: 'auto' }, base(path)), LOSSY[kind] && h('p', { class: 'note' }, icon('warn', 16), h('span', LOSSY[kind])), h('p', { class: 'tip' }, 'Abzar asks only once for each file.')), buttons: [['Save a copy', 'copy'], ['Save into it', 'yes', 'main']] }); if (r === 'copy') return as(k.main); if (r !== 'yes') return; sure = true; } return write(path, kind);
  }
  const choose = async at => { menu(at || more, k.kinds.map(x => x === '-' ? x : { label: x[1], icon: 'save', do: () => as(x[0]).catch(bad) })); };

  // ---- a draft of what is not saved yet, in case the computer or the program stops
  async function keep() { const t = Date.now(); let b; try { b = await say('export', { type: k.main, draft: true }); } catch { return; } if (gone || !changed) return; await call('keepDraft', { id, tool: tool.id, name: name || k.noun, ext: k.main, data: new Uint8Array(await b.arrayBuffer()) }).catch(() => {}); drafted = Date.now(); cost = drafted - t; }
  const clearDraft = () => { if (drafted) call('dropDraft', id).catch(() => {}); drafted = 0; }, beat = setInterval(() => { if (changed && !busy && frame && Date.now() - (drafted || since) > Math.max(90000, cost * 60)) keep(); }, 15000); let since = Date.now();

  // ---- the page
  const more = button('Save as', () => choose(more), { icon: 'down' }), sv = button('Save', () => save().catch(bad), { icon: 'save', kind: 'main', title: 'Ctrl+S' }); let was = false;
  const note = () => { if (changed && !was) since = Date.now(); was = changed; clear(file, h('h1', { dir: 'auto', title: path || src || '' }, name || tool.name), h('small', busy ? 'Saving…' : !frame ? tool.desc : changed ? 'Not saved' : path ? 'Saved' : src ? 'Opened from ' + base(src) : 'New')); sv.disabled = more.disabled = busy; };
  clear(acts, button('Open', () => pick().catch(bad), { icon: 'folder', data: { open: 1 } }), more, sv); const page = h('div', { class: 'page tool office' }, h('header', { class: 'top' }, iconBtn('back', 'Back (Alt+Left)', () => go('home')), h('span', { class: 'ti c-' + tool.cat }, icon(TOOL_ICON[tool.id], 18)), file, acts), body);
  const big = (ic, t, s, f, o) => h('button', { type: 'button', class: 'newd', onclick: () => Promise.resolve(f()).catch(x => { stop(); hello(x.message); }), data: o || {} }, h('span', { class: 'ti c-' + tool.cat }, icon(ic, 26)), h('b', t), h('small', s));
  async function hello(wrong, again) {
    acts.hidden = true; const what = k.noun.toLowerCase(), last = h('div'), drafts = h('div'); clear(body, h('div', { class: 'hellod' }, wrong && h('p', { class: 'note bad' }, icon('warn', 16), h('span', wrong), again && button('Try again', again)), drafts, h('div', { class: 'newds' }, big('plus', `New ${what}`, 'Written from left to right', () => fresh('en')), k.rtl && big('plus', `New ${what}, right to left`, 'For Persian', () => fresh('fa')), k.rtl && big('plus', `New ${what}, right to left`, 'For Arabic', () => fresh('ar')), big('folder', 'Open', tool.accept.slice(0, 5).map(x => x.toUpperCase()).join(', '), pick, { open: 1 })), last));
    const l = (await call('drafts').catch(() => [])).filter(d => d.tool === tool.id && !tabs.some(t => t.page?.draft?.() === d.id)); if (l.length) clear(drafts, h('h2', 'Not saved last time'), l.map(d => h('div', { class: 'file' }, icon('undo', 20), h('span', { class: 'grow', dir: 'auto' }, h('b', d.name), h('small', ' ' + new Date(d.at).toLocaleString())), button('Open', () => open(d.path, d).catch(bad), { kind: 'main' }), iconBtn('trash', 'Throw this draft away', async () => { if (await confirm('Throw this draft away?', d.name, 'Throw away')) { await call('dropDraft', d.id); hello(); } }))));
    const r = await call('dropped', recent(tool.id)).catch(() => []); if (r.length) clear(last, h('h2', 'Opened before'), h('div', { class: 'lastd' }, r.slice(0, 9).map(p => h('button', { type: 'button', class: 'file', title: p, onclick: () => open(p).catch(bad) }, pic(p, 'pic sm'), h('span', { dir: 'auto' }, h('b', base(p)), h('small', p.split('/').slice(0, -1).join('/')))))));
  }
  // Files over the editor: a sheet above it takes them, because the frame itself may not know where they lie
  let sheet = null; const over = () => { if (sheet) return; sheet = h('div', { class: 'dropo' }, icon('folder', 34), h('b', 'Drop pictures to put them in, or files to open them in new tabs')); const off = () => { sheet?.remove(); sheet = null; }; sheet.addEventListener('dragover', e => e.preventDefault()); sheet.addEventListener('dragleave', off); sheet.addEventListener('drop', async e => { e.preventDefault(); e.stopPropagation(); off(); const l = await dropPaths(e); if (l.length) take(l).catch(bad); }); body.append(sheet); };
  page.addEventListener('dragover', e => e.preventDefault()); page.addEventListener('drop', async e => { e.preventDefault(); const l = await dropPaths(e); if (l.length) take(l).catch(bad); });
  page.take = l => take(l).catch(bad); page.busy = () => changed; page.label = () => frame ? name ? path ? base(path) : name : `New ${k.noun.toLowerCase()}` : ''; page.files = () => src ? [src] : []; page.path = () => path || src; page.draft = () => id;
  page.destroy = () => { gone = true; clearInterval(beat); removeEventListener('message', hear); clearDraft(); }; Object.assign(page, { say, write, open, fresh, save, keep, called: () => name }); note(); acts.hidden = true;
  // Once the page stands in its tab
  if (files.length) Promise.resolve().then(() => { open(files[0]).catch(bad); for (const p of files.slice(1)) go.aside(tool.id, [p]); }); else hello();
  return page;
}
