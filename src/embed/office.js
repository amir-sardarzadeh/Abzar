// Runs the ONLYOFFICE editors without a server: this page answers what they would ask one. Files come and go through Abzar (bridge.js).
(() => {
  const Q = new URLSearchParams(location.search), kind = Q.get('kind') || 'word', OFFICE = { word: 'docx', cell: 'xlsx', slide: 'pptx' }[kind], tell = m => parent.postMessage(m, 'app://ui'), wait = ms => new Promise(r => setTimeout(r, ms));
  let W = null, n = 0, ed = null, media = {}, urls = new Map(), saves = 0, index = 0, clean = 0, pages = null, loaded = false; const asked = new Map(), ME = '11' /* the editor's own name for the one who writes: id and index */, me = { id: ME, idOriginal: '1', username: 'You', indexUser: 1, connectionId: 'abzar', isCloseCoAuthoring: false, view: false };
  const convert = (o, move = []) => new Promise((ok, no) => { if (!W) { W = new Worker('office-worker.js'); W.onmessage = e => { const a = asked.get(e.data.id); asked.delete(e.data.id); e.data.error ? a.no(new Error(e.data.error)) : a.ok(e.data); }; W.onerror = e => { for (const a of asked.values()) a.no(new Error(e.message || 'The converter stopped.')); asked.clear(); W = null; }; } asked.set(++n, { ok, no }); W.postMessage({ id: n, office: OFFICE, ...o }, move); });
  const inner = () => ed?.getIframe()?.contentWindow, api = () => inner()?.Asc?.editor || inner()?.editor, send = m => { const to = ed; setTimeout(() => { if (ed === to) ed?.sendMessageToOO(m); }); }, now = () => Date.now(), touched = () => { const a = api(); return !!(a?.asc_isDocumentModified || a?.isDocumentModified)?.call(a); };
  const urlOf = name => { const k = name.replace(/^media\//, ''); if (!media[k]) return ''; if (!urls.has(k)) urls.set(k, URL.createObjectURL(new Blob([media[k]], { type: { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp' }[k.split('.').pop().toLowerCase()] || 'application/octet-stream' }))); return urls.get(k); };

  // ---- what a server would answer (never at once: the editor locks itself after asking, and an answer inside its own call would leave it locked)
  const ANSWER = {
    isSaveLock: () => send({ type: 'saveLock', saveLock: false }), getMessages: () => send({ type: 'message' }), getLock: m => send({ type: 'getLock', locks: Object.fromEntries([m.block].flat().map(b => [typeof b === 'string' ? b : b.guid, { time: now(), user: ME, block: b }])) }),
    saveChanges: m => { saves++; let c = 0; try { c = JSON.parse(m.changes).length; } catch { /* counted as none */ } index += c; if (m.endSaveChanges === false) send({ type: 'savePartChanges', changesIndex: -1, time: now() }); else send({ type: 'unSaveLock', index, time: now() }); },
    unLockDocument: m => { if (m.releaseLocks) send({ type: 'releaseLock', locks: {} }); if (m.isSave) send({ type: 'unSaveLock', time: -1, index: -1 }); },
    openDocument: async m => { if (m.message?.c !== 'imgurls') return; const l = []; for (const x of [m.message.data].flat()) { if (/^(data:|blob:)/.test(x)) { const name = `image-${++n}.png`; media[name] = new Uint8Array(await (await fetch(x)).arrayBuffer()); l.push({ path: 'media/' + name, url: urlOf(name) }); } else if (urlOf(x)) l.push({ path: x, url: urlOf(x) }); } send({ type: 'documentOpen', data: { type: 'imgurls', status: 'ok', data: { urls: l, error: 0 } } }); },
    forceSaveStart: () => tell({ abzar: 'save' })
  };
  const put = async f => { const e = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg' }[f.type]; let b = f, x = e; if (!e) { const im = await createImageBitmap(f), c = new OffscreenCanvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); b = await c.convertToBlob({ type: 'image/png' }); x = 'png'; } const name = `image-${now().toString(36)}${++n}.${x}`; media[name] = new Uint8Array(await b.arrayBuffer()); return { name, url: urlOf(name) }; };
  const choose = () => new Promise(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => r(i.files[0]); i.oncancel = () => r(null); i.click(); });
  Object.assign(window.APP, { UploadImageFiles: (files, type, id, jwt, cb) => { Promise.all([...files].filter(f => f.type.startsWith('image/')).map(put)).then(l => cb(null, l.map(x => x.url)), () => cb(null, [])); }, AddImage: (ok, no) => { choose().then(f => f ? put(f) : null).then(x => x ? ok(x) : no?.(), no); }, printPdf: (o, cb) => { cb?.(); if (pages) pages(o.data); else print(o.data).catch(() => {}); }, openURL: u => tell({ abzar: 'link', url: String(u) }), remoteTheme() {}, changeTheme() {}, getUserColor() {} });

  // ---- open and save
  function close() { try { ed?.destroyEditor(); } catch { /* it never got ready */ } ed = null; urls.forEach(u => URL.revokeObjectURL(u)); urls = new Map(); media = {}; saves = clean = index = 0; loaded = false; document.getElementById('box').innerHTML = '<div id="place"></div>'; }
  async function open(blob, name) {
    const from = name.split('.').pop().toLowerCase(); let r; try { r = await convert({ data: new Uint8Array(await blob.arrayBuffer()), from, to: 'bin' }); } catch { throw new Error('This file could not be read. It may be damaged, or protected with a password.'); }
    close(); media = r.media || {}; const url = URL.createObjectURL(new Blob([r.data])), dark = Q.get('theme') === 'dark'; let ok, no; const done = new Promise((a, b) => { ok = a; no = b; });
    ed = new window.DocsAPI.DocEditor('place', {
      document: { fileType: OFFICE, key: 'k' + now(), title: name, url, permissions: { edit: true, download: false, print: true, protect: kind === 'cell', chat: false } }, documentType: kind, width: '100%', height: '100%', type: 'desktop',
      editorConfig: { mode: 'edit', lang: 'en', user: { id: '1', name: 'You' }, coEditing: { mode: 'strict', change: false }, customization: { compactHeader: true, hideRightMenu: true, chat: false, help: false, feedback: false, goback: false, macros: false, plugins: false, forcesave: true, features: { featuresTips: false }, uiTheme: dark ? 'theme-dark' : 'theme-white', zoom: kind === 'word' ? 100 : undefined } },
      events: { onDocumentReady: () => ok(), onError: e => no(new Error(e?.data?.errorDescription || 'This file could not be opened.')), onWarning() {}, onRequestClose() {} }
    });
    ed.connectMockServer({ onMessage: m => ANSWER[m.type]?.(m), getParticipants: () => ({ index: 1, list: [me] }), getImageURL: async x => urlOf(x), getInitialChanges: () => [] });
    await Promise.race([done, wait(90000).then(() => { throw new Error('The editor took too long to open this file.'); })]); URL.revokeObjectURL(url); loaded = true; keys(inner()); window.abzarDrag(inner());
  }
  // Ctrl+S reaches Abzar from inside the editor as well
  const keys = w => w.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') { e.preventDefault(); e.stopImmediatePropagation(); tell({ abzar: 'save', as: e.shiftKey }); } }, true);
  async function settle() { const a = api(); try { a.asc_closeCellEditor?.(); } catch { /* no cell is open */ } for (let i = 0; i < 40 && touched(); i++) { a.asc_Save?.(true); /* as if by itself: a save by hand would ask Abzar to save */ await wait(50); } }
  async function save(to) {
    if (!loaded) throw new Error('Nothing is open yet.'); await settle(); const a = api(), bin = a.asc_nativeGetFile(), data = typeof bin === 'string' ? new TextEncoder().encode(bin) : new Uint8Array(bin), theme = inner().AscCommon?.g_image_loader?.map_image_index || {}, all = { ...media }; mine = saves;
    for (const u of Object.keys(theme)) if (/themes\//.test(u) && !/^(blob|data):/.test(u)) try { const p = u.slice(u.indexOf('themes/')); all[p] = new Uint8Array(await (await fetch(u)).arrayBuffer()); } catch { /* a picture of the design is missing */ }
    if (to === 'pdf') return new Blob([await paper(data, all)], { type: 'application/pdf' });
    try { return new Blob([(await convert({ data, from: 'bin', to, media: all })).data]); } catch { throw new Error('This could not be saved as ' + to.toUpperCase() + '.'); }
  }
  let mine = 0;
  async function paper(data, all) {
    const got = await new Promise((ok, no) => { pages = ok; setTimeout(() => no(new Error('The pages could not be prepared.')), 60000); api().asc_Print({}); }).finally(() => { pages = null; });
    const L = inner().AscCommon?.g_font_loader || api().FontLoader, fonts = {}; for (const f of L.fontInfos || []) if (f.NeedStyles) for (const [k, s] of [['indexR', ''], ['indexB', '-b'], ['indexI', '-i'], ['indexBI', '-bi']]) if (f[k] >= 0) { const id = L.fontFiles[f[k]].Id; if (fonts[id]) continue; try { const r = await fetch('/fonts/' + id); if (r.ok) fonts[id] = new Uint8Array(await r.arrayBuffer()); } catch { /* another font takes its place */ } }
    return (await convert({ data, from: 'bin', to: 'pdf', media: all, pages: got, fonts: Object.fromEntries(Object.entries(fonts).map(([id, b], i) => [`${i}.${id.split('.').pop()}`, b])) })).data;
  }
  const print = async () => { tell({ abzar: 'print', blob: await save('pdf') }); };
  const fresh = async lang => open(await (await fetch(`/new/${['fa', 'ar'].includes(lang) ? lang : 'en'}.${OFFICE}`)).blob(), 'new.' + OFFICE);
  // Pictures go where the cursor is
  const add = async blob => { if (!loaded) throw new Error('Nothing is open yet.'); const x = await put(blob), a = api(); if (kind === 'cell') a.asc_addImageDrawingObject([x.url]); else a.AddImageUrl([x.url]); };
  const writing = () => { try { return kind === 'cell' && !!api().asc_getCellEditMode?.(); } catch { return false; } };
  window.office = { api, convert, save, open, get media() { return media; }, get saves() { return saves; }, inner };
  window.abzarEditor({ open, fresh, add, export: (to, q, m) => { if (m?.draft && writing()) throw new Error('A cell is being written.'); return save(to); } }, () => loaded ? saves + (touched() ? 0.5 : 0) : 0);
})();
