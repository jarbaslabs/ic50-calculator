import test from 'node:test';
import assert from 'node:assert/strict';
import { interpolateSamples } from '../worker/tools.js';

test('overflowing concentration is invalid, never ok with null, and JSON has no NaN/Infinity', () => {
  const r = interpolateSamples({ curve: { bottom: 0, top: 1, hill: 1, ic50: 1, standard_range: [1e-308, 1.7e308] }, samples: [{ y: 0.5 }, { y: 0.999999999 }], dilution: 1.7e308 });
  const s = JSON.stringify(r);
  assert.ok(!/NaN|Infinity/.test(s));
  assert.equal(r.results[1].concentration, null);
  assert.equal(r.results[1].status, 'invalid');
  assert.equal(r.counts.invalid, 1);
});
