// Plays a video project in the window: finds the files, keeps their players in step, and draws each picture on a canvas.
import { ask, ext, localUrl, clamp } from './dom.js'; import { openMedia } from './media.js'; import { drawTitle } from './titles.js'; import { KINDS } from '../engine/registry.js'; import { colorMatrix, placeClip, clipEnd, projectLength } from '../engine/editormodel.js'; import { isRTL } from '../engine/core.js';
const SHOWN = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg'];

// Every file used in the project, once
export function library(onchange) {
  const map = new Map();
  return {
    map, get: p => map.get(p),
    load(path) {
      if (map.has(path)) return map.get(path).ready; const e = ext(path), m = { path, kind: KINDS.video.includes(e) ? 'video' : KINDS.audio.includes(e) ? 'audio' : 'image', dur: 0, state: 'loading' }; map.set(path, m);
      return m.ready = (async () => {
        try {
          if (m.kind === 'image') { const im = new Image(); im.crossOrigin = 'anonymous'; im.src = localUrl(SHOWN.includes(e) ? path : await ask('picture', path, 2600)); await im.decode(); m.img = im; m.w = im.naturalWidth || 1920; m.h = im.naturalHeight || 1080; }
          else { const i = await openMedia(path); Object.assign(m, { dur: i.duration, url: i.url, sound: !!i.audio }); if (i.video) { m.w = i.video.width * (i.video.sar || 1); m.h = i.video.height; } else m.kind = 'audio'; if (m.kind === 'video') { m.stripN = clamp(Math.ceil(m.dur), 1, 80); ask('strip', path, m.stripN, 54).then(async b => { m.strip = await createImageBitmap(new Blob([b])); onchange?.(m); }).catch(() => {}); } if (m.sound) ask('peaks', path, clamp(Math.round(m.dur * 30), 200, 120000)).then(p => { m.peaks = p; onchange?.(m); }).catch(() => {}); }
          m.state = 'ok';
        } catch (x) { m.state = 'bad'; m.error = x.message; } onchange?.(m); return m;
      })();
    }
  };
}

export function player({ canvas, lib, get, ontime, onstate }) {
  const els = new Map(), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.position = 'absolute'; document.body.append(svg);
  let T = 0, playing = false, ac = null, t0 = 0, c0 = 0, raf = 0, turn = 0, dead = false; const boxes = new Map(), work = document.createElement('canvas'), small = document.createElement('canvas');
  const drop = id => { const e = els.get(id); if (!e) return; e.el.pause(); e.el.onseeked = e.el.onloadeddata = null; e.el.removeAttribute('src'); e.el.load(); e.node?.disconnect(); els.delete(id); };
  const media = c => { let e = els.get(c.id); if (e && e.path === c.path) return e; if (e) drop(c.id); const m = lib.get(c.path); if (!m?.url) return null; const el = document.createElement(m.kind === 'video' && c.type !== 'audio' ? 'video' : 'audio'); el.crossOrigin = 'anonymous'; el.preload = 'auto'; el.playsInline = true; el.src = m.url; e = { el, path: c.path, want: -1 }; el.onseeked = el.onloadeddata = () => { if (!playing) { sync(); paint(); } }; els.set(c.id, e); return e; };
  const overlapAfter = (t, c) => { const n = t.clips.find(x => x !== c && x.start > c.start && x.start < clipEnd(c) && x.transition?.type); return n ? clipEnd(c) - n.start : 0; };
  function sync() {
    const p = get(), seen = new Set();
    for (const t of p.tracks) for (const c of t.clips) {
      if (c.type !== 'video' && c.type !== 'audio') continue; const end = clipEnd(c); if (T < c.start - 2.5 || T > end + 1) continue; const e = media(c); if (!e) continue; seen.add(c.id); const { el } = e, sp = c.speed || 1, on = T >= c.start && T < end, want = +((c.in || 0) + clamp(T - c.start, 0, c.dur) * sp).toFixed(3); if (el.playbackRate !== sp) el.playbackRate = clamp(sp, 0.0625, 16);
      if (playing && ac && !e.node) { try { e.node = ac.createMediaElementSource(el); e.gain = ac.createGain(); e.node.connect(e.gain).connect(ac.destination); } catch { /* no sound */ } }
      if (playing && on) { if (el.paused) { if (Math.abs(el.currentTime - want) > 0.06) el.currentTime = want; el.play().catch(() => {}); } else if (Math.abs(el.currentTime - want) > 0.22 * Math.max(1, sp) && !el.seeking) el.currentTime = want; e.want = -1; } else { if (!el.paused) el.pause(); if (e.want !== want && !el.seeking && Math.abs(el.currentTime - want) > 0.004) { e.want = want; el.currentTime = want; } }
      if (e.gain) { const x = T - c.start, fi = +c.audioIn || (c.transition?.type ? +c.transition.dur || 0.5 : 0), fo = +c.audioOut || overlapAfter(t, c); let v = t.muted || c.muted ? 0 : (c.volume ?? 100) / 100; if (fi && x < fi) v *= x / fi; if (fo && x > c.dur - fo) v *= Math.max(0, (c.dur - x) / fo); e.gain.gain.value = clamp(v, 0, 4); }
    }
    for (const id of [...els.keys()]) if (!seen.has(id)) drop(id);
  }
  const matrix = c => { const m = colorMatrix(c); if (!m) return ''; const id = 'cm' + c.id, v = [m[0], m[1], m[2], 0, m[3], m[4], m[5], m[6], 0, m[7], m[8], m[9], m[10], 0, m[11], 0, 0, 0, 1, 0].map(x => +x.toFixed(4)).join(' '); let f = svg.querySelector('#' + id); if (!f) { svg.insertAdjacentHTML('beforeend', `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix"/></filter>`); f = svg.querySelector('#' + id); } if (f.firstChild.getAttribute('values') !== v) f.firstChild.setAttribute('values', v); return `url(#${id}) `; };
  // The same measure ffmpeg's chromakey uses, so the preview and the finished video agree
  function key(src, sx, sy, sw, sh, w, h, k) { const s = Math.min(1, 560 / Math.max(w, h)); work.width = Math.max(1, w * s); work.height = Math.max(1, h * s); const x = work.getContext('2d', { willReadFrequently: true }); x.drawImage(src, sx, sy, sw, sh, 0, 0, work.width, work.height); const I = x.getImageData(0, 0, work.width, work.height), d = I.data, n = parseInt((k.color || '#00ff00').slice(1), 16), uv = (r, g, b) => [-0.1687 * r - 0.3313 * g + 0.5 * b, 0.5 * r - 0.4187 * g - 0.0813 * b], [ku, kv] = uv(n >> 16, n >> 8 & 255, n & 255), sim = clamp((k.level ?? 30) / 100 * 0.45, 0.01, 0.6); for (let i = 0; i < d.length; i += 4) { const [u, v] = uv(d[i], d[i + 1], d[i + 2]), q = Math.sqrt(((u - ku) ** 2 + (v - kv) ** 2) / 130050); d[i + 3] = clamp((q - sim) / 0.06, 0, 1) * 255; } x.putImageData(I, 0, 0); return work; }
  // A soft circle that opens, with the same curve ffmpeg uses
  const layer = document.createElement('canvas');
  function circle(x, c, W, H, p) { layer.width = W; layer.height = H; boxes.delete(c.id); const y = layer.getContext('2d'), keep = c.transition; c.transition = undefined; try { clip(y, c, W, H); } finally { c.transition = keep; } const b = boxes.get(c.id); if (!b) return; const cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.hypot(b.w, b.h) / 2, g = y.createRadialGradient(cx, cy, 0, cx, cy, R); for (let i = 0; i <= 24; i++) { const s = clamp(i / 24 + (0.5 - p) * 3, 0, 1); g.addColorStop(i / 24, `rgba(0,0,0,${1 - s * s * (3 - 2 * s)})`); } y.globalCompositeOperation = 'destination-in'; y.fillStyle = g; y.fillRect(0, 0, W, H); x.drawImage(layer, 0, 0); }
  function clip(x, c, W, H) {
    const t = T - c.start, D = c.dur, tr = c.transition, TT = tr?.type ? clamp(+tr.dur || 0.5, 0.1, D * 0.9) : 0, p = TT && t < TT ? t / TT : 1, ease = (1 - p) ** 3; if (p < 1 && tr.type === 'circleopen') { circle(x, c, W, H, p); return; } let a = c.opacity ?? 1, dx = 0, dy = 0; if (+c.fadeIn && t < c.fadeIn) a *= t / c.fadeIn; if (+c.fadeOut && t > D - c.fadeOut) a *= Math.max(0, (D - t) / c.fadeOut);
    if (p < 1) { if (tr.type === 'fade') a *= p; if (tr.type === 'fadeblack' && p < 0.5) a *= 2 * p; if (tr.type === 'slideleft') dx = W * ease; if (tr.type === 'slideright') dx = -W * ease; if (tr.type === 'slideup') dy = H * ease; } let src, sw, sh; const m = lib.get(c.path);
    if (c.type === 'text') { const e = Math.max(0, 1 - t / 0.5) ** 3; if (c.anim === 'left') dx -= W * 0.4 * e; if (c.anim === 'up') dy += H * 0.25 * e; } else if (c.type === 'color') { sw = W; sh = H; } else if (c.type === 'image') { if (!m?.img) return; src = m.img; sw = m.w; sh = m.h; } else { const e = els.get(c.id); if (!e || e.el.readyState < 2) return; src = e.el; sw = m.w; sh = m.h; }
    const r = c.type === 'text' ? { cx: W / 2, cy: H / 2, w: W, h: H } : placeClip(c, sw, sh, W, H), wipe = () => { if (p >= 1 || !['wipeleft', 'wiperight'].includes(tr?.type)) return; x.beginPath(); if (tr.type === 'wipeleft') x.rect(-r.w / 2 + r.w * (1 - p), -r.h / 2, r.w * p, r.h); else x.rect(-r.w / 2, -r.h / 2, r.w * p, r.h); x.clip(); };
    x.save(); x.globalAlpha = a;
    if (c.type === 'text') { x.translate(W / 2 + dx, H / 2 + dy); wipe(); x.translate(-W / 2, -H / 2); boxes.set(c.id, drawTitle(x, c.title, W, H)); x.restore(); return; }
    const k = c.crop || { x: 0, y: 0, w: 1, h: 1 }, iw = src ? src.videoWidth || src.naturalWidth || sw : 1, ih = src ? src.videoHeight || src.naturalHeight || sh : 1, S = [k.x * iw, k.y * ih, k.w * iw, k.h * ih];
    if (c.fit === 'blur' && src) { small.width = Math.max(2, W / 12); small.height = Math.max(2, H / 12); const y = small.getContext('2d'), s = Math.max(small.width / (sw * k.w), small.height / (sh * k.h)); y.drawImage(src, ...S, (small.width - sw * k.w * s) / 2, (small.height - sh * k.h * s) / 2, sw * k.w * s, sh * k.h * s); y.filter = `blur(${small.height / 36}px) brightness(.9)`; y.drawImage(src, ...S, (small.width - sw * k.w * s) / 2, (small.height - sh * k.h * s) / 2, sw * k.w * s, sh * k.h * s); x.imageSmoothingQuality = 'high'; x.drawImage(small, 0, 0, W, H); }
    x.translate(r.cx + dx, r.cy + dy); if (+c.rotate) x.rotate(c.rotate * Math.PI / 180); wipe(); if (c.flipH || c.flipV) x.scale(c.flipH ? -1 : 1, c.flipV ? -1 : 1); if (tr?.type === 'fadeblack' && p < 0.5) { x.fillStyle = '#000'; x.fillRect(-r.w / 2, -r.h / 2, r.w, r.h); x.restore(); return; } const mf = matrix(c), f = mf + (+c.adjust?.blur ? `blur(${c.adjust.blur / 100 * H / 40}px)` : ''); if (f !== mf && src && !c.chroma && a > 0.999) { x.filter = mf || 'none'; x.drawImage(src, ...S, -r.w / 2, -r.h / 2, r.w, r.h); x.beginPath(); x.rect(-r.w / 2, -r.h / 2, r.w, r.h); x.clip(); } if (f) x.filter = f;
    if (!src) { x.fillStyle = c.color || '#000'; x.fillRect(-r.w / 2, -r.h / 2, r.w, r.h); } else if (c.chroma) { const w2 = key(src, ...S, r.w, r.h, c.chroma); x.drawImage(w2, -r.w / 2, -r.h / 2, r.w, r.h); } else x.drawImage(src, ...S, -r.w / 2, -r.h / 2, r.w, r.h);
    if (tr?.type === 'fadeblack' && p < 1) { x.filter = 'none'; x.fillStyle = '#000'; x.globalAlpha = a * (2 - 2 * p); x.fillRect(-r.w / 2, -r.h / 2, r.w, r.h); } x.restore();
    boxes.set(c.id, { x: r.cx - r.w / 2, y: r.cy - r.h / 2, w: r.w, h: r.h, rotate: +c.rotate || 0 });
  }
  function captions(x, p, W, H) { const C = p.captions; if (!C || C.hidden) return; const q = C.cues.find(c => T >= c.start && T < c.end); if (!q?.text) return; const s = C.style, px = Math.min(W, H * 1.4) * ({ small: 0.034, medium: 0.043, large: 0.055, huge: 0.07 }[s.size] || 0.043) / 1.17, rtl = isRTL(q.text); x.save(); x.font = `700 ${px}px "${rtl ? 'Tahoma' : 'Arial'}", sans-serif`; x.textAlign = 'center'; x.direction = rtl ? 'rtl' : 'ltr'; x.lineJoin = 'round'; const rows = []; for (const l of q.text.split('\n')) { let cur = ''; for (const w of l.split(' ')) { const n = cur ? cur + ' ' + w : w; if (cur && x.measureText(n).width > W * 0.88) { rows.push(cur); cur = w; } else cur = n; } rows.push(cur); } const lh = px * 1.2, hh = rows.length * lh, y0 = s.position === 'top' ? H * 0.055 : s.position === 'middle' ? (H - hh) / 2 : H * 0.945 - hh; rows.forEach((l, i) => { const y = y0 + lh * i + px * 0.98; if (s.style === 'box') { const w = x.measureText(l).width + px * 0.5; x.fillStyle = 'rgba(0,0,0,.65)'; x.fillRect((W - w) / 2, y0 + lh * i - px * 0.06, w, lh * 1.06); } else { x.strokeStyle = '#000'; x.lineWidth = px * 0.17; x.strokeText(l, W / 2, y); if (s.style === 'shadow') { x.fillStyle = 'rgba(0,0,0,.6)'; x.fillText(l, W / 2 + px * 0.08, y + px * 0.08); } } x.fillStyle = s.color || '#fff'; x.fillText(l, W / 2, y); }); x.restore(); }
  function paint() { if (dead) return; const p = get(), W = canvas.width, H = canvas.height, x = canvas.getContext('2d'); boxes.clear(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.fillStyle = p.background || '#000'; x.fillRect(0, 0, W, H); for (const t of p.tracks) { if (t.hidden) continue; for (const c of [...t.clips].sort((a, b) => a.start - b.start)) if (c.type !== 'audio' && T >= c.start - 1e-6 && T < clipEnd(c)) clip(x, c, W, H); } captions(x, p, W, H); ontime?.(T); }
  const now = () => t0 + ac.currentTime - c0;
  const loop = () => { if (!playing) return; T = now(); const L = projectLength(get()); if (T >= L) { T = Math.max(0, L - 0.001); api.pause(); return; } sync(); paint(); raf = requestAnimationFrame(loop); };
  const api = {
    get time() { return playing ? Math.min(now(), projectLength(get())) : T; }, get playing() { return playing; }, boxes, els,
    seek(t) { T = clamp(t, 0, Math.max(0, projectLength(get()))); if (playing) { t0 = T; c0 = ac.currentTime; } sync(); paint(); },
    async play() { if (playing) return; const L = projectLength(get()), my = ++turn; if (!L) return; ac ||= new AudioContext(); await ac.resume(); if (my !== turn || playing || dead) return; if (T >= L - 0.05) T = 0; playing = true; t0 = T; c0 = ac.currentTime; onstate?.(true); sync(); loop(); },
    pause() { turn++; if (!playing) return; playing = false; cancelAnimationFrame(raf); for (const e of els.values()) { e.el.pause(); e.want = -1; } onstate?.(false); sync(); paint(); }, refresh() { sync(); paint(); }, paint,
    destroy() { dead = true; playing = false; cancelAnimationFrame(raf); for (const id of [...els.keys()]) drop(id); ac?.close(); svg.remove(); }
  }; return api;
}
