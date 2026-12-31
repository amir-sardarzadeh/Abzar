// Telegram's offline transcriber (tinyasr, WebAssembly). One instance per worker.
let x, vad, para, models = {}, lid = 0;
const u8 = () => new Uint8Array(x.memory.buffer);
const put = b => { const p = x.tinyasr_alloc(b.length); u8().set(b, p); return [p, b.length]; };
const cstr = s => put(new TextEncoder().encode(s + '\0'));
const str = p => { if (!p) return null; const m = u8(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
const withPcm = (a, f) => { const p = x.tinyasr_alloc(a.length * 4); new Float32Array(x.memory.buffer, p, a.length).set(a); try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); } };
const withErr = f => { const e = x.tinyasr_alloc(512); u8()[e] = 0; const r = f(e, 512), s = str(e); x.tinyasr_dealloc(e, 512); if (!r) throw new Error(s || 'The transcriber could not start'); return r; };
const toF32 = b => { const s = new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1), f = new Float32Array(s.length); for (let i = 0; i < s.length; i++) f[i] = s[i] / 32768; return f; };

export async function init({ asset }) {
  const fast = await asset('asr/tinyasr-relaxed.wasm');
  const mod = new WebAssembly.Module(WebAssembly.validate(fast) ? fast : await asset('asr/tinyasr.wasm'));
  x = new WebAssembly.Instance(mod, { env: { now: () => performance.now() / 1000 } }).exports;
  vad = await asset('asr/silero_vad.onnx'); para = await asset('asr/tinypar.tpar');
  return {
    async load(file, bytes) {
      if (models[file]) return true;
      const a = put(bytes), v = put(vad);
      try { models[file] = withErr((e, n) => x.tinyasr_load(a[0], a[1], v[0], v[1], e, n)); } finally { free(a); free(v); }
      const p = put(para); withErr((e, n) => x.tinyasr_set_para(models[file], p[0], p[1], e, n)); free(p);
      return true;
    },
    // pcm: 16 kHz mono 16 bit. Returns words with times in seconds from the start of this piece
    transcribe(file, lang, pcm16, { names = '', offset = 0 } = {}, onProgress) {
      const pcm = toF32(pcm16), l = cstr(lang), words = [];
      const f = withErr((e, n) => x.tinyasr_file_new(models[file], l[0], 0, e, n)); free(l);
      if (names) { const c = cstr(names); x.tinyasr_file_set_context(f, c[0], 0, 0, 0); free(c); }
      const drain = () => { for (let r; (r = x.tinyasr_file_next(f));) words.push(...JSON.parse(str(r))); };
      for (let o = 0; o < pcm.length; o += 80000) { const c = pcm.subarray(o, o + 80000); withPcm(c, p => x.tinyasr_file_push(f, p, c.length)); drain(); onProgress?.(Math.min(1, (o + 80000) / pcm.length)); }
      x.tinyasr_file_finish(f); drain(); x.tinyasr_file_free(f);
      return words.map(w => ({ text: w.text, start: +(w.start + offset).toFixed(3), end: +(w.end + offset).toFixed(3) }));
    },
    // Which of the candidate languages is spoken; null when nobody speaks
    async detect(pcm16, candidates) {
      if (!lid) {
        const b = put(await asset('asr/tinylid.bin')); lid = x.tinylid_load(b[0], b[1]); free(b); if (!lid) throw new Error('The language detector could not start');
        const v = put(vad); x.tinylid_set_vad(lid, v[0], v[1]); free(v);
      }
      const pcm = toF32(pcm16), c = cstr(candidates.join(',')), out = x.tinyasr_alloc(64), pr = x.tinyasr_alloc(16);
      const rc = withPcm(pcm, p => x.tinylid_detect(lid, p, pcm.length, c[0], out, 64, pr));
      const lang = str(out), prob = new Float32Array(x.memory.buffer, pr, 1)[0]; free(c); x.tinyasr_dealloc(out, 64); x.tinyasr_dealloc(pr, 16);
      return rc === 1 && lang ? { lang, prob } : null;
    }
  };
}
