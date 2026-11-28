// On-device speech-to-text for the symptom check (docs/symptom-chat.md §4).
// Runs open-source Whisper with transformers.js inside this worker. Audio never leaves the
// device: the runtime is self-hosted under /vendor/transformers/ and only the model weights are
// fetched (once, then cached by the browser) from huggingface.co.
import { env, pipeline } from '/vendor/transformers/transformers.min.js';

// Measured 2026-11-29: whisper-base is fast and accurate for English (77 MB) but writes Hindi in
// Urdu script; whisper-small (249 MB) gets Hindi right in Devanagari. Telugu was not usable with
// either, so it is not offered (the page asks Telugu speakers to type).
const MODEL_BY_LANG = { en: 'onnx-community/whisper-base', hi: 'onnx-community/whisper-small' };
// Pinned commits (checked 2026-11-29), so a change on the model hub cannot change what runs here.
const REVISION = {
  'onnx-community/whisper-base': '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
  'onnx-community/whisper-small': '36050c46d777d46dc4b5f43f6d90574fc38f8732',
};
const LANGUAGE = { en: 'english', hi: 'hindi' };

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = '/vendor/transformers/';
env.backends.onnx.wasm.numThreads = 1; // no cross-origin isolation needed
env.backends.onnx.wasm.proxy = false;

const transcribers = new Map(); // model id -> Promise<pipeline>
const progressByFile = new Map();

function loadModel(lang) {
  const model = MODEL_BY_LANG[lang];
  if (!model) return Promise.reject(Object.assign(new Error('unsupported language'), { name: 'Unsupported' }));
  let promise = transcribers.get(model);
  if (!promise) {
    progressByFile.clear();
    promise = pipeline('automatic-speech-recognition', model, {
      dtype: 'q8',
      device: 'wasm',
      revision: REVISION[model],
      progress_callback: (p) => {
        if (p.status === 'progress' && p.file && p.total) {
          progressByFile.set(p.file, { loaded: p.loaded, total: p.total });
          let loaded = 0;
          let total = 0;
          for (const v of progressByFile.values()) {
            loaded += v.loaded;
            total += v.total;
          }
          self.postMessage({ type: 'progress', progress: Math.min(99, Math.round((loaded / total) * 100)) });
        }
      },
    }).catch((error) => {
      transcribers.delete(model); // allow a retry
      throw error;
    });
    transcribers.set(model, promise);
  }
  return promise;
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  try {
    if (msg.type === 'load') {
      await loadModel(msg.language);
      self.postMessage({ type: 'ready', language: msg.language });
      return;
    }
    if (msg.type === 'transcribe') {
      const transcriber = await loadModel(msg.language);
      self.postMessage({ type: 'ready', language: msg.language });
      const result = await transcriber(msg.audio, {
        language: LANGUAGE[msg.language],
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
      });
      const text = (Array.isArray(result) ? result.map((r) => r.text).join(' ') : result.text || '').trim();
      self.postMessage({ type: 'result', id: msg.id, text });
    }
  } catch (error) {
    // Never echo audio or text back in errors.
    self.postMessage({ type: 'error', id: msg.id, message: String((error && error.name) || 'Error') });
  }
};
