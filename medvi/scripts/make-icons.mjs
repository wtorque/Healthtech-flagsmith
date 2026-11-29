// Regenerates the PNG app icons in public/icons from public/favicon.svg.
// Needs Playwright with Chromium: `node scripts/make-icons.mjs`.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Plain require so a globally installed Playwright is found too.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = fileURLToPath(new URL('../', import.meta.url));
const svg = await readFile(root + 'public/favicon.svg', 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
async function render(file, size, maskable = false) {
  await page.setViewportSize({ width: size, height: size });
  // Maskable icons need the logo inside the central safe zone on a full bleed.
  const inner = maskable
    ? `<div style="width:100%;height:100%;background:#2458D8;display:grid;place-items:center"><div style="width:72%;height:72%">${svg.replace('<svg ', '<svg style="width:100%;height:100%" ')}</div></div>`
    : svg.replace('<svg ', '<svg style="width:100%;height:100%" ');
  await page.setContent(`<html><body style="margin:0;width:${size}px;height:${size}px">${inner}</body></html>`);
  await page.screenshot({ path: root + 'public/icons/' + file, omitBackground: !maskable });
}
await render('icon-192.png', 192);
await render('icon-512.png', 512);
await render('maskable-512.png', 512, true);
await render('apple-touch-icon.png', 180);
await browser.close();
console.log('Icons written to public/icons');
