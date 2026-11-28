// Self-hosts the transformers.js browser bundle and its ONNX Runtime WASM under public/vendor,
// so on-device voice (Whisper) loads no code from a third-party CDN. Only model weights are
// downloaded from huggingface.co, once, and no audio ever leaves the device.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const nm = path.join(process.cwd(), 'node_modules');
const tfDir = path.join(nm, '@huggingface', 'transformers');
// onnxruntime-web may be nested under transformers if versions differ; prefer that copy.
const nested = path.join(tfDir, 'node_modules', 'onnxruntime-web');
const ortDir = existsSync(nested) ? nested : path.join(nm, 'onnxruntime-web');
const out = path.join(process.cwd(), 'public', 'vendor', 'transformers');
mkdirSync(out, { recursive: true });

const files = [
  [path.join(tfDir, 'dist', 'transformers.min.js'), 'transformers.min.js'],
  [path.join(ortDir, 'dist', 'ort-wasm-simd-threaded.asyncify.mjs'), 'ort-wasm-simd-threaded.asyncify.mjs'],
  [path.join(ortDir, 'dist', 'ort-wasm-simd-threaded.asyncify.wasm'), 'ort-wasm-simd-threaded.asyncify.wasm'],
];
for (const [from, name] of files) {
  const to = path.join(out, name);
  const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
  if (existsSync(to) && hash(to) === hash(from)) continue;
  copyFileSync(from, to);
  console.log(`vendor: ${name}`);
}
