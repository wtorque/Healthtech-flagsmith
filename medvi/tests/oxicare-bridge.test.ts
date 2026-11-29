import { test } from 'vitest';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { AI_PAUSED_MESSAGE, createKillSwitch, flagsmithPausedCheck, type PausedCheck } from '../server/kill-switch';
import { frameAncestors, oxicareOrigin } from '../server/framing';
import { isRefreshMessage, parseBridgeParams } from '../src/hooks/useOxiCareBridge';
import { asPrescriptionLines, namesFrom } from '../src/lib/medicine-lines';

async function post(check: PausedCheck, allow?: () => boolean) {
  const app = express();
  app.post('/ai', createKillSwitch(check)(allow), (_req, res) => { res.json({ ok: true }); });
  const server = app.listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/ai`, { method: 'POST' });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

test('paused AI endpoints answer 503 AI_PAUSED', async () => {
  const res = await post(async () => true);
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { error: 'AI_PAUSED', code: 'AI_PAUSED', message: AI_PAUSED_MESSAGE });
});

test('AI runs when not paused, when Flagsmith fails, and without a key', async () => {
  assert.equal((await post(async () => false)).status, 200);
  assert.equal((await post(async () => { throw new Error('down'); })).status, 200);
  assert.equal((await post(flagsmithPausedCheck(''))).status, 200);
});

test('an allowed request (emergency wording) passes while paused', async () => {
  assert.equal((await post(async () => true, () => true)).status, 200);
});

test('only a bare OxiCareOS origin is ever allowed to frame the app', () => {
  assert.equal(frameAncestors('https://hospital.example/app'), "frame-ancestors 'self' https://hospital.example");
  for (const bad of ['*', 'javascript:alert(1)', "x'; script-src *", '']) assert.equal(oxicareOrigin(bad), 'http://localhost:3000');
});

test('bridge parameters keep medicine names only, with safe defaults', () => {
  const p = parseBridgeParams('?embed=1&mode=medicine&drugs=' + encodeURIComponent('Ecosprin 75,<script>,Warf'));
  assert.deepEqual(p, { embed: true, mode: 'medicine', drugs: ['Ecosprin 75', 'script', 'Warf'] });
  assert.deepEqual(parseBridgeParams('?mode=admin'), { embed: false, mode: 'report', drugs: [] });
  assert.equal(asPrescriptionLines(namesFrom('Warf\n\n Ecosprin ')), 'Tab. Warf\nTab. Ecosprin');
});

test('a refresh is accepted only from the embedding OxiCareOS page', () => {
  const parent = {};
  const data = { type: 'FLAGSMITH_REFRESH' };
  const at = (origin: string, source: unknown, d: unknown = data) => isRefreshMessage({ origin, source: source as Window, data: d }, parent);
  assert.equal(at('http://localhost:3000', parent), true);
  assert.equal(at('http://evil.example', parent), false);
  assert.equal(at('http://localhost:3000', {}), false);
  assert.equal(at('http://localhost:3000', parent, { type: 'OTHER' }), false);
});
