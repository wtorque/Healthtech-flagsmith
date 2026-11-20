// Copies the OCR engine and English model from node_modules into public/ocr,
// so the app serves them itself instead of downloading from a third-party CDN.
// Runs automatically after `npm install` and before `npm run build`.
import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const pkgDir = name => path.dirname(require.resolve(`${name}/package.json`));
const out = path.join(root, 'public/ocr');

await mkdir(path.join(out, 'core'), { recursive: true });
await mkdir(path.join(out, 'lang'), { recursive: true });
await cp(path.join(pkgDir('tesseract.js'), 'dist/worker.min.js'), path.join(out, 'worker.min.js'));
// We run OCR in LSTM-only mode, so only the -lstm cores are ever loaded.
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'])
  await cp(path.join(pkgDir('tesseract.js-core'), f), path.join(out, 'core', f));
await cp(path.join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int/eng.traineddata.gz'), path.join(out, 'lang/eng.traineddata.gz'));
console.log('OCR assets copied to public/ocr');
