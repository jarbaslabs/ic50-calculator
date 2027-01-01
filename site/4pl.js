// /4pl-calculator/: ELISA standard curve (4PL fit) + back-calculation of unknown samples (inverse 4PL).
// Separate from app.js so the IC50 and EC50 pages stay untouched; reuses the same engine and plot code.
import { fit4pl } from './lib/fit4pl.js';
import { parseTable, safeCell } from './lib/parse.js';
import { renderSVG, formatNumber } from './lib/plot.js';
import { backCalculate, parseSamples, replicateCV, CV_LIMIT } from './lib/inverse4pl.js';

const $ = id => document.getElementById(id);
let lastFit = null;

// Illustrative sandwich ELISA standard curve: made-up duplicate ODs (not real lab data), 0 to 1000 pg/mL.
const EXAMPLE_STD = `Conc (pg/mL)\tOD1\tOD2
0\t0.048\t0.052
15.6\t0.124\t0.122
31.25\t0.221\t0.225
62.5\t0.446\t0.435
125\t0.827\t0.859
250\t1.469\t1.388
500\t1.925\t2.096
1000\t2.536\t2.266`;

// Illustrative unknowns: two in range, one just below the lowest standard (extrapolated), one far above the top standard, one saturated.
const EXAMPLE_SAMPLES = `Sample\tOD1\tOD2
S1\t0.612\t0.598
S2\t1.734\t1.802
S3\t0.112\t0.108
S4\t2.71\t2.69
S5\t3.4\t3.5`;

// Example for /elisa-standard-curve-calculator/: the same made-up standards, serum samples run at 1:2 (dilution 2),
// one in-range pair with poor duplicates (CV over 20%), one below the lowest standard and one above the top.
const EXAMPLE_ELISA_SAMPLES = `Sample\tOD1\tOD2
Serum 1\t0.612\t0.598
Serum 2\t1.105\t1.142
Serum 3\t0.402\t0.288
Serum 4\t0.112\t0.108
Serum 5\t2.71\t2.69`;

// Pages pick their example with <body data-example="elisa">; /4pl-calculator/ uses the default one.
const EXAMPLES = { elisa: { std: EXAMPLE_STD, samples: EXAMPLE_ELISA_SAMPLES, dilution: '2' } };
const pageExample = EXAMPLES[document.body.dataset.example] || { std: EXAMPLE_STD, samples: EXAMPLE_SAMPLES, dilution: '1' };

const pct = v => `${formatNumber(v, 3)}%`;

function showError(id, msg) { $(id).textContent = msg; $(id).hidden = !msg; }

function unit() { return $('unit').value.trim(); }

function fitCurve() {
  showError('error', '');
  lastFit = null;
  try {
    const t = parseTable($('data').value);
    if (t.header && t.header[0]) { const m = t.header[0].match(/\(([^()]+)\)/); if (m) $('unit').value = m[1]; }
    // Blank / zero standards cannot sit on a log axis: leave them out of the fit and say so.
    const keep = t.doses.map(d => d > 0);
    const blanks = t.responses.filter((_, i) => !keep[i]).flat().filter(Number.isFinite);
    lastFit = fit4pl(t.doses.filter((_, i) => keep[i]), t.responses.filter((_, i) => keep[i]));
    lastFit.blankMean = blanks.length ? blanks.reduce((a, b) => a + b, 0) / blanks.length : null;
    // Replicate %CV per standard (blank included), shown under the parameters; over CV_LIMIT is flagged.
    lastFit.stdCV = t.doses.map((d, i) => ({ dose: d, cv: replicateCV(t.responses[i]) })).filter(s => Number.isFinite(s.cv));
  } catch (e) {
    $('out').hidden = true; $('unknowns').hidden = true; showError('error', e.message); return;
  }
  const f = lastFit, u = unit() ? ` (${unit()})` : '';
  const ci = n => 'hill' === n || 'top' === n || 'bottom' === n ? `${formatNumber(f.ci[n][0])} to ${formatNumber(f.ci[n][1])}` : '';
  const rows = [
    // Bottom is always the lower plateau (engine keeps Bottom < Top). Rising curve (sandwich ELISA): Bottom is the
    // signal at zero. Falling curve (competitive ELISA): Bottom is the signal at saturation, Top the signal at zero.
    [f.hill > 0 ? 'Bottom (signal at zero)' : 'Bottom (signal at saturation)', formatNumber(f.bottom), ci('bottom')],
    [f.hill > 0 ? 'Top (signal at saturation)' : 'Top (signal at zero)', formatNumber(f.top), ci('top')],
    [`EC50 / inflection point${u}`, formatNumber(f.ic50), `${formatNumber(f.ic50CI[0])} to ${formatNumber(f.ic50CI[1])}`],
    ['Hill slope', formatNumber(f.hill), ci('hill')],
    ['R²', formatNumber(f.rSquared, 4), ''],
    ['Standards used (points)', `${f.nDoses} (${f.n})`, ''],
  ];
  const tb = $('params').tBodies[0]; tb.innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    r.forEach((c, i) => { const cell = document.createElement(i ? 'td' : 'th'); cell.textContent = c; tr.append(cell); });
    tb.append(tr);
  }
  $('blankNote').textContent = f.blankMean === null ? '' :
    `Zero-concentration standard (blank) left out of the fit (no place on a log axis); its mean signal is ${formatNumber(f.blankMean)}.`;
  if (f.stdCV.length) {
    const worst = f.stdCV.reduce((a, b) => (b.cv > a.cv ? b : a));
    const high = f.stdCV.filter(s => s.cv > CV_LIMIT);
    $('blankNote').textContent += `${f.blankMean === null ? '' : ' '}Replicate CV of the standards: highest ${pct(worst.cv)} (at ${formatNumber(worst.dose)}).` +
      (high.length ? ` Over ${CV_LIMIT}% (a common rule of thumb) at: ${high.map(s => formatNumber(s.dose)).join(', ')}.` : '');
  }
  $('warnings').innerHTML = '';
  for (const w of f.warnings) { const li = document.createElement('li'); li.textContent = w.replace(/IC50/g, 'EC50'); $('warnings').append(li); }
  $('figure').innerHTML = renderSVG(f, {
    preset: 'onehalf', errorBars: 'sd', xLabel: `Concentration${u}`, yLabel: $('yLabel').value || 'Signal (OD)', unit: unit(), showIC50: true,
  });
  $('out').hidden = false; $('unknowns').hidden = false;
  if ($('samples').value.trim()) calc();
}

function calc() {
  showError('sampleError', '');
  if (!lastFit) { showError('sampleError', 'Fit the standard curve first.'); return; }
  let res, parsed;
  try { parsed = parseSamples($('samples').value); res = backCalculate(lastFit, parsed, { dilution: $('dilution').value.trim() }); }
  catch (e) { $('sampleResults').hidden = true; showError('sampleError', e.message); return; }
  const u = unit() ? ` (${unit()})` : '';
  $('concHead').textContent = `Concentration${u}`;
  const tb = $('sampleResults').tBodies[0]; tb.innerHTML = '';
  const cvs = parsed.map(s => replicateCV(s.signals));
  res.forEach((r, i) => {
    const cv = cvs[i];
    const tr = document.createElement('tr');
    if (r.status !== 'ok' || cv > CV_LIMIT) tr.className = 'flag';
    const conc = Number.isFinite(r.conc) ? (r.status === 'extrapolated' ? `${formatNumber(r.conc)} *` : formatNumber(r.conc))
      : r.status === 'below' ? '< range' : r.status === 'above' ? '> range' : 'n/a';
    const cvNote = !Number.isFinite(cv) ? '' : cv > CV_LIMIT
      ? ` Replicate CV ${pct(cv)}: over ${CV_LIMIT}% (rule of thumb), check the wells or rerun.` : ` Replicate CV ${pct(cv)}.`;
    const status = cv > CV_LIMIT ? `${cvNote.trim()} ${r.note}` : r.note + cvNote;
    for (const c of [r.label, formatNumber(r.signal), conc, status]) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
    tb.append(tr);
  });
  $('sampleResults').hidden = false;
  // Lines with no number are skipped: say so next to the table instead of dropping them silently.
  let note = document.getElementById('ignoredNote'); // created here: the page HTML has no slot for it
  if (!note) {
    note = document.createElement('p'); note.id = 'ignoredNote'; note.setAttribute('role', 'status');
    $('sampleResults').after(note);
  }
  const ig = parsed.ignored || [];
  note.textContent = ig.length ? `${ig.length} line${ig.length > 1 ? 's' : ''} ignored (no number found): line${ig.length > 1 ? 's' : ''} ${ig.slice(0, 10).join(', ')}${ig.length > 10 ? ', ...' : ''}.` : '';
  note.hidden = !ig.length;
  $('copySamples').onclick = () => copy([['Sample', 'Mean signal', safeCell(`Concentration${u}`), 'Replicate CV (%)', 'Status'], ...res.map((r, i) => [safeCell(r.label), r.signal, Number.isFinite(r.conc) ? r.conc : '', Number.isFinite(cvs[i]) ? cvs[i] : '', r.note])].map(r => r.join('\t')).join('\n'));
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); $('copied').textContent = 'Copied.'; }
  catch { $('copied').textContent = 'Copy failed: select the table and copy it by hand.'; }
  setTimeout(() => { $('copied').textContent = ''; }, 2500);
}

$('example').addEventListener('click', () => {
  $('data').value = pageExample.std; $('samples').value = pageExample.samples; $('dilution').value = pageExample.dilution; fitCurve();
});
// Fit as soon as the standards are pasted (and back-calculate when samples are pasted): paste is the only step.
$('data').addEventListener('paste', () => setTimeout(fitCurve, 0));
$('samples').addEventListener('paste', () => setTimeout(() => { if (lastFit) calc(); }, 0));
$('fit').addEventListener('click', fitCurve);
$('calc').addEventListener('click', calc);
