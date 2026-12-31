// Formulas in forms, like  price * [number of pieces]  or  SUM(a, b, c). They are written into the PDF as scripts that Acrobat
// and other readers run, and formulas made by those programs are read back, so that Abzar can calculate too.
const FN = { sum: a => a.reduce((x, y) => x + y, 0), avg: a => a.length ? FN.sum(a) / a.length : 0, prd: a => a.reduce((x, y) => x * y, 1), min: a => Math.min(...a), max: a => Math.max(...a), round: ([a, n = 0]) => Math.round(a * 10 ** n) / 10 ** n };
const ALSO = { product: 'prd', average: 'avg', mean: 'avg', total: 'sum' };
const latin = s => String(s ?? '').replace(/[۰-۹]/g, c => c.charCodeAt(0) - 0x6f0).replace(/[٠-٩]/g, c => c.charCodeAt(0) - 0x660).replace(/٫/g, '.').replace(/[٬]/g, ',');
export const num = v => { const m = /-?\d*\.?\d+(e[-+]?\d+)?/i.exec(latin(v).replace(/[,\s\u00a0']/g, '').replace(/\u2212/g, '-')); return m ? +m[0] : 0; };

export function parse(text) {
  const s = latin(text).replace(/×/g, '*').replace(/÷/g, '/').replace(/،/g, ','), t = []; let i = 0;
  for (const m of s.matchAll(/\s+|\[([^\]]+)\]|(\d+\.?\d*|\.\d+)|([\p{L}_][\p{L}\p{N}\p{M}_.]*)|([-+*/(),%])|(.)/gsu)) { if (m[1]) t.push({ name: m[1].trim(), sure: true }); else if (m[2]) t.push({ n: +m[2] }); else if (m[3]) t.push({ name: m[3] }); else if (m[4]) t.push({ op: m[4] }); else if (m[5]) throw new Error(`I don't understand "${m[5]}" in this formula.`); }
  const is = o => t[i]?.op === o, eat = o => { if (!is(o)) throw new Error(o === ')' ? 'A bracket is not closed in this formula.' : 'Something is missing in this formula.'); i++; };
  const atom = () => {
    const x = t[i++]; if (!x) throw new Error('Something is missing in this formula.'); if ('n' in x) return is('%') ? (i++, { n: x.n / 100 }) : x;
    if (x.name) { const f = x.name.toLowerCase(), k = ALSO[f] || f; if (is('(') && !x.sure && FN[k]) { i++; const args = []; if (!is(')')) do args.push(add()); while (is(',') && ++i); eat(')'); return { fn: k, args }; } return { name: x.name }; }
    if (x.op === '(') { const e = add(); eat(')'); return e; } if (x.op === '-') return { neg: atom() }; if (x.op === '+') return atom(); throw new Error('Something is missing in this formula.');
  };
  const two = (ops, next) => () => { let a = next(); while (ops.some(is)) { const op = t[i++].op; a = { op, a, b: next() }; } return a; }, mul = two(['*', '/'], atom), add = two(['+', '-'], mul);
  const e = add(); if (i < t.length) throw new Error('Something is missing in this formula.'); return e;
}
// `get(name)` returns the numbers of a field: one, or several when the name stands for a group
export function evaluate(e, get) {
  const one = x => { const v = evaluate(x, get); return Number.isFinite(v) ? v : NaN; };
  if ('n' in e) return e.n; if (e.name) return FN.sum(get(e.name)); if (e.neg) return -one(e.neg); if (e.fn) return FN[e.fn](e.args.flatMap(a => a.name ? get(a.name) : [one(a)])); const a = one(e.a), b = one(e.b); return e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : a / b;
}
export const namesIn = e => e.name ? [e.name] : [e.neg, e.a, e.b, ...(e.args || [])].filter(Boolean).flatMap(namesIn);
export function toJs(text) {
  const js = e => 'n' in e ? String(e.n) : e.name ? `N(${JSON.stringify(e.name)})` : e.neg ? `(-${js(e.neg)})` : e.fn ? e.fn === 'round' ? `(Math.round(${js(e.args[0])}*Math.pow(10,${e.args[1] ? js(e.args[1]) : 0}))/Math.pow(10,${e.args[1] ? js(e.args[1]) : 0}))` : ['min', 'max'].includes(e.fn) ? `Math.${e.fn}(${e.args.map(js).join(',')})` : e.fn === 'prd' ? `(${e.args.map(js).join('*') || 1})` : e.fn === 'avg' ? `((${e.args.map(js).join('+') || 0})/${e.args.length || 1})` : `(${e.args.map(js).join('+') || 0})` : `(${js(e.a)}${e.op}${js(e.b)})`;
  return `/** ABZAR ${JSON.stringify(text).replace(/\*\//g, '* /')} ABZAR **/ var N=function(n){var f=getField(n);if(!f)return 0;var v=AFMakeNumber(f.value);return v==null?0:v;};var R=${js(parse(text))};event.value=isFinite(R)?R:"";`;
}
export function readCalc(js) {
  let m = /ABZAR ("(?:[^"\\]|\\.)*") ABZAR/.exec(js); if (m) try { return JSON.parse(m[1]); } catch { return null; }
  m = /BVCALC\s+([^]*?)\s+EVCALC/.exec(js); if (m) return m[1].replace(/\\(.)/g, '$1');
  m = /AFSimple_Calculate\s*\(\s*"(\w+)"\s*,\s*(?:new\s+Array\s*)?[([]([^]*?)[)\]]\s*\)/.exec(js); if (m) { const l = m[2].includes('"') ? [...m[2].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(x => x[1].replace(/\\(.)/g, '$1')) : m[2].split(',').map(x => x.trim()); return `${m[1]}(${l.map(x => `[${x}]`).join(', ')})`; }
  return null;
}
// How a number field shows its value: AFNumber_Format(decimals, separators, negatives, currency style, currency, before or after)
export const formatJs = (dec, cur = '') => `AFNumber_Format(${dec}, 0, 0, 0, ${JSON.stringify(cur ? ' ' + cur : '')}, false);`;
export function readFormat(js) { const m = /AF(Number|Percent)_Format\s*\(\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*\d+\s*,\s*\d+\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*(true|false))?/.exec(js || ''); return m ? { dec: +m[2], sep: +m[3], pct: m[1] === 'Percent', cur: m[4] ? m[4].replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : '', before: m[5] === 'true' } : null; }
export function show(v, f) {
  if (!Number.isFinite(v)) return ''; if (!f) return String(+v.toFixed(10)); let [a, b] = (Math.round(+(Math.abs(f.pct ? v * 100 : v) * 10 ** f.dec).toPrecision(14)) / 10 ** f.dec).toFixed(f.dec).split('.'); const th = [',', '', '.', '', "'"][f.sep] ?? ',', pt = f.sep === 2 || f.sep === 3 ? ',' : '.'; a = a.replace(/\B(?=(\d{3})+$)/g, th); const n = (v < 0 && +v.toFixed(f.dec) !== 0 ? '-' : '') + a + (b ? pt + b : '') + (f.pct ? '%' : ''); return f.before ? f.cur + n : n + f.cur;
}
// The number behind what is written in a field, whatever separators the field uses
export const value = (t, f) => { const s = latin(t); return num(f && (f.sep === 2 || f.sep === 3) ? s.replace(/\./g, '').replace(',', '.') : s); };
// Works out all calculated fields. list: [{name, calc, format}], vals: Map of name to text. Returns the results only
export function recalc(list, vals) {
  const by = new Map(list.map(f => [f.name, f])), all = new Map(vals), todo = [...by.values()].filter(f => f.calc), out = new Map(), get = n => (by.has(n) ? [n] : [...by.keys()].filter(k => k.startsWith(n + '.'))).map(k => value(all.get(k), out.has(k) ? null : by.get(k)?.format));
  for (let pass = 0; pass < 12; pass++) { let moved = false; for (const f of todo) { let v; try { v = evaluate(parse(f.calc), get); } catch { continue; } const t = Number.isFinite(v) ? String(+v.toFixed(8)) : ''; if (out.get(f.name) !== t) { out.set(f.name, t); all.set(f.name, t); moved = true; } } if (!moved) break; } return out;
}
