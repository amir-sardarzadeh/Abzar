// Writes titles on a canvas: the same code for the preview and for the finished video.
import { isRTL } from '../engine/core.js';
export const LOOKS = {
  plain: { label: 'Plain', bold: true, color: '#ffffff', shadow: true }, outline: { label: 'Outlined', bold: true, color: '#ffffff', outline: '#000000' }, box: { label: 'On a box', bold: true, color: '#ffffff', bg: '#000000', bgOpacity: 60 }, light: { label: 'Light box', bold: true, color: '#111111', bg: '#ffffff', bgOpacity: 92 }, sun: { label: 'Yellow', bold: true, color: '#ffd54a', outline: '#000000' }, neon: { label: 'Neon', bold: true, color: '#7df9ff', glow: '#00c8ff' }, red: { label: 'News', bold: true, color: '#ffffff', bg: '#c81e1e', bgOpacity: 100 }, thin: { label: 'Fine', bold: false, color: '#ffffff', shadow: true, font: 'Georgia' }
};
// o: { text, x, y (middle, 0 to 1), size (part of the height), width (part of the width), font, bold, italic, align, color, outline, bg, bgOpacity, shadow, glow, rotate, opacity }
export function drawTitle(c, o, W, H) {
  const px = (o.size || 0.08) * H, rtl = isRTL(o.text || ''), max = (o.width || 0.9) * W, lines = []; c.save(); c.font = `${o.italic ? 'italic ' : ''}${o.bold ? 700 : 400} ${px}px "${o.font || 'Arial'}", Tahoma, "Noto Naskh Arabic", "Geeza Pro", sans-serif`; c.direction = rtl ? 'rtl' : 'ltr'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
  for (const row of String(o.text || '').split('\n')) { let cur = ''; for (const w of row.split(' ')) { const t = cur ? cur + ' ' + w : w; if (cur && c.measureText(t).width > max) { lines.push(cur); cur = w; } else cur = t; } lines.push(cur); }
  const lh = px * 1.28, ws = lines.map(l => c.measureText(l).width), w = Math.max(1, ...ws), h = lines.length * lh, pad = o.bg ? px * 0.32 : 0, cx = (o.x ?? 0.5) * W, cy = (o.y ?? 0.5) * H; c.translate(cx, cy); if (o.rotate) c.rotate(o.rotate * Math.PI / 180); c.globalAlpha *= o.opacity ?? 1;
  if (o.bg && o.text) { c.save(); c.globalAlpha *= (o.bgOpacity ?? 60) / 100; c.fillStyle = o.bg; c.beginPath(); c.roundRect(-w / 2 - pad, -h / 2 - pad * 0.5, w + pad * 2, h + pad, px * 0.14); c.fill(); c.restore(); }
  const al = o.align || 'center'; c.textAlign = al === 'center' ? 'center' : al === 'left' ? 'left' : 'right'; const x = al === 'center' ? 0 : al === 'left' ? -w / 2 : w / 2;
  lines.forEach((l, i) => {
    const y = -h / 2 + lh * i + px * 1.0; if (o.shadow) { c.shadowColor = 'rgba(0,0,0,.65)'; c.shadowBlur = px * 0.14; c.shadowOffsetY = px * 0.045; } if (o.glow) { c.shadowColor = o.glow; c.shadowBlur = px * 0.4; }
    if (o.outline) { c.strokeStyle = o.outline; c.lineWidth = px * 0.13; c.strokeText(l, x, y); } c.fillStyle = o.color || '#fff'; c.fillText(l, x, y); if (o.glow) c.fillText(l, x, y); c.shadowColor = 'transparent';
  });
  c.restore(); const e = px * 0.25 + pad; return { x: cx - w / 2 - e, y: cy - h / 2 - e, w: w + 2 * e, h: h + 2 * e };
}
export const pngOf = async canvas => new Uint8Array(await (await new Promise(r => canvas.toBlob(r, 'image/png'))).arrayBuffer());
// Only the written part, as a picture with its place on the video
export async function titleOverlay(o, W, H) {
  const a = document.createElement('canvas'); a.width = W; a.height = H; const flat = { ...o, rotate: 0 }, b = drawTitle(a.getContext('2d'), flat, W, H), x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y)), w = Math.min(W - x, Math.ceil(b.w)), h = Math.min(H - y, Math.ceil(b.h)), z = document.createElement('canvas'); z.width = Math.max(2, w); z.height = Math.max(2, h); z.getContext('2d').drawImage(a, -x, -y);
  return { data: await pngOf(z), x: x / W, y: y / H, w: z.width / W, h: z.height / H, rotate: o.rotate || 0 };
}
