// Speech: transcription, subtitles, translation and text to speech.
import { probe, run, acodec } from './ff.js';
import { burnCues } from './media.js';
import { parseSubs, toSRT, toVTT, toLRC, toASS, wordsToCues, wordsToText } from './subs.js';
import { clamp, extOf, fail, isRTL, text, utf8 } from './core.js';
import { SPEECH_LANGS } from './lists.js'; import { VOICES, MT_PAIRS } from './parts.js'; export { SPEECH_LANGS } from './lists.js'; export { VOICES, MT_PAIRS } from './parts.js';

const mtName = l => ({ en: 'English', fa: 'Persian', ar: 'Arabic' }[l]);

const RATE = 16000;
// Decodes to 16 kHz mono in a temporary file, so even hours of sound need little memory
export async function decode(ctx, file, seconds, to = 0.08) {
  const raw = ctx.tmp('pcm');
  await run({ P: ctx.P, progress: ctx.progress }, ['-i', file, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-c:a', 'pcm_s16le', raw], seconds, { to, msg: 'Reading the sound' });
  return raw;
}

// Cuts near every `target` seconds, at the quietest moment around, so no word is cut in two
export async function quietCuts(P, raw, total, target) {
  const cuts = [0]; let at = 0; const W = 0.1 * RATE | 0;
  while (total - at > target * 1.4) {
    const from = Math.floor((at + target * 0.75) * RATE), n = Math.floor(target * 0.5 * RATE);
    const b = await P.readRange(raw, from * 2, n * 2), s = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1);
    const e = []; for (let i = 0; i + W <= s.length; i += W) { let q = 0; for (let j = i; j < i + W; j += 4) q += s[j] * s[j]; e.push(q); }
    let best = 0, bs = Infinity; for (let i = 1; i < e.length - 1; i++) { const q = e[i - 1] + 2 * e[i] + e[i + 1]; if (q < bs) { bs = q; best = i; } }
    at = (from + (best + 0.5) * W) / RATE; cuts.push(at);
  }
  cuts.push(total); return cuts;
}

// Asks for all big parts at once, so that nobody has to say yes twice
function speechParts(P, opt) { const l = SPEECH_LANGS.find(l => l.code === opt.lang); return P.need('ffmpeg', l && 'asr-' + l.file, l && opt.translate && opt.translate !== 'no' && route(l.code.split('-')[0], opt.translate).map(s => 'mt-' + s)); }
export async function recognise(ctx, file, opt = {}, prog = { from: 0, to: 1 }) {
  const { P } = ctx, fixed = SPEECH_LANGS.find(l => l.code === opt.lang); await speechParts(P, opt); const step = (f, m) => ctx.progress(prog.from + (prog.to - prog.from) * f, m);
  const sub = { ...ctx, progress: step }, i = await probe(P, file); if (!i.audio) fail('This file has no sound to transcribe.');
  const raw = await decode(sub, file, i.duration), total = (await P.stat(raw)).size / 2 / RATE;
  if (total < 0.2) fail('This recording is empty.');
  const have = new Set(await P.speechPacks());
  const cores = P.cores(), n = clamp(Math.floor(cores * 0.4), 1, 8), workers = []; const worker = async k => workers[k] ||= await P.worker('asr');
  try {
    let lang = opt.lang && opt.lang !== 'auto' ? opt.lang : null, sure = 1;
    if (!lang) {
      step(0.09, 'Finding the language'); const w = await worker(0), all = SPEECH_LANGS.filter(l => !/^ar-/.test(l.code)), here = all.filter(l => have.has(l.file)).map(l => l.code);
      for (let at = 0; at < Math.min(total, 600) && !lang; at += 60) { const s = await P.readRange(raw, Math.floor(at * RATE) * 2, 60 * RATE * 2); let r = await w.call('detect', [s, all.map(l => l.code)]); if (r && here.length && r.prob < 0.8 && !here.includes(r.lang)) r = await w.call('detect', [s, here]) || r; if (r) { lang = r.lang; sure = r.prob; } } // a language whose file is missing counts only when it is quite certain
      if (!lang) return { words: [], lang: null, duration: total };
    }
    const L = SPEECH_LANGS.find(l => l.code === lang) || fail(`The transcriber does not know the language "${lang}".`);
    const cuts = await quietCuts(P, raw, total, clamp(total / n / 2, 20, 60)), parts = cuts.slice(0, -1).map((a, k) => [a, cuts[k + 1]]);
    const done = parts.map(() => 0), used = Math.min(n, parts.length), model = await P.speechPack(L.file);
    const report = () => step(0.1 + 0.9 * done.reduce((a, d, k) => a + d * (parts[k][1] - parts[k][0]), 0) / total, `Transcribing (${L.name})`);
    report(); let next = 0; const res = new Array(parts.length);
    await Promise.all(Array.from({ length: used }, async (_, k) => {
      const w = await worker(k); await w.call('load', [L.file, model]);
      while (next < parts.length) {
        const j = next++, [a, b] = parts[j];
        res[j] = await w.call('transcribe', [L.file, lang, await P.readRange(raw, Math.floor(a * RATE) * 2, (Math.floor(b * RATE) - Math.floor(a * RATE)) * 2), { offset: a, names: opt.names || '' }], f => { done[j] = f; report(); });
        done[j] = 1; report();
      }
    }));
    return { words: res.flat(), lang, sure, duration: total, name: L.name };
  } finally { workers.forEach(w => w?.terminate()); await P.remove(raw); }
}

const cueOpts = o => ({ maxChars: +o.maxChars || 42, lines: +o.lines || 2 });
export async function transcribe(ctx) {
  const { P, opt, file } = ctx, r = await recognise(ctx, file, opt), f = opt.format || 'txt';
  if (!r.words.length) fail('No speech was found in this file.');
  const spoken = r.words.filter(w => w.text.trim()), cues = () => wordsToCues(spoken, cueOpts(opt));
  if (f === 'docx') { const { textToDocx } = await import('./office.js'); await P.write(await ctx.out('transcript', 'docx'), await textToDocx(wordsToText(r.words, opt.stamps))); }
  else await P.write(await ctx.out(f === 'txt' ? 'transcript' : '', f), utf8({ txt: () => '\ufeff' + wordsToText(r.words, opt.stamps), srt: () => '\ufeff' + toSRT(cues()), vtt: () => toVTT(cues()), lrc: () => toLRC(cues()), json: () => JSON.stringify({ language: r.lang, duration: r.duration, words: spoken }, null, 1) }[f]()));
  ctx.note(`Language: ${r.name}`);
  ctx.data({ text: wordsToText(r.words, opt.stamps), transcript: { words: spoken, lang: r.lang, file } });
}

export async function autoSubtitle(ctx) {
  const { P, opt, file } = ctx; await speechParts(P, opt); const i = await probe(P, file); if (!i.video && opt.how !== 'file') fail('This file has no picture. Use Transcribe for sound files.');
  const burn = opt.how !== 'file', r = await recognise(ctx, file, opt, { from: 0, to: burn ? 0.6 : 0.95 });
  if (!r.words.length) fail('No speech was found in this video.');
  let cues = wordsToCues(r.words.filter(w => w.text.trim()), cueOpts(opt));
  if (opt.translate && opt.translate !== 'no') { ctx.progress(burn ? 0.62 : 0.96, 'Translating'); cues = await translateCues(ctx, cues, r.lang.split('-')[0], opt.translate, opt.both); }
  await P.write(await ctx.out('', 'srt'), utf8('\ufeff' + toSRT(cues)));
  if (burn) await burnCues(ctx, i, cues, { ...opt, highlight: opt.highlight && !(opt.translate && opt.translate !== 'no') }, { from: 0.65 });
  ctx.note(`Language: ${r.name}`); ctx.data({ transcript: { cues, lang: r.lang, file } });
}

// ---- translation

// The translator was taught with 0-9: other digits lead it astray
const latinDigits = t => t.replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6f0).replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/(\d)[٬،](?=\d{3})/g, '$1,').replace(/(\d)٫(?=\d)/g, '$1.');
const route = (from, to) => from === to ? [] : MT_PAIRS.includes(`${from}-${to}`) ? [`${from}-${to}`] : MT_PAIRS.includes(`${from}-en`) && MT_PAIRS.includes(`en-${to}`) ? [`${from}-en`, `en-${to}`] : fail(`Offline translation from ${mtName(from) || from} to ${mtName(to) || to} is not available.`);
export async function translator(P, from, to) {
  if (from === to) return { t: async a => a, close() {} };
  const steps = route(from, to); await P.need(steps.map(s => 'mt-' + s)); const w = await P.worker('mt');
  return {
    async t(texts, onProgress) {
      let cur = texts.map(x => (from === 'en' ? x : latinDigits(x)).replace(/\s+/g, ' ').trim());
      for (const [k, s] of steps.entries()) { const out = []; for (let i = 0; i < cur.length; i += 24) { out.push(...await w.call('translate', [s, cur.slice(i, i + 24).map(x => x || ' ')])); onProgress?.((k + Math.min(1, (i + 24) / cur.length)) / steps.length); } cur = out; }
      return cur.map((x, i) => !texts[i].trim() ? texts[i] : to === 'fa' ? x.split(' ').map(w => /[a-z@]/i.test(w) ? w : w.replace(/(\d),(?=\d{3})/g, '$1٬').replace(/\d/g, c => '۰۱۲۳۴۵۶۷۸۹'[c])).join(' ') : x);
    }, close: () => w.terminate()
  };
}
export const guessLang = s => { if (!isRTL(s)) return 'en'; return /[پچژگ]|می\u200c|\bاست\b|[یک]/.test(s) ? 'fa' : 'ar'; };

async function translateCues(ctx, cues, from, to, both) {
  const tr = await translator(ctx.P, from, to);
  try {
    // Whole sentences translate better than half ones: neighbouring cues of one sentence go together and are split again
    const groups = []; for (const c of cues) { const g = groups[groups.length - 1], l = g?.[g.length - 1]; if (l && !/[.!?؟…]["»”)]?$/.test(l.text) && c.start - l.end < 0.6 && g.length < 4) g.push(c); else groups.push([c]); }
    const out = await tr.t(groups.map(g => g.map(c => c.text.replace(/\n/g, ' ')).join(' ')));
    return groups.flatMap((g, k) => {
      const w = out[k].split(' ').filter(Boolean), total = g.reduce((s, c) => s + c.text.length, 0); let used = 0, acc = 0;
      return g.map((c, j) => { acc += c.text.length; const end = j === g.length - 1 ? w.length : Math.round(w.length * acc / total), t = w.slice(used, end).join(' '); used = end; const line = foldText(t || '…'); return { start: c.start, end: c.end, text: both ? c.text.replace(/\n/g, ' ') + '\n' + line.replace(/\n/g, ' ') : line }; });
    });
  } finally { tr.close(); }
}
const foldText = (t, max = 44) => { if (t.length <= max) return t; const w = t.split(' '); let a = '', k = 0; while (k < w.length && (a + ' ' + w[k]).length <= t.length / 2 + 3) a += (a ? ' ' : '') + w[k++]; return a ? a + '\n' + w.slice(k).join(' ') : t; };

export async function subtitleTranslate(ctx) {
  const { P, file, opt } = ctx, src = text(await P.read(file)), e = extOf(file), to = opt.to;
  if (e === 'txt' || e === 'md') {
    const lines = src.replace(/\r/g, '').split('\n'), from = opt.from === 'auto' ? guessLang(src) : opt.from, tr = await translator(P, from, to);
    try { await P.write(await ctx.out(to, e), utf8('\ufeff' + (await tr.t(lines, f => ctx.progress(f, 'Translating'))).join('\n'))); } finally { tr.close(); } return;
  }
  const cues = parseSubs(src, e); if (!cues.length) fail('There are no subtitles in this file.');
  const from = opt.from === 'auto' ? guessLang(cues.map(c => c.text).join(' ')) : opt.from, o = await translateCues(ctx, cues, from, to, opt.both);
  await P.write(await ctx.out(to, e === 'vtt' ? 'vtt' : 'srt'), utf8(e === 'vtt' ? toVTT(o) : '\ufeff' + toSRT(o)));
}
export async function subtitleConvert(ctx) {
  const { P, file, opt } = ctx, shift = +opt.shift || 0, k = +opt.stretch || 1;
  const cues = parseSubs(text(await P.read(file)), extOf(file)).map(c => ({ ...c, start: Math.max(0, c.start * k + shift), end: Math.max(0, c.end * k + shift) })).filter(c => c.end > 0);
  if (!cues.length) fail('There are no subtitles in this file.');
  await P.write(await ctx.out('', opt.format), utf8({ srt: () => '\ufeff' + toSRT(cues), vtt: () => toVTT(cues), lrc: () => toLRC(cues), ass: () => '\ufeff' + toASS(cues), txt: () => '\ufeff' + cues.map(c => c.text).join('\n') + '\n' }[opt.format]()));
}

// ---- text to speech

export async function speak(ctx, txt, voiceId, speed, onProgress) { // -> { rate, pcm, marks: [{text,start,end}] }
  const v = VOICES.find(x => x.id === voiceId) || VOICES.find(x => x.lang === voiceId?.slice(0, 2)) || VOICES[0], P = ctx.P; await P.need('voice-' + v.id, 'ffmpeg');
  const parts = txt.replace(/\r/g, '').split(/\n+/).flatMap(p => { const s = p.match(/[^.!?؟…。]+[.!?؟…。]*["»”)]*\s*/g) || []; return s.map((t, i) => ({ t: t.trim(), pause: i === s.length - 1 ? 0.55 : 0.22 })); }).filter(p => /[\p{L}\p{N}]/u.test(p.t));
  if (!parts.length) fail('Write some text first.');
  const n = Math.min(parts.length, clamp(Math.floor(P.cores() * 0.4), 1, 5)), ws = await Promise.all(Array.from({ length: n }, () => P.worker('tts'))); let done = 0, next = 0; const res = new Array(parts.length);
  try { await Promise.all(ws.map(async w => { while (next < parts.length) { const j = next++; res[j] = await w.call('say', [v, parts[j].t, speed]); onProgress?.(++done / parts.length); } })); } finally { ws.forEach(w => w.terminate()); }
  const rate = res[0].rate, gaps = parts.map(p => Math.round(p.pause * rate) * 2), pcm = new Uint8Array(res.reduce((a, r, k) => a + r.pcm.length + gaps[k], 0)), marks = []; let o = 0;
  res.forEach((r, k) => { pcm.set(r.pcm, o); marks.push({ text: parts[k].t, start: o / 2 / rate, end: (o + r.pcm.length) / 2 / rate }); o += r.pcm.length + gaps[k]; });
  return { rate, pcm, marks };
}
export async function textToSpeech(ctx) {
  const { P, opt } = ctx; let t = opt.text || '';
  if (ctx.file) { const { anyText } = await import('./office.js'); t = await anyText(ctx, ctx.file); }
  const r = await speak(ctx, t, opt.voice, +opt.speed || 1, f => ctx.progress(f * 0.95, 'Speaking')), raw = ctx.tmp('pcm'), e = opt.format || 'mp3';
  await P.write(raw, r.pcm);
  await P.ffmpeg(['-y', '-f', 's16le', '-ar', String(r.rate), '-ac', '1', '-i', raw, ...acodec(e, 128), await ctx.out(ctx.file ? 'spoken' : 'Speech', e)]);
  if (opt.subtitles) await P.write(await ctx.out(ctx.file ? 'spoken' : 'Speech', 'srt'), utf8('\ufeff' + toSRT(r.marks)));
}
