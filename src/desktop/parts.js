// Gets the big parts of the small edition: downloads, checks, unpacks, removes. Runs in the main process.
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { createGunzip, inflateRaw } from 'node:zlib'; import { promisify } from 'node:util'; import { Readable, Transform } from 'node:stream'; import { pipeline } from 'node:stream/promises';
import { partsFor, places, partSize, OFFICE_DROP } from '../engine/parts.js';

// Where something lies: inside the app, or among the parts fetched later. Speech files keep the folder they always had
export const finder = ({ assets, parts, packs }) => { const later = n => /^asr\/.*\.tzf$/.test(n) ? path.join(packs, path.basename(n)) : path.join(parts, n); const inside = n => n.startsWith('bin/') ? path.join(assets, '..', n) : path.join(assets, n); return { later, inside, find: n => { const a = inside(n); return fs.existsSync(a) ? a : later(n); } }; };
const SHARED = 'tts/espeak-ng-data'; // all voices use it
const kind = `${process.platform}-${process.arch}`, wait = ms => new Promise(r => setTimeout(r, ms));
export class PartError extends Error { constructor(m) { super(m); this.name = 'UserError'; } }
export const hashOf = async p => { const h = createHash('sha256'); await pipeline(fs.createReadStream(p), h); return h.digest('hex'); }, sizeOf = p => fsp.stat(p).then(s => s.size, () => 0);

// A zip archive, or a piece out of the middle of one: every file in it is announced by a header of its own. Only what is wanted is written into `to`
export async function unzipInto(file, to) {
  const b = await fsp.readFile(file), inflate = promisify(inflateRaw), made = new Set(); let p = 0, n = 0; while (p + 30 <= b.length && b.readUInt32LE(p) === 0x04034b50) {
    const how = b.readUInt16LE(p + 8), long = b.readUInt32LE(p + 18), nl = b.readUInt16LE(p + 26), at = p + 30 + nl + b.readUInt16LE(p + 28), name = b.toString('utf8', p + 30, p + 30 + nl); p = at + long;
    if (OFFICE_DROP.test(name)) continue; const out = path.join(to, name); if (!out.startsWith(path.join(to, path.sep)) || p > b.length) throw new Error('a damaged archive'); const d = path.dirname(out); if (!made.has(d)) { await fsp.mkdir(d, { recursive: true }); made.add(d); } await fsp.writeFile(out, how ? await inflate(b.subarray(at, at + long)) : b.subarray(at, at + long)); n++;
  } if (!n) throw new Error('an empty archive'); return n;
}

// Fetches one file, continued where an earlier attempt stopped. Only a file with the right size and checksum is accepted. `p` says whose it is
export const downloader = ({ tmp, get, stall, pause }) => {
  const EXT = { gz: '.gz', tgz: '.tgz', tbz: '.tar.bz2', zip: '.zip' }, store = f => path.join(tmp, f.sha.slice(0, 24) + (EXT[f.un] || '.bin'));
  async function fetchFile(p, f, signal, onBytes) {
    const to = store(f); let url = f.url, looked = false, wrong = 0, best = 0, last = '';
    for (let n = 0; n < 6; n++) {
      if (signal.aborted) throw new PartError('Stopped'); let have = await sizeOf(to); if (have > f.size) { await fsp.rm(to, { force: true }); have = 0; }
      if (have < f.size) {
        const quit = new AbortController(), off = () => quit.abort(); signal.addEventListener('abort', off); let t; const alive = () => { clearTimeout(t); t = setTimeout(off, stall); }; alive();
        try {
          const r = await get(url, { signal: quit.signal, cache: 'no-store', headers: { 'accept-encoding': 'identity', ...(f.at != null ? { range: `bytes=${f.at + have}-${f.at + f.size - 1}` } : have ? { range: `bytes=${have}-` } : {}) } });
          if (r.status === 404 || r.status === 410) { if (f.list && !looked) { looked = true; const l = (await (await get(f.list, { signal: quit.signal })).json()).data.find(x => x.attachment?.hash === f.sha); if (l) { url = new URL('/' + l.attachment.location, f.url).href; continue; } } throw new PartError(`${p.from} does not offer this file any more. A newer version of Abzar may help.`); }
          if (r.status === 416) { await fsp.rm(to, { force: true }); continue; } if (!r.ok || !r.body) throw new Error('answer ' + r.status); if (f.at != null && (r.status !== 206 || +/bytes (\d+)-/.exec(r.headers.get('content-range') || '')?.[1] !== f.at + have)) { r.body.cancel().catch(() => {}); throw new Error('only the whole file is offered'); }
          const go = r.status === 206 && have > 0 && +/bytes (\d+)-/.exec(r.headers.get('content-range') || '')?.[1] === have + (f.at || 0); if (r.status === 206 && have && !go) { await fsp.rm(to, { force: true }); r.body.cancel().catch(() => {}); continue; } if (!go) have = 0; onBytes(have);
          await pipeline(Readable.fromWeb(r.body), new Transform({ transform(c, e, cb) { alive(); have += c.length; if (have > f.size) return cb(new Error('too long')); onBytes(have); cb(null, c); } }), fs.createWriteStream(to, { flags: go ? 'a' : 'w' }));
        } catch (e) { if (signal.aborted) throw new PartError('Stopped'); if (e instanceof PartError) throw e; if (/ENOSPC/.test(e.code)) throw new PartError('The disk is full.'); if (/EACCES|EPERM/.test(e.code)) throw new PartError('I am not allowed to write into my own folder: ' + tmp); last = String(e.cause?.message || e.message); if (last === 'too long') await fsp.rm(to, { force: true }); else if (have > best) { best = have; n = -1; } else if (n > 0 && /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(last)) break; await wait(pause * (n + 2)); continue; } // as long as something more arrives, it goes on
        finally { clearTimeout(t); signal.removeEventListener('abort', off); }
      }
      if (await sizeOf(to) < f.size) { last = 'ended early'; await wait(pause); continue; }
      if (await hashOf(to) === f.sha) return to;
      await fsp.rm(to, { force: true }); if (++wrong > 1) throw new PartError(`What ${p.from} sent is not the file Abzar expects, so it was thrown away. Try again later, or on another network.`);
    }
    throw new PartError(/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(last) ? 'There is no internet connection.' : `${p.from} could not be reached, or the connection broke off. What arrived is kept, so trying again goes on from there. If this site is blocked where you are, use "Add from a file". (${last.replace(/^net::/, '').slice(0, 80)})`);
  }
  return { store, fetchFile };
};

// `get` is fetch, `unpack(file, dir)` opens an archive, `tell` reports progress to the window
export function createParts({ dirs, get, unpack, tell, stall = 30000, pause = 1500 }) {
  const F = finder(dirs), all = partsFor(kind), tmp = path.join(dirs.parts, 'tmp'), running = new Map(), busy = new Set(); const by = id => all.find(p => p.id === id);
  const state = p => { const l = places(p); return !l.length ? 'none' : l.every(n => fs.existsSync(F.inside(n))) ? 'inside' : l.every(n => fs.existsSync(F.find(n))) ? 'here' : 'missing'; }, ready = id => { const p = by(id); return !!p && ['inside', 'here'].includes(state(p)); };
  const { store, fetchFile } = downloader({ tmp, get, stall, pause });

  // Puts a checked file where it belongs. Everything appears under its final name only when it is complete
  async function place(f, file) {
    if (!f.un) { const to = F.later(f.to); await fsp.mkdir(path.dirname(to), { recursive: true }); return fsp.rename(file, to); }
    if (f.un === 'gz') { const to = F.later(f.to); await fsp.mkdir(path.dirname(to), { recursive: true }); await pipeline(fs.createReadStream(file), createGunzip(), fs.createWriteStream(to + '.new', { mode: f.to.startsWith('bin/') ? 0o755 : 0o644 })); await fsp.rename(to + '.new', to); return fsp.rm(file, { force: true }); }
    if (f.un === 'zip') { await unzipInto(file, F.later(f.to)); const m = mark(f); await fsp.mkdir(path.dirname(m), { recursive: true }); await fsp.writeFile(m, ''); return fsp.rm(file, { force: true }); }
    const box = file + '.d'; await fsp.rm(box, { recursive: true, force: true }); for (const d of ['a', 'b']) await fsp.mkdir(`${box}/${d}`, { recursive: true });
    try { await unpack(file, box + '/a'); const [tar] = await fsp.readdir(box + '/a'); await unpack(`${box}/a/${tar}`, box + '/b'); for (const [from, n] of f.to) { const to = F.later(n); if (fs.existsSync(to)) continue; await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.rename(path.join(box, 'b', from), to); } } finally { await fsp.rm(box, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); }
    await fsp.rm(file, { force: true });
  }
  // Many archives fill one folder: each leaves a mark, and with the last mark the folder counts as complete
  const mark = f => F.later(`${f.to.split('/')[0]}/got/${f.sha.slice(0, 16)}`), finish = async p => { if (p.folder && !ready(p.id) && p.files.every(has)) { await fsp.writeFile(F.later(p.fills[0]), ''); await fsp.rm(F.later(p.folder + '/got'), { recursive: true, force: true }); } };
  const has = f => f.un === 'zip' ? fs.existsSync(mark(f)) : (typeof f.to === 'string' ? [f.to] : f.to.map(t => t[1])).every(n => fs.existsSync(F.find(n)));
  function fetchPart(id) {
    if (ready(id)) return Promise.resolve(true); if (running.has(id)) return running.get(id).done; const p = by(id); if (!p?.files.length) return Promise.reject(new PartError('This part does not exist for this kind of computer.'));
    const stop = new AbortController(), total = partSize(p); let sent = 0; const say = (state, got, error) => tell({ id, state, got, total, error });
    const done = (async () => {
      await fsp.mkdir(tmp, { recursive: true }); say('loading', 0); let before = 0;
      for (const f of p.files) { if (!has(f)) { const file = await fetchFile(p, f, stop.signal, n => { if (Date.now() - sent > 120) { sent = Date.now(); say('loading', before + n); } }); say('unpacking', before + f.size); await place(f, file); } before += f.size; } await finish(p);
      if (!ready(id)) throw new PartError('This part could not be put in place.'); return true;
    })().then(v => { running.delete(id); say('here', total); return v; }, e => { running.delete(id); const m = e instanceof PartError ? e.message : /ENOSPC/.test(e.code) ? 'The disk is full.' : 'This part could not be put in place: ' + e.message; say(m === 'Stopped' ? 'stopped' : 'failed', 0, m); throw new PartError(m); });
    running.set(id, { done, stop }); return done;
  }
  return {
    all, ready, by, get: fetchPart, stop: id => running.get(id)?.stop.abort(), stopAll: () => running.forEach(r => r.stop.abort()),
    list: () => all.map(p => ({ id: p.id, group: p.group, name: p.name, by: p.by, from: p.from, licence: p.licence, limit: p.limit || '', size: partSize(p), urls: [...new Set(p.files.map(f => f.url))], state: running.has(p.id) ? 'loading' : state(p) })),
    async drop(id) { const p = by(id); if (!p || running.has(id)) return false; if (p.folder) { const old = F.later(p.folder) + '.old'; try { await fsp.rm(old, { recursive: true, force: true }); if (fs.existsSync(F.later(p.folder))) await fsp.rename(F.later(p.folder), old); } catch { throw new PartError('This part is in use right now. Close its tabs, then try again.'); } await fsp.rm(old, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {}); return true; } try { for (const n of places(p).filter(n => n !== SHARED)) await fsp.rm(F.later(n), { force: true }); } catch { throw new PartError('This part is in use right now. Try again when nothing is running.'); } if (p.group === 'voice' && !all.some(q => q.group === 'voice' && fs.existsSync(F.later(places(q)[0])))) await fsp.rm(F.later(SHARED), { recursive: true, force: true }); return true; },
    // Files the person downloaded elsewhere: known by their checksum, whatever they are called
    async add(paths) {
      const added = new Set(), unknown = [], half = new Set(); await fsp.mkdir(tmp, { recursive: true });
      for (const src of paths) {
        // The whole archive that a part is cut out of
        const big = all.find(p => p.whole), sz = big ? await sizeOf(src) : 0; if (big && sz === big.whole && !running.has(big.id) && !busy.has(big.id)) { busy.add(big.id); const f0 = await fsp.open(src, 'r'); try { for (const f of big.files.filter(f => f.at != null && !has(f))) { const b = Buffer.alloc(f.size); await f0.read(b, 0, f.size, f.at); if (createHash('sha256').update(b).digest('hex') !== f.sha) throw new PartError(`${path.basename(src)} is damaged, or another version.`); const to = store(f); await fsp.writeFile(to, b); await place(f, to); } await finish(big); } finally { await f0.close(); busy.delete(big.id); } if (ready(big.id)) { added.add(big.name); half.delete(big.name); tell({ id: big.id, state: 'here', got: 1, total: 1 }); } else half.add(big.name); continue; }
        const size = await sizeOf(src), maybe = all.flatMap(p => p.files.map(f => ({ p, f }))).filter(x => x.f.size === size), sha = maybe.length ? await hashOf(src) : '', hit = maybe.find(x => x.f.sha === sha); if (!hit) { unknown.push(path.basename(src)); continue; }
        if (running.has(hit.p.id) || busy.has(sha)) continue; busy.add(sha); try { if (!has(hit.f)) { const to = store(hit.f); await fsp.copyFile(src, to); await place(hit.f, to); await finish(hit.p); } } finally { busy.delete(sha); }
        if (ready(hit.p.id)) { added.add(hit.p.name); half.delete(hit.p.name); tell({ id: hit.p.id, state: 'here', got: 1, total: 1 }); } else half.add(hit.p.name);
      }
      return { added: [...added], half: [...half], unknown };
    }
  };
}
