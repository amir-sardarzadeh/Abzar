// Offline translation: Mozilla's Firefox models in the Bergamot engine (WebAssembly).
const MAP = { int8_prepare_a: 'int8PrepareAFallback', int8_prepare_b: 'int8PrepareBFallback', int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback', int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback', int8_prepare_bias: 'int8PrepareBiasFallback', int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback', int8_select_columns_of_b: 'int8SelectColumnsOfBFallback' };
const CONFIG = 'beam-size: 1\nnormalize: 1.0\nword-penalty: 0\ncpu-threads: 0\ngemm-precision: int8shiftAlphaAll\nskip-cost: true\nalignment: soft\nquiet: true\nquiet-translation: true\nmax-length-break: 128\nmini-batch-words: 1024\nworkspace: 128\nmax-length-factor: 2.0\n';

export async function init({ asset }) {
  const glue = new TextDecoder().decode(await asset('mt/bergamot.js')), wasm = await asset('mt/bergamot.wasm');
  const M = await new Promise((resolve, reject) => {
    const m = { print() {}, printErr() {}, onRuntimeInitialized: () => resolve(m), onAbort: e => reject(new Error(String(e))),
      instantiateWasm(info, ok) { const wasm_gemm = Object.fromEntries(Object.entries(MAP).map(([k, v]) => [k, (...a) => m.asm[v](...a)])); WebAssembly.instantiate(wasm, { ...info, wasm_gemm }).then(r => ok(r.instance)).catch(reject); return {}; } };
    // The engine's own loader script, shipped with the app
    new Function('Module', glue)(m);
  });
  const service = new M.BlockingService({ cacheSize: 0 }), models = {};
  const mem = (b, n) => { const a = new M.AlignedMemory(b.length, n); a.getByteArrayView().set(new Int8Array(b.buffer, b.byteOffset, b.length)); return a; };
  const load = async pair => {
    if (models[pair]) return models[pair];
    const s = pair.replace('-', ''), v = new M.AlignedMemoryList(); v.push_back(mem(await asset(`mt/${pair}/vocab.${s}.spm`), 64));
    return models[pair] = new M.TranslationModel(CONFIG, mem(await asset(`mt/${pair}/model.${s}.intgemm.alphas.bin`), 256), mem(await asset(`mt/${pair}/lex.50.50.${s}.s2t.bin`), 64), v, null);
  };
  return {
    async translate(pair, texts) {
      const m = await load(pair), i = new M.VectorString(), o = new M.VectorResponseOptions();
      for (const t of texts) { i.push_back(t); o.push_back({ alignment: false, html: false, qualityScores: false }); }
      const r = service.translate(m, i, o), out = texts.map((_, k) => r.get(k).getTranslatedText()); r.delete(); i.delete(); o.delete();
      return out;
    }
  };
}
