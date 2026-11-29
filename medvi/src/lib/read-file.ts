// Reads a photo (OCR) or text PDF entirely in the browser. Nothing is uploaded.
export async function readFile(file: File, onProgress: (percent: number) => void): Promise<string> {
  if (file.size > 8 * 1024 * 1024) throw new Error('FILE_TOO_LARGE');
  // Android file providers and browser upload tools sometimes omit or
  // mislabel MIME types. Trust supported file signatures, not that label.
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const isPdf = String.fromCharCode(...header.slice(0, 5)) === '%PDF-';
  const isPng = [137, 80, 78, 71, 13, 10, 26, 10].every((b, i) => header[i] === b);
  const isJpg = header[0] === 255 && header[1] === 216 && header[2] === 255;
  if (!isPdf && !isPng && !isJpg) throw new Error('FILE_TYPE');
  onProgress(0);
  if (isPdf) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    try {
      const doc = await task.promise;
      if (doc.numPages > 5) throw new Error('PDF_TOO_LONG');
      const pages: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n), content = await page.getTextContent();
        pages.push(content.items.map(item => 'str' in item ? item.str + ('hasEOL' in item && item.hasEOL ? '\n' : ' ') : '').join(''));
        page.cleanup(); onProgress(Math.round(n / doc.numPages * 100));
      }
      const text = pages.join('\n').trim();
      if (!text) throw new Error('PDF_NO_TEXT');
      return text.slice(0, 30000);
    } finally { await task.destroy(); }
  }
  // The canvas and worker remain in this browser. No image request is made to
  // any API. cacheMethod:none prevents writing OCR language data to IndexedDB.
  const objectUrl = URL.createObjectURL(file);
  let worker: import('tesseract.js').Worker | undefined;
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('OCR_FAILED');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { createWorker } = await import('tesseract.js');
    // OCR engine and model are served by our own server (see
    // scripts/copy-ocr-assets.mjs), so no third-party CDN is contacted.
    const base = window.location.origin;
    worker = await createWorker('eng', 1, {
      workerPath: `${base}/ocr/worker.min.js`,
      corePath: `${base}/ocr/core`,
      langPath: `${base}/ocr/lang`,
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: m => { if (m.status === 'recognizing text') onProgress(Math.round(m.progress * 100)); },
    });
    const { data } = await worker.recognize(canvas);
    canvas.width = 0; canvas.height = 0;
    onProgress(100);
    if (!data.text.trim()) throw new Error('OCR_FAILED');
    return data.text.slice(0, 30000);
  } catch { throw new Error('OCR_FAILED'); }
  finally { URL.revokeObjectURL(objectUrl); await worker?.terminate(); }
}
