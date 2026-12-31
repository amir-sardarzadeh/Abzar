// Loaded by draw.io as its last script (js/PostConfig.js), before it starts. It believes to be inside another page, and this script plays that page.
window.ICONSEARCH_PATH = null; window.ICON_SERVICE_PATH = null;
(() => {
  const dark = new URLSearchParams(location.search).get('theme') === 'dark', port = new MessageChannel().port1; window.parent = port; let ui = null, changes = 0; const waits = [];
  const data = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('This file could not be read.')); r.readAsDataURL(b); });
  const blob = async u => (await fetch(u)).blob(), bin = (s, type, b64) => { if (s instanceof Blob) return s; if (!b64) return new Blob([s], { type }); const t = atob(s), a = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return new Blob([a], { type }); };
  port.postMessage = s => { const m = JSON.parse(s); if (m.event === 'autosave') { changes++; return; } if (m.event === 'save') { window.abzarTell({ abzar: 'save' }); return; } const i = waits.findIndex(w => w.event === m.event || m.error && w.event !== 'init'); if (i >= 0) { const [w] = waits.splice(i, 1); m.error ? w.no(new Error(m.error)) : w.ok(m); } };
  const hear = (event, ms) => new Promise((ok, no) => { const w = { event, ok, no }; waits.push(w); setTimeout(() => { const i = waits.indexOf(w); if (i >= 0) { waits.splice(i, 1); no(new Error('This diagram could not be read.')); } }, ms); }), say = m => window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m), source: port, origin: location.origin }));
  const load = async (xml, ms = 60000) => { const r = hear('load', ms); say({ action: 'load', autosave: 1, xml, dark, noExitBtn: 1 }); await r; changes = 0; };
  const open = async (b, name = '') => { const e = name.split('.').pop().toLowerCase(), pic = ['png', 'svg'].includes(e); if (!name || e === 'new') return load('');
    if (/^vs/.test(e)) { const xml = await new Promise((ok, no) => ui.importVisio(new File([b], name), ok, x => no(new Error(/password|encrypt/i.test(x?.message || '') ? 'This Visio file is locked with a password.' : 'This Visio file could not be read.')), name)); if (!xml) throw new Error('This Visio file could not be read.'); return load(xml); }
    await load(['drawio', 'xml'].includes(e) ? await b.text() : await data(new Blob([b], { type: { png: 'image/png', svg: 'image/svg+xml' }[e] || 'application/octet-stream' })), 60000); if (pic && !ui.editor.graph.model.getDescendants(ui.editor.graph.model.root).length) throw new Error('There is no diagram inside this picture.'); };
  async function save(to) {
    ui.editor.graph.stopEditing(); if (to === 'drawio') return new Blob([ui.getFileData(true)], { type: 'application/xml' });
    const r = hear('export', 60000); say({ action: 'export', format: to === 'svg' ? 'xmlsvg' : 'xmlpng', scale: to === 'png' ? 2 : 3, border: 12, embedImages: true, theme: 'light', keepTheme: false, background: to === 'svg' ? undefined : '#ffffff' }); return blob((await r).data);
  }
  const start = u => {
    window.dui = ui = u; window.EditorUi.isEmbedMessageOrigin = () => true;
    // Files it makes by itself go through the windows of Abzar
    const give = b => window.abzarTell({ abzar: 'file', name: b.name, blob: b.blob }); u.saveData = (name, format, d, mime, b64) => { give({ name, blob: bin(d, mime, b64) }); }; u.saveLocalFile = u.doSaveLocalFile = (d, name, mime, b64) => { give({ name, blob: bin(d, mime, b64) }); };
    window.abzarEditor({ open, add: async b => { u.importFiles([new File([b], 'picture.png', { type: b.type })], 40, 40); }, export: save }, () => changes);
    load('').catch(() => {}); navigator.serviceWorker && (navigator.serviceWorker.getRegistrations = async () => []);
  };
  const main = window.App.main; window.App.main = (f, make) => main.call(window.App, u => { f?.(u); start(u); }, make);
})();
