// The Chrome extension backs off while Omnex is closed, and the wait survives service-worker wake-ups (2026-12-29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { retryDelay, waitLeft, FAST_MAX, SLOW_AFTER, SLOW_EVERY } from '../../extension/lib/retry.js';

test('fast back-off for the first minutes, capped at 30 s', () => {
  assert.equal(retryDelay(0, 1000), 1000);
  assert.equal(retryDelay(10_000, 8000), 8000);
  assert.equal(retryDelay(60_000, 64_000), FAST_MAX);
  assert.equal(retryDelay(0, 0), 1000);
});

test('after 5 minutes closed it tries only every 2 minutes', () => {
  assert.equal(retryDelay(SLOW_AFTER, 1000), SLOW_EVERY);
  assert.equal(retryDelay(60 * 60_000, 30_000), SLOW_EVERY);
});

test('a wake-up keeps the saved wait instead of trying at once', () => {
  const now = 1_000_000;
  assert.equal(waitLeft({ next: now + 90_000 }, now), 90_000);
  assert.equal(waitLeft({ next: now - 5 }, now), 0);
  assert.equal(waitLeft(null, now), 0);
  assert.equal(waitLeft({ next: now + 10 * 60_000 }, now), 0, 'a bad saved time never blocks for long');
});

test('the connection uses the saved wait on wake and clears it on connect', () => {
  const src = readFileSync(new URL('../../extension/lib/connection.js', import.meta.url), 'utf8');
  assert.match(src, /wake\(\)[\s\S]*?connectWhenDue\(\)/);
  assert.match(src, /welcome\(w\)[\s\S]*?clearRetry\(\)/);
  assert.match(src, /saveRetry\(\{ since: this\.offlineSince/);
});
