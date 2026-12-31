// /elisa-standard-curve-calculator/: landing for "elisa standard curve calculator" / "elisa 4pl" (autocomplete 30/12/2026).
// Same engine and script as /4pl-calculator/ (site/4pl.js), its own example (serum at 1:2) and replicate %CV.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';
import { backCalculate, parseSamples, replicateCV, CV_LIMIT } from '../src/inverse4pl.js';

const read = p => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
const html = read('elisa-standard-curve-calculator/index.html');
const js = read('4pl.js');
const ex = name => js.match(new RegExp(`const ${name} = \`([^\`]+)\``))[1].replace(/\\t/g, '\t');
const URL_ = 'https://ic50.jarbaslabs.dev/elisa-standard-curve-calculator/';

test('ELISA page: title, H1, description, canonical, JSON-LD, script and analytics placeholder', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.equal(title, 'ELISA Standard Curve Calculator (4PL, Free, No Sign-up)');
  assert.ok(title.length <= 60);
  assert.match(html, /<h1>ELISA Standard Curve Calculator \(4PL\)<\/h1>/);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(desc.length <= 160, `description ${desc.length}`);
  assert.match(desc, /ELISA standard curve calculator/i);
  assert.match(html, new RegExp(`rel="canonical" href="${URL_}"`));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  assert.deepEqual(ld['@graph'].map(n => n['@type']), ['WebApplication', 'FAQPage']);
  assert.equal(ld['@graph'][0].url, URL_);
  assert.ok(ld['@graph'][1].mainEntity.length >= 4);
  assert.match(html, /<body data-example="elisa">/);
  assert.match(html, /src="\.\.\/4pl\.js"/);
  assert.match(html, /<!-- Cloudflare Web Analytics: replace TOKEN[\s\S]*?-->/);
  for (const id of new Set([...js.matchAll(/\$\('([A-Za-z0-9]+)'\)/g)].map(m => m[1]))) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  // honest: never promises what the engine does not do
  assert.doesNotMatch(html.replace(/<h3>What it does not do[\s\S]*?<\/p>/, ''), /5PL|5-parameter|multiple plates|several plates/i);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html), 'no local paths or outside e-mails');
});

test('every other page links the ELISA page in its footer; sitemaps and llms.txt list it', () => {
  for (const p of ['index.html', 'ec50-calculator/index.html', '4pl-calculator/index.html', 'graphpad-prism-alternative/index.html',
    'hill-slope/index.html', 'how-to-calculate-ic50-in-excel/index.html']) {
    const h = read(p);
    assert.ok(h.slice(h.indexOf('<footer'), h.indexOf('</footer>')).includes('href="/elisa-standard-curve-calculator/"'), p);
  }
  // sitemap-entry.xml exists only in the deploy copy; checked only when present.
  for (const p of ['sitemap.xml', 'sitemap-entry.xml']) {
    if (!existsSync(new URL('../site/' + p, import.meta.url))) continue;
    assert.ok(read(p).includes(`<loc>${URL_}</loc>`), p);
  }
  assert.ok(read('llms.txt').includes(URL_));
});

test('replicateCV: sample SD over mean in percent; NaN for a single value or a mean <= 0', () => {
  assert.ok(Math.abs(replicateCV([0.402, 0.288]) - 23.37) < 0.01);
  assert.ok(Math.abs(replicateCV([1, 2, 3]) - 50) < 1e-9);
  assert.equal(replicateCV([0.5, 0.5]), 0);
  assert.ok(Number.isNaN(replicateCV([0.5])));
  assert.ok(Number.isNaN(replicateCV([0.5, NaN])));
  assert.ok(Number.isNaN(replicateCV([-0.1, 0.1])));
  assert.equal(CV_LIMIT, 20);
});

test('ELISA example: serum at 1:2 back-calculates, one pair over 20% CV, one extrapolated, one above range', () => {
  const t = parseTable(ex('EXAMPLE_STD'));
  const keep = t.doses.map(d => d > 0);
  const f = fit4pl(t.doses.filter((_, i) => keep[i]), t.responses.filter((_, i) => keep[i]));
  const s = parseSamples(ex('EXAMPLE_ELISA_SAMPLES'));
  const one = backCalculate(f, s), two = backCalculate(f, s, { dilution: '2' });
  assert.deepEqual(two.map(r => r.status), ['ok', 'ok', 'ok', 'extrapolated', 'above']);
  assert.ok(Math.abs(two[0].conc - 2 * one[0].conc) < 1e-9, 'dilution factor multiplies');
  const cvs = s.map(x => replicateCV(x.signals));
  assert.deepEqual(cvs.map(c => c > CV_LIMIT), [false, false, true, false, false]);
  for (let i = 0; i < t.doses.length; i++) assert.ok(replicateCV(t.responses[i]) < CV_LIMIT, `standard ${t.doses[i]}`);
  assert.match(js, /dilution: '2'/);
});

test('4pl.js keeps safeCell on copied labels and auto-fits on paste', () => {
  assert.match(js, /safeCell\(r\.label\)/);
  assert.match(js, /\$\('data'\)\.addEventListener\('paste'/);
});

// Design 31/12 13:40: short intro so the example button rises toward the fold on iPhone.
import { readFileSync as _rf } from 'node:fs';
import { test as _t } from 'node:test';
import _assert from 'node:assert/strict';
_t('ELISA and 4PL ledes stay short (<= 200 chars of text)', () => {
  for (const f of ['site/elisa-standard-curve-calculator/index.html', 'site/4pl-calculator/index.html']) {
    const html = _rf(new URL('../' + f, import.meta.url), 'utf8');
    const m = html.match(/<p class="lede">([\s\S]*?)<\/p>/);
    const text = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    _assert.ok(text.length <= 200, `${f}: ${text.length}`);
  }
});
_t('flagged CV reason comes first in the status cell', () => {
  const js = _rf(new URL('../site/4pl.js', import.meta.url), 'utf8');
  _assert.match(js, /cv > CV_LIMIT \? `\$\{cvNote\.trim\(\)\} \$\{r\.note\}`/);
});
_t('example button comes before the optional unit field (above the fold on iPhone)', () => {
  for (const f of ['site/elisa-standard-curve-calculator/index.html', 'site/4pl-calculator/index.html']) {
    const html = _rf(new URL('../' + f, import.meta.url), 'utf8');
    _assert.ok(html.indexOf('id="example"') < html.indexOf('id="unit"'), f);
  }
});
