// The two API operations (fit, interpolate), with strict input checks. Reuses src/fit4pl.js and src/inverse4pl.js as is.
import { fit4pl } from '../src/fit4pl.js';
import { backCalculate } from '../src/inverse4pl.js';

// Free Workers plan: ~10 ms CPU per request. A normal 4PL fit costs ~0.015 ms per point (400 points ~6 ms on an M-class
// CPU); pathological data (pure noise, steps) can hit the 500-iteration cap at any size. 400 points covers any single
// curve (a full 384-well plate) with margin. Inverting samples is cheap (~1 us each).
export const MAX_POINTS = 400;
export const MAX_SAMPLES = 2000;
export const MAX_REPLICATES = 20;
export const MAX_NAME = 100;

export class InputError extends Error {}
const bad = (m) => { throw new InputError(m); };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function optNum(a, key) {
  if (a[key] === undefined || a[key] === null) return undefined;
  if (!isNum(a[key])) bad(`${key} must be a finite number`);
  return a[key];
}

/** Checks doses/responses (no strings, no NaN/Infinity, at most MAX_POINTS values). null marks a missing value: a null
 * replicate is dropped, and a dose whose responses are all null is dropped. Returns the cleaned data and what was dropped. */
export function checkCurveData(a) {
  const { doses, responses } = a;
  if (!Array.isArray(doses) || !Array.isArray(responses)) bad('doses and responses must be arrays of numbers');
  if (doses.length !== responses.length) bad('doses and responses must have the same length');
  if (doses.length > MAX_POINTS) bad(`too many doses (max ${MAX_POINTS} per call)`);
  const NUM = 'must be a finite number; use null for a missing value (NaN, "NA" and strings are not accepted)';
  let total = 0, dropped = 0;
  const outD = [], outR = [];
  doses.forEach((d, i) => {
    if (!isNum(d)) bad(`doses[${i}] must be a finite number`);
    if (d <= 0) bad(`doses[${i}] must be greater than 0 (log scale); leave zero-dose controls out`);
    const r = responses[i];
    if (Array.isArray(r)) {
      if (!r.length || r.length > MAX_REPLICATES) bad(`responses[${i}] must have 1 to ${MAX_REPLICATES} replicates`);
      r.forEach((y, j) => { if (y !== null && !isNum(y)) bad(`responses[${i}][${j}] ${NUM}`); });
      const kept = r.filter((y) => y !== null);
      dropped += r.length - kept.length;
      total += kept.length;
      if (kept.length) { outD.push(d); outR.push(kept); }
    } else if (r === null) { dropped += 1; }
    else { if (!isNum(r)) bad(`responses[${i}] ${NUM}, or an array of replicates`); total += 1; outD.push(d); outR.push(r); }
  });
  if (total > MAX_POINTS) bad(`too many data points (max ${MAX_POINTS} per call)`);
  return { doses: outD, responses: outR, dropped };
}

function runFit(a) {
  const { doses, responses, dropped } = checkCurveData(a);
  const opts = { fixBottom: optNum(a, 'fix_bottom'), fixTop: optNum(a, 'fix_top'), fixHill: optNum(a, 'fix_hill') };
  if (opts.fixHill === 0) bad('fix_hill must not be 0');
  let f;
  try { f = fit4pl(doses, responses, opts); }
  catch (e) { bad(String(e.message || 'fit failed')); }
  if (dropped) f.warnings = [...f.warnings, `${dropped} missing value${dropped > 1 ? 's' : ''} (null) left out of the fit.`];
  return f;
}

const fin = (v) => (Number.isFinite(v) ? v : null);

export function fitDoseResponse(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) bad('arguments must be an object');
  if (a.label !== undefined && a.label !== null && a.label !== 'IC50' && a.label !== 'EC50') bad('label must be "IC50" or "EC50"');
  const f = runFit(a);
  return {
    model: '4PL (variable slope): y = bottom + (top - bottom) / (1 + 10^((logIC50 - log10(dose)) * hill))',
    label: a.label || f.label, direction: f.direction,
    bottom: fin(f.bottom), top: fin(f.top), ic50: fin(f.ic50), logIC50: fin(f.logIC50), hill: fin(f.hill),
    ic50_ci95: f.ic50CI.map(fin), logIC50_ci95: f.logIC50CI.map(fin),
    se: Object.fromEntries(Object.entries(f.se).map(([k, v]) => [k, fin(v)])),
    fixed: f.fixed,
    r_squared: fin(f.rSquared), sy_x: fin(f.syx), n: f.n, df: f.df, n_doses: f.nDoses,
    converged: f.converged, iterations: f.iterations, warnings: f.warnings,
    note: 'IC50/EC50 is in the same unit as the doses. label follows the slope (falling = IC50, rising = EC50) unless you pass label, e.g. IC50 for a rising % inhibition curve. CI from the asymptotic SE of logIC50 times t(0.975, df).',
  };
}

function curveFromParams(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) bad('curve must be an object {bottom, top, hill, ic50 or logIC50}');
  for (const k of ['bottom', 'top', 'hill']) if (!isNum(c[k])) bad(`curve.${k} must be a finite number`);
  if (c.hill === 0) bad('curve.hill must not be 0');
  let L;
  if (c.logIC50 !== undefined) { if (!isNum(c.logIC50)) bad('curve.logIC50 must be a finite number'); L = c.logIC50; }
  else if (c.ic50 !== undefined) { if (!isNum(c.ic50) || c.ic50 <= 0) bad('curve.ic50 must be a number greater than 0'); L = Math.log10(c.ic50); }
  else bad('curve needs ic50 or logIC50');
  let range = null;
  if (c.standard_range !== undefined) {
    const r = c.standard_range;
    if (!Array.isArray(r) || r.length !== 2 || !r.every(isNum) || !(r[0] > 0) || !(r[1] >= r[0])) bad('curve.standard_range must be [lowest, highest] standard concentration, both > 0');
    range = r;
  }
  // backCalculate reads the standards' range from summary[].dose; without a range nothing is flagged as extrapolated.
  const summary = range ? [{ dose: range[0] }, { dose: range[1] }] : [{ dose: 0 }, { dose: Infinity }];
  return { fit: { bottom: c.bottom, top: c.top, logIC50: L, hill: c.hill, summary }, range, source: 'parameters' };
}

function cleanName(v, i) {
  if (v === undefined || v === null) return `Sample ${i + 1}`;
  if (typeof v !== 'string') bad(`samples[${i}].name must be a string`);
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, MAX_NAME);
}

export function interpolateSamples(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) bad('arguments must be an object');
  let curve;
  if (a.curve !== undefined) curve = curveFromParams(a.curve);
  else if (a.doses !== undefined) {
    const f = runFit(a);
    curve = { fit: f, range: [f.summary[0].dose, f.summary[f.summary.length - 1].dose], source: 'fitted from standards', warnings: f.warnings, r_squared: f.rSquared };
  } else bad('give either curve {bottom, top, hill, ic50} or standards as doses[] and responses[]');
  const { samples } = a;
  if (!Array.isArray(samples) || !samples.length) bad('samples must be a non-empty array of {name, y}');
  if (samples.length > MAX_SAMPLES) bad(`too many samples (max ${MAX_SAMPLES} per call)`);
  const dil = a.dilution === undefined || a.dilution === null ? 1 : a.dilution;
  if (!isNum(dil) || dil <= 0) bad('dilution must be a number greater than 0');
  const list = samples.map((s, i) => {
    if (!s || typeof s !== 'object' || Array.isArray(s)) bad(`samples[${i}] must be an object {name, y}`);
    const ys = Array.isArray(s.y) ? s.y : [s.y];
    if (!ys.length || ys.length > MAX_REPLICATES) bad(`samples[${i}].y must have 1 to ${MAX_REPLICATES} values`);
    ys.forEach((y) => { if (!isNum(y)) bad(`samples[${i}].y must be a finite number or an array of them`); });
    let d = dil;
    if (s.dilution !== undefined && s.dilution !== null) { if (!isNum(s.dilution) || s.dilution <= 0) bad(`samples[${i}].dilution must be a number greater than 0`); d = s.dilution; }
    return { label: cleanName(s.name, i), signals: ys, dilution: d };
  });
  const counts = { ok: 0, extrapolated: 0, below: 0, above: 0, invalid: 0 };
  const results = list.map((s) => {
    const [r] = backCalculate(curve.fit, [s], { dilution: s.dilution });
    let note = r.note;
    // Huge dilution or curve parameters can overflow the product to Infinity: never report "ok" with no value.
    if ((r.status === 'ok' || r.status === 'extrapolated') && !Number.isFinite(r.conc)) { r.status = 'invalid'; note = 'Concentration overflows (dilution or curve parameters too large).'; }
    else if (!curve.range && r.status === 'ok') note = 'Inside the curve; standards range not given, so extrapolation was not checked.';
    counts[r.status] = (counts[r.status] || 0) + 1;
    return { name: r.label, signal: fin(r.signal), n: r.n, dilution: s.dilution, concentration: fin(r.conc), status: r.status, note };
  });
  const f = curve.fit;
  return {
    curve: { source: curve.source, bottom: fin(f.bottom), top: fin(f.top), ic50: fin(Math.pow(10, f.logIC50)), logIC50: fin(f.logIC50), hill: fin(f.hill), standard_range: curve.range, ...(curve.r_squared !== undefined ? { r_squared: fin(curve.r_squared), warnings: curve.warnings } : {}) },
    counts, results,
    note: 'concentration = inverse 4PL of the mean signal, times dilution, in the standards\' unit; null when the signal is at or beyond a plateau or the value would be more than 2x past the highest (or under half the lowest) standard. status: ok | extrapolated | below | above | invalid.',
  };
}

const num = { type: 'number' };
const curveData = {
  doses: { type: 'array', items: { type: 'number', exclusiveMinimum: 0 }, maxItems: MAX_POINTS, description: 'Concentrations on a linear scale (> 0, any unit). One entry per row; leave zero-dose controls out.' },
  responses: { type: 'array', maxItems: MAX_POINTS, items: { oneOf: [num, { type: 'null' }, { type: 'array', items: { oneOf: [num, { type: 'null' }] }, maxItems: MAX_REPLICATES }] }, description: 'One response per dose, or an array of replicates per dose. null = missing value (left out); NaN is not valid JSON.' },
};
const fixes = {
  fix_bottom: { type: 'number', description: 'Optional: fix Bottom (e.g. 0 for normalized data)' },
  fix_top: { type: 'number', description: 'Optional: fix Top (e.g. 100 for % of control)' },
  fix_hill: { type: 'number', description: 'Optional: fix the Hill slope (e.g. -1 for a standard inhibition curve)' },
};

export const TOOLS = [
  {
    name: 'fit_dose_response',
    title: 'Fit a 4PL dose-response curve (IC50 / EC50)',
    description: `Fits ONE dose-response curve with the four-parameter logistic (4PL, variable slope) model by least squares on every replicate. Returns bottom, top, IC50/EC50 (dose units), logIC50, Hill slope, 95% CI of the IC50, standard errors, R², n and warnings (extrapolated IC50, steep slope, wide CI). Optional: fix bottom, top or Hill slope. Only 4PL: no 5PL, no global/shared fits, one curve per call, max ${MAX_POINTS} points. Validated against the R package drc (ryegrass LL.4).`,
    inputSchema: { type: 'object', properties: { ...curveData, ...fixes, label: { type: 'string', enum: ['IC50', 'EC50'], description: 'Optional: name of the midpoint in the output. Default follows the slope (falling = IC50, rising = EC50); pass IC50 for a rising % inhibition curve.' } }, required: ['doses', 'responses'] },
    annotations: { title: 'Fit a 4PL dose-response curve', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: fitDoseResponse,
  },
  {
    name: 'interpolate_samples',
    title: 'Back-calculate sample concentrations from a 4PL standard curve',
    description: `Inverse 4PL for ELISA-style standard curves: gives the concentration of each unknown sample from its signal (replicates averaged), times a dilution factor. Give either the curve parameters (bottom, top, hill, ic50 or logIC50, optional standard_range) or the standards as doses[] and responses[] (fitted first with 4PL). Flags samples outside the curve (below/above a plateau, or more than 2x past the standards: no value) or slightly outside the standards (extrapolated). One curve per call, max ${MAX_SAMPLES} samples.`,
    inputSchema: {
      type: 'object',
      properties: {
        curve: { type: 'object', description: 'Fitted 4PL parameters (alternative to doses/responses).', properties: { bottom: num, top: num, hill: num, ic50: { type: 'number', exclusiveMinimum: 0 }, logIC50: num, standard_range: { type: 'array', items: num, minItems: 2, maxItems: 2, description: '[lowest, highest] standard concentration, to flag extrapolation' } }, required: ['bottom', 'top', 'hill'] },
        ...curveData, ...fixes,
        samples: { type: 'array', maxItems: MAX_SAMPLES, items: { type: 'object', properties: { name: { type: 'string', maxLength: MAX_NAME }, y: { oneOf: [num, { type: 'array', items: num, maxItems: MAX_REPLICATES }] }, dilution: { type: 'number', exclusiveMinimum: 0 } }, required: ['y'] }, description: 'Unknown samples: name and signal (or replicate signals); optional per-sample dilution.' },
        dilution: { type: 'number', exclusiveMinimum: 0, description: 'Dilution factor applied to every sample (default 1).' },
      },
      required: ['samples'],
    },
    annotations: { title: 'Back-calculate samples (inverse 4PL)', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: interpolateSamples,
  },
];
export const publicTools = TOOLS.map(({ run, ...t }) => t);
