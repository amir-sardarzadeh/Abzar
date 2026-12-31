// The small part of certificates and signatures that PDFs need: writing and reading DER, X.509 and CMS.
export const cat = (...a) => { const l = a.flat(9).map(x => typeof x === 'number' ? new Uint8Array([x]) : x), n = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of l) { n.set(x, i); i += x.length; } return n; };
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const size = n => { if (n < 128) return new Uint8Array([n]); const b = []; for (let v = n; v; v = Math.floor(v / 256)) b.unshift(v & 255); return new Uint8Array([128 | b.length, ...b]); };
export const tlv = (tag, ...k) => { const c = cat(...k); return cat(tag, size(c.length), c); };
export const SEQ = (...k) => tlv(0x30, ...k), SET = (...k) => tlv(0x31, ...k), OCT = b => tlv(4, b), BITS = b => tlv(3, 0, b), NULL = new Uint8Array([5, 0]), TRUE = new Uint8Array([1, 1, 255]), CTX = (n, ...k) => tlv(0xa0 | n, ...k), UTF8 = s => tlv(12, new TextEncoder().encode(s)), IA5 = s => tlv(22, new TextEncoder().encode(s));
export const INT = v => { let b = v; if (typeof v === 'number') { b = []; do { b.unshift(v & 255); v >>= 8; } while (v); } b = [...b]; while (b.length > 1 && !b[0] && b[1] < 128) b.shift(); if (b[0] > 127) b.unshift(0); return tlv(2, new Uint8Array(b)); };
export const OID = s => { const p = s.split('.').map(Number), b = [p[0] * 40 + p[1]]; for (const v of p.slice(2)) { const q = [v % 128]; for (let x = Math.floor(v / 128); x; x = Math.floor(x / 128)) q.unshift(128 | x % 128); b.push(...q); } return tlv(6, new Uint8Array(b)); };
const p2 = v => String(v).padStart(2, '0'); export const TIME = d => { const y = d.getUTCFullYear(), r = p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + p2(d.getUTCSeconds()) + 'Z', s = y < 2050 ? p2(y % 100) + r : y + r; return tlv(y < 2050 ? 23 : 24, new TextEncoder().encode(s)); };

// Reads one element: {tag, raw, body, kids}
export function read(b, at = 0, deep = 0) {
  if (deep > 60 || at + 2 > b.length) throw new Error('bad DER'); const tag = b[at]; let i = at + 1; if ((tag & 31) === 31) throw new Error('bad DER'); let n = b[i++], open = false;
  if (n === 128) open = true; else if (n > 128) { let k = n & 127; if (k > 4) throw new Error('bad DER'); n = 0; while (k--) n = n * 256 + b[i++]; }
  const e = { tag, at }; if (open) { e.kids = []; while (!(b[i] === 0 && b[i + 1] === 0)) { const c = read(b, i, deep + 1); e.kids.push(c); i = c.end; } e.body = b.subarray(e.kids[0]?.at ?? i, i); e.end = i + 2; } else { if (i + n > b.length) throw new Error('bad DER'); e.body = b.subarray(i, i + n); e.end = i + n; if (tag & 32) { e.kids = []; for (let j = i; j < i + n;) { const c = read(b, j, deep + 1); e.kids.push(c); j = c.end; } } }
  e.raw = b.subarray(at, e.end); return e;
}
export const oid = e => { if (e?.tag !== 6) return ''; const o = []; let v = 0; e.body.forEach(x => { v = v * 128 + (x & 127); if (x < 128) { o.push(v); v = 0; } }); const a = Math.min(2, Math.floor(o[0] / 40)); return [a, o[0] - a * 40, ...o.slice(1)].join('.'); };
export const octets = e => e.kids ? cat(...e.kids.map(octets)) : e.body; // octet strings may come in pieces
export const time = e => { const s = new TextDecoder('latin1').decode(e.body), m = (e.tag === 23 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/ : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/).exec(s); if (!m) return NaN; let y = +m[1]; if (e.tag === 23) y += y < 50 ? 2000 : 1900; return Date.UTC(y, m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)); };
const string = e => e.tag === 30 ? new TextDecoder('utf-16be').decode(e.body) : e.tag === 12 ? new TextDecoder().decode(e.body) : new TextDecoder('latin1').decode(e.body);
const DN = { '2.5.4.3': 'CN', '2.5.4.10': 'O', '2.5.4.11': 'OU', '2.5.4.6': 'C', '2.5.4.7': 'L', '2.5.4.4': 'SN', '2.5.4.42': 'GN', '1.2.840.113549.1.9.1': 'E' };
export const nameOfDN = e => { const o = {}; for (const r of e.kids || []) for (const a of r.kids || []) { const k = DN[oid(a.kids?.[0])]; if (k && !o[k]) o[k] = string(a.kids[1]); } o.text = o.CN || [o.GN, o.SN].filter(Boolean).join(' ') || o.O || o.E || 'Unknown'; return o; };
export function cert(b) {
  const c = read(b), t = c.kids[0], k = [...t.kids]; if (k[0].tag === 0xa0) k.shift(); const [serial, , issuer, valid, subject, spki] = k, x = { raw: c.raw, tbs: t.raw, alg: c.kids[1], sig: c.kids[2].body.subarray(1), serial: serial.body, issuer: issuer.raw, subject: subject.raw, spki: spki.raw, from: time(valid.kids[0]), to: time(valid.kids[1]), by: nameOfDN(issuer), name: nameOfDN(subject), ca: false, usage: null };
  for (const e of k.find(e => e.tag === 0xa3)?.kids?.[0]?.kids || []) { const id = oid(e.kids[0]), v = e.kids.at(-1).body; if (id === '2.5.29.19') x.ca = (read(v).kids || []).some(q => q.tag === 1 && q.body[0]); if (id === '2.5.29.17') for (const g of read(v).kids || []) if (g.tag === 0x81 && !x.name.E) x.name.E = new TextDecoder().decode(g.body); if (id === '2.5.29.15') { const u = read(v).body; x.usage = u[1] ?? 0; } } return x;
}
// ---- checking signatures with the cryptography built into the program
const HASH = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' }, RSA = { '1.2.840.113549.1.1.5': 'SHA-1', '1.2.840.113549.1.1.11': 'SHA-256', '1.2.840.113549.1.1.12': 'SHA-384', '1.2.840.113549.1.1.13': 'SHA-512' }, EC = { '1.2.840.10045.4.1': 'SHA-1', '1.2.840.10045.4.3.2': 'SHA-256', '1.2.840.10045.4.3.3': 'SHA-384', '1.2.840.10045.4.3.4': 'SHA-512' }, CURVE = { '1.2.840.10045.3.1.7': ['P-256', 32], '1.3.132.0.34': ['P-384', 48], '1.3.132.0.35': ['P-521', 66] };
export const hashOf = e => HASH[oid(e.kids[0])]; export class Unknown extends Error {}
const PLAIN = '1.2.840.113549.1.1.1', PSS = '1.2.840.113549.1.1.10';
export async function verify(spki, alg, sig, data, hash) { // alg: AlgorithmIdentifier of the signature; hash: used when that one names none
  const S = crypto.subtle, s = read(spki), kt = oid(s.kids[0].kids[0]), a = oid(alg.kids[0]);
  if (kt === PLAIN || kt === PSS) {
    let h = RSA[a] || (a === PLAIN ? hash : ''), salt = 20; if (a === PSS) { h = 'SHA-1'; for (const p of alg.kids[1]?.kids || []) { if (p.tag === 0xa0) h = hashOf(p.kids[0]); if (p.tag === 0xa2) salt = p.kids[0].body.reduce((x, v) => x * 256 + v, 0); } } if (!h) throw new Unknown('signature ' + a);
    const key = await S.importKey('spki', kt === PSS ? SEQ(SEQ(OID(PLAIN), NULL), s.kids[1].raw) : spki, { name: a === PSS ? 'RSA-PSS' : 'RSASSA-PKCS1-v1_5', hash: h }, false, ['verify']); return S.verify(a === PSS ? { name: 'RSA-PSS', saltLength: salt } : 'RSASSA-PKCS1-v1_5', key, sig, data);
  }
  if (kt === '1.2.840.10045.2.1') { const c = CURVE[oid(s.kids[0].kids[1])], h = EC[a] || hash; if (!c || !h) throw new Unknown('curve'); const r = read(sig).kids.map(k => { const b = k.body[0] === 0 ? k.body.subarray(1) : k.body, o = new Uint8Array(c[1]); if (b.length > c[1]) throw new Error('bad signature'); o.set(b, c[1] - b.length); return o; }), key = await S.importKey('spki', spki, { name: 'ECDSA', namedCurve: c[0] }, false, ['verify']); return S.verify({ name: 'ECDSA', hash: h }, key, cat(...r), data); }
  throw new Unknown('key ' + kt);
}
export const digest = async (h, b) => new Uint8Array(await crypto.subtle.digest(h, b));

// Reads a CMS signature. `content`: the signed bytes when they are not inside
export function cms(b) {
  const o = read(b); if (oid(o.kids[0]) !== '1.2.840.113549.1.7.2') throw new Error('no signature'); const k = o.kids[1].kids[0].kids, inner = k[2], si = k.at(-1).kids[0].kids, certs = (k.find(e => e.tag === 0xa0)?.kids || []).filter(e => e.tag === 0x30).map(e => { try { return cert(e.raw); } catch { return null; } }).filter(Boolean); let i = 2; const sid = si[1], hash = hashOf(si[i++]), r = { type: oid(inner.kids[0]), inside: inner.kids[1] ? octets(inner.kids[1].kids[0]) : null, certs, hash, attrs: {}, plus: {} };
  if (si[i].tag === 0xa0) { r.signed = cat(0x31, si[i].raw.subarray(1)); for (const a of si[i].kids) r.attrs[oid(a.kids[0])] = a.kids[1].kids?.[0]; i++; } r.alg = si[i++]; r.sig = octets(si[i++]); if (si[i]?.tag === 0xa1) for (const a of si[i].kids) r.plus[oid(a.kids[0])] = a.kids[1].kids?.[0];
  r.signer = certs.find(c => sid.tag === 0x30 ? same(c.issuer, sid.kids[0].raw) && same(c.serial, sid.kids[1].body) : true) || null; return r;
}
export async function checkCms(m, content) {
  if (!m.signer) return { ok: false, why: 'The certificate of the signer is missing.' }; if (!m.hash) throw new Unknown('hash'); if (!m.signed) return { ok: await verify(m.signer.spki, m.alg, m.sig, content, m.hash) };
  const md = m.attrs['1.2.840.113549.1.9.4']; if (!md || !same(md.body, await digest(m.hash, content))) return { ok: false, changed: true }; return { ok: await verify(m.signer.spki, m.alg, m.sig, m.signed, m.hash) };
}
// Follows the certificates up to one this computer knows
export async function chain(leaf, certs, roots) {
  const list = [leaf]; let c = leaf; const known = r => roots.some(x => same(x.raw, r.raw)); for (let k = 0; k < 8; k++) {
    if (known(c)) return { list, end: 'known' }; if (same(c.issuer, c.subject)) return { list, end: c === leaf ? 'self' : 'unknown' }; let up = null; for (const x of [...roots, ...certs]) if (x !== c && same(x.subject, c.issuer) && (x.ca || roots.includes(x))) try { if (await verify(x.spki, c.alg, c.sig, c.tbs)) { up = x; break; } } catch { /* another kind of key */ } if (!up) return { list, end: 'unknown' }; list.push(up); c = up;
  } return { list, end: 'unknown' };
}
