import { test } from 'vitest';
import assert from 'node:assert/strict';
import { anonymousId, DEFAULT_FLAGS, FLAG, LAYOUT } from '../src/lib/flags';

const memoryStore = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
};

test('a visitor keeps the same anonymous id, and the id identifies nobody', () => {
  const store = memoryStore();
  const first = anonymousId(store);
  assert.match(first, /^anon_[0-9a-f-]{36}$/);
  assert.equal(anonymousId(store), first);
  assert.notEqual(anonymousId(memoryStore()), first);
});

test('blocked storage never breaks the app', () => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.match(anonymousId(blocked), /^anon_/);
  assert.match(anonymousId(null), /^anon_/);
});

test('when Flagsmith is unreachable: control layout, AI on, new features off', () => {
  assert.equal(DEFAULT_FLAGS[FLAG.layout].value, LAYOUT.summaryFirst);
  assert.equal(DEFAULT_FLAGS[FLAG.aiPaused].enabled, false);
  for (const f of [FLAG.chat, FLAG.dashboard, FLAG.compare, FLAG.interpreter]) assert.equal(DEFAULT_FLAGS[f].enabled, false);
});
