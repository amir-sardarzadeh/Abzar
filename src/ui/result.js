// Shows how a job goes, what came out of it, and what could come next.
import { h, clear, icon, iconBtn, button, call, base, ext, size, localUrl, menu, toast, time, TOOL_ICON } from './dom.js'; import { cancel, left } from './jobs.js'; import { pic } from './files.js'; import { openIn } from './programs.js'; import { suggest, takes } from './find.js'; import { toolById } from '../engine/registry.js';
export { takes };
export function useMenu(at, paths, go) { const { best, rest } = suggest(paths), it = t => ({ label: t.name, icon: TOOL_ICON[t.id], do: () => go(t.id, paths) }); menu(at, [...openIn(paths, go), ...best.map(it), best.length && rest.length && '-', ...rest.slice(0, 50).map(it)]); }
const folder = p => { const d = p.split(/[\\/]/).slice(0, -1); return d.pop() || d.join('/'); };
export function resultRow(p, go, preview) {
  const dir = !ext(p), note = h('small', { title: p }, `In ${folder(p)}`), row = h('div', { class: 'file res' }, dir ? h('span', { class: 'pic' }, icon('folder', 24)) : pic(p), h('span', { class: 'nm' }, h('b', { dir: 'auto', title: p }, base(p)), note), button('Open', () => call('open', p), { icon: 'open', kind: preview ? 'main' : '' }), preview ? button('Show in folder', () => call('reveal', p), { icon: 'folder' }) : iconBtn('folder', 'Show in folder', () => call('reveal', p)), !dir && iconBtn('dots', 'Open in another tool or program', e => useMenu(e.currentTarget, [p], go)));
  if (!dir) call('sizes', [p]).then(([s]) => { note.textContent = `${size(s)}, in ${folder(p)}`; }); const e = ext(p), wrap = h('div', row);
  if (preview) { if (['mp4', 'webm', 'mov', 'm4v'].includes(e)) wrap.append(h('video', { class: 'prev', src: localUrl(p), controls: true, preload: 'metadata' })); else if (['mp3', 'wav', 'm4a', 'ogg', 'opus', 'flac', 'm4r', 'aac'].includes(e)) wrap.append(h('audio', { class: 'prev', src: localUrl(p), controls: true })); else if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'ico', 'svg'].includes(e)) wrap.append(h('img', { class: 'prev', src: localUrl(p), alt: '' })); }
  return wrap;
}
// When a message names a tool that helps, that tool is one click away
export function helpRow(text, files, go, not) { const t = [['Repair PDF', 'pdf-repair'], ['Unlock PDF', 'pdf-unlock'], ['OCR PDF', 'pdf-ocr']].find(([n, id]) => id !== not && String(text).includes(n)); const said = files.filter(f => String(text).includes(base(f))); return t && files.length ? button(`Open ${t[0]}`, () => go(t[1], said.length ? said : files.filter(f => takes(toolById(t[1]), f))), { icon: TOOL_ICON[t[1]], kind: 'main' }) : null; }
// again: back to the options; fresh: start with other files; list: one of many on the page of all jobs
export function jobCard(j, go, { again, fresh, options = true, list } = {}) {
  const el = h('section', { class: 'card job', 'aria-live': 'polite' }), bar = h('progress', { max: 1, value: 0 }), msg = h('span'), pct = h('b'); let state = '', there = false; if (!list) j.card = el;
  const draw = async () => {
    if (state !== j.state) {
      state = j.state;
      if (state === 'waiting' || state === 'running') clear(el, h('div', { class: 'jt' }, h('b', { dir: 'auto' }, list ? '' : j.title), pct), bar, h('div', { class: 'jt' }, msg, button('Stop', () => cancel(j), { icon: 'stop' })), !list && h('p', { class: 'tip' }, 'You can leave this page. The work goes on, and "Jobs" shows it.'));
      else if (state === 'done') {
        const f = j.results, many = f.length > 4, next = list || !f.length || f.length > 30 ? [] : suggest(f, [j.tool]).best.slice(0, 5);
        clear(el, h('div', { class: 'ok' }, icon('check', 22), h('b', f.length > 1 ? `Finished: ${f.length} files` : 'Finished'), j.took > 1500 && h('small', `in ${time(j.took / 1000)}`)), j.notes.map(n => h('p', { class: 'note' }, n)), j.errors.map(e => h('p', { class: 'note bad' }, icon('warn', 16), h('span', `${e.file}: ${e.message}`))), textOf(j), (many ? f.slice(0, 4) : f).map((p, i) => resultRow(p, go, !list && f.length < 3 && i === 0)), many && h('p', { class: 'note' }, `and ${f.length - 4} more in the same folder`), f.length > 1 && h('div', { class: 'row' }, button('Show in folder', () => call('reveal', f[0]), { icon: 'folder' })),
          next.length > 0 && h('div', { class: 'nexts' }, h('small', f.length === 1 ? 'Continue with this file' : 'Continue with these files'), h('div', { class: 'row' }, next.map(t => button(t.name, () => go(t.id, f), { icon: TOOL_ICON[t.id] })))), (again || fresh) && h('div', { class: 'row foot' }, fresh && button('Start with other files', fresh, { icon: 'plus' }), again && button(fresh && options ? 'Change the options' : 'Back', again, { icon: 'back' })));
      } else clear(el, h('div', { class: 'ok bad' }, icon(state === 'stopped' ? 'stop' : 'warn', 22), h('b', state === 'stopped' ? 'Stopped' : 'This did not work')), state === 'failed' && h('p', { class: 'sel' }, j.files?.length === 1 && h('b', { dir: 'auto' }, base(j.files[0]) + ': '), j.error), h('div', { class: 'row' }, state === 'failed' && helpRow(j.error, j.files || [], go, j.tool), again && button(fresh && options ? 'Change the options' : 'Back', again, { icon: 'back' }), fresh && button('Start with other files', fresh, { icon: 'plus' }), list && toolById(j.tool) && button('Open the tool again', () => go(j.tool, j.files || []), { icon: 'rotate' })));
      if (list) el.prepend(h('h3', { dir: 'auto' }, j.title));
    }
    bar.value = j.value; if (state === 'waiting') { bar.removeAttribute('value'); pct.textContent = ''; msg.textContent = 'Waiting for another job to finish'; } else { pct.textContent = Math.floor(j.value * 100) + '%'; msg.textContent = [j.msg, left(j)].filter(Boolean).join(', '); }
  };
  const up = () => { if (el.isConnected) there = true; else if (there) { j.cards.delete(up); return; } draw(); }; draw(); j.cards.add(up); return el;
}
function textOf(j) {
  const t = j.data.text; if (!t) return null;
  return h('div', { class: 'text' }, h('div', { class: 'copy', dir: 'auto', tabIndex: 0 }, t), button('Copy the text', async () => { await navigator.clipboard.writeText(t); toast('Copied'); }, { icon: 'copy' }));
}
