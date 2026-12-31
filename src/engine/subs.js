// Subtitles: reading and writing srt, vtt, ass and txt, and turning recognised words into readable lines.
import { fmtTime, isRTL } from './core.js';

const T = s => { const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(s); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +('0.' + m[4]) : 0; };

export function parseSubs(src, ext = '') {
  const s = src.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  if (ext === 'ass' || ext === 'ssa' || /^\[Script Info\]/m.test(s)) {
    const cues = []; let fmt = null;
    for (const l of s.split('\n')) {
      if (/^Format:/.test(l) && /Text/.test(l)) fmt = l.slice(7).split(',').map(x => x.trim());
      const m = /^Dialogue:\s*(.*)$/.exec(l);
      if (m && fmt) { const p = m[1].split(','), n = fmt.length - 1, t = p.slice(n).join(','); cues.push({ start: T(p[fmt.indexOf('Start')]), end: T(p[fmt.indexOf('End')]), text: t.replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ') }); }
    }
    return cues.sort((a, b) => a.start - b.start);
  }
  const cues = [];
  for (const b of s.split(/\n{2,}/)) {
    const lines = b.split('\n'), k = lines.findIndex(l => l.includes('-->')); if (k < 0) continue;
    const [a, z] = lines[k].split('-->'); const t = lines.slice(k + 1).join('\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
    if (t) cues.push({ start: T(a), end: T(z), text: t });
  }
  return cues;
}

export const toSRT = c => c.map((x, i) => `${i + 1}\n${fmtTime(x.start, ',')} --> ${fmtTime(x.end, ',')}\n${x.text}\n`).join('\n');
export const toVTT = c => 'WEBVTT\n\n' + c.map(x => `${fmtTime(x.start)} --> ${fmtTime(x.end)}\n${x.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n');
export const toLRC = c => c.map(x => `[${String(Math.floor(x.start / 60)).padStart(2, '0')}:${(x.start % 60).toFixed(2).padStart(5, '0')}]${x.text.replace(/\n/g, ' ')}`).join('\n') + '\n';
const assTime = t => { const c = Math.round(t * 100); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
const assColor = (h, a = 0) => { const m = /^#?(..)(..)(..)/.exec(h || '#ffffff'); return `&H${Math.round(a * 255).toString(16).padStart(2, '0')}${m[3]}${m[2]}${m[1]}`.toUpperCase(); };

export function toASS(cues, { W = 1920, H = 1080, size = 'medium', color = '#ffffff', outline = '#000000', style = 'outline', position = 'bottom', font, bold = true, highlight, highlightColor = '#ffd54a' } = {}) {
  const px = Math.round(Math.min(W, H * 1.4) * ({ small: 0.034, medium: 0.043, large: 0.055, huge: 0.07 }[size] || 0.043)), box = style === 'box';
  const f = font || (cues.some(c => isRTL(c.text)) ? 'Tahoma' : 'Arial'), al = { bottom: 2, middle: 5, top: 8 }[position] || 2;
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: S,${f},${px},${assColor(color)},${assColor(color)},${assColor(outline, box ? 0.35 : 0)},${assColor(outline, box ? 0.35 : 0.4)},${bold ? -1 : 0},0,0,0,100,100,0,0,${box ? 3 : 1},${Math.max(1, Math.round(px * (box ? 0.22 : 0.07)))},${style === 'shadow' ? Math.round(px * 0.08) : 0},${al},${Math.round(W * 0.06)},${Math.round(W * 0.06)},${Math.round(H * 0.055)},-1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const clean = t => t.replace(/[{}]/g, m => m === '{' ? '(' : ')').replace(/\n/g, '\\N');
  const ev = (a, b, t) => `Dialogue: 0,${assTime(a)},${assTime(b)},S,,0,0,0,,${t}\n`;
  let body = '';
  for (const c of cues) {
    // Word by word highlighting, when the times of the words are known
    if (highlight && c.words?.length > 1) c.words.forEach((w, k) => {
      const a = k ? w.start : c.start, b = k < c.words.length - 1 ? c.words[k + 1].start : c.end;
      if (b > a) body += ev(a, b, c.words.map((x, j) => (x.br ? '\\N' : '') + (j === k ? `{\\c${assColor(highlightColor)}}${clean(x.text)}{\\c${assColor(color)}}` : clean(x.text))).join(' ').replace(/ \\N/g, '\\N'));
    }); else body += ev(c.start, c.end, clean(c.text));
  }
  return head + body;
}

// Words {text,start,end} -> subtitle cues of at most `lines` lines, broken where a reader would pause
export function wordsToCues(words, { maxChars = 42, lines = 2, maxTime = 6, gap = 0.7 } = {}) {
  const cues = []; let cur = [];
  const len = a => a.reduce((n, w) => n + w.text.length + 1, -1);
  const flush = () => { if (cur.length) cues.push(cur); cur = []; };
  for (const w0 of words) {
    if (!w0.text.trim()) { continue; }
    const w = { ...w0, text: w0.text.trim() }, last = cur[cur.length - 1];
    if (last) {
      const full = len(cur) + 1 + w.text.length > maxChars * lines || w.end - cur[0].start > maxTime;
      const sentence = /[.!?؟。！？…]["»”)]?$/.test(last.text) && len(cur) > 12;
      if (w.start - last.end > gap || sentence) flush();
      else if (full) { // back to the last comma, if there is one in the second half
        let k = cur.length; for (let j = cur.length - 1; j > cur.length / 2; j--) if (/[,،؛;:]$/.test(cur[j - 1].text)) { k = j; break; }
        const rest = cur.slice(k); cur = cur.slice(0, k); flush(); cur = rest;
      }
    }
    cur.push(w);
  }
  flush();
  const out = cues.map(ws => {
    const text = wrap(ws, maxChars, lines);
    return { start: ws[0].start, end: Math.max(ws[ws.length - 1].end, ws[0].start + 0.5), text, words: ws };
  });
  // Lines stay long enough to be read, without running into the next one
  out.forEach((c, k) => { const next = out[k + 1]?.start ?? Infinity; c.end = Math.min(Math.max(c.end + 0.25, c.start + Math.min(1.2, c.text.length / 17)), next - 0.04); if (c.end <= c.start) c.end = c.start + 0.2; });
  return out;
}
function wrap(ws, maxChars, lines) {
  const t = ws.map(w => w.text), total = t.join(' ').length;
  if (lines < 2 || total <= maxChars) return t.join(' ');
  let best = 1, bs = Infinity;
  for (let k = 1; k < t.length; k++) {
    const a = t.slice(0, k).join(' ').length, b = total - a - 1, s = Math.abs(a - b) + (a > maxChars || b > maxChars ? 100 : 0) - (/[,،؛;:.]$/.test(t[k - 1]) ? 8 : 0);
    if (s < bs) { bs = s; best = k; }
  }
  ws[best].br = true;
  return t.slice(0, best).join(' ') + '\n' + t.slice(best).join(' ');
}

// Plain text with paragraphs where the speaker pauses
export function wordsToText(words, stamps) {
  let s = '', last = null, start = true;
  for (const w of words) {
    if (/^\n+$/.test(w.text)) { s = s.trimEnd() + '\n\n'; start = true; continue; }
    if (last && w.start - last.end > 2.5 && !start) { s = s.trimEnd() + '\n\n'; start = true; }
    if (start && stamps) s += `[${fmtTime(w.start).slice(0, 8)}] `;
    s += w.text.trim() + ' '; last = w; start = false;
  }
  return s.trim() + '\n';
}
