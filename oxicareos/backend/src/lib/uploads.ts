import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';

/** Uploaded reports live outside the web root and are only streamed by scoped endpoints. */
export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads'));
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
];

/** Detects the real file type from magic bytes. The client-declared MIME type is ignored. */
export function detectFileType(buffer: Buffer): { mime: string; ext: string } | null {
  const match = SIGNATURES.find((s) => buffer.length >= 8 && s.test(buffer));
  return match ? { mime: match.mime, ext: match.ext } : null;
}

export async function storeFile(buffer: Buffer, ext: string): Promise<{ storageKey: string; sha256: string }> {
  await fs.mkdir(UPLOAD_DIR, { recursive: true, mode: 0o700 });
  const storageKey = `${randomUUID()}.${ext}`;
  await fs.writeFile(path.join(UPLOAD_DIR, storageKey), buffer, { mode: 0o600, flag: 'wx' });
  return { storageKey, sha256: createHash('sha256').update(buffer).digest('hex') };
}

/** Resolves a storage key to a path, refusing anything that escapes UPLOAD_DIR. */
export function pathForKey(storageKey: string): string {
  if (!/^[0-9a-f-]{36}\.(pdf|png|jpg)$/.test(storageKey)) throw new Error('Invalid storage key');
  return path.join(UPLOAD_DIR, storageKey);
}

/** Display-safe original file name: strips paths and control characters. */
export function safeFileName(name: string): string {
  return path.basename(name).replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'report';
}
