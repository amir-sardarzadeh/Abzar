// Work in progress: starts jobs, a few at a time, and keeps a list of them.
import { call, onJob } from './dom.js';
export const jobs = [], listeners = new Set(), ended = new Set(); const wait = [], early = new Map(); let running = 0; const LIMIT = 2;
export const changed = () => listeners.forEach(f => f());
// { tool, files, options, outDir, title } -> job with state, value, msg, notes, data, files, and `done` (a promise that never fails)
export function run(spec, hidden = false) {
  const j = { ...spec, hidden, state: 'waiting', value: 0, msg: '', notes: [], data: {}, results: [], errors: [], at: Date.now() }; j.done = new Promise(r => { j.finish = r; }); j.cards = new Set(); j.ping = () => { j.onchange?.(j); j.cards.forEach(f => f()); changed(); };
  if (!hidden) jobs.unshift(j); if (hidden) go(j); else { wait.push(j); next(); } j.ping(); return j;
}
function next() { while (running < LIMIT && wait.length) { running++; go(wait.shift()); } }
async function go(j) {
  j.state = 'running'; j.began = Date.now(); j.ping();
  try { j.id = await call('start', { tool: j.tool, files: j.files || [], options: j.options || {}, outDir: j.outDir, title: j.title }); for (const m of early.get(j.id) || []) take(j, m); early.delete(j.id); } catch (e) { end(j, 'failed', e.message); }
}
export function cancel(j) { if (j.state === 'waiting') { wait.splice(wait.indexOf(j), 1); j.state = 'stopped'; j.finish(j); j.ping(); } else if (j.state === 'running') call('cancel', j.id); }
function end(j, state, error) { if (!['running', 'waiting'].includes(j.state)) return; j.state = state; j.error = error; j.took = Date.now() - j.began; if (!j.hidden) { running--; next(); } j.finish(j); j.ping(); ended.forEach(f => f(j)); }
function take(j, m) {
  if (m.type === 'progress') { j.value = Math.max(j.value, m.value || 0); j.msg = m.msg || j.msg; j.ping(); } else if (m.type === 'note') { j.notes.push(m.text); j.ping(); } else if (m.type === 'data') Object.assign(j.data, m.data);
  else if (m.type === 'result') { j.results = m.files; j.errors = m.errors || []; j.value = 1; end(j, 'done'); } else if (m.type === 'error') end(j, m.stopped ? 'stopped' : 'failed', m.message);
}
const all = new Set();
onJob(m => { const j = jobs.find(j => j.id === m.id) || [...all].find(j => j.id === m.id); if (j) take(j, m); else (early.get(m.id) || early.set(m.id, []).get(m.id)).push(m); });
// Work the user does not see in the list, like captions for the video editor
export const quiet = (spec, onchange) => { const j = run(spec, true); j.onchange = onchange; all.add(j); j.done.then(() => all.delete(j)); return j; };
export const active = () => jobs.filter(j => ['running', 'waiting'].includes(j.state)).length;
export const left = j => { if (j.state !== 'running' || j.value < 0.04) return ''; const s = (Date.now() - j.began) / 1000, r = s / j.value - s; return s < 4 || r < 4 ? '' : r < 90 ? `about ${Math.max(5, Math.round(r / 5) * 5)} seconds left` : `about ${Math.round(r / 60)} minutes left`; };
