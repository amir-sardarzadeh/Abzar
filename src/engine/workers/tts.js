// Text to speech with Piper voices through sherpa-onnx (WebAssembly).
import factory from 'sherpa-onnx/sherpa-onnx-wasm-nodejs.js';
import ttsLib from 'sherpa-onnx/sherpa-onnx-tts.js';

export async function init({ asset, assetPath }) {
  const M = {}; factory(Object.assign(M, { wasmBinary: await asset('tts/sherpa.wasm') }));
  let cur = null, id = '';
  return {
    say(voice, text, speed = 1) {
      if (id !== voice.id) {
        cur?.free();
        cur = ttsLib.createOfflineTts(M, { offlineTtsModelConfig: { offlineTtsVitsModelConfig: { model: assetPath(`tts/${voice.id}.onnx`), tokens: assetPath(`tts/${voice.id}.tokens.txt`), dataDir: assetPath('tts/espeak-ng-data'), noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1 }, numThreads: 1, debug: 0, provider: 'cpu' }, maxNumSentences: 1 });
        id = voice.id;
      }
      const a = cur.generate({ text, sid: 0, speed }), out = new Int16Array(a.samples.length);
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, a.samples[i])) * 32767;
      return { rate: a.sampleRate, pcm: new Uint8Array(out.buffer) };
    }
  };
}
