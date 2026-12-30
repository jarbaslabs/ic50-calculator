import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fit4pl, model, tQuantile, toPoints, summarize } from '../src/fit4pl.js';

// Deterministic PRNG (mulberry32) + Box-Muller, so tests never flake.
function rng(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
}
const doses = [1e-9, 3e-9, 1e-8, 3e-8, 1e-7, 3e-7, 1e-6, 3e-6, 1e-5, 3e-5];
const truth = [0, 100, Math.log10(2e-7), -1.2]; // bottom, top, logIC50, hill

test('t quantiles match textbook table values', () => {
  // Standard two-sided 95% critical values (any statistics table).
  assert.ok(Math.abs(tQuantile(0.975, 1) - 12.706) < 1e-3);
  assert.ok(Math.abs(tQuantile(0.975, 2) - 4.303) < 1e-3);
  assert.ok(Math.abs(tQuantile(0.975, 10) - 2.228) < 1e-3);
  assert.ok(Math.abs(tQuantile(0.975, 30) - 2.042) < 1e-3);
  assert.ok(Math.abs(tQuantile(0.995, 20) - 2.845) < 1e-3);
});

test('noiseless data: exact recovery of all 4 parameters', () => {
  const ys = doses.map(d => model(truth, Math.log10(d)));
  const f = fit4pl(doses, ys);
  assert.ok(Math.abs(f.logIC50 - truth[2]) < 1e-6, `logIC50 ${f.logIC50}`);
  assert.ok(Math.abs(f.ic50 / 2e-7 - 1) < 1e-5);
  assert.ok(Math.abs(f.hill - truth[3]) < 1e-6);
  assert.ok(Math.abs(f.top - 100) < 1e-5 && Math.abs(f.bottom) < 1e-5);
  assert.ok(f.rSquared > 0.999999);
  assert.equal(f.label, 'IC50');
  assert.equal(f.direction, 'decreasing');
});

test('replicates with noise: IC50 within tolerance, CI contains truth, asymmetric CI', () => {
  const g = rng(42);
  const reps = doses.map(d => [0, 1, 2].map(() => model(truth, Math.log10(d)) + 3 * g()));
  const f = fit4pl(doses, reps);
  assert.equal(f.n, 30);
  assert.equal(f.df, 26);
  assert.ok(Math.abs(f.logIC50 - truth[2]) < 0.1, `logIC50 off: ${f.logIC50}`);
  assert.ok(f.ic50CI[0] < 2e-7 && 2e-7 < f.ic50CI[1], `CI ${f.ic50CI}`);
  assert.ok(f.ic50CI[0] < f.ic50 && f.ic50 < f.ic50CI[1]);
  // Symmetric in log space, so asymmetric in dose.
  assert.ok(Math.abs((f.logIC50CI[1] - f.logIC50) - (f.logIC50 - f.logIC50CI[0])) < 1e-9);
  assert.ok(f.rSquared > 0.98);
});

test('CI coverage: about 95% of simulated 95% CIs contain the true IC50', () => {
  const g = rng(7);
  let hit = 0; const N = 300;
  for (let s = 0; s < N; s++) {
    const reps = doses.map(d => [0, 1, 2].map(() => model(truth, Math.log10(d)) + 5 * g()));
    const f = fit4pl(doses, reps);
    if (f.logIC50CI[0] <= truth[2] && truth[2] <= f.logIC50CI[1]) hit++;
  }
  const cov = hit / N;
  assert.ok(cov > 0.91 && cov < 0.99, `coverage ${cov}`);
});

test('increasing (stimulation) curve gives EC50 with positive Hill slope', () => {
  const t2 = [10, 250, Math.log10(5e-6), 0.8];
  const g = rng(3);
  const reps = doses.map(d => [0, 1].map(() => model(t2, Math.log10(d)) + 4 * g()));
  const f = fit4pl(doses, reps);
  assert.equal(f.label, 'EC50');
  assert.equal(f.direction, 'increasing');
  assert.ok(f.hill > 0);
  assert.ok(Math.abs(f.logIC50 - t2[2]) < 0.15, `logEC50 ${f.logIC50}`);
  assert.ok(f.ic50CI[0] < 5e-6 && 5e-6 < f.ic50CI[1]);
});

test('steep and shallow slopes, and data in micromolar units, converge', () => {
  for (const h of [-4, -0.4]) {
    const t3 = [5, 95, Math.log10(1.5), h];
    const ds = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100];
    const f = fit4pl(ds, ds.map(d => model(t3, Math.log10(d))));
    assert.ok(Math.abs(f.logIC50 - t3[2]) < 1e-4, `h=${h} got ${f.logIC50}`);
    assert.ok(Math.abs(f.hill - h) < 1e-3);
  }
});

test('fixed top and bottom (normalized 0-100%) fits only IC50 and slope', () => {
  const g = rng(11);
  const reps = doses.map(d => [0, 1, 2].map(() => model(truth, Math.log10(d)) + 3 * g()));
  const f = fit4pl(doses, reps, { fixTop: 100, fixBottom: 0 });
  assert.equal(f.top, 100); assert.equal(f.bottom, 0);
  assert.equal(f.df, 28);
  assert.ok(Math.abs(f.logIC50 - truth[2]) < 0.1);
  assert.deepEqual(f.ci.top, [100, 100]);
});

test('missing replicate cells are skipped', () => {
  const reps = doses.map((d, i) => [model(truth, Math.log10(d)), i % 3 ? model(truth, Math.log10(d)) : null, NaN]);
  const f = fit4pl(doses, reps);
  assert.equal(f.n, 10 + 6);
  assert.ok(Math.abs(f.logIC50 - truth[2]) < 1e-5);
});

test('bad input errors are clear', () => {
  assert.throws(() => fit4pl([0, 1, 2, 3, 4], [1, 2, 3, 4, 5]), /greater than 0/);
  assert.throws(() => fit4pl([-1, 1, 2, 3, 4], [1, 2, 3, 4, 5]), /greater than 0/);
  assert.throws(() => fit4pl([1, 2, 3], [1, 2, 3]), /at least 4 different doses/);
  assert.throws(() => fit4pl([1, 2, 3, 4], [5, 4, 3, 2]), /more data points/);
  assert.throws(() => fit4pl([1, 2, 3, 4, 5], [1, 1, 1, 1, 1]), /identical/);
  assert.throws(() => fit4pl([1, 2], [1]), /same number of rows/);
  assert.throws(() => fit4pl(['a', 2, 3, 4, 5], [1, 2, 3, 4, 5]), /not a number/);
  assert.throws(() => fit4pl([1, 2, 3, 4, 5], [1, 2, 3, 4, 5], { fixTop: 'x' }), /fixed top/);
});

test('IC50 outside the tested range raises a warning', () => {
  const t4 = [0, 100, Math.log10(1e-3), -1];
  const f = fit4pl(doses, doses.map(d => model(t4, Math.log10(d)) + (Math.log10(d) % 0.7)));
  assert.ok(f.warnings.some(w => /outside the tested dose range/.test(w)));
});

test('summarize gives mean, SD, SEM per dose', () => {
  const s = summarize(toPoints([1, 1, 2], [[2, 4], 6, [1, 3, 5]]));
  assert.equal(s.length, 2);
  assert.equal(s[0].n, 3); assert.equal(s[0].mean, 4); assert.equal(s[0].sd, 2);
  assert.ok(Math.abs(s[0].sem - 2 / Math.sqrt(3)) < 1e-12);
});
