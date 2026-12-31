// ffmpeg helpers: reading what a file contains, progress, and the output formats.
import { extOf, fail, parseTime, clamp } from './core.js';

const info = new Map();
export async function probe(P, path) {
  const st = await P.stat(path), key = path + '|' + st.size + '|' + st.mtime;
  if (info.has(key)) return info.get(key);
  const { log } = await P.ffmpeg(['-hide_banner', '-i', path], { allowFail: true });
  const r = parseProbe(log);
  if (!r.streams.length) fail('This file has no video or audio that can be read. It may be damaged.');
  info.set(key, r);
  return r;
}

export function parseProbe(log) {
  // Only the input part: a cover picture or an output section would confuse the numbers
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  const r = { duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, format: /Input #0, ([^\n]+?), from/.exec(log)?.[1] || '', streams: [], chapters: [] };
  let cur = null;
  for (const line of log.split(/\r?\n/)) {
    const s = /^\s*Stream #0:(\d+)(?:\[[^\]]*\])?(?:\((\w+)\))?: (Video|Audio|Subtitle|Data|Attachment): ([\w-]+)(.*)$/.exec(line);
    if (s) {
      cur = { index: +s[1], lang: s[2] && s[2] !== 'und' ? s[2] : '', type: s[3].toLowerCase(), codec: s[4], info: s[5] };
      if (cur.type === 'video') {
        const wh = /, (\d{2,5})x(\d{2,5})/.exec(s[5]); cur.width = wh ? +wh[1] : 0; cur.height = wh ? +wh[2] : 0;
        const f = /([\d.]+)(k?) fps/.exec(s[5]) || /([\d.]+)(k?) tbr/.exec(s[5]); cur.fps = f ? +f[1] * (f[2] ? 1000 : 1) : 25;
        const sar = /SAR (\d+):(\d+)/.exec(s[5]); cur.sar = sar && +sar[2] && +sar[1] ? +sar[1] / +sar[2] : 1;
        cur.pix = /, (yuv\w+|rgb\w+|bgr\w+|gbr\w+|gray\w*|pal8|nv12|p010le|ya8|argb|abgr)/.exec(s[5])?.[1] || '';
        cur.hdr = /smpte2084|arib-std-b67/.test(s[5]);
        // Which colour standard the numbers follow; files that do not say it are read the way players and browsers do
        const cs = /\((?:[^()]*?, )?(bt709|bt470bg|smpte170m|bt2020nc|fcc|smpte240m)/.exec(s[5])?.[1]; cur.plain = !cs; cur.matrix = cs === 'bt709' ? 'bt709' : cs === 'bt2020nc' ? 'bt2020' : cs ? 'bt601' : cur.codec === 'mjpeg' || cur.codec === 'webp' || cur.height < 720 ? 'bt601' : 'bt709';
        cur.cover = /attached pic/.test(s[5]);
      }
      if (cur.type === 'audio') { cur.rate = +(/(\d+) Hz/.exec(s[5])?.[1] || 0); const c = s[5].split(' Hz, ')[1] || '', d = /^(\d+)\.(\d)(?:\.(\d))?/.exec(c); cur.channels = /^mono/.test(c) ? 1 : /^(stereo|downmix)/.test(c) ? 2 : d ? +d[1] + +d[2] + +(d[3] || 0) : /^quad/.test(c) ? 4 : +(/^(\d+) channels/.exec(c)?.[1] || 0); }
      r.streams.push(cur);
    } else if (cur?.type === 'video') {
      const rot = /rotation of (-?[\d.]+) degrees/.exec(line) || /^\s*rotate\s*: (-?\d+)/.exec(line);
      if (rot && !cur.rotated) { cur.rotated = true; if (Math.round(Math.abs(+rot[1])) % 180 === 90) [cur.width, cur.height] = [cur.height, cur.width]; }
    }
  }
  r.video = r.streams.find(s => s.type === 'video' && !s.cover) || null;
  r.audio = r.streams.find(s => s.type === 'audio') || null;
  r.subs = r.streams.filter(s => s.type === 'subtitle');
  return r;
}

// Runs ffmpeg and reports progress against the expected length of the result
export async function run(ctx, args, seconds, { from = 0, to = 1, msg, cwd } = {}) {
  await ctx.P.ffmpeg(['-hide_banner', '-nostdin', '-y', ...args], {
    cwd,
    onLine: l => {
      const m = /time=(\d+:\d+:[\d.]+)/.exec(l);
      if (m && seconds > 0) ctx.progress(from + (to - from) * clamp(parseTime(m[1]) / seconds, 0, 1), msg);
    }
  });
  ctx.progress(to, msg);
}

let filters = null;
export async function hasFilter(P, name) {
  if (!filters) { const { log } = await P.ffmpeg(['-hide_banner', '-filters'], { stdoutText: true }); filters = new Set([...log.matchAll(/^ [T.][S.][C.]? +(\w+) +/gm)].map(m => m[1])); }
  return filters.has(name);
}

export const TONEMAP = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
// The start of a video filter chain: HDR phone recordings would look grey without tone mapping
export async function vhead(P, v) { return v?.hdr && await hasFilter(P, 'zscale') && await hasFilter(P, 'tonemap') ? [TONEMAP] : v?.plain && v.matrix === 'bt709' && /^yuv/.test(v.pix) ? ['setparams=colorspace=bt709'] : []; }

// quality: 'high' | 'good' | 'small'
const CRF = { high: 17, good: 21, small: 28 };
export function vcodec(ext, quality = 'good') {
  const q = CRF[quality] ?? 21;
  switch (ext) {
    case 'webm': return ['-c:v', 'libvpx-vp9', '-crf', String(q + 11), '-b:v', '0', '-row-mt', '1', '-cpu-used', '4', '-deadline', 'good', '-pix_fmt', 'yuv420p'];
    case 'avi': return ['-c:v', 'mpeg4', '-q:v', String({ high: 2, good: 4, small: 8 }[quality] || 4), '-pix_fmt', 'yuv420p'];
    case 'wmv': return ['-c:v', 'wmv2', '-b:v', { high: '8M', good: '4M', small: '1500k' }[quality] || '4M'];
    case 'flv': case '3gp': case 'mpg': case 'mpeg': case 'vob': break;
    default: return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(q), '-pix_fmt', 'yuv420p', ...(['mp4', 'mov', 'm4v'].includes(ext) ? ['-movflags', '+faststart'] : [])];
  }
  if (ext === 'mpg' || ext === 'mpeg' || ext === 'vob') return ['-c:v', 'mpeg2video', '-q:v', String({ high: 2, good: 4, small: 8 }[quality] || 4), '-pix_fmt', 'yuv420p'];
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(q), '-pix_fmt', 'yuv420p'];
}
// `src` is the sound that goes in, where it is known. Some encoders take no surround sound, and MP2 no unusual rates
export function acodec(ext, kbps = 192, rate, src) {
  const b = kbps + 'k', ar = rate ? ['-ar', String(rate)] : [], two = !src || !src.channels || src.channels > 2 ? ['-ac', '2'] : [], six = src?.channels >= 6 ? ['-ac', '6'] : two;
  switch (ext) {
    case 'mp3': return ['-c:a', 'libmp3lame', '-b:a', b, ...ar, ...two];
    case 'm4a': case 'aac': case 'm4b': case 'mp4': case 'mov': case 'm4v': case 'mkv': case 'flv': case '3gp': case 'ts': case 'mts': case 'm2ts': case 'mka': return ['-c:a', 'aac', '-b:a', b, ...ar];
    case 'm4r': return ['-c:a', 'aac', '-b:a', b, '-f', 'ipod', ...ar];
    case 'ogg': case 'ogv': return ['-c:a', 'libvorbis', '-q:a', String(kbps < 96 ? 0 : kbps < 128 ? 2 : kbps < 160 ? 4 : kbps < 224 ? 6 : kbps < 300 ? 8 : 9), ...ar];
    case 'oga': case 'opus': case 'webm': return ['-c:a', 'libopus', '-b:a', Math.min(kbps, 256) + 'k', ...six];
    case 'flac': return ['-c:a', 'flac', ...ar];
    case 'wav': return ['-c:a', 'pcm_s16le', ...ar];
    case 'aiff': case 'aif': return ['-c:a', 'pcm_s16be', ...ar];
    case 'wma': case 'wmv': return ['-c:a', 'wmav2', '-b:a', b, ...((rate || src?.rate || 0) > 48000 ? ['-ar', '48000'] : ar), ...two];
    case 'ac3': return ['-c:a', 'ac3', '-b:a', b, ...ar, ...(src?.channels > 6 ? six : [])];
    case 'mp2': case 'mpg': case 'mpeg': case 'vob': return ['-c:a', 'mp2', '-b:a', b, '-ar', [32000, 44100, 48000].includes(rate || src?.rate) ? String(rate || src.rate) : '48000', ...two];
    case 'amr': return ['-c:a', 'libopencore_amrnb', '-ar', '8000', '-ac', '1', '-b:a', '12.2k'];
    case 'avi': return ['-c:a', 'libmp3lame', '-b:a', b, ...ar, ...two];
    default: return ['-b:a', b, ...ar];
  }
}
// Keeps the container of the original when it can hold the new video, else mp4
export const sameVideoExt = p => ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'].includes(extOf(p)) ? extOf(p) : 'mp4';
export const sameAudioExt = p => ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wav', 'wma', 'aiff', 'ac3', 'mp2'].includes(extOf(p)) ? extOf(p) : 'mp3';

// atempo takes 0.5 to 2 well; anything else is a chain of steps
export function atempo(speed) {
  const f = []; let s = speed;
  while (s > 2) { f.push('atempo=2'); s /= 2; }
  while (s < 0.5) { f.push('atempo=0.5'); s /= 0.5; }
  f.push('atempo=' + s.toFixed(5));
  return f.join(',');
}
export const even = n => Math.max(2, Math.round(n / 2) * 2);
