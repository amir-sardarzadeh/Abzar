// The list of files a tool works on, and small pictures of them.
import { h, clear, icon, iconBtn, button, ask, call, base, ext, size, time, localUrl, blobUrl, pickFiles, dropPaths, dragging } from './dom.js'; import { partList } from './parts.js'; import { KINDS } from '../engine/registry.js';
const cache = new Map(), known = new Map();
// In the small edition nobody should have to download the video engine only to see a small picture
const engine = async () => ['inside', 'here'].includes((await partList()).find(p => p.id === 'ffmpeg')?.state);
const SEEN = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg'];
export async function thumb(p) {
  if (cache.has(p)) return cache.get(p); const e = ext(p); let u = null; if ([...KINDS.video, ...KINDS.image].includes(e) && !SEEN.includes(e) && !await engine()) return null;
  try {
    if (e === 'pdf') { const i = await ask('pdfInfo', p); u = i.locked ? null : blobUrl(await ask('pdfPage', p, 0, 160), 'image/jpeg'); } else if (SEEN.includes(e)) u = localUrl(p); else if (KINDS.image.includes(e)) u = localUrl(await ask('picture', p, 200)); else if (KINDS.video.includes(e)) u = blobUrl(await ask('frame', p, 1, 200), 'image/jpeg');
  } catch { /* only a small picture */ }
  cache.set(p, u); return u;
}
// "12 pages" or "3:05, 1920 × 1080", as far as it is quick to find out
async function facts(p) {
  if (known.has(p)) return known.get(p); const e = ext(p); let r = {}; if (e !== 'pdf' && !await engine()) return r;
  try { if (e === 'pdf') { const i = await ask('pdfInfo', p); r = i.locked ? { text: 'locked with a password' } : { text: `${i.pages} page${i.pages === 1 ? '' : 's'}`, pages: i.pages }; } else if (KINDS.video.includes(e) || KINDS.audio.includes(e)) { const i = await ask('probe', p); r = { text: [time(i.duration), i.video && `${i.video.width} × ${i.video.height}`].filter(Boolean).join(', '), seconds: i.duration }; } } catch { /* the tool will say what is wrong */ }
  known.set(p, r); return r;
}
export const kindIcon = p => { const e = ext(p); return KINDS.video.includes(e) ? 'film' : KINDS.audio.includes(e) ? 'music' : KINDS.image.includes(e) ? 'image' : ['zip', '7z', 'rar', 'tar', 'gz'].includes(e) ? 'zip' : ['srt', 'vtt', 'ass'].includes(e) ? 'caption' : 'file'; };
export function pic(p, cls = 'pic') { const b = h('span', { class: cls }, icon(kindIcon(p), 22)); thumb(p).then(u => { if (u) clear(b, h('img', { src: u, alt: '', draggable: false, onerror: () => clear(b, icon(kindIcon(p), 22)) })); }); return b; }

// Big: the whole page waits for files. Small: one line above the files that are there
export function dropZone({ accept, multi, onfiles, text, big }) {
  const names = accept.includes('*') ? 'Any kind of file' : accept.slice(0, 6).map(x => x.toUpperCase()).join(', ') + (accept.length > 6 ? ' and more' : ''), pick = async () => { const l = await pickFiles(accept, multi); if (l.length) onfiles(l); }, on = { ondragover: e => { e.preventDefault(); z.classList.add('over'); }, ondragleave: e => { if (!z.contains(e.relatedTarget)) z.classList.remove('over'); }, ondrop: async e => { e.preventDefault(); e.stopPropagation(); z.classList.remove('over'); onfiles(await dropPaths(e)); } };
  const z = big ? h('div', { class: 'drop big', onclick: e => { if (!e.target.closest('button')) pick(); }, ...on }, h('span', { class: 'ti' }, icon('folder', 30)), h('b', text || (multi ? 'Drop files here' : 'Drop a file here')), h('span', names), button(multi ? 'Choose files' : 'Choose a file', pick, { kind: 'main', icon: 'plus', data: { open: 1 }, title: 'Ctrl+O' }))
    : h('button', { type: 'button', class: 'drop slim', onclick: pick, title: 'Ctrl+O', data: { open: 1 }, ...on }, icon('plus', 18), h('b', text || 'Add files'), h('span', names)); return z;
}
export function fileList({ files, tool, onchange }) {
  const box = h('div', { class: 'files', role: 'list' }); let turn = 0; const draw = async () => {
    const mine = ++turn, sizes = await call('sizes', files); if (mine !== turn) return; const n = files.length, all = h('small', size(sizes.reduce((a, b) => a + (b || 0), 0)));
    clear(box, n > 1 && h('div', { class: 'fhead' }, h('b', `${n} files`), all, h('span', { class: 'grow' }), tool.sort && button('Sort by name', () => { files.sort((a, b) => base(a).localeCompare(base(b), undefined, { numeric: true })); draw(); onchange(); }, { icon: 'list' }), tool.sort && button('Reverse order', () => { files.reverse(); draw(); onchange(); }, { icon: 'convert' }), button('Remove all', () => { files.length = 0; onchange(); }, { icon: 'close' })),
      files.map((p, i) => { const note = h('small', size(sizes[i])), row = h('div', { class: 'file', role: 'listitem' }, tool.sort && n > 1 && h('span', { class: 'grip', title: 'Drag to sort', onpointerdown: e => sort(e, row, i) }, icon('drag', 18)), tool.sort && n > 1 && h('span', { class: 'no' }, i + 1), pic(p), h('span', { class: 'nm', title: p }, h('b', { dir: 'auto' }, base(p)), note), tool.sort && n > 1 && iconBtn('up', 'Move up', () => move(i, i - 1)), tool.sort && n > 1 && iconBtn('down', 'Move down', () => move(i, i + 1)), iconBtn('close', 'Remove from the list', () => { files.splice(i, 1); draw(); onchange(); })); if (i < 60) facts(p).then(f => { if (f.text) note.textContent = [size(sizes[i]), f.text].filter(Boolean).join(', '); }); return row; }));
    if (n > 1 && n <= 60) { const f = await Promise.all(files.map(facts)); if (mine !== turn) return; const pg = f.reduce((a, x) => a + (x.pages || 0), 0), s = f.reduce((a, x) => a + (x.seconds || 0), 0); all.textContent = [all.textContent, pg && `${pg} pages`, s && time(s)].filter(Boolean).join(', '); }
  };
  const move = (a, b) => { if (b < 0 || b >= files.length) return; files.splice(b, 0, files.splice(a, 1)[0]); draw(); onchange(); };
  const sort = (e, row, i) => { const rows = [...box.querySelectorAll('.file')], hgt = row.offsetHeight + 6; let to = i; row.classList.add('lift'); dragging(e, (dx, dy) => { row.style.transform = `translateY(${dy}px)`; to = Math.max(0, Math.min(rows.length - 1, i + Math.round(dy / hgt))); rows.forEach((r, k) => { if (r !== row) r.style.transform = k > i && k <= to ? `translateY(${-hgt}px)` : k < i && k >= to ? `translateY(${hgt}px)` : ''; }); }, () => { if (to !== i) move(i, to); else draw(); }); };
  draw(); return { el: box, draw };
}
