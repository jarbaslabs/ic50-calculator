// Inverse 4PL: back-calculate concentrations of unknown samples from a fitted standard curve
// (ELISA and other immunoassays). Pure ES module, no dependencies.
//
// Forward model (x = log10(conc)): y = B + (T - B) / (1 + 10^((L - x) * h))
// Inverse:  x = L - log10((T - B) / (y - B) - 1) / h,  defined only when y lies strictly between B and T.

/** Concentration for one signal, or NaN when the signal is not strictly between Bottom and Top. */
export function inverse4pl(p, y) {
  const { bottom: B, top: T, logIC50: L, hill: h } = p;
  if (!Number.isFinite(y) || !h) return NaN;
  const lo = Math.min(B, T), hi = Math.max(B, T);
  if (!(y > lo && y < hi)) return NaN;
  const r = (T - B) / (y - B) - 1;
  if (!(r > 0)) return NaN;
  return Math.pow(10, L - Math.log10(r) / h);
}

/**
 * Back-calculate a list of samples.
 * @param fit  result of fit4pl (needs bottom, top, logIC50, hill, summary)
 * @param samples  [{label, signals:number[]}]
 * @param opts  {dilution?: number} multiplies every concentration (default 1)
 * Each result: {label, signal (mean), conc (in the standards' unit, already times dilution) or NaN, status, note}
 * status: 'ok' | 'extrapolated' (signal inside Bottom..Top, up to FAR x outside the standards' range) |
 *         'below' / 'above' (signal at or beyond the curve's low / high asymptote, or more than FAR x past the
 *         lowest / highest standard: no concentration).
 */
export const FAR = 2;
export function backCalculate(fit, samples, opts = {}) {
  // Plain decimals only (2, 2.5, 1e3): Number() would also take '0x10' (=16), '0b11', '0o7' as valid.
  const raw = opts.dilution;
  if (typeof raw === 'string' && raw.trim() !== '' && !/^\s*\+?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/.test(raw)) throw new Error('dilution factor must be a number greater than 0');
  const dil = raw === undefined || raw === '' ? 1 : Number(raw);
  if (!Number.isFinite(dil) || dil <= 0) throw new Error('dilution factor must be a number greater than 0');
  const doses = fit.summary.map(s => s.dose);
  let cMin = Infinity, cMax = -Infinity;
  for (const d of doses) { if (d < cMin) cMin = d; if (d > cMax) cMax = d; }
  const lo = Math.min(fit.bottom, fit.top), hi = Math.max(fit.bottom, fit.top);
  return samples.map(({ label, signals }) => {
    const ys = signals.filter(Number.isFinite);
    const signal = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : NaN;
    const c = inverse4pl(fit, signal);
    let status, note;
    if (!Number.isFinite(signal)) { status = 'invalid'; note = 'No numeric signal.'; }
    else if (!Number.isFinite(c)) {
      // Which plateau is the low-concentration end: Bottom when the curve rises (hill > 0), Top when it falls
      // (competitive ELISA). A signal beyond that plateau means "below range", beyond the other "above range".
      const sLow = fit.hill > 0 ? fit.bottom : fit.top;
      const lowSide = sLow === lo ? signal <= lo : signal >= hi;
      status = lowSide ? 'below' : 'above';
      note = lowSide
        ? 'Out of range: signal at or beyond the curve\'s low-concentration plateau. Report as below the lowest standard.'
        : 'Out of range: signal at or beyond the curve\'s high-concentration plateau. Dilute the sample and run it again.';
      if (signal > lo && signal < hi) { status = 'invalid'; note = 'Could not invert this signal.'; }
    } else if (c > cMax * FAR || c < cMin / FAR) {
      // Far outside the standards (more than 2x past the last one): the curve shape there is a guess, so no number.
      status = c > cMax ? 'above' : 'below';
      note = status === 'above'
        ? `Out of range: more than ${FAR}x the highest standard, no reliable value. Dilute the sample and run it again.`
        : `Out of range: less than 1/${FAR} of the lowest standard, no reliable value. Report as below the lowest standard.`;
      return { label, signal, n: ys.length, conc: NaN, status, note };
    } else if (c < cMin * (1 - 1e-9) || c > cMax * (1 + 1e-9)) {
      status = 'extrapolated';
      note = c < cMin
        ? 'Out of range: below the lowest standard (extrapolated, not reliable).'
        : 'Out of range: above the highest standard (extrapolated). Dilute the sample and run it again.';
    } else { status = 'ok'; note = 'Within the standard curve.'; }
    const conc = Number.isFinite(c) ? c * dil : NaN;
    // A huge dilution factor can overflow the product: never report 'ok' (or extrapolated) without a value.
    if ((status === 'ok' || status === 'extrapolated') && !Number.isFinite(conc)) { status = 'invalid'; note = 'Concentration overflows (dilution or curve parameters too large).'; }
    return { label, signal, n: ys.length, conc, status, note };
  });
}

/**
 * Parse pasted unknowns. One sample per line: optional label, then one or more signal values (replicates are averaged).
 * Separators: tab, semicolon (decimal comma allowed), comma or spaces.
 */
export const MAX_SAMPLES = 10000;

export function parseSamples(text) {
  const out = [];
  const ignored = [];
  let seen = 0;
  const lines = String(text).split(/\r?\n/);
  if (lines.filter(l => l.trim()).length > MAX_SAMPLES) throw new Error(`too many rows (max ${MAX_SAMPLES} samples)`);
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const first = seen++ === 0;
    let spacesOnly = !/[\t;,]/.test(line);
    let cells;
    if (/[\t;]/.test(line)) cells = line.split(/[\t;]/).map(c => c.trim().replace(/^(-?\d*),(\d+)$/, '$1.$2'));
    // "S1 0,84 0,86": spaces separate and every comma sits between digits, so commas are decimal commas.
    else if (/\s/.test(line.trim()) && /,/.test(line) && !/,(?!\d)|(^|\D),/.test(line.trim()))
    { cells = line.trim().split(/\s+/).map(c => c.replace(/^(-?\d*),(\d+)$/, '$1.$2')); spacesOnly = true; }
    else cells = line.trim().split(/\s*,\s*|\s+/);
    cells = cells.filter(c => c !== '');
    const num = c => /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(c); // unambiguous: no quadratic backtracking on long digit runs
    // Signals are the trailing run of numbers; anything before them is the label ("Sample 3  0.84" works).
    let k = cells.length;
    while (k > 0 && num(cells[k - 1])) k--;
    // Spaces only, "Sample 3 0.84": a short whole number right after a word is part of the name, not a signal
    // (signals are rarely small integers; counts like 12000 stay signals). Tabs/semicolons/commas are unambiguous.
    if (spacesOnly && k > 0 && k < cells.length - 1 && /^[A-Za-z_-]+$/.test(cells[k - 1]) && /^\d{1,3}$/.test(cells[k])) k++;
    const signals = cells.slice(k).map(Number);
    if (!signals.length) { if (!first) ignored.push(i + 1); return; } // first line = header; others are reported
    out.push({ label: cells.slice(0, k).join(' ') || `Sample ${out.length + 1}`, signals, line: i + 1 });
  });
  if (!out.length) throw new Error('no sample signals found: paste one sample per line (optional name, then the signal)');
  // Lines without any number (other than a first header line) are skipped, and listed so the page can say so.
  out.ignored = ignored;
  return out;
}

/**
 * Coefficient of variation of replicate signals, in percent: sample SD (n - 1) / mean x 100.
 * NaN with fewer than 2 finite values or a mean at or below 0 (CV means nothing there).
 * CV_LIMIT is the common ELISA rule of thumb for duplicates (often 15-20%); kits and labs set their own.
 */
export const CV_LIMIT = 20;
export function replicateCV(values) {
  const ys = (values || []).filter(Number.isFinite);
  if (ys.length < 2) return NaN;
  const m = ys.reduce((a, b) => a + b, 0) / ys.length;
  if (!(m > 0)) return NaN;
  const ss = ys.reduce((a, y) => a + (y - m) ** 2, 0);
  return Math.sqrt(ss / (ys.length - 1)) / m * 100;
}
