// A helper thread: transcriber, voices, translation or text recognition.
import { parentPort, workerData } from 'node:worker_threads'; import { readFile } from 'node:fs/promises'; import { finder } from './parts.js';
const load = { asr: () => import('../engine/workers/asr.js'), tts: () => import('../engine/workers/tts.js'), mt: () => import('../engine/workers/mt.js'), ocr: () => import('../engine/workers/ocr.js') };
const { find } = finder(workerData.dirs), asset = async n => { const b = await readFile(find(n)); return new Uint8Array(b.buffer, b.byteOffset, b.byteLength); };
const api = load[workerData.kind]().then(m => m.init({ asset, assetPath: n => find(n).replace(/\\/g, '/') }));
parentPort.on('message', async ({ id, name, args }) => { try { parentPort.postMessage({ id, result: await (await api)[name](...args, p => parentPort.postMessage({ id, progress: p })) }); } catch (e) { parentPort.postMessage({ id, error: String(e?.message || e) }); } });
