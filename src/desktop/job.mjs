// The process that does the work. One for every job (so stopping a job is ending its process), and one that stays open for quick questions.
import { createPlatform } from './platform.js'; import { runTool, friendly } from '../engine/runner.js'; import { createService } from '../engine/service.js'; import { UserError } from '../engine/core.js';
const port = process.parentPort, conf = JSON.parse(process.argv[2]), wait = new Map(); let id = 0;
const send = m => port.postMessage(m), rpc = (method, data) => new Promise((resolve, reject) => { wait.set(++id, { resolve, reject }); send({ type: 'rpc', id, method, data }); });
const P = createPlatform({ ...conf, rpc }), service = conf.service ? createService(P, conf.tmp) : null;
process.on('unhandledRejection', e => { console.error(e); });
port.on('message', async ({ data: m }) => {
  if (m.type === 'rpc') { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.reject(m.user ? new UserError(m.error) : new Error(m.error)) : w.resolve(m.result); return; }
  if (m.type === 'ask') { try { send({ type: 'answer', id: m.id, result: await service[m.method](...m.args) }); } catch (e) { send({ type: 'answer', id: m.id, error: friendly(e) }); } return; }
  if (m.type === 'run') { try { send({ type: 'result', ...(await runTool(P, m.job, send)) }); } catch (e) { if (conf.debug) console.error(e); send({ type: 'error', message: friendly(e) }); } }
});
