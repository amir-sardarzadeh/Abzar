// Things drawn on top of a PDF page or a video: one HTML description, used for the preview in the window and for the result.
import { esc, isRTL } from './core.js';

export const FONTS = ['Arial', 'Tahoma', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana', 'Segoe UI', 'Vazirmatn', 'B Nazanin', 'Comic Sans MS'];
const n = x => (+x || 0).toFixed(2);
const SCRIPT = `'Segoe Script','Brush Script MT','Snell Roundhand','Lucida Handwriting','Comic Sans MS',cursive`;

// o: {type,x,y,w,h,...} in points from the top left corner of the page; u: how many px one point is ('pt' for print)
export function objectHtml(o, u = 'pt') {
  const L = v => u === 'pt' ? n(v) + 'pt' : n(v * u) + 'px', op = o.opacity == null ? 1 : +o.opacity;
  const st = `position:absolute;left:${L(o.x)};top:${L(o.y)};width:${L(o.w)};height:${L(o.h)};opacity:${op};${+o.rotate ? `transform:rotate(${+o.rotate}deg);` : ''}`;
  const sw = +o.stroke || 0, svg = inner => `<svg xmlns="http://www.w3.org/2000/svg" style="${st}overflow:visible" viewBox="0 0 ${n(o.w)} ${n(o.h)}" preserveAspectRatio="none">${inner}</svg>`;
  const paint = `fill="${o.fill && o.fill !== 'none' ? esc(o.fill) : 'none'}" stroke="${sw ? esc(o.color || '#000') : 'none'}" stroke-width="${sw}"`;
  switch (o.type) {
    case 'text': {
      const rtl = o.dir ? o.dir === 'rtl' : isRTL(o.text || '');
      return `<div dir="${rtl ? 'rtl' : 'ltr'}" style="${st}font:${o.italic ? 'italic ' : ''}${o.bold ? '700' : '400'} ${L(o.size || 12)}/${o.leading || 1.25} ${o.font === 'script' ? SCRIPT : `'${esc(o.font || 'Arial')}',Tahoma,'Noto Naskh Arabic','Geeza Pro',sans-serif`};color:${esc(o.color || '#000')};text-align:${o.align || (rtl ? 'right' : 'left')};white-space:${o.nowrap ? 'pre' : 'pre-wrap'};overflow-wrap:break-word;${o.underline ? 'text-decoration:underline;' : ''}${o.fill && o.fill !== 'none' ? `background:${esc(o.fill)};` : ''}">${esc(o.text || '')}</div>`;
    }
    case 'image': return `<img src="${esc(o.src)}" style="${st}">`;
    case 'rect': return svg(`<rect x="${sw / 2}" y="${sw / 2}" width="${n(Math.max(0, o.w - sw))}" height="${n(Math.max(0, o.h - sw))}" ${paint}/>`);
    case 'ellipse': return svg(`<ellipse cx="${n(o.w / 2)}" cy="${n(o.h / 2)}" rx="${n(Math.max(0, o.w / 2 - sw / 2))}" ry="${n(Math.max(0, o.h / 2 - sw / 2))}" ${paint}/>`);
    case 'highlight': return `<div style="${st}background:${esc(o.color || '#ffe600')};mix-blend-mode:multiply;"></div>`;
    case 'line': case 'arrow': { // corner to corner; flip: from bottom left to top right
      const y1 = o.flip ? o.h : 0, y2 = o.flip ? 0 : o.h, a = Math.atan2(y2 - y1, o.w), k = 4 + sw * 3, x = o.rev ? 0 : o.w, y = o.rev ? y1 : y2, d = o.rev ? a + Math.PI : a;
      const head = o.type === 'arrow' ? `<polygon points="${n(x)},${n(y)} ${n(x - k * Math.cos(d - 0.42))},${n(y - k * Math.sin(d - 0.42))} ${n(x - k * Math.cos(d + 0.42))},${n(y - k * Math.sin(d + 0.42))}" fill="${esc(o.color || '#000')}"/>` : '';
      return svg(`<line x1="0" y1="${n(y1)}" x2="${n(o.w)}" y2="${n(y2)}" stroke="${esc(o.color || '#000')}" stroke-width="${sw || 1}" stroke-linecap="round"/>${head}`);
    }
    case 'draw': return svg((o.paths || []).map(p => `<polyline points="${p.map(q => n(q[0]) + ',' + n(q[1])).join(' ')}" fill="none" stroke="${esc(o.color || '#000')}" stroke-width="${sw || 2}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')).replace('viewBox="0 0 ' + n(o.w) + ' ' + n(o.h) + '"', `viewBox="0 0 ${n(o.w0 || o.w)} ${n(o.h0 || o.h)}"`);
    case 'check': return svg(`<path d="M${n(o.w * .12)} ${n(o.h * .55)}L${n(o.w * .4)} ${n(o.h * .82)}L${n(o.w * .9)} ${n(o.h * .16)}" fill="none" stroke="${esc(o.color || '#000')}" stroke-width="${n(Math.min(o.w, o.h) * .13)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    case 'cross': return svg(`<path d="M${n(o.w * .15)} ${n(o.h * .15)}L${n(o.w * .85)} ${n(o.h * .85)}M${n(o.w * .85)} ${n(o.h * .15)}L${n(o.w * .15)} ${n(o.h * .85)}" fill="none" stroke="${esc(o.color || '#000')}" stroke-width="${n(Math.min(o.w, o.h) * .12)}" stroke-linecap="round"/>`);
    default: return '';
  }
}

// pages: [{w,h,html}] in points -> one HTML document whose printed pages have exactly those sizes
export function overlayDoc(pages, { script = '', css = '' } = {}) {
  const sizes = new Map(); pages.forEach(p => { const k = n(p.w) + 'x' + n(p.h); if (!sizes.has(k)) sizes.set(k, 's' + sizes.size); p.k = sizes.get(k); });
  return `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;padding:0}
${[...sizes].map(([k, name]) => { const [w, h] = k.split('x'); return `@page ${name}{size:${w}pt ${h}pt;margin:0}.${name}{page:${name};width:${w}pt;height:${h}pt}`; }).join('\n')}
section{position:relative;overflow:hidden;break-after:page;break-inside:avoid}section:last-child{break-after:auto}${css}</style></head><body>${pages.map(p => `<section class="${p.k}">${p.html}</section>`).join('')}${script ? `<script>${script}</script>` : ''}</body></html>`;
}
