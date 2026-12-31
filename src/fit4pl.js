// Four-parameter logistic (4PL) dose-response fit. Pure ES module, no dependencies.
//
// Model (same form GraphPad Prism calls "variable slope"), with x = log10(dose):
//   y = Bottom + (Top - Bottom) / (1 + 10^((LogIC50 - x) * HillSlope))
// HillSlope < 0: response falls as dose rises (inhibition, IC50).
// HillSlope > 0: response rises as dose rises (stimulation, EC50).
// Fitted by least squares on every replicate point (Levenberg-Marquardt).
// 95% CI of IC50 = 10^(LogIC50 +/- t(0.975, n - k) * SE(LogIC50)), SE from the
// asymptotic covariance s^2 (J'J)^-1, so the CI is asymmetric on the dose scale.

const LN10 = Math.LN10;
export const PARAMS = ['bottom', 'top', 'logIC50', 'hill'];
// Browser fit on the main thread: beyond this the page would freeze. Plates are 96/384/1536 wells.
export const MAX_POINTS = 10000;

function minMax(arr) {
  let lo = Infinity, hi = -Infinity;
  for (const v of arr) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

export function model(p, x) {
  const [B, T, L, h] = p;
  let e = (L - x) * h;
  if (e > 300) e = 300; else if (e < -300) e = -300;
  return B + (T - B) / (1 + Math.pow(10, e));
}

// Partial derivatives of the model with respect to [B, T, L, h].
function grad(p, x) {
  const [B, T, L, h] = p;
  let e = (L - x) * h;
  if (e > 300) e = 300; else if (e < -300) e = -300;
  const s = 1 / (1 + Math.pow(10, e)); // in (0, 1]
  const k = -(T - B) * s * (1 - s) * LN10;
  return [1 - s, s, k * h, k * (L - x)];
}

// Solve A x = b (small dense system), Gaussian elimination with partial pivoting.
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-300) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

function invert(A) {
  const n = A.length;
  const cols = [];
  for (let j = 0; j < n; j++) {
    const e = new Array(n).fill(0); e[j] = 1;
    const c = solve(A, e);
    if (!c) return null;
    cols.push(c);
  }
  return A.map((_, i) => cols.map(c => c[i]));
}

// ---------- Student t quantile (regularized incomplete beta + bisection) ----------
function lgamma(z) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z, tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (const c of g) ser += c / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
function betacf(a, b, x) {
  const FPMIN = 1e-300;
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}
function ibeta(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
export function tCdf(t, df) {
  const x = df / (df + t * t);
  const tail = 0.5 * ibeta(df / 2, 0.5, x);
  return t >= 0 ? 1 - tail : tail;
}
export function tQuantile(p, df) {
  if (!(df > 0)) throw new Error('degrees of freedom must be > 0');
  let lo = -1e4, hi = 1e4;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------- input handling ----------
// doses: number[]; responses: number[] (one per dose) or number[][] (replicates per dose).
// Missing replicates may be null/undefined/NaN/''.
export function toPoints(doses, responses) {
  if (!Array.isArray(doses) || !Array.isArray(responses)) throw new Error('doses and responses must be arrays');
  if (doses.length !== responses.length) throw new Error('doses and responses must have the same number of rows');
  if (doses.length > MAX_POINTS) throw new Error(`too many rows (max ${MAX_POINTS})`);
  const pts = [];
  doses.forEach((d, i) => {
    const dose = Number(d);
    if (d === null || d === '' || !Number.isFinite(dose)) throw new Error(`row ${i + 1}: dose is not a number`);
    if (dose <= 0) throw new Error(`row ${i + 1}: dose must be greater than 0 (log scale). Remove the zero-dose control row; use it to normalize instead.`);
    const reps = Array.isArray(responses[i]) ? responses[i] : [responses[i]];
    for (const r of reps) {
      if (r === null || r === undefined || r === '') continue;
      const y = Number(r);
      if (Number.isNaN(y)) continue;
      if (!Number.isFinite(y)) throw new Error(`row ${i + 1}: response is not a finite number`);
      pts.push({ dose, x: Math.log10(dose), y });
    }
  });
  if (pts.length > MAX_POINTS) throw new Error(`too many data points (max ${MAX_POINTS})`);
  return pts;
}

// Mean, SD, SEM and n per distinct dose (for plotting).
export function summarize(points) {
  const by = new Map();
  for (const p of points) {
    if (!by.has(p.dose)) by.set(p.dose, []);
    by.get(p.dose).push(p.y);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([dose, ys]) => {
    const n = ys.length;
    const mean = ys.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(ys.reduce((a, y) => a + (y - mean) ** 2, 0) / (n - 1)) : 0;
    return { dose, x: Math.log10(dose), n, mean, sd, sem: n > 1 ? sd / Math.sqrt(n) : 0, values: ys };
  });
}

function sse(p, pts) {
  let s = 0;
  for (const q of pts) { const r = q.y - model(p, q.x); s += r * r; }
  return s;
}

// Levenberg-Marquardt over the free parameters only.
function lm(p0, pts, free, maxIter = 500) {
  let p = p0.slice();
  let cur = sse(p, pts);
  let lambda = 1e-3;
  const k = free.length;
  for (let it = 0; it < maxIter; it++) {
    const JtJ = Array.from({ length: k }, () => new Array(k).fill(0));
    const Jtr = new Array(k).fill(0);
    for (const q of pts) {
      const g = grad(p, q.x);
      const r = q.y - model(p, q.x);
      for (let a = 0; a < k; a++) {
        Jtr[a] += g[free[a]] * r;
        for (let b = 0; b < k; b++) JtJ[a][b] += g[free[a]] * g[free[b]];
      }
    }
    let improved = false;
    for (let tries = 0; tries < 30; tries++) {
      const A = JtJ.map((row, i) => row.map((v, j) => (i === j ? v + lambda * (v || 1e-12) : v)));
      const d = solve(A, Jtr);
      if (!d || d.some(v => !Number.isFinite(v))) { lambda *= 10; continue; }
      const np = p.slice();
      free.forEach((idx, a) => { np[idx] += d[a]; });
      if (np[3] === 0) np[3] = 1e-9;
      const ns = sse(np, pts);
      if (Number.isFinite(ns) && ns <= cur) {
        const rel = (cur - ns) / (cur || 1e-300);
        let step = 0; for (const v of d) step = Math.max(step, Math.abs(v));
        p = np; cur = ns; lambda = Math.max(lambda / 10, 1e-12); improved = true;
        if (rel < 1e-14 || step < 1e-12 || cur < 1e-28) return { p, sse: cur, iterations: it + 1, converged: true };
        break;
      }
      lambda *= 10;
    }
    if (!improved) return { p, sse: cur, iterations: it + 1, converged: true };
  }
  return { p, sse: cur, iterations: maxIter, converged: false };
}

function initialGuesses(pts, fixed) {
  const sum = summarize(pts);
  const means = sum.map(s => s.mean);
  const [lo, hi] = minMax(means);
  // Direction: least-squares slope of y on x.
  const mx = pts.reduce((a, q) => a + q.x, 0) / pts.length;
  const my = pts.reduce((a, q) => a + q.y, 0) / pts.length;
  let cov = 0;
  for (const q of pts) cov += (q.x - mx) * (q.y - my);
  const sign = cov < 0 ? -1 : 1;
  const B = fixed.bottom ?? lo, T = fixed.top ?? hi;
  const mid = (B + T) / 2;
  let L = (sum[0].x + sum[sum.length - 1].x) / 2;
  for (let i = 0; i + 1 < sum.length; i++) {
    const a = sum[i].mean - mid, b = sum[i + 1].mean - mid;
    if (a === 0) { L = sum[i].x; break; }
    if (a * b < 0) { L = sum[i].x + (sum[i + 1].x - sum[i].x) * (a / (a - b)); break; }
  }
  const span = sum[sum.length - 1].x - sum[0].x || 1;
  const out = [];
  for (const hm of [1, 0.5, 2, 4]) for (const dl of [0, -span / 4, span / 4]) {
    out.push([B, T, L + dl, sign * hm]);
  }
  return out;
}

/**
 * Fit a 4PL curve.
 * @param {number[]} doses  concentrations (> 0, linear scale)
 * @param {(number|number[])[]} responses  one value or an array of replicates per dose
 * @param {{fixTop?: number, fixBottom?: number, fixHill?: number, confidence?: number}} [opts]
 */
export function fit4pl(doses, responses, opts = {}) {
  const pts = toPoints(doses, responses);
  const fixed = {};
  if (opts.fixBottom !== undefined && opts.fixBottom !== null && opts.fixBottom !== '') fixed.bottom = Number(opts.fixBottom);
  if (opts.fixTop !== undefined && opts.fixTop !== null && opts.fixTop !== '') fixed.top = Number(opts.fixTop);
  if (opts.fixHill !== undefined && opts.fixHill !== null && opts.fixHill !== '') fixed.hill = Number(opts.fixHill);
  for (const [k, v] of Object.entries(fixed)) if (!Number.isFinite(v)) throw new Error(`fixed ${k} is not a number`);
  const free = [0, 1, 2, 3].filter(i => !(PARAMS[i] in fixed));
  const nDoses = new Set(pts.map(q => q.dose)).size;
  if (nDoses < 4) throw new Error(`need at least 4 different doses (got ${nDoses})`);
  const n = pts.length;
  const df = n - free.length;
  if (df < 1) throw new Error(`need more data points than fitted parameters (${n} points, ${free.length} parameters)`);
  const ys = pts.map(q => q.y);
  const [yLo, yHi] = minMax(ys);
  if (yHi === yLo) throw new Error('all responses are identical: there is no curve to fit');

  let best = null;
  for (const g of initialGuesses(pts, fixed)) {
    if ('hill' in fixed) g[3] = fixed.hill;
    const r = lm(g, pts, free);
    if (!best || r.sse < best.sse) best = r;
  }
  const p = best.p;
  // The model is symmetric: (B, T, L, h) and (T, B, L, -h) are the same curve. Keep Bottom = lower plateau and
  // Top = upper plateau, so labels read the same for rising and falling curves (only when none of them is fixed).
  if (p[1] < p[0] && !('bottom' in fixed) && !('top' in fixed) && !('hill' in fixed)) { [p[0], p[1]] = [p[1], p[0]]; p[3] = -p[3]; }
  const [bottom, top, logIC50, hill] = p;

  // Covariance of the free parameters.
  const k = free.length;
  const JtJ = Array.from({ length: k }, () => new Array(k).fill(0));
  for (const q of pts) {
    const g = grad(p, q.x);
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) JtJ[a][b] += g[free[a]] * g[free[b]];
  }
  const s2 = best.sse / df;
  const inv = invert(JtJ);
  const conf = opts.confidence ?? 0.95;
  const t = tQuantile(1 - (1 - conf) / 2, df);
  const se = {}, ci = {};
  PARAMS.forEach((name, i) => {
    const a = free.indexOf(i);
    if (a < 0 || !inv) { se[name] = a < 0 ? 0 : NaN; ci[name] = a < 0 ? [p[i], p[i]] : [NaN, NaN]; return; }
    const v = inv[a][a] * s2;
    se[name] = v >= 0 ? Math.sqrt(v) : NaN;
    ci[name] = [p[i] - t * se[name], p[i] + t * se[name]];
  });
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const sst = ys.reduce((a, y) => a + (y - my) ** 2, 0);

  const xs = pts.map(q => q.x);
  const warnings = [];
  if (!('hill' in fixed) && Math.abs(hill) > 10) warnings.push('The Hill slope is extremely steep: the whole transition falls between two tested doses, so the IC50 is only bracketed by them. Add doses in that range or fix the Hill slope.');
  if (!best.converged) warnings.push('The fit did not fully converge; check the data and the result.');
  const [xLo, xHi] = minMax(xs);
  if (logIC50 < xLo || logIC50 > xHi) warnings.push('The IC50 lies outside the tested dose range; it is an extrapolation and its CI is unreliable.');
  if (!inv || !Number.isFinite(se.logIC50)) warnings.push('The confidence interval could not be computed (the fit is ambiguous). Try fixing Top and/or Bottom.');
  else if (se.logIC50 > 1) warnings.push('The IC50 is poorly determined (wide CI). More doses around the midpoint, or fixing Top/Bottom, would help.');

  return {
    model: '4PL',
    direction: hill < 0 ? 'decreasing' : 'increasing',
    label: hill < 0 ? 'IC50' : 'EC50',
    bottom, top, logIC50, hill,
    ic50: Math.pow(10, logIC50),
    ic50CI: [Math.pow(10, ci.logIC50[0]), Math.pow(10, ci.logIC50[1])],
    logIC50CI: ci.logIC50,
    se, ci, fixed,
    confidence: conf,
    tCritical: t,
    sse: best.sse,
    rSquared: sst > 0 ? 1 - best.sse / sst : NaN,
    syx: Math.sqrt(s2),
    n, df, nDoses,
    iterations: best.iterations,
    converged: best.converged,
    warnings,
    predict: x => model(p, x),
    points: pts,
    summary: summarize(pts),
  };
}
