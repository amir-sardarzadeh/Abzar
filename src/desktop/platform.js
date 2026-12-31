// The machine side of the engine on Windows, Mac and Linux: files, ffmpeg, workers, printing. An Android app needs its own version of this file.
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import os from 'node:os'; import path from 'node:path'; import { spawn, execFile } from 'node:child_process'; import { createRequire } from 'node:module'; import { Worker } from 'node:worker_threads'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { lib, UserError } from '../engine/core.js'; import { partsFor, places, partSize, mb } from '../engine/parts.js'; import { finder } from './parts.js';

const here = path.dirname(fileURLToPath(import.meta.url)), win = process.platform === 'win32';
const u8 = b => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

export function createPlatform({ dirs, rpc }) {
  const { assets, packs } = dirs, F = finder(dirs), PARTS = partsFor(`${process.platform}-${process.arch}`), there = new Set();
  const kids = new Set(); process.on('exit', () => kids.forEach(k => k.kill()));
  const assetPath = F.find;
  const child = (cmd, args, { cwd, onLine, onOut, allowFail, stdoutText, input, env, timeout } = {}) => new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true, env: env ? { ...process.env, ...env } : process.env, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }); kids.add(p); let log = '', rest = '', t = timeout && setTimeout(() => p.kill(), timeout);
    const feed = d => { const s = rest + d.toString('utf8'), l = s.split(/\r\n|\n|\r/); rest = l.pop(); for (const x of l) { onLine?.(x); if (!/^frame=|^size=/.test(x)) log += x + '\n'; } if (log.length > 400000) log = log.slice(-200000); };
    p.stderr.on('data', feed); p.stdout.on('data', d => { if (stdoutText) log += d.toString('utf8'); onOut?.(d.toString('utf8')); }); if (input) p.stdin.end(input);
    p.on('error', e => { kids.delete(p); clearTimeout(t); reject(e); }); p.on('close', code => { kids.delete(p); clearTimeout(t); log += rest; code === 0 || allowFail ? resolve({ code, log }) : reject(new Error(log.trim() || 'exit code ' + code)); });
  });
  const P = {
    // Makes sure that big parts are on this computer. The small edition asks the person and fetches them; the job waits meanwhile
    async need(...ids) {
      const miss = [...new Set(ids.flat())].filter(id => id && !there.has(id)).map(id => PARTS.find(p => p.id === id)).filter(p => p && (places(p).every(n => fs.existsSync(F.find(n))) ? void there.add(p.id) : true)); if (!miss.length) return;
      if (!await rpc('need', miss.map(p => p.id))) throw new UserError(`This needs a part that is not on this computer yet: ${miss.map(p => `${p.name} (${mb(partSize(p))})`).join(', ')}.`);
    },
    roots: async () => { const tls = await import('node:tls'), l = new Set(tls.rootCertificates); try { tls.getCACertificates('system').forEach(c => l.add(c)); } catch { /* only the built-in list */ } return [...l].map(c => u8(Buffer.from(c.replace(/-----[^-]+-----|\s/g, ''), 'base64'))); },
    cores: () => os.availableParallelism?.() || os.cpus().length, home: async () => path.join(os.homedir(), 'Downloads'),
    read: async p => u8(await fsp.readFile(p)), write: async (p, d) => { await fsp.writeFile(p, d); }, mkdir: p => fsp.mkdir(p, { recursive: true }), remove: p => fsp.rm(p, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }),
    async readRange(p, at, n) { const h = await fsp.open(p); try { const b = new Uint8Array(n), r = await h.read(b, 0, n, at); return b.slice(0, r.bytesRead); } finally { await h.close(); } },
    async stat(p) { const s = await fsp.stat(p); return { size: s.size, mtime: s.mtimeMs, dir: s.isDirectory() }; }, isDir: async p => (await fsp.stat(p)).isDirectory(),
    async list(d, deep) { const l = await fsp.readdir(d, { recursive: !!deep, withFileTypes: true }); return deep ? l.filter(x => x.isFile()).map(x => path.join(x.parentPath, x.name)) : l.map(x => x.name); },
    async unique(dir, name, ext) { const n = name.slice(0, 180) || 'Result'; for (let i = 1; ; i++) { const p = path.join(dir, `${n}${i > 1 ? ` ${i}` : ''}${ext ? '.' + ext : ''}`); try { ext ? fs.closeSync(fs.openSync(p, 'wx')) : fs.mkdirSync(p); return p.replace(/\\/g, '/'); } catch (e) { if (e.code !== 'EEXIST') throw e; } } }, // the name is taken at once, so that two jobs never choose the same one
    asset: async n => u8(await fsp.readFile(assetPath(n))),
    async ffmpeg(args, o = {}) { await P.need('ffmpeg'); try { return await child(F.find(win ? 'bin/ffmpeg.exe' : 'bin/ffmpeg'), args, o); } catch (e) { throw new Error(explain(e.message)); } },
    // Packs of speech models: those shipped with the app, and those fetched later
    async speechPacks() { const l = async d => { try { return (await fsp.readdir(d)).filter(f => f.endsWith('.tzf')).map(f => f.slice(0, -4)); } catch { return []; } }; return [...new Set([...await l(assetPath('asr')), ...await l(packs)])]; },
    async speechPack(f) { await P.need('asr-' + f); return P.asset(`asr/${f}.tzf`); },
    worker(kind) {
      const w = new Worker(pathToFileURL(path.join(here, 'worker.mjs')), { workerData: { kind, dirs } }), wait = new Map(); let id = 0;
      w.on('message', m => { const q = wait.get(m.id); if (!q) return; if (m.progress !== undefined) return q.onProgress?.(m.progress); wait.delete(m.id); m.error ? q.reject(new Error(m.error)) : q.resolve(m.result); }); const die = e => { for (const q of wait.values()) q.reject(e instanceof Error ? e : new Error('A helper stopped')); wait.clear(); }; w.on('error', die); w.on('exit', c => c && die());
      return { call: (name, args, onProgress) => new Promise((resolve, reject) => { wait.set(++id, { resolve, reject, onProgress }); w.postMessage({ id, name, args }); }), terminate: () => w.terminate() };
    },
    htmlToPdf: async o => u8(await rpc('htmlToPdf', o)), svgToPng: async (b, width) => u8(await rpc('svgToPng', { svg: b, width })),
    wasmBuffer: async n => { const b = await fsp.readFile(assetPath(n + '.wasm')); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
    async module(n) {
      if (n === 'pandoc') await P.need('pandoc'); if (n === 'pandoc') return pandocModule ||= (await import('pandoc-wasm/core')).createPandocInstance(await fsp.readFile(assetPath('pandoc.wasm')));
      if (n === 'fonts') { const f = await lib(import('fonteditor-core')); await f.woff2.init(); return f; } // finds woff2.wasm next to the program
      if (n === 'heic') return { heicToPng: async (_, bytes) => { const f = (await import('libheif-js/libheif-wasm/libheif.js')).default, lib = await f({ wasmBinary: await fsp.readFile(assetPath('libheif.wasm')) }), dec = new lib.HeifDecoder(), img = dec.decode(bytes)[0]; if (!img) throw new UserError('This HEIC picture could not be read.'); const w = img.get_width(), h = img.get_height(), d = await new Promise((r, j) => img.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }, x => x ? r(x.data) : j(new UserError('This HEIC picture could not be read.')))); const m = await import('mupdf'), px = new m.Pixmap(m.ColorSpace.DeviceRGB, [0, 0, w, h], true), o = px.getPixels(), s = px.getStride(); for (let y = 0; y < h; y++) o.set(d.subarray(y * w * 4, (y + 1) * w * 4), y * s); return px.asPNG(); } };
    },
    async office(kind, src, out) { return office(child, kind, path.resolve(src), path.resolve(out)); },
    // Old and foreign office files into docx, xlsx or pptx, with the converter of the office editors
    async modern(data, from, to) {
      await P.need('office'); clearTimeout(x2tEnd); const M = await (x2t ||= (async () => { const js = assetPath('office/x2t/x2t.js'), m = { wasmBinary: await fsp.readFile(js.replace(/js$/, 'wasm')), print() {}, printErr() {} }, src = await fsp.readFile(js, 'utf8'); await new Promise((ok, no) => { m.onRuntimeInitialized = ok; m.onAbort = no; new Function('Module', 'require', '__dirname', '__filename', src)(m, createRequire(js), path.dirname(js), js); }); for (const d of ['', '/media', '/fonts', '/themes']) try { m.FS.mkdir('/working' + d); } catch { /* it is there */ } return m; })().catch(e => { x2t = null; throw e; }));
      const D = '/working/', wipe = () => { for (const n of ['a.' + from, 'b.' + to, 'job.xml']) try { M.FS.unlink(D + n); } catch { /* not there */ } for (const n of M.FS.readdir(D + 'media')) if (!/^\.+$/.test(n)) try { M.FS.unlink(`${D}media/${n}`); } catch { /* a folder */ } };
      try { wipe(); M.FS.writeFile(D + 'a.' + from, data); M.FS.writeFile(D + 'job.xml', `<?xml version="1.0" encoding="utf-8"?><TaskQueueDataConvert xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><m_sFileFrom>${D}a.${from}</m_sFileFrom><m_sThemeDir>${D}themes</m_sThemeDir><m_sFileTo>${D}b.${to}</m_sFileTo><m_bIsNoBase64>false</m_bIsNoBase64></TaskQueueDataConvert>`); M.ccall('main1', 'number', ['string'], [D + 'job.xml']); return u8(M.FS.readFile(D + 'b.' + to)); }
      catch { x2t = null; throw new UserError(`This .${from} file could not be read. It may be damaged or locked with a password.`); } finally { try { wipe(); } catch { /* it is given up anyway */ } x2tEnd = setTimeout(() => { x2t = null; }, 60000); x2tEnd.unref?.(); }
    },
    extract: (file, dir, password, onProgress) => seven({ mounts: { '/in': path.dirname(path.resolve(file)), '/out': path.resolve(dir) }, args: ['x', '-y', '-bsp1', '-o/out', `-p${password}`, '--', '/in/' + path.basename(file)], onProgress }),
    async compress(files, out, { type, level = 5, password }, onProgress) {
      const byDir = Map.groupBy(files.map(f => path.resolve(f)), f => path.dirname(f)); let first = true; await fsp.rm(out, { force: true });
      for (const [d, list] of byDir) { await seven({ mounts: { '/in': d, '/out': path.dirname(path.resolve(out)) }, cwd: '/in', args: ['a', '-y', '-bsp1', '-t' + type, ...(type === 'tar' ? [] : ['-mx=' + level]), ...(password ? ['-p' + password, ...(type === '7z' ? ['-mhe=on'] : ['-mem=AES256'])] : []), '--', '/out/' + path.basename(out), ...list.map(f => './' + path.basename(f))], onProgress: byDir.size === 1 || first ? onProgress : undefined }); first = false; }
    }
  };
  let pandocModule = null, x2t = null, x2tEnd = null;
  async function seven({ mounts, args, cwd, onProgress }) {
    const S = (await import('7z-wasm/7zz.es6.js')).default, lines = []; let part = '';
    const put = c => { if (c === 8 || c === 13) return; const ch = String.fromCharCode(c); if (ch === '\n') { lines.push(part); part = ''; } else { part += ch; const m = /(\d+)%/.exec(part.slice(-6)); if (m) onProgress?.(+m[1] / 100); } };
    const s = await S({ wasmBinary: await fsp.readFile(assetPath('7zz.wasm')), stdout: put, stderr: put, print() {}, printErr(x) { lines.push(x); } });
    // Dates and rights cannot be set on some drives (USB sticks, shared folders); that must not stop the work
    const set = s.NODEFS.node_ops.setattr; s.NODEFS.node_ops.setattr = (n, { size, ...rest }) => { if (size !== undefined) set(n, { size }); if (Object.keys(rest).length) try { set(n, rest); } catch { /* not allowed here */ } };
    for (const [k, v] of Object.entries(mounts)) { s.FS.mkdir(k); s.FS.mount(s.NODEFS, { root: v }, k); } if (cwd) s.FS.chdir(cwd); let code; try { code = s.callMain(args); } catch (e) { code = e?.status ?? 2; } lines.push(part); const log = lines.join('\n');
    if (code > 1 || (code && !/Everything is Ok/i.test(log))) throw new UserError(/password/i.test(log) ? 'This archive needs a password, or the password is wrong.' : /Cannot open the file as|Is not archive|Can not open/i.test(log) ? 'This archive is damaged, or it is not an archive.' : 'The archive could not be handled: ' + (/error[^]{0,300}/i.exec(log)?.[0] || 'code ' + code).replace(/\s+/g, ' ').trim());
  }
  return P;
}
function explain(log) {
  if (/No space left/i.test(log)) return 'No space left on device'; if (/Permission denied/i.test(log)) return 'Permission denied'; const l = log.split('\n').filter(x => /error|invalid|unable|could not|not found|failed|does not/i.test(x) && !/^\s*(encoder|Metadata)/.test(x)); return (l.length ? l : log.split('\n')).slice(-3).join(' ');
}

// ---- Microsoft Office on Windows, else LibreOffice

// Word and Excel start a copy of their own for every job. Its process number is reported, so it can be ended if it hangs.
// They sometimes stop at a question nobody can see: a copy that did nothing for 25 seconds is ended, and the next way is tried
const WATCH = `{param($i)$c=-1;$n=0;while($p=Get-Process -Id $i -ErrorAction SilentlyContinue){$t=$p.TotalProcessorTime.TotalSeconds;if($t-$c -lt 0.1){$n++}else{$n=0};$c=$t;if($n -ge 25){Stop-Process -Id $i -Force;break};Start-Sleep 1}}`;
const own = (name, exe, body, quit) => `$b=@(Get-Process ${exe} -ErrorAction SilentlyContinue|ForEach-Object Id);$a=New-Object -ComObject ${name}.Application;Get-CimInstance Win32_Process -Filter "Name='${exe}.EXE'"|Where-Object{$b -notcontains $_.ProcessId -and $_.CommandLine -match '-Embedding'}|ForEach-Object{'PID '+$_.ProcessId;[void][powershell]::Create().AddScript(${WATCH}).AddArgument($_.ProcessId).BeginInvoke()};$a.Visible=$false;$a.DisplayAlerts=0;$a.AutomationSecurity=3;try{${body}}finally{${quit};[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($a)}`;
const doc = save => own('Word', 'WINWORD', `$d=$a.Documents.Open($env:SRC,$false,$true,$false);${save};$d.Close([ref]0)`, '$a.Quit([ref]0)');
const PS = {
  word: doc('$d.ExportAsFixedFormat($env:DST,17)'), docx: doc('$d.SaveAs2($env:DST,16)'),
  excel: own('Excel', 'EXCEL', '$d=$a.Workbooks.Open($env:SRC,0,$true);$d.ExportAsFixedFormat(0,$env:DST);$d.Close($false)', '$a.Quit()'),
  // PowerPoint has only one copy running: it is closed again only when it was not open before
  ppt: `$a=New-Object -ComObject PowerPoint.Application;$n=$a.Presentations.Count;$a.AutomationSecurity=3;try{$d=$a.Presentations.Open($env:SRC,-1,0,0);$d.SaveAs($env:DST,32);$d.Close()}finally{if($n -eq 0 -and $a.Presentations.Count -eq 0){$a.Quit()}}`
}; PS.pdf2docx = PS.docx;
const APP = { word: 'Word', docx: 'Word', pdf2docx: 'Word', excel: 'Excel', ppt: 'PowerPoint' }; let found = null; const stuck = new Set();
const has = n => new Promise(r => execFile('reg', ['query', `HKCR\\${n}.Application`, '/ve'], { windowsHide: true }, e => r(!e)));
function libre() { const c = win ? ['C:\\Program Files\\LibreOffice\\program\\soffice.exe', 'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'] : process.platform === 'darwin' ? ['/Applications/LibreOffice.app/Contents/MacOS/soffice'] : ['/usr/bin/soffice', '/usr/bin/libreoffice', '/snap/bin/libreoffice', '/usr/local/bin/soffice', '/opt/libreoffice/program/soffice']; return c.find(f => fs.existsSync(f)); }
export async function officeApps() { if (found) return found; const ms = {}; if (win) for (const n of ['Word', 'Excel', 'PowerPoint']) ms[n] = await has(n); return found = { ms, libre: libre() }; }
async function office(child, kind, src, out) {
  const a = await officeApps(), app = APP[kind]; if (process.env.ABZAR_NO_OFFICE) return null;
  if (a.ms[app] && !stuck.has(kind)) {
    // The file goes in under a plain name: Office can't open some long or unusual paths, and files from the internet open locked
    const dir = path.dirname(out), copy = path.join(dir, `office-in${path.extname(src).toLowerCase()}`); await fsp.copyFile(src, copy);
    let pid = 0; const r = await child('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `$ErrorActionPreference='Stop';${PS[kind]}`], { env: { SRC: copy, DST: out }, timeout: 180000, allowFail: true, stdoutText: true, onOut: t => { pid ||= +/PID (\d+)/.exec(t)?.[1] || 0; } }).catch(e => ({ code: 1, log: e.message }));
    if (r.code !== 0) { if (/0x800706B/i.test(r.log)) stuck.add(kind); if (process.env.ABZAR_TEST) console.error('office', r.log); if (pid) try { process.kill(pid); } catch { /* it has ended by itself */ } } else if (fs.existsSync(out)) return 'Microsoft ' + app;
  }
  if (a.libre && kind !== 'pdf2docx') {
    const dir = path.join(path.dirname(out), 'lo'); try { await child(a.libre, ['--headless', '--norestore', `-env:UserInstallation=${pathToFileURL(path.join(dir, 'profile'))}`, '--convert-to', kind === 'docx' ? 'docx' : 'pdf', '--outdir', dir, src], { timeout: 180000 }); const f = path.join(dir, path.basename(src).replace(/\.[^.]+$/, '') + (kind === 'docx' ? '.docx' : '.pdf')); if (fs.existsSync(f)) { await fsp.copyFile(f, out); return 'LibreOffice'; } } catch { /* built-in reader */ }
  }
  return null;
}
