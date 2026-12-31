import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fit4pl, model } from '../src/fit4pl.js';

// Validation against a published fit of the R package drc (log-logistic LL.4) on the ryegrass data.
//
// Data: drc's own data set `ryegrass` (24 rows: rootl in cm, conc of ferulic acid in mM), read from the binary
//   https://raw.githubusercontent.com/cran/drc/master/data/ryegrass.rda (CRAN mirror on GitHub), seen 2026-12-30.
//   Source study: Inderjit, Streibig and Olofsdotter (2002), Physiologia Plantarum 114, 422-428.
// Published coefficients: Ritz C., Streibig J.C. (2005) "Bioassay Analysis using R", Journal of Statistical
//   Software 12(5), section 4, summary(modelex1) on data set FA (same 24 ferulic acid / ryegrass points),
//   https://www.jstatsoft.org/article/view/v012i05 (PDF), seen 2026-12-30:
//     b 2.98224 (SE 0.46507), c 0.48141 (SE 0.21219), d 7.79296 (SE 0.18857), e 3.05796 (SE 0.18573),
//     residual variance 0.2700107 (RSS 5.4002 on 20 df, from the anova table in the same section).
//
// drc LL.4: f(x) = c + (d - c) / (1 + exp(b (ln x - ln e))). Ours: y = B + (T - B) / (1 + 10^((L - log10 x) h)).
// So e = IC50, c = Bottom, d = Top, and h = -b (drc's slope has the opposite sign).
// drc fits the six zero-dose controls as f(0) = d. Our engine rejects dose 0 (log axis), so those rows go in at
// 1e-9 mM, where our model equals Top to ~1e-27: same likelihood, same fit.
const conc = [0, 0, 0, 0, 0, 0, 0.94, 0.94, 0.94, 1.88, 1.88, 1.88, 3.75, 3.75, 3.75, 7.5, 7.5, 7.5, 15, 15, 15, 30, 30, 30];
const rootl = [7.58, 8, 8.328571429, 7.25, 7.375, 7.9625, 8.355555556, 6.914285714, 7.75, 6.871428571, 6.45, 5.922222222,
  1.925, 2.885714286, 4.233333333, 1.1875, 0.857142857, 1.057142857, 0.6875, 0.525, 0.825, 0.25, 0.22, 0.44];
const published = { b: 2.98224, c: 0.48141, d: 7.79296, e: 3.05796, seB: 0.46507, seC: 0.21219, seD: 0.18857, seE: 0.18573, rss: 5.4002 };

const rel = (a, b) => Math.abs(a / b - 1);

test('drc ryegrass LL.4: EC50, Hill, Bottom and Top match the published fit within 1%', () => {
  const f = fit4pl(conc.map(c => (c === 0 ? 1e-9 : c)), rootl);
  assert.equal(f.n, 24);
  assert.equal(f.df, 20);
  assert.ok(rel(f.ic50, published.e) < 0.01, `e/IC50 ${f.ic50} vs ${published.e}`);
  assert.ok(rel(-f.hill, published.b) < 0.01, `b ${-f.hill} vs ${published.b}`);
  assert.ok(rel(f.bottom, published.c) < 0.01, `c ${f.bottom} vs ${published.c}`);
  assert.ok(rel(f.top, published.d) < 0.01, `d ${f.top} vs ${published.d}`);
  assert.ok(rel(f.sse, published.rss) < 0.001, `RSS ${f.sse} vs ${published.rss}`);
  // drc reports SE(e) on the dose scale; ours is on log10. Delta method: SE(e) = e ln10 SE(log10 e).
  const seE = f.ic50 * Math.LN10 * f.se.logIC50;
  // Standard errors: ours come from the Gauss-Newton covariance s^2 (J'J)^-1 (as GraphPad Prism does); drc
  // inverts the full Hessian of the RSS from optim (observed information). On these data the two differ by ~1.4%
  // at most, so our reported SEs are checked at 2%; the next test shows the full Hessian reproduces drc within 1%.
  assert.ok(rel(f.se.hill, published.seB) < 0.02, `SE(b) ${f.se.hill}`);
  assert.ok(rel(f.se.bottom, published.seC) < 0.02, `SE(c) ${f.se.bottom}`);
  assert.ok(rel(f.se.top, published.seD) < 0.02, `SE(d) ${f.se.top}`);
  assert.ok(rel(seE, published.seE) < 0.02, `SE(e) ${seE}`);
});

// Why the SEs differ slightly: with the full (observed) Hessian of the RSS, as drc uses, our fit gives drc's SEs.
function inv4(A) {
  const n = A.length, M = A.map((r, i) => [...r, ...A.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c]; for (let k = 0; k < 2 * n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; for (let k = 0; k < 2 * n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map(r => r.slice(n));
}

test('drc ryegrass LL.4: full-Hessian SEs at our optimum match drc within 1%', () => {
  const xs = conc.map(c => Math.log10(c === 0 ? 1e-9 : c));
  const f = fit4pl(conc.map(c => (c === 0 ? 1e-9 : c)), rootl);
  const p0 = [f.bottom, f.top, f.logIC50, f.hill];
  const rss = p => xs.reduce((a, x, i) => a + (rootl[i] - model(p, x)) ** 2, 0);
  const h = 1e-4, H = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const at = (di, dj) => { const p = p0.slice(); p[i] += di; p[j] += dj; return rss(p); };
    H[i][j] = (at(h, h) - at(h, -h) - at(-h, h) + at(-h, -h)) / (4 * h * h);
  }
  const s2 = f.sse / f.df;
  const cov = inv4(H).map(r => r.map(v => 2 * s2 * v));
  const se = cov.map((r, i) => Math.sqrt(r[i]));
  assert.ok(rel(se[3], published.seB) < 0.01, `SE(b) ${se[3]}`);
  assert.ok(rel(se[0], published.seC) < 0.01, `SE(c) ${se[0]}`);
  assert.ok(rel(se[1], published.seD) < 0.01, `SE(d) ${se[1]}`);
  assert.ok(rel(f.ic50 * Math.LN10 * se[2], published.seE) < 0.01, `SE(e) ${f.ic50 * Math.LN10 * se[2]}`);
});
