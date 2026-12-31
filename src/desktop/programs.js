// The big programs of other makers: finds them on this computer, fetches them, starts them, opens files with them. Runs in the main process.
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os'; import { spawn, execFile } from 'node:child_process';
import { PROGRAMS, programById, argsFor } from '../engine/programs.js'; import { downloader, hashOf, sizeOf, PartError } from './parts.js';
const kind = `${process.platform}-${process.arch}`, WIN = process.platform === 'win32', MAC = process.platform === 'darwin', num = new Intl.Collator('en', { numeric: true });

// A path whose parts may contain * (anything within a name) or be ** (up to two folders deep). Of several the newest version wins
async function match(root, pattern) {
  const walk = async (dir, [first, ...rest]) => {
    if (first === '**') { const here = await walk(dir, rest); if (here) return here; for (const d of await sub(dir)) { const r = await walk(path.join(dir, d), rest) || rest.length && (await Promise.all((await sub(path.join(dir, d))).map(e => walk(path.join(dir, d, e), rest)))).find(Boolean); if (r) return r; } return null; }
    if (!/[*?]/.test(first)) { const p = path.join(dir, first); return rest.length ? walk(p, rest) : await fsp.stat(p).then(s => s.isFile() ? p : null, () => null); }
    const re = new RegExp('^' + first.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'), l = (await fsp.readdir(dir).catch(() => [])).filter(n => re.test(n)).sort((a, b) => num.compare(b, a)); for (const n of l) { const p = path.join(dir, n), r = rest.length ? await walk(p, rest) : p; if (r) return r; } return null;
  }, sub = d => fsp.readdir(d, { withFileTypes: true }).then(l => l.filter(x => x.isDirectory()).map(x => x.name), () => []);
  return walk(root, pattern.split('/'));
}
// Windows keeps a list of where programs were installed; read at most once in a few seconds
let places = null, readAt = 0;
const installs = () => { if (!places || Date.now() - readAt > 3000) { readAt = Date.now(); places = Promise.all(['HKLM\\SOFTWARE', 'HKLM\\SOFTWARE\\WOW6432Node', 'HKCU\\SOFTWARE'].map(k => new Promise(ok => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', k + '\\Microsoft\\Windows\\CurrentVersion\\Uninstall', '/s', '/v', 'InstallLocation'], { windowsHide: true, maxBuffer: 1 << 24 }, (e, out) => ok(String(out || '')))))).then(l => [...new Set([...l.join('\n').matchAll(/InstallLocation\s+REG_\w+\s+"?([^\r\n"]+)/g)].map(m => m[1].trim().replace(/[\\/]+$/, '')).filter(d => /^[a-z]:\\./i.test(d)))]); } return places; };
// Installed the usual way?
async function installed(p) {
  const e = process.env, l = p.find[process.platform] || [];
  if (WIN) { for (const root of [e.ProgramFiles, e['ProgramFiles(x86)'], e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Programs'), e.LOCALAPPDATA].filter(Boolean)) for (const x of l) { const r = await match(root, x); if (r) return r; }
    for (const d of await installs()) for (const x of l) { const [first, ...rest] = x.split('/'), name = new RegExp(p.name.replace(/[^\w ]/g, '\\$&'), 'i'); if (rest.length && (rest.length > 1 || name.test(rest[0])) && (name.test(d) || rest.length > 1)) { const r = await match(d, rest.join('/')); if (r) return r; } } return null; }
  if (MAC) { for (const n of l) for (const d of ['/Applications', path.join(os.homedir(), 'Applications')]) if (fs.existsSync(`${d}/${n}.app`)) return `${d}/${n}.app`; return null; }
  const dirs = [...new Set([...(e.PATH || '').split(':'), '/usr/bin', '/usr/local/bin', '/snap/bin', '/var/lib/flatpak/exports/bin', path.join(os.homedir(), '.local/share/flatpak/exports/bin'), path.join(os.homedir(), '.local/bin')])].filter(d => d && !(e.APPDIR && d.startsWith(e.APPDIR))); for (const n of l) for (const d of dirs) { const x = path.join(d, n); try { fs.accessSync(x, fs.constants.X_OK); return x; } catch { /* not there */ } } return null;
}
// Our own AppImage puts its folders into these settings; other programs must not see them
function cleanEnv() { const e = { ...process.env }, own = e.APPDIR; for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'CHROME_DESKTOP', 'ELECTRON_RUN_AS_NODE', 'GDK_BACKEND', 'GSETTINGS_SCHEMA_DIR']) if (k !== 'GSETTINGS_SCHEMA_DIR' || own && e[k]?.startsWith(own)) delete e[k]; if (own) for (const k of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS']) if (e[k]) { e[k] = e[k].split(':').filter(x => x && !x.startsWith(own)).join(':'); if (!e[k]) delete e[k]; } return e; }
const canMount = () => fs.existsSync('/dev/fuse') && (process.env.PATH || '/usr/bin:/bin').split(':').some(d => ['fusermount', 'fusermount3'].some(n => fs.existsSync(path.join(d, n))));

// `unpack(file, dir)` is Abzar's own unpacker, `start(file)` hands a file to the system, `paths` holds the places the person showed us
export function createPrograms({ dir, get, unpack, start, tell, paths, stall = 30000, pause = 1500 }) {
  const tmp = path.join(dir, 'tmp'), running = new Map(), { store, fetchFile } = downloader({ tmp, get, stall, pause }), at = (p, ...x) => path.join(dir, p.id, ...x), fileOf = p => p.files[kind];
  const setupName = f => { const n = decodeURIComponent(f.url.replace(/\/download$/, '').split('/').pop()); return path.join(tmp, n); }, exists = x => fsp.access(x).then(() => true, () => false);
  const mine = async p => { try { const m = JSON.parse(await fsp.readFile(at(p, 'abzar.json'), 'utf8')), exe = at(p, m.exe); return await exists(exe) ? { version: m.version, exe } : null; } catch { return null; } };
  const where = async p => { const own = await mine(p); if (own) return { state: 'here', ...own }; const shown = paths()[p.id]; if (shown && await exists(shown)) return { state: 'installed', exe: shown, shown: true }; const exe = await installed(p); return exe ? { state: 'installed', exe } : null; };
  async function status(p) {
    const f = fileOf(p), w = await where(p), base = { id: p.id, size: f?.size || 0, how: f?.how, exe: w?.exe }; if (running.has(p.id)) return { ...base, state: 'loading' };
    if (w) { if (f?.how === 'setup') fsp.rm(setupName(f), { force: true }).catch(() => {}); return { ...base, state: w.state, shown: w.shown, newer: w.state === 'here' && w.version !== p.version }; }
    if (!f) return { ...base, state: 'none' }; if (f.how === 'setup' && await sizeOf(setupName(f)) === f.size) return { ...base, state: 'setup' }; return { ...base, state: 'missing', have: await sizeOf(store(f)) };
  }
  async function place(p, f, file) {
    if (f.how === 'setup') { await fsp.rename(file, setupName(f)); return; }
    const box = path.join(dir, p.id + '.new'); await fsp.rm(box, { recursive: true, force: true }); await fsp.mkdir(box, { recursive: true }); let exe;
    if (f.how === 'app') { exe = `${p.id}.AppImage`; await fsp.rename(file, path.join(box, exe)); await fsp.chmod(path.join(box, exe), 0o755); }
    else {
      if (!await tar(file, box)) { await fsp.rm(box, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); await fsp.mkdir(box); await unpack(file, box); const l = await fsp.readdir(box); if (l.length === 1 && /^[^.]+$|\.tar$|~$/.test(l[0]) && (await fsp.stat(path.join(box, l[0]))).isFile()) { await unpack(path.join(box, l[0]), box); await fsp.rm(path.join(box, l[0]), { force: true }); } }
      const x = await match(box, f.exe); if (!x) throw new PartError(`${p.name} was unpacked, but the program was not found in it.`); exe = path.relative(box, x);
    }
    await fsp.writeFile(path.join(box, 'abzar.json'), JSON.stringify({ version: p.version, exe })); await away(p); await fsp.rename(box, path.join(dir, p.id)); await fsp.rm(file, { force: true });
  }
  // The unpacker of the system is faster and leaves the rest of Abzar free; if it cannot do it, ours can
  const tar = (file, to) => new Promise(ok => { const c = spawn(WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', file, '-C', to], { stdio: 'ignore', windowsHide: true }); c.on('error', () => ok(false)); c.on('exit', code => ok(code === 0)); });
  // A folder that is in use cannot be renamed on Windows, so nothing is ever half removed
  async function away(p) { if (!await exists(at(p))) return; const old = path.join(dir, `${p.id}.old`); await fsp.rm(old, { recursive: true, force: true }).catch(() => {}); try { await fsp.rename(at(p), old); } catch { throw new PartError(`${p.name} is open right now. Close it first, then try again.`); } await fsp.rm(old, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {}); }
  // Waits a few seconds: a program that gives up at once must not look as if it had started
  async function launch(name, exe, args) {
    if (MAC && exe.endsWith('.app')) { args = args.length ? args[0] === '-i' ? ['-a', exe, '--args', ...args] : ['-a', exe, ...args] : ['-a', exe]; exe = '/usr/bin/open'; } const env = cleanEnv(); if (/\.AppImage$/i.test(exe) && !canMount()) env.APPIMAGE_EXTRACT_AND_RUN = '1';
    await fsp.mkdir(tmp, { recursive: true }); const said = path.join(tmp, 'start.log'), log = fs.openSync(said, 'w');
    try { return await new Promise((ok, no) => { const c = spawn(exe, args, { detached: true, stdio: ['ignore', 'ignore', log], env, cwd: MAC ? undefined : path.dirname(exe) }), t = setTimeout(() => ok(c.pid), 4000); c.unref(); c.on('error', e => { clearTimeout(t); no(new PartError(`${name} could not be started: ${e.message}`)); }); c.on('exit', (code, sig) => { clearTimeout(t); if (code === 0) return ok(c.pid); let s = ''; try { s = fs.readFileSync(said, 'utf8'); } catch { /* nothing said */ } const lib = /loading shared libraries: (lib[^\s:/]+)/.exec(s)?.[1]; no(new PartError(/sandbox/i.test(s) ? `This system does not let ${name} set up its own protection. Install it with the software centre of your system, then try again.` : lib ? `${name} needs ${lib}, which this system does not have yet. Install it with the software centre of your system, then try again.` : `${name} ended right after its start (${sig || code}). ${s.trim().split('\n').filter(x => /error|could not|cannot|fail/i.test(x)).at(-1)?.slice(0, 200) || ''}`.trim())); }); }); } finally { fs.closeSync(log); }
  }
  const need = id => { const p = programById(id); if (!p) throw new PartError('no'); return p; };
  const api = {
    list: () => Promise.all(PROGRAMS.map(status)),
    get(id) {
      const p = need(id), f = fileOf(p); if (running.has(id)) return running.get(id).done; if (!f) return Promise.reject(new PartError('Its makers have no package for this kind of computer.')); const stop = new AbortController(); let sent = 0; const say = (state, got, error) => tell({ id, state, got, total: f.size, error });
      const done = (async () => {
        await fsp.mkdir(tmp, { recursive: true }); say('loading', await sizeOf(store(f))); const room = await fsp.statfs(dir).then(s => s.bavail * s.bsize, () => Infinity), want = (f.how === 'unpack' ? 5 : 1.1) * f.size; if (room < want) throw new PartError(`There is not enough space on the disk. ${p.name} needs about ${(want / 1e9).toFixed(1)} GB.`);
        const file = await fetchFile(p, f, stop.signal, n => { if (Date.now() - sent > 120) { sent = Date.now(); say('loading', n); } }); say('unpacking', f.size); await place(p, f, file); if (f.how === 'setup') await start(setupName(f)); return true;
      })().then(v => { running.delete(id); say('done', f.size); return v; }, e => { running.delete(id); const m = e instanceof PartError ? e.message.replace(/ If this site is blocked where you are, use "Add from a file"\./, ' If this site is blocked where you are, choose "I have the file already".') : /ENOSPC/.test(e.code) ? 'The disk is full.' : `${p.name} could not be put in place: ${e.message}`; say(m === 'Stopped' ? 'stopped' : 'failed', 0, m); throw new PartError(m); });
      running.set(id, { done, stop }); return done;
    },
    stop: id => running.get(id)?.stop.abort(), stopAll: () => running.forEach(r => r.stop.abort()),
    async setup(id) { const p = need(id), f = fileOf(p); if (await sizeOf(setupName(f)) !== f.size || await hashOf(setupName(f)) !== f.sha) { await fsp.rm(setupName(f), { force: true }); return api.get(id); } await start(setupName(f)); return true; },
    async open(id, files = []) { const p = need(id), w = await where(p); if (!w) throw new PartError(`${p.name} is not on this computer any more.`); return launch(p.name, w.exe, argsFor(p, files.map(x => path.resolve(x)))); },
    async drop(id) { const p = need(id), f = fileOf(p); if (running.has(id)) return false; await away(p); if (f) for (const x of [store(f), setupName(f)]) await fsp.rm(x, { force: true }).catch(() => {}); return true; },
    exe: async id => (await where(need(id)))?.exe,
    // A package the person got elsewhere: only the exact file is accepted
    async add(id, file) { const p = need(id), f = fileOf(p); if (!f || running.has(id)) return false; if (await sizeOf(file) !== f.size || await hashOf(file) !== f.sha) throw new PartError(`This is not the package of ${p.name} ${p.version} that Abzar expects, or it is not complete.`); await fsp.mkdir(tmp, { recursive: true }); await fsp.copyFile(file, store(f)); return api.get(id); }
  };
  return api;
}
