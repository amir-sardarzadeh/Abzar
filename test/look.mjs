// Pictures of the pages. ABZAR_SHOTS is a JSON file of [name, js to run, ms to wait, size]: bash test/run.sh look.mjs 4
import fs from 'node:fs'; import { T, IN } from './kit.mjs';
const wait = ms => new Promise(r => setTimeout(r, ms));
export default async env => {
  const w = env.openWindow(false), c = w.webContents, errs = []; c.on('console-message', e => { if (['error', 'warning'].includes(e.level)) errs.push(e.message.slice(0, 300)); }); c.on('render-process-gone', (e, d) => { console.log('GONE', d.reason); env.app.exit(1); });
  await env.API.set({ outDir: T }); const [W, H] = (process.env.ABZAR_SIZE || '1240x840').split('x').map(Number); w.setContentSize(W, H); const js = s => c.executeJavaScript(`(async()=>{${s}})()`); await new Promise(r => c.once('did-finish-load', r)); for (let i = 0; i < 100 && !await js('return !!window.abzar'); i++) await wait(50);
  if (!await js('return !!window.abzar')) { console.log('FAIL the window did not start ' + errs.join(' | ')); env.app.exit(1); return; }
  await js(fs.readFileSync(new URL('./page.js', import.meta.url), 'utf8') + `;window.IN=${JSON.stringify(IN)}`); if (process.env.ABZAR_THEME) await js(`document.documentElement.dataset.theme=${JSON.stringify(process.env.ABZAR_THEME)}`);
  // A hidden window can hand out an old picture, so the first one is thrown away
  const shot = async n => { await c.capturePage(undefined, { stayHidden: true }); await wait(120); fs.writeFileSync(`${T}/${n}.png`, (await c.capturePage(undefined, { stayHidden: true })).toPNG()); };
  const all = JSON.parse(fs.readFileSync(process.env.ABZAR_SHOTS, 'utf8')), [k, n] = (process.env.ABZAR_PART || '0/1').split('/').map(Number), only = process.env.ABZAR_ONLY && new RegExp(process.env.ABZAR_ONLY); let bad = 0;
  for (const [name, code, ms = 500, size] of all.filter(x => !only || only.test(x[0])).filter((x, i) => i % n === k)) {
    errs.length = 0; if (size) { const [a, b] = size.split('x').map(Number); w.setContentSize(a, b); await wait(150); } const t = Date.now(); let r; try { r = await js(code); await wait(ms); } catch (e) { errs.push(String(e.message)); }
    await shot(name); if (errs.length) bad++; console.log(`${errs.length ? 'FAIL' : 'ok  '} ${name}${r !== undefined ? '  ' + JSON.stringify(r).slice(0, 400) : ''}${errs.length ? '  ' + errs.join(' | ') : ''}  [${((Date.now() - t) / 1000).toFixed(1)}s]`); if (size) w.setContentSize(W, H);
  }
  env.app.exit(bad ? 1 : 0);
};
