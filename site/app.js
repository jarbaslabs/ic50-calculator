import { fit4pl } from './lib/fit4pl.js';
import { parseTable } from './lib/parse.js';
import { renderSVG, resultsTable, methodsText, PRESETS } from './lib/plot.js';
import { setPngDpi } from './lib/pngdpi.js';
import { toJa } from './lib/messages-ja.js';

// /ja/ shows errors and warnings in Japanese; the English pages are unchanged.
const tr = document.documentElement.lang === 'ja' ? toJa : m => m;

const $ = id => document.getElementById(id);
let lastFit = null;

// Illustrative example: made-up triplicate numbers (not real lab data), IC50 near 0.27 µM.
const EXAMPLE = `Conc (µM)\tRep1\tRep2\tRep3
0.001\t101.2\t98.4\t99.7
0.003\t97.9\t100.8\t99.1
0.01\t98.6\t96.2\t100.3
0.03\t92.4\t95.1\t90.8
0.1\t76.3\t73.9\t79.2
0.3\t47.8\t44.1\t49.5
1\t20.6\t23.4\t18.9
3\t8.1\t6.7\t9.6
10\t3.2\t1.9\t4.4
30\t1.1\t0.4\t2.3`;

// Illustrative agonist example for /ec50-calculator/: made-up numbers, rising response, EC50 near 0.12 µM.
const EXAMPLE_EC50 = `Conc (µM)\tRep1\tRep2\tRep3
0.001\t3.6\t1.7\t2.9
0.003\t2.4\t4.5\t3.9
0.01\t8.6\t6.5\t8.9
0.03\t18.3\t20.5\t19.0
0.1\t46.7\t44.1\t45.8
0.3\t71.0\t73.1\t73.9
1\t90.4\t88.0\t89.7
3\t94.7\t96.5\t94.3
10\t98.3\t96.9\t96.0
30\t97.1\t98.3\t98.9`;

// Example for /how-to-calculate-ic50-in-excel/: the same 8 made-up points as the guide's table, normalized to % of control
// from the raw signals there (control 49000, background 2000) and rounded to 0.1. IC50 near 0.91 µM.
const EXAMPLE_EXCEL = `Conc (µM)\tResponse (%)
0.01\t99.3
0.03\t97.7
0.1\t91.7
0.3\t77.1
1\t48.3
3\t20.0
10\t6.2
30\t2.5`;

// Example for /hill-slope/: made-up numbers (not real lab data), a steep inhibitor curve, Hill slope near -2.2, IC50 near 0.3 µM.
const EXAMPLE_HILL = `Conc (µM)\tRep1\tRep2\tRep3
0.01\t99.1\t96.3\t98.5
0.03\t96.5\t99.2\t96.9
0.1\t91.8\t88.8\t90.9
0.2\t68.1\t71.1\t71.6
0.3\t51.4\t48.2\t50.9
0.5\t24.3\t27.2\t24.8
1\t9.8\t7.3\t8.8
3\t2.0\t4.0\t1.1
10\t2.9\t1.3\t3.2`;

// Pages pick their example with <body data-example="ec50">; the root page uses the IC50 one.
const EXAMPLES = { ic50: EXAMPLE, ec50: EXAMPLE_EC50, excel: EXAMPLE_EXCEL, hill: EXAMPLE_HILL };
const pageExample = EXAMPLES[document.body.dataset.example] || EXAMPLE;
// The page names the midpoint: the EC50 page says EC50, every other page IC50, whatever the slope's sign (a rising
// % inhibition curve is still an IC50).
const pageLabel = document.body.dataset.example === 'ec50' ? 'EC50' : 'IC50';

for (const [k, p] of Object.entries(PRESETS)) {
  const o = document.createElement('option'); o.value = k; o.textContent = p.label; $('preset').append(o);
}

function showError(msg) {
  $('error').textContent = msg; $('error').hidden = !msg;
}

function figOpts() {
  return {
    preset: $('preset').value, font: $('font').value, errorBars: $('errorBars').value,
    showReplicates: $('pointsMode').value === 'reps', xLabel: $('xLabel').value, yLabel: $('yLabel').value,
    unit: $('unit').value.trim(), title: $('title').value.trim(), yMin: $('yMin').value.trim(), yMax: $('yMax').value.trim(),
    showIC50: $('showIC50').checked,
  };
}

function drawFigure() {
  if (!lastFit) return;
  $('figure').innerHTML = renderSVG(lastFit, figOpts());
}

function run() {
  showError('');
  try {
    const t = parseTable($('data').value);
    if (t.unit) { $('unit').value = t.unit; $('xLabel').value = t.header[0]; }
    // Zero-dose controls cannot sit on a log axis: leave them out of the fit and say so (as the 4PL page does).
    const keep = t.doses.map(d => d !== 0); // only zeros: a negative dose still errors in fit4pl
    const zeros = keep.filter(k => !k).length;
    lastFit = fit4pl(t.doses.filter((_, i) => keep[i]), t.responses.filter((_, i) => keep[i]), { fixTop: $('fixTop').value.trim(), fixBottom: $('fixBottom').value.trim(), fixHill: $('fixHill').value.trim() });
    lastFit.label = pageLabel;
    lastFit.warnings.unshift(...t.warnings);
    if (zeros) lastFit.warnings.push(`${zeros} zero-dose row${zeros > 1 ? 's' : ''} left out of the fit (no place on a log axis); use ${zeros > 1 ? 'them' : 'it'} to normalize instead.`);
  } catch (e) {
    lastFit = null; $('out').hidden = true; $('figpanel').hidden = true;
    showError(tr(e.message)); return;
  }
  const rows = resultsTable(lastFit, $('unit').value.trim());
  const tb = $('results').tBodies[0]; tb.innerHTML = '';
  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    r.forEach(c => { const cell = document.createElement(i ? 'td' : 'th'); cell.textContent = c; tr.append(cell); });
    tb.append(tr);
  });
  $('warnings').innerHTML = '';
  for (const w of lastFit.warnings) { const li = document.createElement('li'); li.textContent = tr(w); $('warnings').append(li); }
  $('methods').textContent = methodsText(lastFit);
  $('out').hidden = false; $('figpanel').hidden = false;
  drawFigure();
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); $('copied').textContent = tr('Copied.'); }
  catch { $('copied').textContent = tr('Copy failed: select the text and copy it by hand.'); }
  setTimeout(() => { $('copied').textContent = ''; }, 2500);
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function fileBase() { return (lastFit?.label || 'ic50').toLowerCase() + '-curve'; }

async function downloadPng(dpi) {
  if (!lastFit) return;
  const o = figOpts();
  const svg = renderSVG(lastFit, o);
  const p = PRESETS[o.preset];
  const w = Math.round(p.widthMm / 25.4 * dpi), h = Math.round(p.heightMm / 25.4 * dpi);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(url);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const fixed = setPngDpi(new Uint8Array(await blob.arrayBuffer()), dpi);
  download(new Blob([fixed], { type: 'image/png' }), `${fileBase()}-${dpi}dpi.png`);
}

$('example').addEventListener('click', () => {
  $('data').value = pageExample; $('fixTop').value = ''; $('fixBottom').value = ''; $('fixHill').value = ''; run();
});
$('fit').addEventListener('click', run);
// Pasting data fits right away (one click less); typing still waits for "Fit curve".
$('data').addEventListener('paste', () => setTimeout(run, 0));
$('copyTable').addEventListener('click', () => lastFit && copy(resultsTable(lastFit, $('unit').value.trim()).map(r => r.join('\t')).join('\n')));
$('copyMethods').addEventListener('click', () => lastFit && copy(methodsText(lastFit)));
$('dlSvg').addEventListener('click', () => lastFit && download(new Blob([renderSVG(lastFit, figOpts())], { type: 'image/svg+xml' }), `${fileBase()}.svg`));
$('dlPng').addEventListener('click', () => downloadPng(300));
$('dlPng600').addEventListener('click', () => downloadPng(600));
for (const id of ['preset', 'font', 'errorBars', 'pointsMode', 'xLabel', 'yLabel', 'unit', 'title', 'yMin', 'yMax', 'showIC50']) {
  $(id).addEventListener('input', drawFigure);
  $(id).addEventListener('change', drawFigure);
}
