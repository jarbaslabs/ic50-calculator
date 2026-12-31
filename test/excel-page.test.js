import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const html = read('../site/how-to-calculate-ic50-in-excel/index.html');
const app = read('../site/app.js');
const sitemap = read('../site/sitemap.xml');
const URL_ = 'https://ic50.jarbaslabs.dev/how-to-calculate-ic50-in-excel/';
const check = k => html.match(new RegExp(`data-check="${k}">([^<]+)<`))[1];

// The guide's table, parsed from the page: [conc, signal, log10, %].
const rows = [...html.match(/<table id="excel-example">[\s\S]+?<\/table>/)[0].matchAll(/<tr><td>([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)]
  .map(m => m.slice(1).map(Number));
const ctrl = Number(check('ctrl')), bg = Number(check('bg'));
const conc = rows.map(r => r[0]);
// What Excel holds after Step 2 (full precision, not the rounded display).
const pct = rows.map(r => (r[1] - bg) / (ctrl - bg) * 100);

test('Excel page has SEO basics for "how to calculate ic50 in excel"', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /^How to Calculate IC50 in Excel/);
  assert.ok(title.length <= 60, `title ${title.length}`);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(desc.length <= 155, `description ${desc.length}`);
  assert.match(desc, /how to calculate IC50 in Excel/i);
  assert.match(html, /<h1>How to Calculate IC50 in Excel<\/h1>/);
  assert.match(html, new RegExp(`rel="canonical" href="${URL_}"`));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  const types = ld['@graph'].map(n => n['@type']);
  assert.deepEqual(types.sort(), ['FAQPage', 'HowTo']);
  const faq = ld['@graph'].find(n => n['@type'] === 'FAQPage');
  assert.equal(faq.mainEntity.length, 4);
  assert.match(html, /<!-- Cloudflare Web Analytics/);
  assert.match(html, /<body data-example="excel">/);
  assert.match(html, /src="\.\.\/app\.js"/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html), 'no local paths or outside e-mails');
  assert.ok(!/TIFF|EC10|EC90|1\/Y|weighted fit|multiple curves/i.test(html), 'no unsupported claims');
});

test('the guide table is consistent: log10 column and rounded % column', () => {
  assert.equal(rows.length, 8);
  rows.forEach((r, i) => {
    assert.ok(Math.abs(Math.log10(r[0]) - r[2]) < 0.0006, `log row ${i}`);
    assert.equal(r[3].toFixed(1), pct[i].toFixed(1), `% row ${i}`);
  });
});

test('the IC50 the page cites matches the app engine (fit4pl) on the same data', () => {
  const f = fit4pl(conc, pct);
  assert.equal(f.label, 'IC50');
  assert.equal(f.warnings.length, 0, f.warnings.join(' '));
  assert.equal(f.ic50.toFixed(2), check('ic50'));
  assert.equal(f.logIC50.toFixed(3), check('logic50'));
  assert.equal(f.hill.toFixed(2), check('hill'));
  assert.equal(f.top.toFixed(1), check('top'));
  assert.equal(f.bottom.toFixed(1), check('bottom'));
  // The Excel sheet of Step 4 evaluated at the engine's best fit gives the engine's SSE (same model, same objective).
  const E = conc.map(c => f.bottom + (f.top - f.bottom) / (1 + 10 ** ((f.logIC50 - Math.log10(c)) * f.hill)));
  const sumxmy2 = pct.reduce((s, d, i) => s + (d - E[i]) ** 2, 0);
  assert.ok(Math.abs(sumxmy2 - f.sse) < 1e-9);
  assert.ok(Math.abs(f.sse - 2.2) < 0.1, `SSE ${f.sse}`);
});

test('the Step 3 interpolation number matches the formula (rows 5 and 6, and MATCH)', () => {
  const D = rows.map(r => r[3]), C = rows.map(r => Math.log10(r[0]));
  const k = D.findLastIndex(v => v >= 50); // MATCH(50, D2:D9, -1) on descending data, 0-based
  assert.equal(k + 2, 5, 'bracketing rows are 5 and 6');
  const ic = 10 ** (C[k] + (50 - D[k]) * (C[k + 1] - C[k]) / (D[k + 1] - D[k]));
  assert.equal(`${ic.toFixed(2)} µM`, check('interp'));
});

test('the embedded calculator example is the guide data and gives the cited IC50 and CI', () => {
  const ex = app.match(/const EXAMPLE_EXCEL = `([^`]+)`/)[1].replace(/\\t/g, '\t');
  const t = parseTable(ex);
  assert.deepEqual(t.doses, conc);
  const f = fit4pl(t.doses, t.responses);
  assert.equal(f.ic50.toFixed(2), check('ic50'));
  const [lo, hi] = check('ci').split(' to ').map(Number);
  assert.equal(f.ic50CI[0].toFixed(2), lo.toFixed(2));
  assert.equal(f.ic50CI[1].toFixed(2), hi.toFixed(2));
  assert.match(app, /excel: EXAMPLE_EXCEL/);
});

test('every element app.js looks up exists in the Excel page', () => {
  for (const id of [...app.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1])) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids');
});

test('existing pages link to the guide; sitemap lists it', () => {
  for (const p of ['../site/index.html', '../site/ec50-calculator/index.html', '../site/4pl-calculator/index.html'])
    assert.match(read(p), /href="\/how-to-calculate-ic50-in-excel\/"/, p);
  assert.match(html, /href="\/"/);
  assert.match(sitemap, new RegExp(`<loc>${URL_}</loc>`));
});
