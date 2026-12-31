// The harder cases: long, big and unusual files. bash test/run.sh hard.mjs 4
import fs from 'node:fs'; import { harness, need, info, ff, T } from './kit.mjs';
export default async env => {
  const { job, all } = harness(env), one = async (tool, files, opt, f) => { const r = await job(tool, files, opt); if (r.error) throw new Error(r.error); return `${await f?.(r.files[0], r) || ''} ${r.notes.join('/')}`; }, pages = async f => (await env.ask('pdfInfo', [f, ''])).pages, mb = f => (fs.statSync(f).size / 1e6).toFixed(1) + ' MB';
  const cases = [
    ['22 min talk', () => one('transcribe', ['long.mp3'], { format: 'srt', lang: 'auto' }, (f, r) => { const t = fs.readFileSync(f, 'utf8'), l = t.trim().split('\n\n'), e = l.at(-1).split('\n')[1]; need(/00:2[12]:/.test(e), 'ends at ' + e); return `${l.length} lines, last ${e}, progress ${r.max.toFixed(2)}`; })],
    ['hdr convert', () => one('video-convert', ['hdr.mov'], { format: 'mp4', quality: 'good' }, f => { const i = info(f); need(i.v === 'h264' && Math.abs(i.d - 6) < 0.2, i.raw.slice(-300)); ff('-ss', '2', '-i', f, '-frames:v', '1', `${T}/hdr.png`); return i.raw.match(/Video: [^\n]{0,120}/)[0]; })],
    ['hdr trim and gif', async () => { const a = await one('video-trim', ['hdr.mov'], { start: 1, end: 3 }, f => { need(Math.abs(info(f).d - 2) < 0.1, 'length'); return info(f).v; }); return a + await one('video-gif', ['hdr.mov'], { start: 0, end: 1, width: 320 }, mb); }],
    ['hdr plays', async () => { const p = await env.ask('playable', [`${process.env.ABZAR_IN}/hdr.mov`, false]); need(p, 'nothing'); return JSON.stringify(p).slice(0, 150); }],
    ['big merge', () => one('pdf-merge', ['big.pdf', 'ten.pdf'], {}, async f => { need(await pages(f) === 610, 'pages ' + await pages(f)); return mb(f); })], ['big compress', () => one('pdf-compress', ['big.pdf'], { level: 'good' }, async f => { need(await pages(f) === 600, 'pages'); return mb(f); })],
    ['big numbers', () => one('pdf-numbers', ['big.pdf'], {}, async f => { need(await pages(f) === 600, 'pages'); need(/600/.test(await env.ask('pdfText', [f, 599, ''])), 'no number'); return mb(f); })], ['big split', () => one('pdf-split', ['big.pdf'], { mode: 'every', every: 100 }, (f, r) => { need(r.files.length === 6, r.files.length); return '6 files'; })], ['big to word', () => one('pdf-to-word', ['big.pdf'], { engine: 'builtin' }, mb)], ['big to jpg', () => one('pdf-to-jpg', ['big.pdf'], { dpi: 72 }, (f, r) => `${r.files.length} files ` + mb(f))]
  ];
  env.app.exit(await all(cases, 2) ? 1 : 0);
};
