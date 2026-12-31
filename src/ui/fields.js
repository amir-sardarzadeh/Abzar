// Draws the options of a tool from the registry.
import { h, clear, icon, iconBtn, pickFiles, base, info, button } from './dom.js'; import { partList } from './parts.js'; import { shown, defaults } from '../engine/registry.js'; import { SPEECH_LANGS, EQ_BANDS } from '../engine/lists.js'; import { FONTS } from '../engine/overlay.js';
export const KEEP = ['select', 'range', 'check', 'color', 'font', 'speechlang', 'multi']; const key = t => 'opt:' + t.id; let serial = 0;
export const remembered = t => { const d = defaults(t); try { const s = JSON.parse(localStorage.getItem(key(t)) || '{}'); for (const o of t.options) if (KEEP.includes(o.type) && s[o.id] !== undefined && (o.type !== 'select' || o.options.some(x => x[0] === s[o.id]))) d[o.id] = s[o.id]; } catch { /* old settings */ } return d; };
export const remember = (t, v) => localStorage.setItem(key(t), JSON.stringify(Object.fromEntries(t.options.filter(o => KEEP.includes(o.type)).map(o => [o.id, v[o.id]]))));

export function fields(tool, values, onchange) {
  const rows = [], box = h('div', { class: 'fields' }), more = h('details', { class: 'more' }, h('summary', 'More options')), set = (o, v) => { values[o.id] = v; update(); onchange?.(o.id, v); };
  const update = () => { for (const [o, el] of rows) el.hidden = !shown(o, values); more.hidden = !rows.some(([o, el]) => o.more && !el.hidden); };
  for (const o of tool.options) { if (o.main) continue; const el = field(o, values, v => set(o, v), !o.more); rows.push([o, el]); (o.more ? more : box).append(el); }
  if (more.children.length > 1) box.append(more); update();
  return { el: box, refresh(id) { const r = rows.find(([o]) => o.id === id); if (r) { const n = field(r[0], values, v => set(r[0], v), !r[0].more); r[1].replaceWith(n); r[1] = n; update(); } }, rows };
}
// open: there is room, so a few long choices are listed instead of hidden in a menu
export function field(o, values, set, open) {
  const v = values[o.id], label = (c, wrap = 'label') => h(wrap, { class: 'f', data: { f: o.id } }, o.label && h('span', o.label), c, o.hint && h('small', o.hint));
  switch (o.type) {
    case 'select': {
      if (o.options.length <= 4 && o.options.every(x => x[1].length <= 11) && o.options.reduce((n, x) => n + x[1].length, 0) < 30) { const g = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': o.label }, o.options.map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === v), data: { v: k }, class: k === v ? 'on' : '', onclick: e => { for (const b of g.children) { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-checked', String(b === e.currentTarget)); } set(k); } }, l))); return label(g, 'div'); }
      if (open && (o.list || o.options.length <= 4)) { const n = 'o' + (++serial); return label(h('div', { class: 'opts', role: 'radiogroup', 'aria-label': o.label }, o.options.map(([k, l]) => h('label', h('input', { type: 'radio', name: n, value: k, checked: k === v, data: { v: k }, onchange: () => set(k) }), h('span', l)))), 'div'); }
      return label(h('select', { onchange: e => set(e.target.value) }, o.options.map(([k, l]) => h('option', { value: k, selected: k === v }, l))));
    }
    case 'number': return label(h('input', { type: 'number', value: v ?? '', min: o.min, max: o.max, step: o.step || 'any', oninput: e => set(e.target.value === '' ? '' : +e.target.value) }));
    case 'range': { const out = h('output', show(v)), i = h('input', { type: 'range', min: o.min, max: o.max, step: o.step, value: v, 'aria-label': o.label, oninput: e => { out.textContent = show(+e.target.value); set(+e.target.value); }, ondblclick: () => { i.value = o.def; out.textContent = show(o.def); set(o.def); } }); function show(x) { return x + (o.unit ? (/^[%°×]$/.test(o.unit) ? '' : ' ') + o.unit : ''); } return label(h('div', { class: 'rng' }, i, out), 'div'); }
    case 'text': return label(h('input', { type: 'text', value: v || '', placeholder: o.placeholder || '', dir: 'auto', oninput: e => set(e.target.value) }));
    case 'textarea': return label(h('textarea', { rows: o.rows || 4, value: v || '', dir: 'auto', placeholder: o.placeholder || '', oninput: e => set(e.target.value) }));
    case 'check': return h('label', { class: 'f chk' }, h('input', { type: 'checkbox', checked: !!v, onchange: e => set(e.target.checked) }), h('span', o.label, o.hint && h('small', o.hint)));
    case 'color': return label(h('input', { type: 'color', value: v, oninput: e => set(e.target.value) }));
    case 'password': { const i = h('input', { type: 'password', value: v || '', autocomplete: 'off', oninput: e => set(e.target.value) }); return label(h('div', { class: 'join' }, i, iconBtn('eye', 'Show or hide', () => { i.type = i.type === 'password' ? 'text' : 'password'; }))); }
    case 'file': { const n = h('span', { class: 'fname' }, v ? base(v) : 'No file yet'); return label(h('div', { class: 'join' }, button('Choose', async () => { const [p] = await pickFiles(o.accept, false, o.label); if (p) { n.textContent = base(p); set(p); } }, { icon: 'folder' }), n), 'div'); }
    case 'font': return label(h('select', { onchange: e => set(e.target.value) }, FONTS.map(f => h('option', { value: f, selected: f === v, style: { fontFamily: f } }, f))));
    case 'speechlang': { const s = h('select', { onchange: e => set(e.target.value) }), note = h('small'); (async () => { const here = new Set((await partList()).filter(p => p.group === 'speech' && ['inside', 'here'].includes(p.state)).map(p => p.id.slice(4))), opt = l => h('option', { value: l.code, selected: l.code === v }, l.name), L = SPEECH_LANGS.filter(l => here.has(l.file)), M = SPEECH_LANGS.filter(l => !here.has(l.file)).sort((a, b) => a.name.localeCompare(b.name)); clear(s, h('option', { value: 'auto', selected: v === 'auto' }, 'Detect automatically'), L.length > 0 && h('optgroup', { label: 'Ready' }, L.map(opt)), M.length > 0 && h('optgroup', { label: 'Downloaded once when needed' }, M.map(opt))); note.textContent = M.length ? 'Other languages are downloaded once, after asking you.' : ''; })(); const e = label(s); e.append(note); return e; }
    case 'multi': { const cur = new Set(v); return label(h('div', { class: 'chips' }, o.options.map(([k, l]) => h('label', { class: 'chip' }, h('input', { type: 'checkbox', checked: cur.has(k), onchange: e => { e.target.checked ? cur.add(k) : cur.delete(k); set([...cur]); } }), h('span', l)))), 'div'); }
    case 'eq': { const g = [...v]; return h('div', { class: 'eq' }, EQ_BANDS.map((f, i) => { const out = h('output', g[i]); return h('label', out, h('input', { type: 'range', min: -12, max: 12, step: 1, value: g[i], orient: 'vertical', oninput: e => { g[i] = +e.target.value; out.textContent = g[i]; set([...g]); } }), h('span', f >= 1000 ? f / 1000 + 'k' : f)); })); }
  }
  return h('div');
}
