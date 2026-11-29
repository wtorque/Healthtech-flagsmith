// One server for everything: the web app, /data reference files and /api/explain.
import './env';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ExplainBody } from '../shared/schema';
import { ChatBody } from '../shared/chat';
import { chat } from './chat';
import { TranslateBody } from '../shared/translate';
import { translate } from './translate';
import { explain, MODELS, providerName } from './explain';
import { rateLimit } from './rate-limit';
import { createKillSwitch, flagsmithPausedCheck } from './kill-switch';
import { frameAncestors } from './framing';
import { detectRedFlag } from '../shared/safety';
import { protectText } from '../src/lib/privacy';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 5000;
const isProd = process.env.NODE_ENV === 'production';

const app = express();
const server = http.createServer(app);
app.disable('x-powered-by');
// Hosting platforms (Replit, Render, etc.) sit behind one proxy hop.
app.set('trust proxy', 1);

// Content-Security-Policy: the browser may only load code, styles, fonts and data from where this app
// expects them. Production only: the Vite dev server needs inline scripts for hot reload.
// 'wasm-unsafe-eval' is for the self-hosted OCR engine; blob: workers are for PDF reading; Google Fonts and
// Flagsmith (anonymous flags and event names only) are the only outside hosts.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://edge.api.flagsmith.com https://events.api.flagsmith.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  frameAncestors(),
].join('; ');

app.use((_req, res, next) => {
  // Framing is limited in development too; the full policy would break Vite's hot reload there.
  res.setHeader('Content-Security-Policy', isProd ? CSP : frameAncestors());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});

// Deliberately no request logger: medical text, query strings, filenames and
// provider errors never enter application logs.
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.use(express.json({ limit: '100kb' }));

const guardAiKillSwitch = createKillSwitch(flagsmithPausedCheck());
// Emergency wording is answered by code, never by the AI, so it is not held back by the kill switch.
const isEmergencyChat = (req: express.Request) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) return false;
  const said = parsed.data.messages.filter((m) => m.role === 'user').map((m) => protectText(m.text).maskedText).join('\n');
  return Boolean(detectRedFlag(said));
};

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', ai: providerName() });
});

app.post('/api/explain', rateLimit({ windowMs: 10 * 60 * 1000, max: 30 }), guardAiKillSwitch(), async (req, res): Promise<void> => {
  const parsed = ExplainBody.safeParse(req.body);
  req.body = undefined;
  if (!parsed.success) { res.status(400).json({ error: 'INVALID_REQUEST' }); return; }
  try {
    const result = await explain(parsed.data);
    res.setHeader('X-Explanation-Cache', result.cached ? 'HIT' : 'MISS');
    res.json(result.response);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status: Record<string, number> = { BUSY: 429, TIMEOUT: 504, AI_NOT_CONFIGURED: 503 };
    res.status(status[reason] ?? 503).json({ error: reason in status ? reason : 'EXPLANATION_UNAVAILABLE' });
  }
});
app.post('/api/chat', rateLimit({ windowMs: 10 * 60 * 1000, max: 60 }), guardAiKillSwitch(isEmergencyChat), async (req, res): Promise<void> => {
  const parsed = ChatBody.safeParse(req.body);
  req.body = undefined;
  if (!parsed.success) { res.status(400).json({ error: 'INVALID_REQUEST' }); return; }
  try {
    res.json(await chat(parsed.data));
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status: Record<string, number> = { BUSY: 429, TIMEOUT: 504, AI_NOT_CONFIGURED: 503 };
    res.status(status[reason] ?? 503).json({ error: reason in status ? reason : 'EXPLANATION_UNAVAILABLE' });
  }
});
app.post('/api/translate', rateLimit({ windowMs: 10 * 60 * 1000, max: 80 }), guardAiKillSwitch(), async (req, res): Promise<void> => {
  const parsed = TranslateBody.safeParse(req.body);
  req.body = undefined;
  if (!parsed.success) { res.status(400).json({ error: 'INVALID_REQUEST' }); return; }
  try {
    res.json(await translate(parsed.data));
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    const status: Record<string, number> = { BUSY: 429, TIMEOUT: 504, AI_NOT_CONFIGURED: 503 };
    res.status(status[reason] ?? 503).json({ error: reason in status ? reason : 'EXPLANATION_UNAVAILABLE' });
  }
});
app.use('/api', (_req, res) => { res.status(404).json({ error: 'NOT_FOUND' }); });

// The big brand list is stored gzipped; the browser unzips it transparently.
app.get('/data/medicine_index.json', (_req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Encoding', 'gzip');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(root, 'data/medicine_index.json.gz'));
});
app.use('/data', express.static(path.join(root, 'data'), {
  etag: false, maxAge: 0, index: false,
  setHeaders: res => res.setHeader('Cache-Control', 'no-store'),
}));

if (isProd) {
  // Always revalidate the worker and entry HTML across deployments.
  app.use((req, res, next) => {
    if (['/sw.js', '/', '/index.html', '/manifest.webmanifest'].includes(req.path)) res.setHeader('Cache-Control', 'no-cache');
    next();
  });
  app.use(express.static(path.join(root, 'dist/public')));
  app.get('/{*splat}', (_req, res) => { res.sendFile(path.join(root, 'dist/public/index.html')); });
} else {
  // Serve the OCR model as-is. Vite would add `Content-Encoding: gzip` to the
  // .gz model file, the browser would unzip it, and Tesseract would then fail.
  app.use('/ocr', express.static(path.join(root, 'public/ocr'), { index: false }));
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: path.join(root, 'vite.config.ts'),
    server: { middlewareMode: true, hmr: { server } },
    appType: 'custom',
  });
  app.use(vite.middlewares);
  app.get('/{*splat}', async (req, res, next) => {
    try {
      const template = await fs.readFile(path.join(root, 'index.html'), 'utf8');
      res.status(200).type('html').send(await vite.transformIndexHtml(req.originalUrl, template));
    } catch { next(new Error('PAGE_UNAVAILABLE')); }
  });
}

app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  // Too big -> 413, unreadable JSON or other bad input -> 400, anything unexpected -> a plain 500 with no details.
  if (err.status === 413) { res.status(413).json({ error: 'REQUEST_TOO_LARGE' }); return; }
  if (err.status === 400) { res.status(400).json({ error: 'INVALID_REQUEST' }); return; }
  res.status(500).json({ error: 'SERVICE_UNAVAILABLE' });
});

server.listen(port, '0.0.0.0', () => {
  const ai = providerName();
  console.log(`App listening on port ${port} (${isProd ? 'production' : 'development'})`);
  console.log(ai === 'none'
    ? 'AI: not configured. Set GEMINI_API_KEY, use Replit AI Integrations, or LLM_PROVIDER=mock.'
    : `AI: ${ai}${ai === 'demo' ? ' (fixed sample explanations)' : ` (models ${MODELS.join(' → ')})`}`);
});
