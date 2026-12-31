// Several pages open at the same time: the strip at the top, and moving between its tabs. The page of a tab stays as it is while another one is shown, and its work goes on.
import { h, clear, icon, iconBtn, confirm, menu, dropPaths, base, bad, TOOL_ICON } from './dom.js'; import { toolById, CATS } from '../engine/registry.js'; import { jobs } from './jobs.js';
export const tabs = []; export let T = null; const shut = []; let nr = 0, on = {};
export const PAGES = { programs: ['Big programs', 'apps'], flows: ['Workflows', 'flow'], jobs: ['Jobs', 'list'], settings: ['Settings', 'gear'] }, CAT_ICON = { pdf: 'file', office: 'word', video: 'film', audio: 'music', speech: 'wave', convert: 'convert', image: 'image' };
const row = h('div', { class: 'tabr', role: 'tablist', 'aria-label': 'Open tabs', onwheel: e => { if (!e.deltaX) row.scrollLeft += e.deltaY; } }), plus = iconBtn('plus', 'New tab (Ctrl+T)', () => newTab('home', [], { end: true }), 'tplus');
export const strip = h('div', { class: 'tabs' }, h('img', { src: 'icon.png', alt: '' }), row, plus), pages = h('main');
// open(tab, to, files, more) fills a tab, shown(tab) follows a change, give(tab, files) takes files that were dropped on it
export const setup = o => { on = o; };

// ---- what a tab says about itself: the file it works on, or else the name of the tool
export function about(t) {
  const tool = toolById(t.where); if (tool) { const f = t.page?.label?.() || ''; return { ic: TOOL_ICON[tool.id], cat: tool.cat, name: f || tool.name, tip: f ? `${f}, ${tool.name}` : tool.name }; }
  if (PAGES[t.where]) return { ic: PAGES[t.where][1], cat: '', name: PAGES[t.where][0], tip: PAGES[t.where][0] }; const n = t.held.length ? base(t.held[0]) + (t.held.length > 1 ? ` and ${t.held.length - 1} more` : '') : t.q ? `Search: ${t.q}` : t.cat ? CATS.find(c => c[0] === t.cat)[1] : 'All tools'; return { ic: t.cat ? CAT_ICON[t.cat] : 'home', cat: t.cat, name: n, tip: n };
}
export const nameOf = t => about(t).name, running = t => jobs.some(j => ['running', 'waiting'].includes(j.state) && j.card && t.el.contains(j.card)), tabOf = j => tabs.find(t => j.card && t.el.contains(j.card));
export function draw() {
  for (const t of tabs) {
    if (t === T) t.unsaved = !!t.page?.busy?.(); const a = about(t), me = t === T, run = running(t), s = JSON.stringify([a, me, t.unsaved, run, t.mark]); if (s === t.sig) continue; t.sig = s;
    t.tab.className = `tab c-${a.cat || 'none'}${me ? ' on' : ''}${me && t.where === 'home' ? ' start0' : ''}${t.unsaved ? ' un' : ''}${run ? ' run' : ''}${t.mark ? ' ' + t.mark : ''}`; const [b, x] = t.tab.children, state = [run && 'working', t.mark === 'good' && 'finished', t.mark === 'poor' && 'did not work', t.unsaved && 'not saved'].filter(Boolean).join(', ');
    clear(b, run ? h('i', { class: 'spin' }) : icon(t.mark === 'good' ? 'check' : t.mark === 'poor' ? 'warn' : a.ic, 17), h('span', { dir: 'auto' }, a.name)); b.title = a.tip + (state ? ` (${state})` : ''); b.setAttribute('aria-selected', String(me)); b.tabIndex = me ? 0 : -1; x.title = `Close ${a.name}${state ? ` (${state})` : ''}`; x.setAttribute('aria-label', 'Close ' + a.name); if (me) document.title = a.name + ' - Abzar';
  }
}
setInterval(draw, 400);

// ---- open, show, close
function add(end) {
  const t = { id: ++nr, page: null, where: 'home', cat: '', q: '', held: [], spot: null, from: T, mark: '', unsaved: false }; t.el = h('section', { class: 'tabp off', inert: true, role: 'tabpanel' }); t.go = (to, files, more) => on.open(t, to, files, more); t.go.aside = (to, files, more) => newTab(to, files, { more });
  t.tab = h('div', { class: 'tab', role: 'presentation', onauxclick: e => { if (e.button === 1) { e.preventDefault(); close(t); } }, onmousedown: e => { if (e.button === 1) e.preventDefault(); }, onpointerdown: e => grab(e, t), oncontextmenu: e => { e.preventDefault(); more(e, t); } }, h('button', { type: 'button', class: 'tn', role: 'tab', onclick: () => show(t), onkeydown: e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { step(d); T.tab.firstChild.focus(); } } }), h('button', { type: 'button', class: 'tx', tabIndex: -1, onclick: e => { e.stopPropagation(); close(t); } }, icon('close', 14)));
  let i = T && !end ? tabs.indexOf(T) + 1 : tabs.length; while (!end && tabs[i]?.from === T && T) i++; tabs.splice(i, 0, t); row.insertBefore(t.tab, tabs[i + 1]?.tab || null); pages.append(t.el); return t;
}
export async function newTab(to = 'home', files = [], { more, end, behind } = {}) { const t = add(end); if (!behind) show(t); await on.open(t, to, files, more); draw(); return t; }
export function show(t) {
  if (!t || t === T) return; const o = T; if (o) { o.unsaved = !!o.page?.busy?.(); o.focus = o.el.contains(document.activeElement) ? document.activeElement : null; o.page?.leave?.(); o.el.querySelectorAll('video,audio').forEach(m => { if (!m.srcObject && !m.paused) m.pause(); }); document.querySelectorAll('.menu').forEach(m => m.remove()); }
  T = t; t.mark = ''; for (const x of tabs) { x.el.classList.toggle('off', x !== t); x.el.inert = x !== t; } on.shown(t); draw(); const l = t.tab.offsetLeft - row.offsetLeft, r = l + t.tab.offsetWidth; if (l < row.scrollLeft) row.scrollLeft = l; else if (r > row.scrollLeft + row.clientWidth) row.scrollLeft = r - row.clientWidth; if (t.focus?.isConnected) t.focus.focus({ preventScroll: true });
}
export const step = d => show(tabs[(tabs.indexOf(T) + d + tabs.length) % tabs.length]);
export async function close(t = T, sure) {
  if (!tabs.includes(t) || document.querySelector('dialog') && !sure) return; if (!sure && t.page?.busy?.()) { show(t); if (!await confirm('Close this tab?', 'What you have not saved here will be lost.', 'Close') || !tabs.includes(t)) return; }
  const empty = t.where === 'home' && !t.held.length && !t.cat && !t.q; if (empty && tabs.length === 1) return; if (!empty) shut.push({ where: t.where, cat: t.cat, q: t.q, files: t.where === 'home' ? t.held : t.page?.files?.() || [] }); if (shut.length > 12) shut.shift();
  const i = tabs.indexOf(t); t.page?.destroy?.(); tabs.splice(i, 1); t.el.remove(); t.tab.remove(); if (T !== t) return draw(); T = null; if (!tabs.length) await newTab(); else show(tabs.includes(t.from) && tabs[i]?.from !== t.from ? t.from : tabs[Math.min(i, tabs.length - 1)]);
}
const others = async t => { for (const x of [...tabs]) if (x !== t) { await close(x); if (tabs.includes(x)) return; } show(t); };
export async function again() { const s = shut.pop(); if (s) await newTab(s.where, s.files, { more: s.where === 'home' ? { cat: s.cat, q: s.q } : undefined }); }
const more = (e, t) => menu({ clientX: e.clientX, clientY: e.clientY }, [{ label: 'New tab', icon: 'plus', key: 'Ctrl+T', do: () => newTab('home', [], { end: true }) }, { label: 'Open the closed tab again', icon: 'undo', key: 'Ctrl+Shift+T', off: !shut.length, do: again }, '-', { label: 'Close', icon: 'close', key: 'Ctrl+W', do: () => close(t) }, { label: 'Close the other tabs', icon: 'close', off: tabs.length < 2, do: () => others(t).catch(bad) }]);
export const act = m => { if (document.querySelector('dialog') || document.body.classList.contains('recbar')) return; ({ new: () => newTab('home', [], { end: true }), again, close: () => close(), next: () => step(1), back: () => step(-1) })[m]?.(); };
// A click with Ctrl or with the wheel opens a new tab behind this one, as in a browser
export const opens = (go, to, files, more) => ({ onclick: e => { if (e.ctrlKey || e.metaKey) newTab(to, files, { more, behind: !e.shiftKey }); else go(to, files, more); }, onmousedown: e => { if (e.button === 1) e.preventDefault(); }, onauxclick: e => { if (e.button === 1) { e.preventDefault(); newTab(to, files, { more, behind: true }); } } });

// ---- a tab is moved by dragging it
function grab(e, t) {
  if (e.button || e.target.closest('.tx')) return; const el = t.tab, x0 = e.clientX, l0 = el.offsetLeft; let moved = false; show(t);
  const move = e => { const d = e.clientX - x0; if (!moved && Math.abs(d) < 6) return; if (!moved) { moved = true; el.classList.add('lift'); el.setPointerCapture(e.pointerId); } const at = l0 + d; for (;;) { const a = el.previousElementSibling, b = el.nextElementSibling; if (a && at < a.offsetLeft + a.offsetWidth / 2) { el.after(a); swap(t, -1); } else if (b && at + el.offsetWidth > b.offsetLeft + b.offsetWidth / 2) { el.before(b); swap(t, 1); } else break; } el.style.transform = `translateX(${at - el.offsetLeft}px)`; };
  const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); el.classList.remove('lift'); el.style.transform = ''; }; el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
const swap = (t, d) => { const i = tabs.indexOf(t); tabs.splice(i, 1); tabs.splice(i + d, 0, t); };
// ---- files dragged over a tab open it, so that they can be dropped on its page. Dropped on the strip they get a tab of their own
let over = null, timer = 0; const off = () => { clearTimeout(timer); over = null; strip.classList.remove('drop'); };
strip.addEventListener('dragover', e => { e.preventDefault(); const t = tabs.find(t => t.tab.contains(e.target)) || null; strip.classList.toggle('drop', !t); if (t === over) return; clearTimeout(timer); over = t; if (t) timer = setTimeout(() => show(t), 450); });
strip.addEventListener('dragleave', e => { if (!strip.contains(e.relatedTarget)) off(); });
strip.addEventListener('drop', async e => { e.preventDefault(); e.stopPropagation(); const t = over; off(); const l = await dropPaths(e); if (!l.length) return; if (t) { show(t); on.give(t, l); } else newTab('home', l, { end: true }); });
