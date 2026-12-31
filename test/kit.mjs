// Shared by all tests. Started inside Electron by test/run.sh, so everything runs exactly as in the app.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
export const T = process.env.ABZAR_TEST.replace(/\\/g, '/'), IN = process.env.ABZAR_IN.replace(/\\/g, '/'), OUT = T + '/out', FF = path.join(process.env.ABZAR_WORK, 'res/bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
fs.mkdirSync(OUT, { recursive: true });
export const ff = (...a) => { const r = spawnSync(FF, ['-hide_banner', '-y', ...a], { encoding: 'utf8', windowsHide: true, maxBuffer: 1e8 }); if (r.status) throw new Error(r.stderr.slice(-600)); return r.stderr; };
export const info = f => { const r = spawnSync(FF, ['-hide_banner', '-i', f], { encoding: 'utf8', windowsHide: true }).stderr, d = /Duration: (\d+):(\d+):([\d.]+)/.exec(r), v = /Video: (\w+).*?, (\d+)x(\d+)/.exec(r), a = /Audio: (\w+)/.exec(r); return { d: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, v: v && v[1], w: v && +v[2], h: v && +v[3], a: a && a[1], s: /Subtitle: (\w+)/.exec(r)?.[1], raw: r }; };
export const loud = f => +(/mean_volume: ([-\d.]+)/.exec(ff('-i', f, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'))?.[1] ?? -99);
export function harness(env) {
  const job = (tool, files, options = {}, dir = OUT) => new Promise(r => { const notes = [], data = []; let max = 0; env.startJob({ tool, files: files.map(f => f.includes('/') ? f : `${IN}/${f}`), options, outDir: dir }, m => { if (m.type === 'progress') max = Math.max(max, m.value); if (m.type === 'note') notes.push(m.text); if (m.type === 'data') data.push(m.data); if (m.type === 'result') r({ files: m.files, errors: m.errors, notes, data, max }); if (m.type === 'error') r({ files: [], error: m.message, notes, data, max }); }); });
  const all = async (cases, lanes) => {
    const [k, n] = (process.env.ABZAR_PART || '0/1').split('/').map(Number), only = process.env.ABZAR_ONLY && new RegExp(process.env.ABZAR_ONLY), list = cases.filter((c, i) => only ? only.test(c[0]) : i % n === k); let bad = 0; const q = [...list];
    await Promise.all(Array.from({ length: lanes }, async () => { for (let c; (c = q.shift());) { const t = Date.now(); let line; try { const r = await c[1]({ job, env }); line = `ok    ${c[0]}${r ? '  ' + r : ''}`; } catch (e) { bad++; line = `FAIL  ${c[0]}  ${String(e?.stack || e).split('\n').slice(0, 3).join(' | ').slice(0, 700)}`; } console.log(`${line}  [${((Date.now() - t) / 1000).toFixed(1)}s]`); } }));
    console.log(`PART ${k}: ${list.length - bad} ok, ${bad} failed`); return bad;
  };
  return { job, all };
}
export const need = (c, m) => { if (!c) throw new Error(m); };
