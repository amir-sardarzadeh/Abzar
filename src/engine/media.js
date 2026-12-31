// Video and audio tools. Each function gets a ctx (see runner.js) and returns nothing: ctx.out() records the results.
import { probe, run, vhead, vcodec, acodec, sameVideoExt, sameAudioExt, atempo, hasFilter, even } from './ff.js';
import { parseTime, clamp, fail, extOf, stem, baseName, text, utf8, human } from './core.js';
import { EQ_BANDS, EQ_PRESETS } from './lists.js'; export { EQ_BANDS, EQ_PRESETS };
import { parseSubs, toASS, toSRT } from './subs.js';

const NEED_VIDEO = i => i.video || fail('This file has no picture, only sound. Use one of the audio tools for it.');
const NEED_AUDIO = i => i.audio || fail('This file has no sound.');
const chain = a => a.filter(Boolean).join(',') || 'null';

// Re-encodes the picture through a filter; the sound is copied when nothing changes it
async function videoFilter(ctx, suffix, { vf = [], af = [], duration, graph, inputs = [], pre = [], quality, ext, copyAudio = true, extra = [] }) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  const e = ext || sameVideoExt(file), out = await ctx.out(suffix, e), head = await vhead(P, i.video);
  const args = [...pre, '-i', file, ...inputs];
  if (graph) args.push('-filter_complex', graph(chain(head)), '-map', '[v]', ...(i.audio ? ['-map', af.length ? '[a]' : '0:a:0'] : []));
  else args.push('-map', '0:v:0', ...(i.audio ? ['-map', '0:a:0'] : []), '-vf', chain([...head, ...vf]), ...(af.length && i.audio ? ['-af', af.join(',')] : []));
  const same = copyAudio && !af.length && e === extOf(file);
  args.push(...vcodec(e, quality || opt.quality), ...(i.audio ? (same ? ['-c:a', 'copy'] : acodec(e, 192, 0, i.audio)) : []), '-map_metadata', '0', ...extra, out);
  await run(ctx, args, duration || i.duration);
}

export async function videoTrim(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  const a = parseTime(opt.start), b = opt.end === '' || opt.end == null ? i.duration : Math.min(parseTime(opt.end), i.duration);
  if (b - a < 0.04) fail('The end has to come after the start.');
  if (opt.mode === 'remove') {
    const e = sameVideoExt(file), out = await ctx.out('cut', e), h = chain(await vhead(P, i.video));
    const parts = [[0, a], [b, i.duration]].filter(([x, y]) => y - x > 0.04), g = [];
    if (!parts.length) fail('That would remove the whole video.');
    parts.forEach(([x, y], k) => { g.push(`[0:v]trim=${x}:${y},setpts=PTS-STARTPTS,${h}[v${k}]`); if (i.audio) g.push(`[0:a]atrim=${x}:${y},asetpts=PTS-STARTPTS[a${k}]`); });
    g.push(parts.map((_, k) => `[v${k}]${i.audio ? `[a${k}]` : ''}`).join('') + `concat=n=${parts.length}:v=1:a=${i.audio ? 1 : 0}[v]${i.audio ? '[a]' : ''}`);
    return run(ctx, ['-i', file, '-filter_complex', g.join(';'), '-map', '[v]', ...(i.audio ? ['-map', '[a]'] : []), ...vcodec(e, opt.quality), ...(i.audio ? acodec(e, 192, 0, i.audio) : []), out], i.duration - (b - a));
  }
  if (opt.mode === 'fast') {
    const e = extOf(file), out = await ctx.out('trimmed', e);
    return run(ctx, ['-ss', String(a), '-i', file, '-t', String(b - a), '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-avoid_negative_ts', 'make_zero', out], b - a);
  }
  const e = sameVideoExt(file), out = await ctx.out('trimmed', e), h = chain(await vhead(P, i.video));
  await run(ctx, ['-ss', String(a), '-i', file, '-t', String(b - a), '-map', '0:v:0', ...(i.audio ? ['-map', '0:a:0'] : []), '-vf', h, ...vcodec(e, opt.quality), ...(i.audio ? acodec(e, 192, 0, i.audio) : []), out], b - a);
}

export async function videoMerge(ctx) {
  const { P, files, opt } = ctx, infos = []; for (const f of files) { const i = await probe(P, f); NEED_VIDEO(i); infos.push(i); }
  const v0 = infos[0].video;
  let W = even(opt.size === 'largest' ? Math.max(...infos.map(i => i.video.width)) : v0.width), H = even(opt.size === 'largest' ? Math.max(...infos.map(i => i.video.height)) : v0.height);
  const fps = clamp(Math.round(v0.fps * 1000) / 1000 || 30, 5, 60), T = Math.max(0, +opt.fade || 0), g = [], n = files.length;
  const len = infos.map(i => i.duration);
  if (T && len.some(d => d <= 2 * T)) fail('One of the videos is too short for this transition. Choose a shorter one.');
  for (let k = 0; k < n; k++) {
    const h = await vhead(P, infos[k].video);
    g.push(`[${k}:v:0]${[...h, `scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`, 'setsar=1', `fps=${fps}`, 'format=yuv420p', 'settb=AVTB', 'setpts=PTS-STARTPTS'].join(',')}[v${k}]`);
    g.push((infos[k].audio ? `[${k}:a:0]aresample=48000:async=1,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=0:${len[k]},asetpts=PTS-STARTPTS` : `anullsrc=r=48000:cl=stereo,atrim=0:${len[k]}`) + `[a${k}]`);
  }
  let total = len.reduce((a, b) => a + b, 0);
  if (T) {
    let off = 0, v = 'v0', a = 'a0';
    for (let k = 1; k < n; k++) {
      off += len[k - 1] - T;
      g.push(`[${v}][v${k}]xfade=transition=${opt.transition || 'fade'}:duration=${T}:offset=${off.toFixed(3)}[x${k}]`, `[${a}][a${k}]acrossfade=d=${T}[y${k}]`); v = 'x' + k; a = 'y' + k;
    }
    total -= T * (n - 1); g.push(`[${v}]null[v]`, `[${a}]anull[a]`);
  } else g.push(files.map((_, k) => `[v${k}][a${k}]`).join('') + `concat=n=${n}:v=1:a=1[v][a]`);
  const out = await ctx.out('merged', opt.format || 'mp4');
  await run(ctx, [...files.flatMap(f => ['-i', f]), '-filter_complex', g.join(';'), '-map', '[v]', '-map', '[a]', ...vcodec(opt.format || 'mp4', opt.quality), ...acodec(opt.format || 'mp4'), out], total);
}

export async function videoAddAudio(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i); const m = await probe(P, opt.audio); NEED_AUDIO(m);
  const e = sameVideoExt(file), out = await ctx.out('with audio', e), D = i.duration, vol = (+opt.volume || 100) / 100, own = (+(opt.original ?? 100)) / 100, at = parseTime(opt.at || 0);
  const g = [`[1:a:0]${opt.loop ? 'aloop=loop=-1:size=2e9,' : ''}aresample=48000,volume=${vol}${at ? `,adelay=${Math.round(at * 1000)}:all=1` : ''},apad,atrim=0:${D}${opt.fade ? `,afade=t=out:st=${Math.max(0, D - 2)}:d=2` : ''}[m]`];
  const keep = i.audio && own > 0;
  if (keep) g.push(`[0:a:0]aresample=48000,volume=${own},apad,atrim=0:${D}[o]`, '[o][m]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.97[a]'); else g.push('[m]anull[a]');
  await run(ctx, ['-i', file, '-i', opt.audio, '-filter_complex', g.join(';'), '-map', '0:v:0', '-map', '[a]', '-c:v', e === extOf(file) ? 'copy' : vcodec(e)[1], ...acodec(e), '-t', String(D), out], D);
}

// Pictures placed on the video. The window draws text itself and hands it over as a picture, so what is seen is what is saved.
export async function videoOverlay(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  const items = opt.overlays || []; if (!items.length) fail('Put something on the video first.');
  const W = i.video.width, H = i.video.height, inputs = [], paths = [];
  for (const o of items) { let p = o.path; if (o.data) { p = ctx.tmp('png'); await P.write(p, o.data); } paths.push(p); inputs.push('-i', p); }
  await videoFilter(ctx, opt.suffix || 'edited', {
    inputs, graph: h => {
      const g = [`[0:v]${h}[b0]`];
      items.forEach((o, k) => {
        const w = even(o.w * W), hh = even(o.h * H), a = parseTime(o.start || 0), b = o.end ? parseTime(o.end) : i.duration + 1, op = o.opacity == null ? 1 : +o.opacity;
        const rot = +o.rotate ? `,rotate=${(+o.rotate * Math.PI / 180).toFixed(5)}:c=none:ow=rotw(${(+o.rotate * Math.PI / 180).toFixed(5)}):oh=roth(${(+o.rotate * Math.PI / 180).toFixed(5)})` : '';
        g.push(`[${k + 1}:v]format=rgba,scale=${w}:${hh}${op < 1 ? `,colorchannelmixer=aa=${op}` : ''}${rot},scale=out_color_matrix=${i.video.hdr ? 'bt709' : i.video.matrix}:out_range=${/^yuvj/.test(i.video.pix) ? 'pc' : 'tv'},format=yuva420p[i${k}]`);
        const cx = ((o.x + o.w / 2) * W).toFixed(1), cy = ((o.y + o.h / 2) * H).toFixed(1);
        g.push(`[b${k}][i${k}]overlay=x=${cx}-w/2:y=${cy}-h/2:enable='between(t,${a},${b})'${k === items.length - 1 ? ',format=yuv420p[v]' : `[b${k + 1}]`}`);
      });
      return g.join(';');
    }
  });
}

const box = (o, W, H, e = 2) => { // fractions of the picture -> whole pixels inside it
  const x = clamp(Math.round(o.x * W / e) * e, 0, W - 4), y = clamp(Math.round(o.y * H / e) * e, 0, H - 4);
  return { x, y, w: clamp(Math.round(o.w * W / e) * e, 4, W - x), h: clamp(Math.round(o.h * H / e) * e, 4, H - y) };
};
export async function videoDelogo(ctx) {
  const i = await probe(ctx.P, ctx.file); NEED_VIDEO(i);
  const b = ctx.opt.boxes || []; if (!b.length) fail('Draw a box around the logo first.');
  const { width: W, height: H } = i.video;
  await videoFilter(ctx, 'no logo', { vf: b.map(o => {
    const r = box(o, W, H); // delogo needs one pixel of picture all around
    r.x = Math.max(1, r.x); r.y = Math.max(1, r.y); r.w = Math.min(r.w, W - r.x - 1); r.h = Math.min(r.h, H - r.y - 1);
    return `delogo=x=${r.x}:y=${r.y}:w=${r.w}:h=${r.h}`;
  }) });
}
export async function videoCrop(ctx) {
  const i = await probe(ctx.P, ctx.file); NEED_VIDEO(i);
  const o = ctx.opt.boxes?.[0]; if (!o) fail('Draw the area to keep first.');
  const r = box(o, i.video.width, i.video.height);
  await videoFilter(ctx, 'cropped', { vf: [`crop=${r.w}:${r.h}:${r.x}:${r.y}`, 'setsar=1'] });
}
export const videoRotate = ctx => videoFilter(ctx, 'rotated', { vf: [{ 90: 'transpose=1', 180: 'transpose=1,transpose=1', 270: 'transpose=2' }[ctx.opt.angle] || 'null'] });
export const videoFlip = ctx => videoFilter(ctx, 'flipped', { vf: [{ h: 'hflip', v: 'vflip', both: 'hflip,vflip' }[ctx.opt.dir] || 'hflip'] });

export async function videoResize(ctx) {
  const { opt } = ctx, i = await probe(ctx.P, ctx.file); NEED_VIDEO(i);
  const { width: W, height: H } = i.video, fit = { pad: 'decrease', crop: 'increase' }[opt.fit];
  let w, h, vf;
  if (opt.preset === 'custom') { w = +opt.width || 0; h = +opt.height || 0; if (!w && !h) fail('Write a width or a height.'); }
  else if (/^\d+p$/.test(opt.preset)) { const p = parseInt(opt.preset); if (W >= H) h = p; else w = p; }
  else if (/^\d+%$/.test(opt.preset)) { w = W * parseInt(opt.preset) / 100; h = H * parseInt(opt.preset) / 100; }
  else { const [a, b] = opt.preset.split(':').map(Number), s = Math.max(W, H); if (a / b >= 1) { w = s; h = s * b / a; } else { h = s; w = s * a / b; } }
  if (w && h && !(/%$/.test(opt.preset))) {
    w = even(w); h = even(h);
    vf = opt.fit === 'stretch' ? `scale=${w}:${h}` : opt.fit === 'blur'
      ? `split[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=24[c];[b]scale=${w}:${h}:force_original_aspect_ratio=decrease[d];[c][d]overlay=(W-w)/2:(H-h)/2`
      : opt.fit === 'crop' ? `scale=${w}:${h}:force_original_aspect_ratio=${fit},crop=${w}:${h}` : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
  } else vf = `scale=${w ? even(w) : -2}:${h ? even(h) : -2}`;
  await videoFilter(ctx, 'resized', { vf: [vf, 'setsar=1'] });
}

export async function videoLoop(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file), n = clamp(+opt.times || 2, 2, 100), e = extOf(file), out = await ctx.out('x' + n, e);
  await run(ctx, ['-stream_loop', String(n - 1), '-i', file, '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', out], i.duration * n);
}
export async function videoVolume(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i); if (opt.mode !== 'mute') NEED_AUDIO(i);
  const e = extOf(file), out = await ctx.out(opt.mode === 'mute' ? 'muted' : 'volume', e), a = await volumeFilter(opt);
  await run(ctx, ['-i', file, '-map', '0:v:0', '-c:v', 'copy', ...(opt.mode === 'mute' ? ['-an'] : ['-map', '0:a:0', '-af', a, ...acodec(e, 192, 0, i.audio)]), out], i.duration);
}
const volumeFilter = o => o.mode === 'normalize' ? 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000' : `volume=${(+o.volume || 100) / 100}${+o.volume > 100 ? ',alimiter=limit=0.98' : ''}`;

export async function videoSpeed(ctx) {
  const { opt } = ctx, s = clamp(+opt.speed || 1, 0.1, 16), i = await probe(ctx.P, ctx.file); NEED_VIDEO(i);
  const mute = opt.sound === 'mute', e = sameVideoExt(ctx.file), out = await ctx.out(s + 'x', e), h = await vhead(ctx.P, i.video);
  const af = opt.sound === 'pitch' ? `aresample=48000,asetrate=${Math.round(48000 * s)},aresample=48000` : atempo(s);
  await run(ctx, ['-i', ctx.file, '-map', '0:v:0', '-vf', chain([...h, `setpts=PTS/${s}`, `fps=${clamp(i.video.fps || 30, 5, 60)}`]), ...(i.audio && !mute ? ['-map', '0:a:0', '-af', af, ...acodec(e, 192, 0, i.audio)] : ['-an']), ...vcodec(e, opt.quality), out], i.duration / s);
}

export async function videoStabilize(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  if (!await hasFilter(P, 'vidstabdetect')) return videoFilter(ctx, 'steady', { vf: ['deshake=rx=32:ry=32'] });
  const s = { light: 10, medium: 20, strong: 40 }[opt.strength] || 20, h = await vhead(P, i.video), e = sameVideoExt(file), out = await ctx.out('steady', e);
  // vid.stab writes its measurements next to the working folder: a plain file name avoids path escaping on Windows
  await run(ctx, ['-i', file, '-an', '-vf', 'vidstabdetect=shakiness=8:accuracy=15:result=moves.trf', '-f', 'null', '-'], i.duration, { to: 0.45, msg: 'Measuring the shaking', cwd: ctx.tmpdir });
  await run(ctx, ['-i', file, '-map', '0:v:0', ...(i.audio ? ['-map', '0:a:0', ...(e === extOf(file) ? ['-c:a', 'copy'] : acodec(e, 192, 0, i.audio))] : []), '-vf', chain([...h, `vidstabtransform=input=moves.trf:smoothing=${s}:optzoom=1:interpol=bicubic`, 'unsharp=5:5:0.6:3:3:0.3']), ...vcodec(e, opt.quality), out], i.duration, { from: 0.45, msg: 'Steadying the picture', cwd: ctx.tmpdir });
}

export async function videoCompress(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  const { width: W, height: H } = i.video, cap = +opt.maxHeight || 0, short = Math.min(W, H), h = await vhead(P, i.video);
  const vf = chain([...h, cap && short > cap ? (W >= H ? `scale=-2:${cap}` : `scale=${cap}:-2`) : '']);
  const out = await ctx.out('small', 'mp4'), hevc = opt.codec === 'h265';
  if (opt.mode === 'size') {
    const bits = (+opt.megabytes || 25) * 8e6 * 0.96, ab = i.audio ? 96000 : 0, vb = Math.floor(bits / i.duration - ab);
    if (vb < 40000) fail('The video is too long for this size. Choose a larger size.');
    const c = ['-c:v', 'libx264', '-preset', 'medium', '-b:v', String(vb), '-pix_fmt', 'yuv420p', '-passlogfile', 'pass'];
    await run(ctx, ['-i', file, '-map', '0:v:0', '-vf', vf, ...c, '-pass', '1', '-an', '-f', 'null', '-'], i.duration, { to: 0.45, msg: 'First look', cwd: ctx.tmpdir });
    return run(ctx, ['-i', file, '-map', '0:v:0', ...(i.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '96k'] : []), '-vf', vf, ...c, '-pass', '2', '-movflags', '+faststart', out], i.duration, { from: 0.45, msg: 'Compressing', cwd: ctx.tmpdir });
  }
  const crf = { light: 23, medium: 27, strong: 32 }[opt.level] || 27;
  await run(ctx, ['-i', file, '-map', '0:v:0', ...(i.audio ? ['-map', '0:a:0', '-c:a', 'aac', '-b:a', '128k'] : []), '-vf', vf, '-c:v', hevc ? 'libx265' : 'libx264', '-crf', String(hevc ? crf + 2 : crf), '-preset', hevc ? 'fast' : 'medium', ...(hevc ? ['-tag:v', 'hvc1', '-x265-params', 'log-level=error'] : []), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], i.duration);
}

export async function videoConvert(ctx) {
  const { P, file, opt } = ctx, e = opt.format, i = await probe(P, file);
  if (e === 'gif') return videoGif(ctx);
  NEED_VIDEO(i);
  const out = await ctx.out('', e), cap = +opt.maxHeight || 0, { width: W, height: H, codec } = i.video, h = await vhead(P, i.video);
  const canCopy = opt.quality === 'original' && !cap && !h.length && ({ mp4: /^(h264|hevc|mpeg4|av1)$/, mov: /^(h264|hevc|mpeg4|prores)$/, m4v: /^(h264|hevc)$/, mkv: /./, webm: /^(vp8|vp9|av1)$/, flv: /^h264$/, ts: /^(h264|hevc)$/ }[e]?.test(codec));
  const vf = chain([...h, cap && Math.min(W, H) > cap ? (W >= H ? `scale=-2:${cap}` : `scale=${cap}:-2`) : 'scale=trunc(iw/2)*2:trunc(ih/2)*2', e === '3gp' ? 'scale=-2:min(ih\\,480)' : '']);
  const q = opt.quality === 'original' ? 'high' : opt.quality;
  await run(ctx, ['-i', file, '-map', '0:v:0', '-map', '0:a:0?', ...(canCopy ? ['-c:v', 'copy'] : ['-vf', vf, ...vcodec(e, q)]), ...(i.audio ? acodec(e, 192, 0, i.audio) : []), ...(e === 'mkv' && i.subs.length ? ['-map', '0:s?', '-c:s', 'srt'] : []), '-map_metadata', '0', out], i.duration);
}
export async function videoGif(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  const a = parseTime(opt.start || 0), b = opt.end ? parseTime(opt.end) : i.duration, w = +opt.width || 480, out = await ctx.out('', 'gif');
  if (b <= a) fail('The end has to come after the start.');
  const h = await vhead(P, i.video);
  await run(ctx, ['-ss', String(a), '-t', String(b - a), '-i', file, '-filter_complex', `[0:v]${chain([...h, `fps=${+opt.fps || 12}`, `scale='min(${w},iw)':-2:flags=lanczos`])},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0', out], b - a);
}

// ---- audio

async function audioFilter(ctx, suffix, af, { seconds, ext, pre = [], rate } = {}) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_AUDIO(i);
  const e = ext || sameAudioExt(file), out = await ctx.out(suffix, e);
  await run(ctx, [...pre, '-i', file, '-map', '0:a:0', '-vn', ...(af ? ['-af', af] : []), ...acodec(e, +opt.kbps || 192, rate, i.audio), '-map_metadata', '0', out], seconds || i.duration);
}
export async function audioTrim(ctx) {
  const { opt } = ctx, i = await probe(ctx.P, ctx.file); NEED_AUDIO(i);
  const a = parseTime(opt.start), b = opt.end === '' || opt.end == null ? i.duration : Math.min(parseTime(opt.end), i.duration);
  if (b - a < 0.02) fail('The end has to come after the start.');
  const fi = +opt.fadeIn || 0, fo = +opt.fadeOut || 0, D = opt.mode === 'remove' ? i.duration - (b - a) : b - a;
  const f = [opt.mode === 'remove' ? `aselect='not(between(t,${a},${b}))',asetpts=N/SR/TB` : `atrim=${a}:${b},asetpts=PTS-STARTPTS`, fi ? `afade=t=in:d=${fi}` : '', fo ? `afade=t=out:st=${Math.max(0, D - fo)}:d=${fo}` : ''].filter(Boolean).join(',');
  await audioFilter(ctx, 'trimmed', f, { seconds: D, ext: opt.format && opt.format !== 'same' ? opt.format : undefined });
}
export const audioVolume = ctx => audioFilter(ctx, 'volume', volumeFilter(ctx.opt));
export async function audioSpeed(ctx) { const s = clamp(+ctx.opt.speed || 1, 0.25, 8), i = await probe(ctx.P, ctx.file); await audioFilter(ctx, s + 'x', atempo(s), { seconds: i.duration / s }); }
export async function audioPitch(ctx) {
  const r = 2 ** ((+ctx.opt.semitones || 0) / 12);
  await audioFilter(ctx, 'pitch', await hasFilter(ctx.P, 'rubberband') ? `rubberband=pitch=${r.toFixed(6)}` : `aresample=48000,asetrate=${Math.round(48000 * r)},aresample=48000,${atempo(1 / r)}`);
}
export const eqFilter = g => EQ_BANDS.map((f, k) => +g[k] ? `equalizer=f=${f}:t=o:w=1:g=${+g[k]}` : '').filter(Boolean).concat('alimiter=limit=0.98').join(',');
export const audioEqualizer = ctx => audioFilter(ctx, 'eq', eqFilter(ctx.opt.preset === 'custom' ? ctx.opt.gains || [] : EQ_PRESETS[ctx.opt.preset] || EQ_PRESETS.flat));
export const audioReverse = ctx => audioFilter(ctx, 'reversed', 'areverse');
export const DENOISE = { light: 'highpass=f=60,afftdn=nr=10:nf=-40:tn=1', medium: 'highpass=f=80,afftdn=nr=18:nf=-35:tn=1', strong: 'highpass=f=100,afftdn=nr=30:nf=-28:tn=1,lowpass=f=11000' };
export const audioDenoise = ctx => audioFilter(ctx, 'clean', DENOISE[ctx.opt.strength] || DENOISE.medium);
export async function audioSilence(ctx) {
  const o = ctx.opt, d = +o.min || 0.6, t = +o.level || -38;
  await audioFilter(ctx, 'no silence', `silenceremove=start_periods=1:start_duration=0:start_threshold=${t}dB:stop_periods=-1:stop_duration=${d}:stop_threshold=${t}dB:stop_silence=0.15`);
}
export async function audioMerge(ctx) {
  const { P, files, opt } = ctx, infos = []; for (const f of files) { const i = await probe(P, f); NEED_AUDIO(i); infos.push(i); }
  const T = +opt.crossfade || 0, g = files.map((_, k) => `[${k}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[a${k}]`);
  if (T && infos.some(i => i.duration <= 2 * T)) fail('One of the recordings is too short for this crossfade.');
  if (T) { let a = 'a0'; for (let k = 1; k < files.length; k++) { g.push(`[${a}][a${k}]acrossfade=d=${T}[y${k}]`); a = 'y' + k; } g.push(`[${a}]anull[a]`); }
  else g.push(files.map((_, k) => `[a${k}]`).join('') + `concat=n=${files.length}:v=0:a=1[a]`);
  const e = opt.format || 'mp3', out = await ctx.out('joined', e);
  await run(ctx, [...files.flatMap(f => ['-i', f]), '-filter_complex', g.join(';'), '-map', '[a]', ...acodec(e, +opt.kbps || 192), out], infos.reduce((s, i) => s + i.duration, 0));
}
export async function audioConvert(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_AUDIO(i);
  const e = opt.format || 'mp3', out = await ctx.out('', e), D = e === 'm4r' ? Math.min(30, i.duration) : i.duration;
  await run(ctx, ['-i', file, '-map', '0:a:0', '-vn', ...(e === 'm4r' ? ['-t', '30'] : []), ...acodec(e, +opt.kbps || 192, +opt.rate || undefined, i.audio), ...(+opt.channels ? ['-ac', opt.channels] : []), '-map_metadata', '0', out], D);
}

// ---- subtitles on a video

export async function subtitleBurn(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file); NEED_VIDEO(i);
  const cues = opt.cues || parseSubs(text(await P.read(opt.subtitles)), extOf(opt.subtitles));
  if (!cues.length) fail('There are no subtitles in this file.');
  await burnCues(ctx, i, cues, opt);
}
export async function burnCues(ctx, i, cues, opt, prog = {}) {
  const { P, file } = ctx;
  if (opt.how === 'soft') {
    const e = extOf(file) === 'mkv' ? 'mkv' : 'mp4', out = await ctx.out('subtitled', e);
    await P.write(ctx.tmpdir + '/subs.srt', utf8(toSRT(cues)));
    return run(ctx, ['-i', file, '-i', 'subs.srt', '-map', '0:v:0', '-map', '0:a?', '-map', '1:0', '-c', 'copy', '-c:s', e === 'mkv' ? 'srt' : 'mov_text', '-disposition:s:0', 'default', out], i.duration, { cwd: ctx.tmpdir, ...prog });
  }
  await P.write(ctx.tmpdir + '/subs.ass', utf8(toASS(cues, { ...opt, W: i.video.width, H: i.video.height })));
  const e = sameVideoExt(file), out = await ctx.out('subtitled', e), h = await vhead(P, i.video);
  await run(ctx, ['-i', file, '-map', '0:v:0', ...(i.audio ? ['-map', '0:a:0', ...(e === extOf(file) ? ['-c:a', 'copy'] : acodec(e, 192, 0, i.audio))] : []), '-vf', chain([...h, 'ass=subs.ass']), ...vcodec(e, opt.quality), out], i.duration, { cwd: ctx.tmpdir, msg: 'Writing the subtitles on the video', ...prog });
}

// ---- pictures

const IMG = { jpg: q => ['-q:v', String({ high: 1, good: 3, small: 8 }[q] || 2)], png: () => [], webp: q => ['-c:v', 'libwebp', '-quality', String({ high: 95, good: 82, small: 60 }[q] || 85)], avif: q => ['-c:v', 'libaom-av1', '-still-picture', '1', '-crf', String({ high: 18, good: 28, small: 40 }[q] || 28), '-cpu-used', '6', '-pix_fmt', 'yuv420p'], gif: () => [], bmp: () => [], tiff: () => ['-compression_algo', 'deflate'], jp2: () => [] };
export async function readImage(ctx, file) { // -> a path ffmpeg can read
  const { P } = ctx, e = extOf(file);
  if (e === 'heic' || e === 'heif') { const { heicToPng } = await P.module('heic'); const t = ctx.tmp('png'); await P.write(t, await heicToPng(P, await P.read(file))); return t; }
  if (e === 'svg') { const t = ctx.tmp('png'); await P.write(t, await P.svgToPng(await P.read(file), +ctx.opt.width || 0)); return t; }
  return file;
}
export async function imageConvert(ctx) {
  const { P, file, opt } = ctx, e = opt.format || 'jpg', src = await readImage(ctx, file);
  if (e === 'pdf') { const { imagesToPdf } = await import('./pdf.js'); return imagesToPdf({ ...ctx, files: [src], opt: { size: 'fit', margin: 0 } }); }
  const vf = [], w = +opt.width || 0, h = +opt.height || 0;
  if (opt.scale && +opt.scale !== 100) vf.push(`scale=iw*${+opt.scale / 100}:-1:flags=lanczos`);
  else if (w || h) vf.push(`scale=${w || -1}:${h || -1}:flags=lanczos`);
  if (+opt.rotate) vf.push({ 90: 'transpose=1', 180: 'transpose=1,transpose=1', 270: 'transpose=2' }[opt.rotate]);
  if (e === 'ico') {
    const sizes = [16, 32, 48, 64, 128, 256], outp = await ctx.out('', 'ico'), pngs = [];
    for (const s of sizes) { const t = ctx.tmp('png'); await P.ffmpeg(['-y', '-i', src, '-frames:v', '1', '-vf', `scale=${s}:${s}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${s}:${s}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`, t]); pngs.push(await P.read(t)); }
    return P.write(outp, packIco(sizes, pngs));
  }
  const out = await ctx.out('', e), flat = ['jpg', 'bmp', 'avif'].includes(e);
  // Transparent parts become white, not black, in formats without transparency
  const args = flat ? ['-filter_complex', `[0:v]${chain([...vf, 'format=rgba'])},split[a][b];[a]drawbox=c=white:t=fill:replace=1[w];[w][b]overlay=format=auto,format=${e === 'jpg' ? 'yuvj444p' : e === 'avif' ? 'yuv420p' : 'bgr24'}${e === 'avif' ? '' : ''}[o]`, '-map', '[o]'] : vf.length ? ['-vf', vf.join(',')] : [];
  const anim = extOf(file) === 'gif' && (e === 'webp' || e === 'gif');
  await P.ffmpeg(['-y', '-i', src, ...args, ...(anim ? ['-loop', '0'] : ['-frames:v', '1', ...(e === 'webp' || e === 'gif' ? [] : ['-update', '1'])]), ...(IMG[e]?.(opt.quality) || []), out]);
}
function packIco(sizes, pngs) {
  const head = 6 + 16 * sizes.length, out = new Uint8Array(head + pngs.reduce((a, p) => a + p.length, 0)), d = new DataView(out.buffer);
  d.setUint16(2, 1, true); d.setUint16(4, sizes.length, true); let o = head;
  sizes.forEach((s, k) => { const e = 6 + 16 * k; out[e] = out[e + 1] = s % 256; d.setUint16(e + 4, 1, true); d.setUint16(e + 6, 32, true); d.setUint32(e + 8, pngs[k].length, true); d.setUint32(e + 12, o, true); out.set(pngs[k], o); o += pngs[k].length; });
  return out;
}
export async function imageCompress(ctx) {
  const { P, file, opt } = ctx, e = opt.format === 'same' || !opt.format ? (['png', 'webp', 'avif'].includes(extOf(file)) ? extOf(file) : 'jpg') : opt.format; let made = '';
  if (e === 'png' && opt.quality !== 'high') {
    const src = await readImage(ctx, file), raw = ctx.tmp('raw'), v = (await probe(P, src)).video, k = opt.scale && +opt.scale !== 100 ? +opt.scale / 100 : 1, w = Math.max(1, Math.round(v.width * k)), h = Math.max(1, Math.round(v.height * k)); if (w * h > 1.2e8) fail('This picture is too large.');
    await P.ffmpeg(['-y', '-i', src, '-frames:v', '1', ...(k === 1 ? [] : ['-vf', `scale=${w}:${h}:flags=lanczos`]), '-pix_fmt', 'rgba', '-f', 'rawvideo', raw]); const { smallPng } = await import('./pngsmall.js'); made = await ctx.out('', 'png'); await P.write(made, smallPng(new Uint8Array(await P.read(raw)), w, h, opt.quality === 'small' ? 64 : 256));
  } else await imageConvert({ ...ctx, out: async (...x) => made = await ctx.out(...x), opt: { ...opt, format: e } });
  const a = (await P.stat(file)).size, b = made ? (await P.stat(made)).size : 0; if (b >= a * 0.99 && e === extOf(file).replace('jpeg', 'jpg') && !(+opt.scale && +opt.scale !== 100) && !+opt.width && !+opt.height) { await P.write(made, await P.read(file)); ctx.note('This picture was already as small as it gets.'); } else if (b && b < a) ctx.note(`${human(a)} → ${human(b)}, ${Math.round(100 - b / a * 100)}% smaller`);
}
export { baseName, stem };
// A recording made in the window: browsers write files without a length, so it is written again
export async function finishRecording(ctx) {
  const { P, file, opt } = ctx, i = await probe(P, file), e = opt.format, name = (opt.name || 'Recording') + '.x', out = await ctx.out('', e, name), D = +opt.seconds || i.duration;
  if (!i.video) { NEED_AUDIO(i); return run(ctx, ['-i', file, '-vn', ...(opt.denoise ? ['-af', DENOISE.light] : []), ...acodec(e, 192, 0, i.audio), out], D); }
  await run(ctx, ['-i', file, '-map', '0:v:0', '-map', '0:a:0?', ...(e === 'webm' ? ['-c', 'copy'] : ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=30', ...vcodec(e, 'good'), ...(i.audio ? [...(opt.denoise ? ['-af', DENOISE.light] : []), ...acodec(e, 192, 0, i.audio)] : [])]), out], D);
}
