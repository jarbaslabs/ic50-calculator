// SVG dose-response figure, sized in millimetres for journals. Pure ES module (string output).

export const PRESETS = {
  single: { label: 'Single column (85 mm)', widthMm: 85, heightMm: 65, fontPt: 7 },
  onehalf: { label: '1.5 column (120 mm)', widthMm: 120, heightMm: 85, fontPt: 8 },
  double: { label: 'Double column (180 mm)', widthMm: 180, heightMm: 110, fontPt: 8 },
  slide: { label: 'Slide / poster (254 mm)', widthMm: 254, heightMm: 160, fontPt: 18 },
};

const PT_PER_MM = 72 / 25.4;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = v => Math.round(v * 100) / 100;

function niceStep(range, target) {
  const raw = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
}

export function formatNumber(v, sig = 3) {
  if (!Number.isFinite(v)) return 'n/a';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(sig - 1).replace('e', '×10^').replace('^+', '^');
  return Number(v.toPrecision(sig)).toString();
}

export function renderSVG(fit, o = {}) {
  const preset = PRESETS[o.preset] || PRESETS.single;
  const widthMm = o.widthMm || preset.widthMm;
  const heightMm = o.heightMm || preset.heightMm;
  const fs = o.fontPt || preset.fontPt;
  const font = o.font || 'Arial, Helvetica, sans-serif';
  const color = o.color || '#000000';
  const errorBars = o.errorBars || 'sd';
  const W = widthMm * PT_PER_MM, H = heightMm * PT_PER_MM;
  const lw = Math.max(0.5, fs / 9);
  const ml = fs * 5.2, mr = fs * 1.5, mt = (o.title ? fs * 2.4 : fs * 1.2), mb = fs * 4.2;
  const pw = W - ml - mr, ph = H - mt - mb;

  const sum = fit.summary;
  const xs = sum.map(s => s.x);
  let xLo = Infinity, xHi = -Infinity;
  for (const x of xs) { if (x < xLo) xLo = x; if (x > xHi) xHi = x; }
  let xmin = Math.floor(xLo - 0.25), xmax = Math.ceil(xHi + 0.25);
  if (xmax - xmin < 1) xmax = xmin + 1;
  const yvals = [];
  for (const s of sum) {
    const e = errorBars === 'sem' ? s.sem : errorBars === 'sd' ? s.sd : 0;
    yvals.push(s.mean - e, s.mean + e);
    if (o.showReplicates) for (const v of s.values) yvals.push(v);
  }
  yvals.push(fit.bottom, fit.top);
  let ymin = Infinity, ymax = -Infinity;
  for (const v of yvals) { if (v < ymin) ymin = v; if (v > ymax) ymax = v; }
  if (o.yMin !== undefined && o.yMin !== '') ymin = Number(o.yMin);
  if (o.yMax !== undefined && o.yMax !== '') ymax = Number(o.yMax);
  const step = niceStep((ymax - ymin) || 1, 5);
  ymin = Math.floor(ymin / step) * step; ymax = Math.ceil(ymax / step) * step;
  if (ymax === ymin) ymax = ymin + step;

  // Y ticks by integer index, capped: with huge values (1e20) y += step can stop changing y and loop forever.
  const yTicks = [];
  for (let i = 0; i <= 50; i++) { const y = ymin + i * step; if (!(y <= ymax + step / 1e6)) break; yTicks.push(y); }
  const X = x => ml + (x - xmin) / (xmax - xmin) * pw;
  const Y = y => mt + ph - (y - ymin) / (ymax - ymin) * ph;
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${r2(W)} ${r2(H)}" font-family="${esc(font)}" font-size="${fs}" role="img" aria-label="${esc(o.title || 'Dose-response curve')}">`);
  out.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
  if (o.title) out.push(`<text x="${r2(ml + pw / 2)}" y="${r2(fs * 1.3)}" text-anchor="middle" font-weight="bold">${esc(o.title)}</text>`);
  // Axes
  out.push(`<g stroke="#000" stroke-width="${r2(lw)}" fill="none" stroke-linecap="square">`);
  out.push(`<line x1="${r2(ml)}" y1="${r2(mt + ph)}" x2="${r2(ml + pw)}" y2="${r2(mt + ph)}"/>`);
  out.push(`<line x1="${r2(ml)}" y1="${r2(mt)}" x2="${r2(ml)}" y2="${r2(mt + ph)}"/>`);
  const tick = fs * 0.5;
  for (let d = xmin; d <= xmax; d++) {
    out.push(`<line x1="${r2(X(d))}" y1="${r2(mt + ph)}" x2="${r2(X(d))}" y2="${r2(mt + ph + tick)}"/>`);
    if (d < xmax) for (let m = 2; m <= 9; m++) {
      const xm = X(d + Math.log10(m));
      out.push(`<line x1="${r2(xm)}" y1="${r2(mt + ph)}" x2="${r2(xm)}" y2="${r2(mt + ph + tick * 0.55)}"/>`);
    }
  }
  for (const y of yTicks) {
    out.push(`<line x1="${r2(ml - tick)}" y1="${r2(Y(y))}" x2="${r2(ml)}" y2="${r2(Y(y))}"/>`);
  }
  out.push(`</g>`);
  // Tick labels: decades as 10^n
  out.push(`<g fill="#000">`);
  for (let d = xmin; d <= xmax; d++) {
    const tx = r2(X(d)), ty = r2(mt + ph + tick + fs * 1.1);
    out.push(`<text x="${tx}" y="${ty}" text-anchor="middle">10<tspan dy="${r2(-fs * 0.4)}" font-size="${r2(fs * 0.72)}">${d < 0 ? '−' + -d : d}</tspan></text>`);
  }
  for (const y of yTicks) {
    out.push(`<text x="${r2(ml - tick - fs * 0.3)}" y="${r2(Y(y) + fs * 0.35)}" text-anchor="end">${esc(formatNumber(Math.round(y / step) * step, 4))}</text>`);
  }
  out.push(`<text x="${r2(ml + pw / 2)}" y="${r2(H - fs * 0.8)}" text-anchor="middle">${esc(o.xLabel || 'Concentration')}</text>`);
  out.push(`<text transform="translate(${r2(fs * 1.3)} ${r2(mt + ph / 2)}) rotate(-90)" text-anchor="middle">${esc(o.yLabel || 'Response')}</text>`);
  out.push(`</g>`);
  // Clip to plot area
  out.push(`<defs><clipPath id="plotarea"><rect x="${r2(ml)}" y="${r2(mt)}" width="${r2(pw)}" height="${r2(ph)}"/></clipPath></defs>`);
  // Fitted curve
  const N = 200; let d = '';
  for (let i = 0; i <= N; i++) {
    const x = xmin + (xmax - xmin) * i / N;
    d += (i ? 'L' : 'M') + r2(X(x)) + ' ' + r2(Y(fit.predict(x)));
  }
  out.push(`<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="${r2(lw * 1.4)}" clip-path="url(#plotarea)"/>`);
  // IC50 marker
  if (o.showIC50 !== false && fit.logIC50 >= xmin && fit.logIC50 <= xmax) {
    const yHalf = (fit.top + fit.bottom) / 2;
    out.push(`<g stroke="#666" stroke-width="${r2(lw * 0.8)}" stroke-dasharray="${r2(fs * 0.4)} ${r2(fs * 0.3)}" fill="none" clip-path="url(#plotarea)">`);
    out.push(`<line x1="${r2(X(fit.logIC50))}" y1="${r2(Y(yHalf))}" x2="${r2(X(fit.logIC50))}" y2="${r2(mt + ph)}"/>`);
    out.push(`<line x1="${r2(ml)}" y1="${r2(Y(yHalf))}" x2="${r2(X(fit.logIC50))}" y2="${r2(Y(yHalf))}"/>`);
    out.push(`</g>`);
    const lbl = `${fit.label} = ${formatNumber(fit.ic50)}${o.unit ? ' ' + o.unit : ''}`;
    const right = X(fit.logIC50) < ml + pw * 0.6;
    out.push(`<text x="${r2(X(fit.logIC50) + (right ? fs * 0.5 : -fs * 0.5))}" y="${r2(Y(yHalf) - fs * 0.5)}" text-anchor="${right ? 'start' : 'end'}" fill="#000">${esc(lbl)}</text>`);
  }
  // Points
  const pr = fs * 0.32;
  out.push(`<g stroke="${esc(color)}" stroke-width="${r2(lw)}" fill="${esc(color)}">`);
  for (const s of sum) {
    const e = errorBars === 'sem' ? s.sem : errorBars === 'sd' ? s.sd : 0;
    if (e > 0) {
      const cx = r2(X(s.x)), cap = fs * 0.35;
      out.push(`<line x1="${cx}" y1="${r2(Y(s.mean - e))}" x2="${cx}" y2="${r2(Y(s.mean + e))}"/>`);
      out.push(`<line x1="${r2(X(s.x) - cap)}" y1="${r2(Y(s.mean + e))}" x2="${r2(X(s.x) + cap)}" y2="${r2(Y(s.mean + e))}"/>`);
      out.push(`<line x1="${r2(X(s.x) - cap)}" y1="${r2(Y(s.mean - e))}" x2="${r2(X(s.x) + cap)}" y2="${r2(Y(s.mean - e))}"/>`);
    }
    if (o.showReplicates) for (const v of s.values) out.push(`<circle cx="${r2(X(s.x))}" cy="${r2(Y(v))}" r="${r2(pr * 0.6)}" fill="none"/>`);
    else out.push(`<circle cx="${r2(X(s.x))}" cy="${r2(Y(s.mean))}" r="${r2(pr)}"/>`);
  }
  out.push(`</g></svg>`);
  return out.join('\n');
}

export function resultsTable(fit, unit = '') {
  // The unit is typed by the user: a tab or line break in it would split the copied TSV and start a new cell there.
  const u = unit ? ` (${String(unit).replace(/[\t\r\n]/g, ' ')})` : '';
  const ci = (a, b) => `${formatNumber(a)} to ${formatNumber(b)}`;
  const rows = [
    ['Parameter', 'Value', `${Math.round(fit.confidence * 100)}% CI`],
    [`${fit.label}${u}`, formatNumber(fit.ic50), ci(fit.ic50CI[0], fit.ic50CI[1])],
    [`log${fit.label}`, formatNumber(fit.logIC50, 4), ci(fit.logIC50CI[0], fit.logIC50CI[1])],
    ['Hill slope', formatNumber(fit.hill), 'fixed' in fit && 'hill' in fit.fixed ? 'fixed' : ci(fit.ci.hill[0], fit.ci.hill[1])],
    ['Top', formatNumber(fit.top), 'top' in fit.fixed ? 'fixed' : ci(fit.ci.top[0], fit.ci.top[1])],
    ['Bottom', formatNumber(fit.bottom), 'bottom' in fit.fixed ? 'fixed' : ci(fit.ci.bottom[0], fit.ci.bottom[1])],
    ['R²', formatNumber(fit.rSquared, 4), ''],
    ['Points (doses)', `${fit.n} (${fit.nDoses})`, ''],
    ['Degrees of freedom', String(fit.df), ''],
  ];
  return rows;
}

export function methodsText(fit) {
  const fx = Object.keys(fit.fixed).map(k => `${k === 'hill' ? 'Hill slope' : k[0].toUpperCase() + k.slice(1)} = ${fit.fixed[k]}`);
  return `Dose-response data were fitted by nonlinear least squares (Levenberg-Marquardt) to a four-parameter logistic model, ` +
    `Y = Bottom + (Top − Bottom)/(1 + 10^((LogIC50 − X)·HillSlope)), with X = log10(concentration)` +
    (fx.length ? `, constraining ${fx.join(' and ')}` : '') +
    `, using all ${fit.n} replicate values. The ${Math.round(fit.confidence * 100)}% confidence interval of the ${fit.label} was computed from the asymptotic standard error of log${fit.label} ` +
    `(t distribution, ${fit.df} degrees of freedom) and back-transformed. Analysis: IC50 Calculator by Jarbas Labs (ic50.jarbaslabs.dev).`;
}
