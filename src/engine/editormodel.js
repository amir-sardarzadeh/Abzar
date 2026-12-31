// What a video project is, shared by the editor window (preview) and the engine (export), so both show the same.
export const FILTERS = { none: 'None', vivid: 'Vivid', warm: 'Warm', cool: 'Cool', bw: 'Black and white', sepia: 'Sepia', faded: 'Faded', noir: 'Noir', dream: 'Dream', teal: 'Teal and orange', night: 'Night' };
const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const mul = (a, b) => { const o = []; for (let r = 0; r < 3; r++) { for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); } return o; };
const sat = s => { const [r, g, b] = [0.2126, 0.7152, 0.0722], k = 1 - s; return [k * r + s, k * g, k * b, 0, k * r, k * g + s, k * b, 0, k * r, k * g, k * b + s, 0]; };
const con = c => { const o = 0.5 * (1 - c); return [c, 0, 0, o, 0, c, 0, o, 0, 0, c, o]; };
const gain = (r, g, b, o = 0) => [r, 0, 0, o, 0, g, 0, o, 0, 0, b, o];
const PRE = { vivid: mul(con(1.12), sat(1.4)), warm: gain(1.1, 1.02, 0.86), cool: gain(0.88, 1, 1.12), bw: sat(0), sepia: [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0], faded: mul(gain(0.86, 0.86, 0.86, 0.1), sat(0.75)), noir: mul(con(1.45), sat(0)), dream: mul(gain(1.05, 1, 1.08, 0.05), sat(0.85)), teal: [1.15, -0.05, -0.05, 0, -0.02, 1.03, 0.02, 0, -0.1, 0.1, 1.08, 0], night: mul(gain(0.62, 0.72, 0.98), sat(0.7)) };
// One 3 by 4 matrix for filter, brightness, contrast, saturation and warmth; numbers go from -100 to 100
export function colorMatrix(c) {
  let m = PRE[c.filter] || ID; const a = c.adjust || {};
  if (+a.saturation) m = mul(sat(1 + a.saturation / 100), m); if (+a.warmth) m = mul(gain(1 + a.warmth / 400, 1, 1 - a.warmth / 400), m); if (+a.contrast) m = mul(con(1 + a.contrast / 130), m); if (+a.brightness) m = mul(gain(1, 1, 1, a.brightness / 250), m);
  return m.every((v, i) => Math.abs(v - ID[i]) < 1e-4) ? null : m;
}
export const TRANSITIONS = { fade: 'Blend', fadeblack: 'Through black', slideleft: 'Slide from the right', slideright: 'Slide from the left', slideup: 'Slide up', wipeleft: 'Wipe', wiperight: 'Wipe back', circleopen: 'Circle' };
export const RATIOS = { '16:9': [16, 9], '9:16': [9, 16], '1:1': [1, 1], '4:5': [4, 5], '4:3': [4, 3], '21:9': [21, 9] };
export const clipEnd = c => c.start + c.dur;
export const projectLength = p => Math.max(0, ...p.tracks.flatMap(t => t.clips.map(clipEnd)));
export const sizeFor = (ratio, h) => { const [a, b] = RATIOS[ratio] || RATIOS['16:9'], s = +h, e = n => Math.round(n / 2) * 2; return a >= b ? [e(s * a / b), e(s)] : [e(s), e(s * b / a)]; };
// Where a clip lands on a canvas of W by H: centre, size (before turning), for a source of sw by sh
export function placeClip(c, sw, sh, W, H) {
  const k = c.crop || { x: 0, y: 0, w: 1, h: 1 }, cw = sw * k.w, ch = sh * k.h, s = (c.fit === 'cover' ? Math.max(W / cw, H / ch) : Math.min(W / cw, H / ch)) * (c.scale || 1);
  return { cx: (c.x ?? 0.5) * W, cy: (c.y ?? 0.5) * H, w: cw * s, h: ch * s };
}
