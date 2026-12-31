// Runs one tool on its files, with temporary files, names that never overwrite anything, and progress.
import { baseName, dirName, extOf, stem, UserError } from './core.js';
import { toolById, defaults } from './registry.js';
import * as media from './media.js';
import * as pdf from './pdf.js';
import * as office from './office.js';
import * as speech from './speech.js';
import * as editor from './editor.js';
import * as pdfnotes from './pdfnotes.js';
import * as pdfpro from './pdfpro.js';
import * as pdfcert from './pdfcert.js';
const MODULES = { media, pdf, office, speech, editor, pdfnotes, pdfpro, pdfcert };

export async function runTool(P, { id, tool, files = [], options = {}, outDir, workDir, name: own }, emit) {
  if (tool === 'workflow') return workflow(P, { id, files, options, outDir, workDir }, emit);
  const T = toolById(tool); if (!T?.run) throw new Error('Unknown tool ' + tool);
  const [m, f] = T.run.split('.'), fn = MODULES[m][f], opt = { ...defaults(T), ...T.fixed, ...options }, groups = T.multi ? [files] : files.length ? files.map(x => [x]) : [[]], results = [], errors = [];
  if (T.min && files.length < T.min) throw new UserError(`This tool needs at least ${T.min} files.`);
  await P.mkdir(workDir); let serial = 0;
  try {
    for (const [k, group] of groups.entries()) {
      const mine = [], first = group[0], where = outDir || (first ? dirName(first) : await P.home()); await P.mkdir(where);
      const span = f => (k + Math.max(0, Math.min(1, f || 0))) / groups.length; let last = 0;
      const ctx = {
        P, opt, files: group, file: first, tmpdir: workDir,
        progress(f, msg) { const now = Date.now(); if (now - last > 80 || f >= 1 || f === 0) { last = now; emit({ type: 'progress', value: span(f), msg: msg || (groups.length > 1 ? `${baseName(first)} (${k + 1} of ${groups.length})` : '') }); } },
        note: text => emit({ type: 'note', text }), data: data => emit({ type: 'data', data }),
        tmp: ext => `${workDir}/t${++serial}.${ext}`,
        // A result next to the original (or in the chosen folder), named after it; never over an existing file
        async out(suffix, ext, from) { if (own) { const p = await P.unique(where, own.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-'), ext); mine.push(p); emit({ type: 'making', path: p }); return p; } const b = from ? stem(from) : first ? stem(first) : suffix || 'Result', name = first && suffix || from && suffix ? `${b} (${suffix})` : b, p = await P.unique(where, name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-'), ext); mine.push(p); emit({ type: 'making', path: p }); return p; },
        async outDir(suffix) { const p = await P.unique(where, stem(first || 'Result') + (suffix ? ` (${suffix})` : ''), ''); await P.mkdir(p); mine.push(p); emit({ type: 'making', path: p }); return p; }
      };
      try { await fn(ctx); results.push(...mine); emit({ type: 'done-one', files: mine }); }
      catch (e) { for (const p of mine) await P.remove(p); errors.push({ file: first && baseName(first), message: friendly(e) }); if (groups.length === 1) throw e; }
    }
  } finally { await P.remove(workDir); }
  return { files: results, errors };
}
export function friendly(e) {
  if (e instanceof UserError || e?.name === 'UserError') return e.message; const m = String(e?.message || e?.code || e?.name || e);
  if (/ENOSPC|No space left/i.test(m)) return 'The disk is full.'; if (/EACCES|EPERM|Permission denied/i.test(m)) return 'I am not allowed to write here. Choose another folder in Settings.'; if (/EBUSY|being used by another/i.test(m)) return 'The file is open in another program. Close it there and try again.';
  if (/memory access out of bounds|out of memory|Array buffer allocation/i.test(m)) return 'This file is too large for the memory of this computer.';
  return 'Something went wrong: ' + m.split('\n').filter(l => l.trim()).slice(-2).join(' ').slice(0, 400);
}
// Several tools one after the other: the results of one step are the files of the next
async function workflow(P, { id, files, options, outDir, workDir }, emit) {
  const steps = options.steps || []; if (!steps.length) throw new UserError('Add a step first.'); let cur = files; const base = workDir, home = outDir || dirName(files[0]);
  try {
    for (const [k, s] of steps.entries()) {
      const last = k === steps.length - 1, T = toolById(s.tool), bad = cur.filter(f => T.accept[0] !== '*' && !T.accept.includes(extOf(f))); if (bad.length) throw new UserError(`"${T.name}" can't take ${extOf(bad[0]).toUpperCase()} files. Change the order of the steps.`);
      const dir = last ? home : `${base}/step${k}`; await P.mkdir(dir);
      const r = await runTool(P, { id, tool: s.tool, files: cur, options: s.options, outDir: dir, workDir: `${base}/w${k}`, name: last ? options.name : '' }, e => { if (e.type === 'progress') emit({ ...e, value: (k + e.value) / steps.length, msg: `${k + 1} of ${steps.length}: ${T.name}` }); else if (e.type === 'note' || e.type === 'making') emit(e); });
      if (r.errors.length) throw new UserError(r.errors.map(e => `${e.file}: ${e.message}`).join('\n')); cur = []; for (const f of r.files) cur.push(...(await P.isDir(f) ? (await P.list(f)).map(x => `${f}/${x}`) : [f]));
      if (last) return r;
    }
  } finally { await P.remove(base); }
}
