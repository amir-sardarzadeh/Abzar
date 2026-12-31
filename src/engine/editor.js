// Turns a project of the video editor into a file: one ffmpeg graph for all pictures, titles and sounds.
import { probe, run, vcodec, acodec, atempo, TONEMAP, hasFilter } from './ff.js';
import { DENOISE } from './media.js';
import { toASS } from './subs.js';
import { colorMatrix, placeClip, projectLength, sizeFor } from './editormodel.js';
import { clamp, extOf, fail, utf8 } from './core.js';

const f3 = x => (+x).toFixed(3), even = n => Math.max(2, Math.round(n / 2) * 2), hex = c => '0x' + (c || '#000000').replace('#', '').slice(0, 6);
// The colour change as a table: ffmpeg's mixer would cut bright colours off before the last step
const cube = m => { const N = 33, o = [`LUT_3D_SIZE ${N}`]; for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) o.push([0, 4, 8].map(k => clamp((m[k] * r + m[k + 1] * g + m[k + 2] * b) / (N - 1) + m[k + 3], 0, 1).toFixed(5)).join(' ')); return o.join('\n') + '\n'; };
const STILL = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'avif', 'svg'];

export async function render(ctx) {
  const { P, opt } = ctx, p = opt.project, X = opt.export || {}, fmt = X.format || 'mp4', total = projectLength(p); if (!(total > 0.05)) fail('The timeline is empty. Add a video, a picture or a sound first.');
  const [W, H] = sizeFor(p.ratio, X.height || 1080), fps = +X.fps || p.fps || 30, inputs = [], g = [], audio = []; let n = 0, last = 'base', serial = 0; const onlySound = ['mp3', 'wav', 'm4a'].includes(fmt);
  const add = (...a) => { inputs.push(...a); return n++; }, { readImage } = await import('./media.js');
  g.push(`color=c=${hex(p.background)}:s=${W}x${H}:r=${fps}:d=${f3(total)},format=gbrp,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[base]`);
  for (const track of p.tracks) for (const [ci, c] of [...track.clips].sort((a, b) => a.start - b.start).entries()) {
    const next = [...track.clips].sort((a, b) => a.start - b.start)[ci + 1], lap = next?.transition?.type ? Math.max(0, c.start + c.dur - next.start) : 0; // the sound fades over into the next clip
    const speed = c.speed || 1, D = c.dur, visual = !track.hidden && c.type !== 'audio' && !onlySound; let info = null;
    if (c.type === 'video' || c.type === 'audio') { info = await probe(P, c.path); }
    if (visual) {
      let k, sw, sh, still = false, mx = 'bt601'; const chain = [];
      if (c.type === 'text') { const t = ctx.tmp('png'); await P.write(t, c.png); k = add('-loop', '1', '-framerate', String(fps), '-t', f3(D), '-i', t); sw = W; sh = H; still = true; }
      else if (c.type === 'color') { k = add('-f', 'lavfi', '-t', f3(D), '-i', `color=c=${hex(c.color)}:s=${W}x${H}:r=${fps},format=gbrp`); sw = W; sh = H; }
      else if (c.type === 'image') { const src = await readImage({ ...ctx, file: c.path }, c.path), i = await probe(P, src), gif = extOf(src) === 'gif'; k = gif ? add('-stream_loop', '-1', '-t', f3(D), '-i', src) : add('-loop', '1', '-framerate', String(fps), '-t', f3(D), '-i', src); sw = i.video.width; sh = i.video.height; still = true; mx = i.video.matrix; }
      else { if (!info.video) continue; k = add('-ss', f3(c.in || 0), '-t', f3(D * speed + 0.05), '-i', c.path); sw = info.video.width * (info.video.sar || 1); sh = info.video.height; mx = info.video.hdr ? 'bt709' : info.video.matrix; if (info.video.hdr && await hasFilter(P, 'zscale')) chain.push(TONEMAP); }
      const cm = `${c.type === 'color' ? '' : ':in_color_matrix=' + mx}:out_color_matrix=bt709:out_range=tv`, q = c.crop, r = c.type === 'text' ? { cx: W / 2, cy: H / 2, w: W, h: H } : placeClip(c, sw, sh, W, H), w = even(r.w), h = even(r.h);
      chain.push(`setpts=(PTS-STARTPTS)/${speed}`, `fps=${fps}`); if (q && (q.w < 0.999 || q.h < 0.999)) chain.push(`crop=iw*${f3(q.w)}:ih*${f3(q.h)}:iw*${f3(q.x)}:ih*${f3(q.y)}`);
      if (c.fit === 'blur' && c.type !== 'text') { const s = ++serial; g.push(`[${k}:v]${chain.join(',')},split[s${s}a][s${s}b]`, `[s${s}a]scale=${W}:${H}:force_original_aspect_ratio=increase${cm},crop=${W}:${H},gblur=sigma=${Math.round(H / 36)},eq=brightness=-0.08,setsar=1,setpts=PTS+${f3(c.start)}/TB,format=yuv420p[s${s}c]`, `[${last}][s${s}c]overlay=0:0:eof_action=pass:enable='between(t,${f3(c.start)},${f3(c.start + D - 0.5 / fps)})'[v${s}]`); last = 'v' + s; chain.length = 0; chain.push(`[s${s}b]null`); }
      const head = chain[0].startsWith('[') ? '' : `[${k}:v]`; chain.push(`scale=${w}:${h}:flags=bicubic${cm}`, 'setsar=1'); const tr = c.transition, T = tr?.type ? clamp(+tr.dur || 0.5, 0.1, D * 0.9) : 0, fi = +c.fadeIn || 0, fo = +c.fadeOut || 0;
      const mat = colorMatrix(c), ang = ((+c.rotate || 0) % 360) * Math.PI / 180, wipe = tr && ['wipeleft', 'wiperight', 'circleopen'].includes(tr.type), alpha = still || c.chroma || (c.opacity ?? 1) < 1 || ang || tr?.type === 'fade' || tr?.type === 'fadeblack' || wipe || fi || fo;
      if (c.flipH) chain.push('hflip'); if (c.flipV) chain.push('vflip'); if (alpha || mat) chain.push('format=rgba'); if (c.chroma) chain.push(`chromakey=${hex(c.chroma.color)}:${f3(clamp((c.chroma.level ?? 30) / 100 * 0.45, 0.01, 0.6))}:0.06`, 'format=rgba');
      if (mat) { const name = `lut${++serial}.cube`; await P.write(`${ctx.tmpdir}/${name}`, utf8(cube(mat))); chain.push(`lut3d=file=${name}:interp=tetrahedral`); }
      if (+c.adjust?.blur) chain.push(`gblur=sigma=${f3(c.adjust.blur / 100 * H / 40)}`); if ((c.opacity ?? 1) < 1) chain.push(`colorchannelmixer=aa=${f3(c.opacity)}`); if (ang) chain.push(`rotate=${ang.toFixed(5)}:c=none:ow=rotw(${ang.toFixed(5)}):oh=roth(${ang.toFixed(5)})`);
      if (tr?.type === 'fade') chain.push(`fade=t=in:d=${f3(T)}:alpha=1`); if (tr?.type === 'fadeblack') chain.push(`fade=t=in:st=${f3(T / 2)}:d=${f3(T / 2)}:alpha=1`); if (fi) chain.push(`fade=t=in:d=${f3(fi)}:alpha=1`); if (fo) chain.push(`fade=t=out:st=${f3(D - fo)}:d=${f3(fo)}:alpha=1`);
      if (alpha || mat) chain.push(`scale=out_color_matrix=bt709:out_range=tv,format=yuva420p`); else chain.push('format=yuv420p');
      const s = ++serial, shift = `setpts=PTS+${f3(c.start)}/TB`;
      if (wipe) { const ww = ang ? `${even(w * Math.abs(Math.cos(ang)) + h * Math.abs(Math.sin(ang)))}x${even(w * Math.abs(Math.sin(ang)) + h * Math.abs(Math.cos(ang)))}` : `${w}x${h}`; g.push(`${head}${chain.join(',')},settb=AVTB,fps=${fps}[w${s}]`, `color=c=black@0:s=${ww}:r=${fps}:d=${f3(T)},format=yuva420p,settb=AVTB,fps=${fps}[e${s}]`, `[e${s}][w${s}]xfade=transition=${tr.type}:duration=${f3(T - 1 / fps)}:offset=0,${shift}[c${s}]`); } else g.push(`${head}${chain.join(',')},${shift}[c${s}]`);
      // Slides: the clip moves in while the one before it is still there
      const X0 = `${f3(r.cx)}-w/2`, Y0 = `${f3(r.cy)}-h/2`, u = `max(0,1-(t-${f3(c.start)})/${f3(T || 1)})`, ease = `pow(${u},3)`; const anim = c.type === 'text' ? c.anim : ''; const u2 = `pow(max(0,1-(t-${f3(c.start)})/0.5),3)`;
      const x = tr?.type === 'slideleft' ? `${X0}+${W}*${ease}` : tr?.type === 'slideright' ? `${X0}-${W}*${ease}` : anim === 'left' ? `${X0}-${W}*0.4*${u2}` : X0, y = tr?.type === 'slideup' ? `${Y0}+${H}*${ease}` : anim === 'up' ? `${Y0}+${H}*0.25*${u2}` : Y0;
      if (tr?.type === 'fadeblack') { g.push(`color=c=black:s=${w}x${h}:r=${fps}:d=${f3(T + 2 / fps)},format=rgba${ang ? `,rotate=${ang.toFixed(5)}:c=none:ow=rotw(${ang.toFixed(5)}):oh=roth(${ang.toFixed(5)})` : ''}${(c.opacity ?? 1) < 1 ? `,colorchannelmixer=aa=${f3(c.opacity)}` : ''},fade=t=in:d=${f3(T / 2)}:alpha=1,${shift}[k${s}]`, `[${last}][k${s}]overlay=x=${X0}:y=${Y0}:eof_action=pass:enable='between(t,${f3(c.start)},${f3(c.start + T)})'[n${s}]`); last = 'n' + s; }
      g.push(`[${last}][c${s}]overlay=x='${x}':y='${y}':eof_action=pass:enable='between(t,${f3(c.start)},${f3(c.start + D - 0.5 / fps)})'[v${s}]`); last = 'v' + s;
    }
    if (info?.audio && !track.muted && !c.muted && (c.volume ?? 100) > 0) {
      const k = add('-ss', f3(c.in || 0), '-t', f3(D * speed + 0.02), '-i', c.path), s = ++serial, fi = +c.audioIn || (c.transition?.type ? +c.transition.dur || 0.5 : 0), fo = +c.audioOut || lap, a = ['aresample=48000:async=1', 'aformat=sample_fmts=fltp:channel_layouts=stereo'];
      if (speed !== 1) a.push(atempo(speed)); if (c.denoise) a.push(DENOISE.medium); a.push(`atrim=0:${f3(D)}`, 'asetpts=PTS-STARTPTS'); if ((c.volume ?? 100) !== 100) a.push(`volume=${f3(c.volume / 100)}`); if (fi) a.push(`afade=t=in:d=${f3(fi)}`); if (fo) a.push(`afade=t=out:st=${f3(Math.max(0, D - fo))}:d=${f3(fo)}`); if (c.start > 0) a.push(`adelay=${Math.round(c.start * 1000)}:all=1`);
      g.push(`[${k}:a:0]${a.join(',')}[a${s}]`); audio.push(`[a${s}]`);
    }
  }
  g.push(`anullsrc=r=48000:cl=stereo,atrim=0:${f3(total)}[a0]`, `[a0]${audio.join('')}amix=inputs=${audio.length + 1}:duration=first:normalize=0:dropout_transition=0,alimiter=limit=0.97:level=0[a]`);
  if (!onlySound) { const caps = (p.captions?.cues || []).filter(c => c.start < total); if (caps.length && !p.captions.hidden) { await P.write(ctx.tmpdir + '/subs.ass', utf8(toASS(caps, { ...p.captions.style, W, H }))); g.push(`[${last}]ass=subs.ass[v]`); } else g.push(`[${last}]null[v]`); } else g.shift();
  const out = await ctx.out('', fmt, (opt.name || 'My video') + '.x'), script = ctx.tmpdir + '/graph.txt';
  if (fmt === 'gif') { g.push('[v]fps=12,scale=min(640\\,iw):-2:flags=lanczos,split[p][q]', '[p]palettegen=stats_mode=diff[r]', '[q][r]paletteuse=dither=bayer:bayer_scale=4[z]', '[a]anullsink'); }
  // Long graphs do not fit on a Windows command line, so ffmpeg reads this one from a file
  await P.write(script, utf8(g.join(';\n')));
  const maps = onlySound ? ['-map', '[a]', ...acodec(fmt, 192)] : fmt === 'gif' ? ['-map', '[z]', '-loop', '0'] : ['-map', '[v]', '-map', '[a]', ...vcodec(fmt, X.quality || 'good'), ...(fmt === 'webm' ? [] : ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']), ...acodec(fmt, 192), '-r', String(fps)];
  await run(ctx, [...inputs, '-filter_complex_script', 'graph.txt', ...maps, '-t', f3(total), out], total, { cwd: ctx.tmpdir, msg: 'Making the video' });
}
export { STILL };

// Listens to the whole timeline and returns captions that fit it
export async function captions(ctx) {
  const { recognise, translateCues } = await import('./speech.js'), { wordsToCues } = await import('./subs.js'); let wav = '';
  await render({ ...ctx, opt: { ...ctx.opt, export: { format: 'wav' } }, out: async () => wav = ctx.tmp('wav'), progress: (f, m) => ctx.progress(f * 0.15, m) });
  const r = await recognise(ctx, wav, ctx.opt, { from: 0.15, to: 0.95 }); if (!r.words.length) fail('Nobody speaks in this video.');
  let cues = wordsToCues(r.words, { maxChars: +ctx.opt.maxChars || 38, lines: +ctx.opt.lines || 2 }); const to = ctx.opt.translate; if (to && to !== 'no' && to !== r.lang) cues = await translateCues(ctx, cues, r.lang.split('-')[0], to, false);
  ctx.data({ cues, lang: r.lang, name: r.name });
}
