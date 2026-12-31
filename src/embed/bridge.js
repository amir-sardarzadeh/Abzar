// Lets the page of Abzar work an editor that runs in a frame of its own. Messages: { abzar: number, do, ... } there, { abzar: number, value | error } back.
(() => {
  const up = window.parent, tell = m => up.postMessage(m, 'app://ui'), wait = ms => new Promise(r => setTimeout(r, ms)); let base = null, was = false, mark = () => null, editor = null;
  const look = () => { const now = !!editor && mark() !== base; if (now !== was) { was = now; tell({ abzar: 'changed', value: now }); } }, clean = () => { base = mark(); look(); };
  const DO = { open: async m => { await editor.open(m.blob, m.name); clean(); }, new: async m => { await editor.fresh(m.lang); clean(); }, add: m => editor.add(m.blob, m.name), export: m => editor.export(m.type, m.quality, m), saved: clean, unsaved: () => { base = Symbol('draft'); look(); } };
  addEventListener('message', async e => { if (e.source !== up || !e.data?.abzar || !DO[e.data.do]) return; try { tell({ abzar: e.data.abzar, value: await DO[e.data.do](e.data) }); } catch (x) { tell({ abzar: e.data.abzar, error: String(x?.message || x) }); } });
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === 'KeyS') { e.preventDefault(); e.stopImmediatePropagation(); tell({ abzar: 'save', as: e.shiftKey }); } }, true);
  window.abzarTell = tell; window.abzarDrag = w => w.addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) tell({ abzar: 'drag' }); }, true); window.abzarDrag(window); window.abzarEditor = async (ed, m) => { editor = ed; mark = m; await wait(50); clean(); setInterval(look, 250); tell({ abzar: 'ready' }); };
  // miniPaint
  if (window.miniPaint) addEventListener('load', async () => {
    const P = window.miniPaint; window.AppConfig.ai_models = { background: { url: 'models/background.onnx', host: null }, inpaint: { url: 'models/inpaint.onnx', host: null } }; await P.ready; P.on_save = async () => { tell({ abzar: 'save' }); throw new Error('Abzar asks where to save it.'); };
    window.abzarEditor({ open: async (blob, name) => { await P.open(blob, { name }); document.getElementById('zoom_fit')?.click(); }, add: async (blob, name) => { const f = new File([blob], name, { type: blob.type }), d = new DataTransfer(); d.items.add(f); document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }, export: (type, quality) => P.export({ type, ...(quality ? { quality } : {}) }) }, () => window.DocumentFile.get_last_change());
  });
})();
