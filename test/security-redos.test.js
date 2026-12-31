import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSamples } from '../src/inverse4pl.js';

// Security review 2026-12-30: long digit runs / long "((((" headers made two regexes quadratic (40k chars = ~3 s).
test('parseSamples: a 200k-digit junk cell is linear', () => {
  const t = performance.now();
  const r = parseSamples('S1\t0.5\n' + '1'.repeat(200000) + 'x');
  assert.equal(r.length, 1);
  assert.ok(performance.now() - t < 500, 'took too long');
  assert.deepEqual(parseSamples('A\t1.\nB\t.5\nC\t2e3').map(s => s.signals[0]), [1, 0.5, 2000]);
});

test('header unit regex in the pages is linear and still reads the unit', () => {
  for (const f of ['../site/app.js', '../site/4pl.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(src.includes('match(/\\(([^()]+)\\)/)'), f);
  }
  const re = /\(([^()]+)\)/;
  assert.equal('Conc (µM)'.match(re)[1], 'µM');
  const t = performance.now(); '('.repeat(200000).match(re); 'a('.repeat(100000).match(re);
  assert.ok(performance.now() - t < 500);
});
