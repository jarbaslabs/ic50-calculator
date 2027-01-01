// Security pass 31/12 19:18: hostile numbers on the ELISA / 4PL page path and the copied TSV.
import test from 'node:test';
import assert from 'node:assert/strict';
import { backCalculate, parseSamples, replicateCV } from '../src/inverse4pl.js';
import { resultsTable } from '../src/plot.js';
import { safeCell } from '../src/parse.js';

const fit = { bottom: 0.05, top: 2.6, logIC50: 2.3, hill: 1.2, summary: [{ dose: 15.6 }, { dose: 1000 }] };

test('huge dilution never gives "ok" without a value', () => {
  const [r] = backCalculate(fit, [{ label: 'x', signals: [1] }], { dilution: '1e308' });
  assert.equal(r.status, 'invalid');
  assert.ok(!Number.isFinite(r.conc));
});

test('prototype-like and duplicate labels stay plain labels', () => {
  const s = parseSamples('__proto__\t1\t2\nconstructor\t1\n__proto__\t3');
  assert.deepEqual(s.map(x => x.label), ['__proto__', 'constructor', '__proto__']);
  assert.equal({}.polluted, undefined);
});

test('non-finite and overflowing replicates give no CV', () => {
  for (const v of [[1e308, 1e308], [Infinity, 1], [NaN, 1], [-1, 1], [0, 0]]) assert.ok(!Number.isFinite(replicateCV(v)) || v[0] === -1);
  const [r] = backCalculate(fit, parseSamples('a\t1e999\t-1e999'));
  assert.equal(r.status, 'invalid');
});

test('a tab in the unit cannot split the copied TSV into a formula cell', () => {
  const header = safeCell('Concentration (x\t=HYPERLINK("http://e"))');
  assert.equal(header.split('\t').length, 1);
  const rows = resultsTable({ label: 'IC50', ic50: 1, ic50CI: [0.5, 2], logIC50: 0, logIC50CI: [-0.3, 0.3], hill: -1, top: 100, bottom: 0, ci: { hill: [-2, 0], top: [90, 110], bottom: [-5, 5] }, fixed: {}, rSquared: 0.99, n: 8, nDoses: 8, df: 4, confidence: 0.95 }, 'uM\t=1+1');
  assert.ok(rows.every(r => r.every(c => !String(c).includes('\t'))));
});
