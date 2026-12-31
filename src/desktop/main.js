// The app itself: window, dialogs, jobs, printing pages to PDF, and serving local files to the window.
import { app, BrowserWindow, ipcMain, dialog, shell, protocol, session, utilityProcess, desktopCapturer, nativeTheme, net, powerSaveBlocker, screen, Notification } from 'electron';
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { Readable } from 'node:stream';
import { officeApps } from './platform.js'; import { fontList, fontPicture } from './fonts.js'; import { createParts, finder } from './parts.js'; import { createPrograms } from './programs.js'; import { programById } from '../engine/programs.js'; import { partSize, mb } from '../engine/parts.js';

const here = path.dirname(fileURLToPath(import.meta.url)), win = process.platform === 'win32', testing = !app.isPackaged && process.env.ABZAR_TEST;
const res = app.isPackaged ? process.resourcesPath : process.env.ABZAR_RES || path.join(here, '..', 'res'), assets = path.join(res, 'assets');
if (testing) app.setPath('userData', path.join(process.env.ABZAR_TEST, 'user'));
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }, { scheme: 'local', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
if (!testing && !app.requestSingleInstanceLock()) app.quit();

const tmpRoot = path.join(app.getPath('temp'), 'abzar-' + process.pid), dirs = { assets, parts: path.join(app.getPath('userData'), 'parts'), packs: path.join(app.getPath('userData'), 'speech') }, confFile = path.join(app.getPath('userData'), 'settings.json');
let win0 = null, settings = {}, service = null, blocker = 0; const jobs = new Map(), allowed = new Set(), asks = new Map(), recs = new Map(), wanted = new Map(); let serial = 0;
try { settings = JSON.parse(fs.readFileSync(confFile, 'utf8')); } catch { /* first start */ }
const key = p => win ? path.resolve(p).toLowerCase() : path.resolve(p), allow = p => { allowed.add(key(p)); return p; };
const DRAFTS = path.join(app.getPath('userData'), 'drafts'), may = p => allowed.has(key(p)) || key(p).startsWith(key(tmpRoot) + path.sep);
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', wasm: 'application/wasm', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', pdf: 'application/pdf', woff2: 'font/woff2' };
const mime = p => MIME[path.extname(p).slice(1).toLowerCase()] || 'application/octet-stream';

// ---- local files for the window, with ranges so videos can be searched
async function serve(req) {
  const u = new URL(req.url), p = Buffer.from(u.pathname.slice(1), 'base64url').toString('utf8'); if (!may(p)) return new Response('no', { status: 403 });
  let s; try { s = await fsp.stat(p); } catch { return new Response('gone', { status: 404 }); }
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || ''), base = { 'content-type': mime(p), 'accept-ranges': 'bytes', 'access-control-allow-origin': 'app://ui', 'cache-control': 'no-store' };
  if (!m) return new Response(s.size ? Readable.toWeb(fs.createReadStream(p)) : null, { headers: { ...base, 'content-length': String(s.size) } });
  const a = m[1] ? +m[1] : Math.max(0, s.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], s.size - 1) : s.size - 1; if (a > b) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${s.size}` } });
  return new Response(Readable.toWeb(fs.createReadStream(p, { start: a, end: b })), { status: 206, headers: { ...base, 'content-range': `bytes ${a}-${b}/${s.size}`, 'content-length': String(b - a + 1) } });
}
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: local:; media-src 'self' blob: local:; connect-src 'self' local: blob: data:; font-src 'self' data:; object-src 'none'; frame-src app://paint app://draw app://diagram app://board app://office; base-uri 'none'; form-action 'none'";
// The picture editor and the drawing tool are programs of others. Each has an address of its own, so it reaches neither this app nor the internet
const EMBED = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: data:; font-src 'self' data:; object-src 'none'; frame-src 'none'; frame-ancestors app://ui; base-uri 'none'; form-action 'none'", MODELS = { '/models/background.onnx': ['ai-cutout', 'paint/background.onnx'], '/models/inpaint.onnx': ['ai-fill', 'paint/inpaint.onnx'] };
// The whiteboard's font tool puts small functions together from text
const BOARD = EMBED.replace("'wasm-unsafe-eval'", "'unsafe-eval'");
// The office editors come with their own fonts; those of this computer are added. They build parts of their pages with scripts, so these are allowed there, but no address outside
const OFFICE = EMBED.replace("script-src 'self' 'wasm-unsafe-eval' blob:", "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:").replace("frame-src 'none'; frame-ancestors app://ui", "frame-src 'self'; frame-ancestors app://ui app://office"), HOST = ['/index.html', '/office.js', '/office-worker.js', '/bridge.js']; let fonts = null;
// A fault in ONLYOFFICE 9.3: in words written from right to left it takes the letters from the wrong end, so text copied out of its PDFs was garbled
const rightLetters = s => s.replace('this.currentCluster=startCluster;this.currentCodePoint=0;', 'this.currentCluster=startCluster;this.rtl=startCluster>0;this.currentCodePoint=this.rtl?CLUSTER_LEN:0;').replace('CCodePointsCalculator.prototype.calculate=function(cluster){', 'CCodePointsCalculator.prototype.calculate=function(cluster){if(this.rtl){var n=0;while(this.currentCluster>cluster&&this.currentCodePoint>0){this.currentCluster-=this.clusterBuffer[--this.currentCodePoint];n++}this.codePointsCount=n;return}');
async function office(u) {
  const q = decodeURIComponent(u.pathname).replace(/\/{2,}/g, '/').replace(/^\/x2t\.wasm/, '/x2t/x2t.wasm'), own = HOST.includes(q) || q.startsWith('/new/'), say = (b, type) => new Response(b, { headers: { 'content-type': type, 'content-security-policy': OFFICE, 'cache-control': 'no-store' } }), text = t => t + '; charset=utf-8'; if (q === '/index.html' && !parts.ready('office') && !await RPC.need(['office'])) { const p = parts.by('office'); return say(`<script>parent.postMessage({abzar:'missing',what:${JSON.stringify(`${p.name} (${mb(partSize(p))})`)}},'app://ui')</script>`, text('text/html')); }
  const root = own ? path.join(here, 'office') : finder(dirs).find('office'), p = path.normalize(path.join(root, q)); if (!p.startsWith(root + path.sep)) return new Response('no', { status: 403 });
  try {
    if (/^\/(sdkjs\/common\/(AllFonts\.js|Images\/fonts_thumbnail)|fonts\/sys\/)/.test(q)) { fonts ||= fsp.readFile(path.join(root, 'sdkjs/common/AllFonts.js'), 'utf8').then(s => fontList(s, f => f.startsWith('/sys/') || fs.existsSync(path.join(root, 'fonts', f)))); const F = await fonts; if (q.endsWith('.js')) return say(F.js, text('text/javascript')); if (q.includes('thumbnail')) return say(fontPicture(F.names, +(/@([\d.]+)x/.exec(q)?.[1] || 1)), text('image/svg+xml')); const f = F.places.get(q.slice(6)); return f ? say(await fsp.readFile(f), 'font/ttf') : new Response('gone', { status: 404 }); }
    if (/^\/sdkjs\/(word|cell|slide)\/sdk-all-min\.js$/.test(q)) return say(rightLetters(await fsp.readFile(p, 'utf8')), text('text/javascript'));
    return say(await fsp.readFile(p), /\.(html|m?js|css|json|svg)$/.test(p) ? text(mime(p)) : mime(p));
  } catch { return new Response('gone', { status: 404 }); }
}
async function embed(u) {
  if (u.host === 'office') return office(u);
  const m = u.host === 'paint' && MODELS[u.pathname]; if (m) { if (!parts.ready(m[0]) && !await RPC.need([m[0]])) return new Response('no', { status: 404 }); return new Response(await fsp.readFile(finder(dirs).find(m[1])), { headers: { 'content-type': 'application/octet-stream' } }); }
  const root = path.join(here, u.host), p = path.normalize(path.join(root, decodeURIComponent(u.pathname))); if (!p.startsWith(root + path.sep)) return new Response('no', { status: 403 }); try { return new Response(await fsp.readFile(p), { headers: { 'content-type': mime(p) + (/\.(html|m?js|css|json|svg)$/.test(p) ? '; charset=utf-8' : ''), 'content-security-policy': u.host === 'board' ? BOARD : EMBED } }); } catch { return new Response('gone', { status: 404 }); }
}
// The bar with the tabs is also the title bar on Windows; the system draws only the three buttons
const bar = () => ({ ...(nativeTheme.shouldUseDarkColors ? { color: '#0b0e0f', symbolColor: '#e8eeed' } : { color: '#dfe6e8', symbolColor: '#16211f' }), height: API.before ? 28 : 40 }), drawBar = () => { if (process.platform === 'win32' && win0 && !win0.isDestroyed()) win0.setTitleBarOverlay(bar()); }; nativeTheme.on('updated', drawBar);
async function ui(req) { const u = new URL(req.url); if (['paint', 'draw', 'diagram', 'board', 'office'].includes(u.host)) return embed(u); const p = path.normalize(path.join(here, 'ui', decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname))); if (!p.startsWith(path.join(here, 'ui'))) return new Response('no', { status: 403 }); try { return new Response(await fsp.readFile(p), { headers: { 'content-type': mime(p) + (/\.(html|js|css)$/.test(p) ? '; charset=utf-8' : ''), 'content-security-policy': CSP } }); } catch { return new Response('gone', { status: 404 }); } }

// ---- big parts. Two jobs that need the same thing share one question
const parts = createParts({ dirs, get: (u, o) => net2(u, o), // under its own name: Mozilla turns away what calls itself Chrome
  unpack: (f, d) => ask('unpack', [f, d]), tell: m => { if (win0 && !win0.isDestroyed()) win0.webContents.send('part', m); } });
// ---- the big programs of others
const hooks = {}, net2 = (u, o = {}) => net.fetch(u, { ...o, headers: { ...o.headers, 'user-agent': 'Abzar/' + app.getVersion() } }), programs = createPrograms({ dir: process.env.ABZAR_PROGRAMS && !app.isPackaged ? process.env.ABZAR_PROGRAMS : path.join(app.getPath('userData'), 'programs'), get: (u, o) => (hooks.get || net2)(u, o), unpack: (f, d) => ask('unpack', [f, d]), start: async f => { if (testing) return hooks.start?.(f); const e = await shell.openPath(f); if (e) throw Object.assign(new Error(e), { name: 'UserError' }); }, tell: m => { if (win0 && !win0.isDestroyed()) win0.webContents.send('prog', m); }, paths: () => settings.programs || {}, ...(testing ? { pause: 150 } : {}) });
const notNow = () => { for (const w of wanted.values()) w.done(false); wanted.clear(); };
// ---- printing to PDF in hidden windows
const RPC = {
  need(ids) { const key = ids.join('+'); if (!win0 || win0.isDestroyed()) return false; if (!wanted.has(key)) { let done; wanted.set(key, { promise: new Promise(r => { done = r; }), done }); win0.webContents.send('need', { key, ids }); } return wanted.get(key).promise.then(ok => ok && ids.every(parts.ready)); },
  async htmlToPdf(o) {
    const own = !!o.render, ses = session.fromPartition('print' + (o.url ? '-web' : '')); ses.setPermissionRequestHandler((w, p, cb) => cb(false)); if (own) { if (!ses.protocol.isProtocolHandled('app')) { ses.protocol.handle('app', ui); ses.protocol.handle('local', serve); } }
    if (!o.url) ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^(https?|wss?|ftp):/i.test(d.url) && !o.online }));
    const w = new BrowserWindow({ show: false, width: 1200, height: 1600, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } }); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-prevent-unload', e => e.preventDefault()); w.webContents.setAudioMuted(true);
    const run = js => w.webContents.executeJavaScript(js), late = (p, ms, msg) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(msg)), ms))]); let tmp = null;
    try {
      if (o.url) { try { await late(w.loadURL(o.url, { userAgent: w.webContents.getUserAgent().replace(/ (abzar|Electron)\/\S+/gi, '') }), 45000, 'slow'); } catch (e) { if (/ERR_(NAME|INTERNET|CONNECTION|ADDRESS|CERT|SSL)/.test(e.message)) throw Object.assign(new Error('This page could not be loaded. Check the address and the internet connection.'), { name: 'UserError' }); } await late(run('(async()=>{for(let y=0;y<Math.min(document.documentElement.scrollHeight,30000);y+=900){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0);await new Promise(r=>setTimeout(r,900))})()'), 20000, 'slow').catch(() => {}); }
      else if (o.file) await w.loadFile(o.file);
      else if (own) { tmp = path.join(tmpRoot, `r${++serial}.${o.render}`); await fsp.writeFile(tmp, o.data); await w.loadURL('app://ui/render.html'); const r = await late(run(`renderDocument(${JSON.stringify(o.render)},${JSON.stringify(localUrl(tmp))})`), 120000, 'This document took too long to read.'); if (r !== true) throw new Error(String(r)); }
      else { tmp = path.join(tmpRoot, `r${++serial}.html`); await fsp.writeFile(tmp, o.html); await w.loadFile(tmp); }
      await late(run('Promise.all([document.fonts.ready,...[...document.images].map(i=>i.complete?1:new Promise(r=>{i.onload=i.onerror=r}))]).then(()=>true)'), 20000, 'slow').catch(() => {});
      const m = (o.margin || 0) / 25.4, size = { a4: { width: 8.268, height: 11.693 }, a3: { width: 11.693, height: 16.535 }, letter: { width: 8.5, height: 11 } }[o.size]; let page = { preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } };
      if (o.single) { await w.webContents.insertCSS('@page{margin:0}*{break-before:auto!important;break-after:auto!important;break-inside:auto!important}'); const h = await run('Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0)'); page = { pageSize: { width: 1200 / 96 + 2 * m, height: Math.min(200, h / 96 * o.single + 2 * m + 0.1) }, margins: { top: m, bottom: m, left: m, right: m } }; } else if (size) page = { pageSize: size, landscape: !!o.landscape, margins: { top: m, bottom: m, left: m, right: m }, preferCSSPageSize: false };
      return new Uint8Array(await w.webContents.printToPDF({ printBackground: o.background !== false, ...page }));
    } finally { w.destroy(); if (tmp) fsp.rm(tmp, { force: true }); }
  },
  async svgToPng({ svg, width }) {
    const w = new BrowserWindow({ show: false, webPreferences: { partition: 'print', sandbox: true } }); try { const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'); await w.loadURL('about:blank');
      const d = await w.webContents.executeJavaScript(`new Promise((ok,no)=>{const i=new Image();i.onload=()=>{let w=i.naturalWidth||512,h=i.naturalHeight||512;const s=${+width || 0}?${+width || 0}/w:Math.max(1,1024/Math.max(w,h));const c=document.createElement('canvas');c.width=Math.round(w*s);c.height=Math.round(h*s);c.getContext('2d').drawImage(i,0,0,c.width,c.height);ok(c.toDataURL('image/png'))};i.onerror=()=>no(new Error('This SVG could not be drawn'));i.src=${JSON.stringify(src)}})`); return new Uint8Array(Buffer.from(d.split(',')[1], 'base64')); } finally { w.destroy(); }
  }
};
const localUrl = p => 'local://f/' + Buffer.from(p, 'utf8').toString('base64url');

// ---- jobs
function engine(conf, onMessage, onExit) {
  const c = utilityProcess.fork(path.join(here, 'job.mjs'), [JSON.stringify({ dirs, debug: !!testing, ...conf })], { serviceName: 'Abzar engine', stdio: testing ? 'inherit' : 'ignore', execArgv: ['--max-old-space-size=8192'] });
  c.on('message', async m => { if (m.type !== 'rpc') return onMessage(m); try { c.postMessage({ type: 'rpc', id: m.id, result: await RPC[m.method](m.data) }); } catch (e) { c.postMessage({ type: 'rpc', id: m.id, error: e.message, user: e.name === 'UserError' }); } }); c.on('exit', onExit); return c;
}
const tell = m => { if (win0 && !win0.isDestroyed()) win0.webContents.send('job', m); };
const awake = () => { if (jobs.size && !blocker) blocker = powerSaveBlocker.start('prevent-app-suspension'); else if (!jobs.size && blocker) { powerSaveBlocker.stop(blocker); blocker = 0; } win0?.setProgressBar(jobs.size ? Math.max(0.02, ...[...jobs.values()].map(j => j.value || 0)) : -1); };
export function startJob(job, hook = tell) {
  const id = 'j' + Date.now().toString(36) + (++serial), workDir = path.join(tmpRoot, id), made = []; let over = false;
  const c = engine({}, m => {
    if (m.type === 'progress') { const j = jobs.get(id); if (j) j.value = m.value; awake(); } if (m.type === 'making') { made.push(m.path); return; } if (m.type === 'done-one') made.length = 0;
    if (m.type === 'result' || m.type === 'error') { over = true; (m.files || []).forEach(allow); jobs.delete(id); awake(); setTimeout(() => c.kill(), 200); if (win0 && !win0.isFocused() && !testing && Notification.isSupported()) new Notification({ title: m.type === 'result' ? 'Finished' : 'Something went wrong', body: job.title || '', silent: true }).show(); }
    hook({ id, ...m });
  }, () => { if (!over) { jobs.delete(id); awake(); for (const p of [workDir, ...made]) fsp.rm(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); hook({ id, type: 'error', message: jobs.stopped === id ? 'Stopped' : 'The engine stopped unexpectedly. The file may be too large or damaged.', stopped: jobs.stopped === id }); } });
  jobs.set(id, { c, workDir, value: 0 }); awake(); c.postMessage({ type: 'run', job: { ...job, id, outDir: job.outDir || settings.outDir || (job.files?.length && !key(job.files[0]).startsWith(key(tmpRoot)) ? '' : app.getPath('downloads')), workDir: workDir.replace(/\\/g, '/') } }); return id;
}
function ask(method, args) {
  if (!service) { service = engine({ service: true, tmp: tmpRoot.replace(/\\/g, '/') }, m => { const a = asks.get(m.id); asks.delete(m.id); if (a) m.error ? a.reject(new Error(m.error)) : a.resolve(m.result); }, () => { service = null; for (const a of asks.values()) a.reject(new Error('The helper stopped. Please try again.')); asks.clear(); }); }
  return new Promise((resolve, reject) => { const id = ++serial; asks.set(id, { resolve, reject }); service.postMessage({ type: 'ask', id, method, args }); });
}

// ---- what the window may ask for
const API = {
  info: async () => ({ version: app.getVersion(), platform: process.platform, settings, downloads: app.getPath('downloads'), office: await officeApps(), dark: nativeTheme.shouldUseDarkColors }),
  async pick({ accept, multi, title }) { const all = !accept || accept.includes('*'), r = await dialog.showOpenDialog(win0, { title, properties: ['openFile', ...(multi ? ['multiSelections'] : [])], filters: all ? [] : [{ name: 'Files', extensions: [...accept, ...accept.map(x => x.toUpperCase())] }, { name: 'All files', extensions: ['*'] }] }); return r.canceled ? [] : r.filePaths.map(p => allow(p).replace(/\\/g, '/')); },
  home: () => (settings.outDir || app.getPath('downloads')).replace(/\\/g, '/'),
  async pickFolder() { const r = await dialog.showOpenDialog(win0, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0].replace(/\\/g, '/'); },
  async pickSave({ name, ext }) { const r = await dialog.showSaveDialog(win0, { defaultPath: path.join(settings.outDir || app.getPath('downloads'), name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }); return r.canceled ? null : allow(r.filePath).replace(/\\/g, '/'); },
  async dropped(paths) { const out = []; for (const p of paths) { try { const s = await fsp.stat(p); if (s.isDirectory()) { for (const x of (await fsp.readdir(p, { withFileTypes: true })).filter(x => x.isFile()).slice(0, 2000)) out.push(allow(path.join(p, x.name)).replace(/\\/g, '/')); } else out.push(allow(p).replace(/\\/g, '/')); } catch { /* vanished */ } } return out; },
  sizes: async paths => Promise.all(paths.map(async p => { try { return (await fsp.stat(p)).size; } catch { return null; } })),
  start: job => startJob(job), cancel(id) { const j = jobs.get(id); if (j) { jobs.stopped = id; j.c.kill(); } },
  ask: ({ method, args }) => ask(method, args),
  open: async p => may(p) ? shell.openPath(path.resolve(p)) : 'no', reveal: p => { if (may(p)) shell.showItemInFolder(path.resolve(p)); },
  async listDir(p) { if (!may(p)) return []; return (await fsp.readdir(p, { withFileTypes: true })).filter(x => x.isFile()).slice(0, 500).map(x => allow(path.join(p, x.name)).replace(/\\/g, '/')); },
  async set(s) { Object.assign(settings, s); await fsp.mkdir(path.dirname(confFile), { recursive: true }); await fsp.writeFile(confFile, JSON.stringify(settings, null, 1)); if (s.theme) nativeTheme.themeSource = s.theme; return settings; },
  async sources() { const l = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } }); return l.filter(s => s.name !== 'Abzar').map(s => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() })); },
  setSource(id) { API.source = id; }, minimize() { win0.minimize(); }, restore() { win0.restore(); win0.focus(); },
  // While the screen is recorded the window becomes a small bar that the recording does not show
  recBar(on) { if (on) { API.before ||= { b: win0.getBounds(), max: win0.isMaximized() }; drawBar(); if (win0.isMaximized()) win0.unmaximize(); const a = screen.getDisplayMatching(win0.getBounds()).workArea; win0.setMinimumSize(320, 60); win0.setContentProtection(true); win0.setAlwaysOnTop(true, 'floating'); win0.setBounds({ x: Math.round(a.x + a.width / 2 - 210), y: a.y + a.height - 130, width: 420, height: 110 }); } else if (API.before) { const { b, max } = API.before; API.before = null; drawBar(); win0.setAlwaysOnTop(false); win0.setContentProtection(false); win0.setMinimumSize(760, 540); win0.setBounds(b); if (max) win0.maximize(); win0.focus(); } },
  async recStart({ ext }) { const id = 'rec' + (++serial), p = path.join(tmpRoot, id + '.' + ext); recs.set(id, { p, f: await fsp.open(p, 'w') }); return id; }, async recData({ id, data }) { await recs.get(id).f.write(data); }, async recStop(id) { const r = recs.get(id); recs.delete(id); await r.f.close(); return r.p.replace(/\\/g, '/'); },
  // First beside the old file, then in its place: if the disk is full or the power fails, the old one is still whole
  async writeFile({ path: p, data }) { if (!may(p)) throw new Error('no'); const t = `${p}.${++serial}.tmp`; try { await fsp.writeFile(t, data); await fsp.rename(t, p); } catch (e) { await fsp.rm(t, { force: true }).catch(() => {}); try { await fsp.writeFile(p, data); } catch (x) { throw Object.assign(new Error(/EBUSY|EPERM|EACCES/.test(x.code) ? 'This file can not be written. It may be open in another program, or protected.' : x.code === 'ENOSPC' ? 'The disk is full.' : x.message), { name: 'UserError' }); } } return p; }, async readText(p) { if (!may(p)) throw new Error('no'); return fsp.readFile(p, 'utf8'); },
  async tempFile({ ext, data, name }) { let p = path.join(tmpRoot, `u${++serial}`); if (name) await fsp.mkdir(p, { recursive: true }); p = name ? path.join(p, `${name.replace(/[\\/:*?"<>|]/g, '_')}.${ext}`) : `${p}.${ext}`; await fsp.writeFile(p, data); return p.replace(/\\/g, '/'); },
  // Drafts of office files that are not saved yet
  async keepDraft({ id, tool, name, ext, data }) { if (!/^\w+$/.test(id) || !/^\w+$/.test(ext)) throw new Error('no'); await fsp.mkdir(DRAFTS, { recursive: true }); const f = path.join(DRAFTS, `${id}.${ext}`); await fsp.writeFile(f + '.new', data); await fsp.rename(f + '.new', f); await fsp.writeFile(path.join(DRAFTS, id + '.json'), JSON.stringify({ id, tool, name, ext, at: Date.now() })); },
  async drafts() { const out = []; for (const f of (await fsp.readdir(DRAFTS).catch(() => [])).filter(f => f.endsWith('.json'))) try { const d = JSON.parse(await fsp.readFile(path.join(DRAFTS, f), 'utf8')), p = path.join(DRAFTS, `${d.id}.${d.ext}`); await fsp.access(p); out.push({ ...d, path: allow(p).replace(/\\/g, '/') }); } catch { /* half a draft */ } return out.sort((a, b) => b.at - a.at); },
  async dropDraft(id) { if (!/^\w+$/.test(id)) throw new Error('no'); for (const f of await fsp.readdir(DRAFTS).catch(() => [])) if (f.startsWith(id + '.')) await fsp.rm(path.join(DRAFTS, f), { force: true }); },
  visit: u => { if (/^(https?:\/\/|mailto:)/i.test(u)) shell.openExternal(u); },
  // The big parts of the small edition: downloaded only when the person says yes
  parts: () => parts.list(), getPart: id => parts.get(id), stopPart: id => parts.stop(id), async dropPart(id) { service?.kill(); return parts.drop(id); }, addParts: async paths => { const l = paths || (await dialog.showOpenDialog(win0, { title: 'Files you downloaded for Abzar', properties: ['openFile', 'multiSelections'] })).filePaths; return l.length ? parts.add(l) : null; },
  // The big programs
  programs: () => programs.list(), getProgram: id => programs.get(id), stopProgram: id => programs.stop(id), dropProgram: id => programs.drop(id), setupProgram: id => programs.setup(id), openProgram({ id, files = [] }) { if (!files.every(may)) throw new Error('no'); return programs.open(id, files); },
  async showProgram(id) { const x = await programs.exe(id); if (x) shell.showItemInFolder(x); }, programPage(id) { const p = programById(id); if (p) shell.openExternal(p.page); }, async forgetProgram(id) { const { [id]: gone, ...rest } = settings.programs || {}; await API.set({ programs: rest }); },
  async findProgram(id) { const p = programById(id), r = await dialog.showOpenDialog(win0, { title: `Where is ${p.name}?`, properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [] }); if (r.canceled) return false; await API.set({ programs: { ...settings.programs, [id]: r.filePaths[0] } }); return true; },
  async addProgram(id) { const r = await dialog.showOpenDialog(win0, { title: `The package of ${programById(id).name}`, properties: ['openFile'] }); return r.canceled ? null : programs.add(id, r.filePaths[0]); },
  needed({ key, ok }) { const w = wanted.get(key); wanted.delete(key); w?.done(!!ok); },
  about: () => ({ source: fs.existsSync(path.join(res, 'source.zip')), licences: fs.existsSync(path.join(res, 'THIRD-PARTY.txt')) }), licences: () => shell.openPath(path.join(res, 'THIRD-PARTY.txt')),
  async saveSource() { const p = await API.pickSave({ name: `Abzar-${app.getVersion()}-source.zip`, ext: 'zip' }); if (p) await fsp.copyFile(path.join(res, 'source.zip'), p); return p; },
  link: u => { if (/^https:\/\/(github\.com|huggingface\.co|www\.libreoffice\.org)\//.test(u)) shell.openExternal(u); }
};

app.whenReady().then(async () => {
  await fsp.mkdir(tmpRoot, { recursive: true }); const ses = session.defaultSession; ses.protocol.handle('app', ui); ses.protocol.handle('local', serve); if (settings.theme) nativeTheme.themeSource = settings.theme;
  ses.setPermissionRequestHandler((w, p, cb, d) => cb(['media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen'].includes(p) && w.getURL().startsWith('app://ui') && (!/^app:\/\/(paint|draw|diagram|board|office)/.test(d?.requestingUrl || '') || p.startsWith('clipboard')) || p === 'clipboard-read' && /^app:\/\/(paint|draw|diagram|board|office)/.test(d?.requestingUrl || ''))); ses.setPermissionCheckHandler((w, p, origin) => origin.startsWith('app://ui') || p.startsWith('clipboard') && /^app:\/\/(paint|draw|diagram|board|office)/.test(origin));
  ses.setDisplayMediaRequestHandler(async (req, cb) => { const l = await desktopCapturer.getSources({ types: ['screen', 'window'] }), s = l.find(x => x.id === API.source) || l[0]; cb({ video: s, audio: req.audioRequested && process.platform !== 'linux' ? 'loopback' : undefined }); }, { useSystemPicker: process.platform === 'darwin' });
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => cb({ cancel: d.webContentsId !== undefined }));
  ipcMain.handle('api', (e, name, arg) => { if (e.sender !== win0?.webContents || !Object.hasOwn(API, name)) throw new Error('no'); return API[name](arg); });
  if (testing) { const t = await import(pathToFileURL(process.env.ABZAR_TEST_FILE)); return t.default({ app, startJob, ask, RPC, API, parts, programs, hooks, dirs, BrowserWindow, openWindow, tmpRoot, allow }); }
  openWindow();
});
export function openWindow(show = true) {
  const b = settings.bounds || { width: 1240, height: 840 }, area = screen.getPrimaryDisplay().workArea; win0 = new BrowserWindow({ ...b, width: Math.min(b.width, area.width), height: Math.min(b.height, area.height), minWidth: 760, minHeight: 540, show: false, title: 'Abzar', autoHideMenuBar: true, ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: bar() } : {}), backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161a' : '#f6f7f9', icon: path.join(here, 'ui', 'icon.png'), webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false } });
  if (process.platform !== 'darwin') win0.removeMenu(); win0.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win0.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('app://ui')) e.preventDefault(); }); win0.once('ready-to-show', () => { if (show) win0.show(); });
  // The keys for the tabs work also while a program inside a page has the focus
  win0.webContents.on('before-input-event', (e, i) => { const mac = process.platform === 'darwin'; if (i.type !== 'keyDown' || i.alt || !(mac && i.code !== 'Tab' ? i.meta : i.control)) return; const m = i.code === 'Tab' ? (i.shift ? 'back' : 'next') : i.code === 'KeyT' ? (i.shift ? 'again' : 'new') : i.code === 'KeyW' && !i.shift ? 'close' : ''; if (!m) return; e.preventDefault(); if (!i.isAutoRepeat || i.code === 'Tab') win0.webContents.send('tab', m); });
  let sure = false; win0.on('close', e => { if (!sure && !testing) { e.preventDefault(); const w = win0; Promise.race([w.webContents.executeJavaScript('abzar.unsaved()').catch(() => []), new Promise(r => setTimeout(() => r([]), 1500))]).then(un => { const run = jobs.size > 0; if (run || un.length) { const r = dialog.showMessageBoxSync(w, { type: 'question', message: run ? 'Work is still running. Close anyway?' : 'Close without saving?', detail: [run && 'What is not finished yet will be lost.', un.length && 'Not saved yet: ' + un.slice(0, 6).join(', ') + (un.length > 6 ? ` and ${un.length - 6} more` : '')].filter(Boolean).join('\n'), buttons: [run ? 'Keep working' : 'Go back', 'Close'], defaultId: 0, cancelId: 0 }); if (!r) return; } sure = true; w.close(); }); return; } if (!win0.isMinimized() && !win0.isMaximized() && !API.before) API.set({ bounds: win0.getBounds() }); });
  // If the page itself breaks down, it is opened again; a video project comes back from its draft
  win0.webContents.on('did-start-loading', notNow); win0.on('closed', notNow); win0.webContents.on('render-process-gone', (e, d) => { notNow(); if (d.reason !== 'clean-exit' && d.reason !== 'killed' && !testing) setTimeout(() => { if (win0 && !win0.isDestroyed()) win0.loadURL('app://ui/'); }, 300); });
  win0.loadURL('app://ui/'); return win0;
}
app.on('second-instance', () => { if (win0) { if (win0.isMinimized()) win0.restore(); win0.focus(); } });
app.on('window-all-closed', () => { if (!testing) app.quit(); }); app.on('activate', () => { if (!testing && !BrowserWindow.getAllWindows().length) openWindow(); });
app.on('will-quit', () => { parts.stopAll(); programs.stopAll(); for (const j of jobs.values()) j.c.kill(); service?.kill(); try { fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 3 }); } catch { /* still in use */ } });
