// Text recognition in pictures: Tesseract (WebAssembly).
import factory from 'tesseract.js-core/tesseract-core-simd-lstm.js';

export async function init({ asset }) {
  const T = await factory({ wasmBinary: await asset('ocr/tesseract.wasm'), print() {}, printErr() {} });
  let api = null, cur = '';
  return {
    async load(langs) {
      if (cur === langs) return; api?.End();
      for (const l of langs.split('+')) try { T.FS.stat(`/${l}.traineddata`); } catch { T.FS.writeFile(`/${l}.traineddata`, await asset(`ocr/${l}.traineddata`)); }
      api = new T.TessBaseAPI(); if (api.Init('/', langs, T.OEM_LSTM_ONLY)) throw new Error('Text recognition could not load the language ' + langs);
      cur = langs;
    },
    // -> { words: [{text,conf,x0,y0,x1,y1,line,par,block}], pdf: one page holding only the invisible text }
    read(bytes, { dpi = 300, pdf = false, sparse = false } = {}) {
      T.FS.writeFile('/input', bytes); api.SetPageSegMode(sparse ? T.PSM_SPARSE_TEXT : T.PSM_AUTO); api.SetVariable('user_defined_dpi', String(dpi)); api.SetVariable('preserve_interword_spaces', '1');
      if (api.SetImageFile(1, 0) === 1) throw new Error('This picture could not be read'); api.SetSourceResolution(dpi); api.Recognize(null);
      const words = [];
      for (const l of api.GetTSVText(0).split('\n')) { const c = l.split('\t'); if (c[0] === '5' && c[11]?.trim()) words.push({ block: +c[2], par: +c[3], line: +c[4], x0: +c[6], y0: +c[7], x1: +c[6] + +c[8], y1: +c[7] + +c[9], conf: +c[10], text: c[11] }); }
      let doc = null;
      if (pdf) { const r = new T.TessPDFRenderer('/out', '/', true); r.BeginDocument(' '); r.AddImage(api); r.EndDocument(); T._free(r); doc = T.FS.readFile('/out.pdf'); }
      return { words, pdf: doc };
    }
  };
}
