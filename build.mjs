// Puts the app together: bundles the source into a few files and lays out models, voices and helper programs.
//   node build.mjs           the program only (seconds)
//   node build.mjs assets    also the models and engines, needed once
// The big things live in a work folder outside the source (ABZAR_WORK), see README.md.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath, pathToFileURL } from 'node:url';
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), 'src'), W = process.env.ABZAR_WORK || path.join(os.homedir(), 'AndroidDev/build/abzar'), NM = path.join(W, 'app/node_modules'), out = path.join(W, 'out'), res = path.join(W, 'res'), A = path.join(res, 'assets');
const { build } = await import(pathToFileURL(path.join(NM, 'esbuild/lib/main.js')));
const cp = (a, b) => { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.cpSync(a, b, { recursive: true }); };

fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'ui'), { recursive: true });
const common = { bundle: true, minify: !process.env.ABZAR_DEBUG, nodePaths: [NM], logLevel: 'error', legalComments: 'none', target: 'es2024', loader: { '.svg': 'text' } };
const shim = "import{createRequire as __cr}from'node:module';import{fileURLToPath as __fu}from'node:url';import{dirname as __dn}from'node:path';const require=__cr(import.meta.url),__filename=__fu(import.meta.url),__dirname=__dn(__filename);";
// The whiteboard takes its fonts only from its own folder, never from the internet; the large Chinese one is left out and the computer's fonts step in
const ownFonts = { name: 'own-fonts', setup: b => b.onLoad({ filter: /excalidraw[\\/]dist[\\/]prod[\\/].*\.js$/ }, async e => { const t = await fs.promises.readFile(e.path, 'utf8'), at = /return (\w+)\.push\(new URL\(\w+,\w+\.ASSETS_FALLBACK_URL\)\),\1/; if (t.includes('ASSETS_FALLBACK_URL') && !at.test(t)) throw new Error('Excalidraw asks for its fonts in another way now.'); return { contents: t.replace(at, 'return $1').replace(/\.\/fonts\/Xiaolai\/[\w.-]+\.woff2/g, './fonts/Liberation/LiberationSans-Regular.woff2'), loader: 'js' }; }) };
await Promise.all([
  build({ ...common, entryPoints: { job: `${src}/desktop/job.mjs`, worker: `${src}/desktop/worker.mjs`, main: `${src}/desktop/main.js` }, outdir: out, outExtension: { '.js': '.mjs' }, platform: 'node', mainFields: ['module', 'main'], format: 'esm', splitting: true, chunkNames: 'part-[hash]', external: ['electron'], banner: { js: shim } }),
  build({ ...common, entryPoints: { board: `${src}/embed/board.js` }, outdir: path.join(out, 'board'), format: 'esm', splitting: true, chunkNames: 'part-[hash]', platform: 'browser', conditions: ['production'], define: { 'process.env.NODE_ENV': '"production"', 'process.env.IS_PREACT': '"false"' }, plugins: [ownFonts] }),
  build({ ...common, entryPoints: [`${src}/ui/app.js`, `${src}/ui/render.js`].filter(f => fs.existsSync(f)), outdir: path.join(out, 'ui'), format: 'iife', platform: 'browser', define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' } })
]);
cp(`${src}/desktop/preload.cjs`, `${out}/preload.cjs`); cp(`${NM}/mupdf/dist/mupdf-wasm.wasm`, `${out}/mupdf-wasm.wasm`);  cp(`${NM}/fonteditor-core/woff2/woff2.wasm`, `${out}/woff2.wasm`);
for (const f of ['index.html', 'render.html', 'style.css', 'icon.png']) if (fs.existsSync(`${src}/ui/${f}`)) cp(`${src}/ui/${f}`, `${out}/ui/${f}`);
// The two editors made by others, without their source maps and what is only for their own websites
const E = path.join(W, 'dl/editors'), keep = p => !/\.map$|[\\/](preview|tests|iife-|xdomain|browser-not|logo\.avif|ext-(helloworld|opensave|storage|overview_window))/.test(p.slice(E.length)); fs.cpSync(`${E}/minipaint/dist`, `${out}/paint/dist`, { recursive: true, filter: keep }); fs.cpSync(`${E}/minipaint/images`, `${out}/paint/images`, { recursive: true, filter: keep }); fs.cpSync(`${E}/svgedit/dist/editor`, `${out}/draw`, { recursive: true, filter: p => keep(p) && !/index\.html$/.test(p) });
// draw.io without its source, its viewers and its links to online storage; Excalidraw needs its stylesheet and its fonts, but not the big Chinese one
const DIO = /^[\\/](META-INF|WEB-INF|connect|plugins|shapes|mxgraph[\\/](src|mxClient)|js[\\/](diagramly|grapheditor|integrate|viewer|embed\.dev|onedrive|simplepeer|export|open|clear)|(embed2|service-worker|workbox).*|(clear|export3|onedrive3|open|teams|vsdxImporter)\.html|index\.html|monday.*|js[\\/]P(re|ost)Config\.js|resources[\\/]dia_(?!(fa|ar|de|fr|es|it|ru|tr|uk)\.)|.*\.map$)/; fs.cpSync(`${E}/drawio`, `${out}/diagram`, { recursive: true, filter: p => !DIO.test(p.slice(E.length + 7)) });
const EX = `${NM}/@excalidraw/excalidraw/dist/prod`; cp(`${EX}/index.css`, `${out}/board/board.css`); fs.cpSync(`${EX}/fonts`, `${out}/board/fonts`, { recursive: true, filter: p => !/Xiaolai/.test(p) });
for (const [a, b] of [['paint.html', 'paint/index.html'], ['paint.css', 'paint/abzar.css'], ['paint-before.js', 'paint/before.js'], ['bridge.js', 'paint/bridge.js'], ['draw.html', 'draw/index.html'], ['draw-start.js', 'draw/start.js'], ['bridge.js', 'draw/bridge.js'], ['office.html', 'office/index.html'], ['office.js', 'office/office.js'], ['office-worker.js', 'office/office-worker.js'], ['bridge.js', 'office/bridge.js'], ['new', 'office/new'], ['diagram.html', 'diagram/index.html'], ['diagram-before.js', 'diagram/js/PreConfig.js'], ['diagram.js', 'diagram/js/PostConfig.js'], ['bridge.js', 'diagram/bridge.js'], ['board.html', 'board/index.html'], ['board-before.js', 'board/board-before.js'], ['bridge.js', 'board/bridge.js']]) cp(`${src}/embed/${a}`, `${out}/${b}`);
const { version } = JSON.parse(fs.readFileSync(path.join(src, '../package.json'), 'utf8')); fs.writeFileSync(`${out}/package.json`, JSON.stringify({ name: 'abzar', productName: 'Abzar', version, description: 'PDF, video, audio, speech and file tools that work without the internet', author: 'Abzar', license: 'AGPL-3.0-or-later', type: 'module', main: 'main.mjs' }));

if (process.argv.includes('assets')) {
  const from = path.join(W, 'dl'), lib = { 'tts/sherpa.wasm': 'sherpa-onnx/sherpa-onnx-wasm-nodejs.wasm', 'mt/bergamot.js': '@browsermt/bergamot-translator/worker/bergamot-translator-worker.js', 'mt/bergamot.wasm': '@browsermt/bergamot-translator/worker/bergamot-translator-worker.wasm', 'ocr/tesseract.wasm': 'tesseract.js-core/tesseract-core-simd-lstm.wasm', 'pandoc.wasm': 'pandoc-wasm/src/pandoc.wasm', '7zz.wasm': '7z-wasm/7zz.wasm', 'libheif.wasm': 'libheif-js/libheif-wasm/libheif.wasm' };
  for (const [a, b] of Object.entries(lib)) cp(path.join(NM, b), path.join(A, a));
  for (const l of ['eng', 'fas', 'ara', 'kmr']) cp(`${from}/tess/${l}.traineddata`, `${A}/ocr/${l}.traineddata`);
  for (const d of fs.readdirSync(`${from}/tts/x`)) { const v = d.replace(/^vits-piper-|-int8$/g, ''), p = `${from}/tts/x/${d}`; cp(`${p}/${v}.onnx`, `${A}/tts/${v}.onnx`); cp(`${p}/tokens.txt`, `${A}/tts/${v}.tokens.txt`); if (!fs.existsSync(`${A}/tts/espeak-ng-data`)) cp(`${p}/espeak-ng-data`, `${A}/tts/espeak-ng-data`); }
  fs.writeFileSync(`${A}/srgb.icc`, srgb());
}

// A plain sRGB colour profile (ICC version 2), needed inside PDF/A files
function srgb() {
  const s15 = v => { const b = Buffer.alloc(4); b.writeInt32BE(Math.round(v * 65536)); return b; }, xyz = (...v) => Buffer.concat([Buffer.from('XYZ \0\0\0\0'), ...v.map(s15)]), t = s => Buffer.concat([Buffer.from('text\0\0\0\0'), Buffer.from(s + '\0')]);
  const desc = s => { const b = Buffer.alloc(12 + s.length + 1 + 4 + 4 + 2 + 1 + 67); b.write('desc', 0); b.writeUInt32BE(s.length + 1, 8); b.write(s, 12, 'latin1'); return b; };
  const n = 1024, trc = Buffer.alloc(12 + n * 2); trc.write('curv', 0); trc.writeUInt32BE(n, 8); for (let i = 0; i < n; i++) { const x = i / (n - 1); trc.writeUInt16BE(Math.round((x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) * 65535), 12 + i * 2); }
  const parts = [['desc', desc('sRGB')], ['cprt', t('Public domain')], ['wtpt', xyz(0.9642, 1, 0.8249)], ['rXYZ', xyz(0.43607, 0.22249, 0.01392)], ['gXYZ', xyz(0.38515, 0.71687, 0.09708)], ['bXYZ', xyz(0.14307, 0.06061, 0.7141)], ['rTRC', trc], ['gTRC', trc], ['bTRC', trc]];
  const head = Buffer.alloc(128), table = Buffer.alloc(4 + parts.length * 12), body = [], seen = new Map(); let at = 128 + table.length; table.writeUInt32BE(parts.length, 0);
  parts.forEach(([k, d], i) => { if (!seen.has(d)) { seen.set(d, at); const p = Buffer.concat([d, Buffer.alloc((4 - d.length % 4) % 4)]); body.push(p); at += p.length; } table.write(k, 4 + i * 12); table.writeUInt32BE(seen.get(d), 8 + i * 12); table.writeUInt32BE(d.length, 12 + i * 12); });
  head.writeUInt32BE(at, 0); head.writeUInt32BE(0x02100000, 8); head.write('mntrRGB XYZ ', 12); [2026, 1, 1, 0, 0, 0].forEach((v, i) => head.writeUInt16BE(v, 24 + i * 2)); head.write('acsp', 36); [0.9642, 1, 0.8249].forEach((v, i) => s15(v).copy(head, 68 + i * 4));
  return Buffer.concat([head, table, ...body]);
}
