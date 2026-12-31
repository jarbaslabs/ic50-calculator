import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl, model } from '../src/fit4pl.js';
import { inverse4pl, backCalculate, parseSamples } from '../src/inverse4pl.js';

const html = readFileSync(new URL('../site/4pl-calculator/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../site/4pl.js', import.meta.url), 'utf8');
const root = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const ec50 = readFileSync(new URL('../site/ec50-calculator/index.html', import.meta.url), 'utf8');
const sitemap = readFileSync(new URL('../site/sitemap.xml', import.meta.url), 'utf8');
const ex = name => js.match(new RegExp(`const ${name} = \`([^\`]+)\``))[1].replace(/\\t/g, "\t");

function fitExample() {
  const t = parseTable(ex('EXAMPLE_STD'));
  const keep = t.doses.map(d => d > 0);
  return fit4pl(t.doses.filter((_, i) => keep[i]), t.responses.filter((_, i) => keep[i]));
}

test('4PL page has SEO basics for "4pl calculator online" / ELISA standard curve', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1].replace(/\\t/g, "\t");
  assert.match(title, /^4PL Calculator Online/);
  assert.match(title, /ELISA Standard Curve/);
  assert.ok(title.length <= 60, `title ${title.length}`);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1].replace(/\\t/g, "\t");
  assert.ok(desc.length <= 160, `description ${desc.length}`);
  assert.match(desc, /4PL calculator online/i);
  assert.match(html, /<h1>4PL Calculator Online: ELISA Standard Curve<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/ic50\.jarbaslabs\.dev\/4pl-calculator\/"/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  const types = ld['@graph'].map(n => n['@type']);
  assert.deepEqual(types, ['WebApplication', 'FAQPage']);
  assert.ok(ld['@graph'][1].mainEntity.length >= 3);
  assert.match(html, /<!-- Cloudflare Web Analytics: replace TOKEN[\s\S]*?-->/);
  assert.match(html, /src="\.\.\/4pl\.js"/);
  assert.match(html, /href="\.\.\/style\.css"/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html + js), 'no local paths or outside e-mails');
});

test('4PL page does not claim features that do not exist', () => {
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1].replace(/\\t/g, "\t");
  assert.ok(!/5PL|1\/Y|weight|multiple curves|plates/i.test(ld), 'no unsupported claims in JSON-LD');
  // In the body they appear only in the "does not do" paragraph.
  const notDo = html.match(/What it does not do \(yet\)<\/h3>\s*<p>([^<]+)<\/p>/)[1].replace(/\\t/g, "\t");
  for (const w of ['1/Y²', '5-parameter']) assert.ok(notDo.includes(w));
  assert.equal((html.match(/5-parameter|1\/Y²/g) || []).length, 2);
});

test('pages link both ways; sitemap lists the 4PL page', () => {
  assert.match(html, /href="\/"/);
  assert.match(html, /href="\/ec50-calculator\/"/);
  assert.match(root, /href="\/4pl-calculator\/"/);
  assert.match(ec50, /href="\/4pl-calculator\/"/);
  assert.match(sitemap, /<loc>https:\/\/ic50\.jarbaslabs\.dev\/4pl-calculator\/<\/loc>/);
});

test('every element 4pl.js looks up exists in the page', () => {
  const ids = [...js.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1]);
  assert.ok(ids.length > 10);
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
});

test('the ELISA example fits a rising 4PL with R² > 0.99 and no warnings', () => {
  const t = parseTable(ex('EXAMPLE_STD'));
  assert.equal(t.doses.length, 8);
  assert.ok(t.doses.includes(0), 'example has a blank');
  const f = fitExample();
  assert.equal(f.nDoses, 7);
  assert.ok(f.hill > 0, 'rising curve');
  assert.ok(f.rSquared > 0.99, `R² ${f.rSquared}`);
  assert.ok(f.ic50 > 100 && f.ic50 < 600, `EC50 ${f.ic50}`);
  assert.ok(f.bottom > 0 && f.bottom < 0.15 && f.top > 2.3 && f.top < 3.5, `B ${f.bottom} T ${f.top}`);
  assert.equal(f.warnings.length, 0, f.warnings.join(' '));
});

test('inverse 4PL round-trips for rising and falling curves', () => {
  for (const p of [{ bottom: 0.05, top: 2.8, logIC50: Math.log10(250), hill: 1.3 }, { bottom: 2.1, top: 0.1, logIC50: 1.2, hill: -0.8 },
    { bottom: 100, top: 0, logIC50: -0.5, hill: -1 }]) {
    for (const c of [0.01, 0.3, 1, 17, 250, 900]) {
      const y = model([p.bottom, p.top, p.logIC50, p.hill], Math.log10(c));
      if (Math.abs(y - p.bottom) < 1e-9 || Math.abs(y - p.top) < 1e-9) continue;
      const back = inverse4pl(p, y);
      assert.ok(Math.abs(back - c) / c < 1e-6, `${c} -> ${back}`);
    }
  }
  const p = { bottom: 0.05, top: 2.8, logIC50: 2, hill: 1 };
  for (const y of [0.05, 0.01, 2.8, 3, NaN]) assert.ok(Number.isNaN(inverse4pl(p, y)), `y ${y}`);
});

test('back-calculation flags out-of-range samples and applies the dilution', () => {
  const f = fitExample();
  const res = backCalculate(f, parseSamples(ex('EXAMPLE_SAMPLES')));
  const by = Object.fromEntries(res.map(r => [r.label, r]));
  assert.equal(res.length, 5);
  assert.equal(by.S1.status, 'ok'); assert.equal(by.S2.status, 'ok');
  assert.ok(by.S1.conc > 62.5 && by.S1.conc < 250, `S1 ${by.S1.conc}`);
  assert.ok(Math.abs(by.S1.signal - 0.605) < 1e-9, 'replicates averaged');
  assert.equal(by.S3.status, 'extrapolated'); assert.ok(by.S3.conc < 15.6);
  assert.match(by.S3.note, /Out of range: below the lowest standard/);
  assert.equal(by.S4.status, 'above'); assert.ok(Number.isNaN(by.S4.conc)); // ~4x the top standard: no number
  assert.match(by.S4.note, /more than 2x the highest standard/);
  assert.equal(by.S5.status, 'above'); assert.ok(Number.isNaN(by.S5.conc));
  assert.match(by.S5.note, /^Out of range/);
  const low = backCalculate(f, [{ label: 'x', signals: [0.001] }])[0];
  assert.equal(low.status, 'below'); assert.ok(Number.isNaN(low.conc));
  const d = backCalculate(f, [{ label: 'S1', signals: [0.612, 0.598] }], { dilution: '10' })[0];
  assert.ok(Math.abs(d.conc - by.S1.conc * 10) < 1e-6);
  // Every standard's fitted signal comes back as its own concentration, within range.
  for (const s of f.summary) {
    const r = backCalculate(f, [{ label: 's', signals: [f.predict(s.x)] }])[0];
    assert.equal(r.status, 'ok'); assert.ok(Math.abs(r.conc - s.dose) / s.dose < 1e-6);
  }
  assert.throws(() => backCalculate(f, [], { dilution: '0' }), /dilution/);
});

test('sample parser: labels, replicates, decimal comma, headers', () => {
  const s = parseSamples('Sample\tOD\nWell A1\t0,5\t0,7\n0.9\nB2, 1.1, 1.3\n');
  assert.deepEqual(s.map(x => x.label), ['Well A1', 'Sample 2', 'B2']);
  assert.deepEqual(s[0].signals, [0.5, 0.7]);
  assert.deepEqual(s[2].signals, [1.1, 1.3]);
  assert.throws(() => parseSamples('just text'), /no sample signals/);
});

// The build check for dist/4pl-calculator/index.html lives in test/build.test.js: two test files running build.js
// in parallel race on rm dist/.

test('decreasing curve (competitive ELISA): plateau flags follow concentration, not signal', () => {
  const fit = { bottom: 0.1, top: 2, logIC50: 2, hill: -1, summary: [{ dose: 1 }, { dose: 1000 }] };
  const [hiSig, loSig] = backCalculate(fit, [{ label: 'a', signals: [2.5] }, { label: 'b', signals: [0.05] }]);
  assert.equal(hiSig.status, 'below'); // high signal = little analyte on a falling curve
  assert.equal(loSig.status, 'above');
  const up = backCalculate({ ...fit, hill: 1 }, [{ label: 'a', signals: [2.5] }, { label: 'b', signals: [0.05] }]);
  assert.deepEqual(up.map(r => r.status), ['above', 'below']);
});

test('space-separated samples with decimal commas', () => {
  assert.deepEqual(parseSamples('S1 0,84 0,86')[0].signals, [0.84, 0.86]);
  assert.deepEqual(parseSamples('S1, 0.84, 0.86')[0].signals, [0.84, 0.86]);
  assert.deepEqual(parseSamples('S1,0.84,0.86')[0].signals, [0.84, 0.86]);
});

test('far outside the standards (more than 2x) gives no number; up to 2x stays extrapolated', () => {
  const fit = { bottom: 0, top: 1, logIC50: 2, hill: 1, summary: [{ dose: 10 }, { dose: 1000 }] };
  const y = c => 1 / (1 + Math.pow(10, 2 - Math.log10(c))); // forward 4PL, so inverse gives c back
  const [a, b, c, d, e] = backCalculate(fit, [1999, 2001, 5.01, 4.99, 1000].map(x => ({ label: String(x), signals: [y(x)] })));
  assert.equal(a.status, 'extrapolated'); assert.ok(Math.abs(a.conc - 1999) < 1e-6);
  assert.equal(b.status, 'above'); assert.ok(Number.isNaN(b.conc)); assert.match(b.note, /Dilute/);
  assert.equal(c.status, 'extrapolated');
  assert.equal(d.status, 'below'); assert.ok(Number.isNaN(d.conc)); assert.match(d.note, /below the lowest standard/);
  assert.equal(e.status, 'ok');
  // Decreasing curve (competitive ELISA): same rule, by concentration.
  const dec = { ...fit, hill: -1 };
  const yd = x => 1 / (1 + Math.pow(10, (2 - Math.log10(x)) * -1));
  const [f2, g2] = backCalculate(dec, [3000, 3].map(x => ({ label: 'x', signals: [yd(x)] })));
  assert.equal(f2.status, 'above'); assert.equal(g2.status, 'below');
  // Dilution does not change the decision (it is about the curve, not the reported value).
  assert.equal(backCalculate(fit, [{ label: 'x', signals: [y(1999)] }], { dilution: 10 })[0].status, 'extrapolated');
});
