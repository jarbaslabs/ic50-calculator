import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';

const read = p => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
const html = read('hill-slope/index.html');
const app = read('app.js');
const sitemap = read('sitemap.xml');
// sitemap-entry.xml exists only in the deploy copy (line for the jarbaslabs.dev root sitemap).
const entryUrl = new URL('../site/sitemap-entry.xml', import.meta.url);
const entry = existsSync(entryUrl) ? readFileSync(entryUrl, 'utf8') : null;
const others = ['index.html', 'ec50-calculator/index.html', '4pl-calculator/index.html', 'graphpad-prism-alternative/index.html', 'how-to-calculate-ic50-in-excel/index.html'];

test('Hill slope page has SEO basics for "hill slope" / "hill coefficient calculator"', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /^Hill Slope Calculator/);
  assert.match(title, /Hill Coefficient/i);
  assert.ok(title.length <= 60, `title ${title.length}`);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(desc.length <= 155, `description ${desc.length}`);
  assert.match(desc, /hill slope calculator/i);
  assert.match(html, /<h1>Hill Slope Calculator<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/ic50\.jarbaslabs\.dev\/hill-slope\/"/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  assert.ok(ld['@graph'].some(n => n['@type'] === 'WebApplication'));
  const faq = ld['@graph'].find(n => n['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 3 && faq.mainEntity.length <= 5);
  assert.match(html, /<!-- Cloudflare Web Analytics/);
  assert.match(html, /<body data-example="hill">/);
  assert.match(html, /href="\.\.\/style\.css"/);
  assert.match(html, /src="\.\.\/app\.js"/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html), 'no local paths or outside e-mails');
});

test('Hill slope page explains sign, steepness, fixing and the cooperativity caveat', () => {
  assert.match(html, /negative<\/strong> Hill slope/);
  assert.match(html, /\|h\| &gt; 1/);
  assert.match(html, /\|h\| &lt; 1/);
  assert.match(html, /Fix h = 1 or leave it free/);
  assert.match(html, /not automatically cooperativity/);
});

test('Hill slope page does not claim features the engine lacks', () => {
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1];
  assert.ok(!/EC10|EC90|TIFF|1\/Y|weight|multiple curves/i.test(ld), 'no unsupported claims in JSON-LD');
  assert.ok(!/TIFF|1\/Y|EC10|EC90/i.test(html));
});

test('the 5 other pages link to /hill-slope/; sitemaps list it', () => {
  for (const p of others) assert.match(read(p), /href="\/hill-slope\/"/, p);
  assert.match(html, /href="\/"/);
  assert.match(sitemap, /<loc>https:\/\/ic50\.jarbaslabs\.dev\/hill-slope\/<\/loc>/);
  if (entry !== null) assert.match(entry, /<loc>https:\/\/ic50\.jarbaslabs\.dev\/hill-slope\/<\/loc>/);
});

test('every element app.js looks up exists in the Hill slope page', () => {
  for (const id of [...app.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1])) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
});

test('the steep example fits with Hill near -2.2 and fixing h=-1 visibly worsens it', () => {
  assert.match(app, /hill: EXAMPLE_HILL/);
  const ex = app.match(/const EXAMPLE_HILL = `([^`]+)`/)[1].replace(/\\t/g, '\t');
  const t = parseTable(ex);
  const f = fit4pl(t.doses, t.responses);
  assert.equal(f.label, 'IC50');
  assert.ok(f.hill < -1.9 && f.hill > -2.5, `hill ${f.hill}`);
  assert.ok(f.ic50 > 0.2 && f.ic50 < 0.4, `IC50 ${f.ic50}`);
  assert.ok(f.rSquared > 0.99, `R² ${f.rSquared}`);
  assert.equal(f.warnings.length, 0, f.warnings.join(' '));
  const g = fit4pl(t.doses, t.responses, { fixHill: -1 });
  assert.ok(g.rSquared < 0.98 && g.rSquared > 0.9, `fixed R² ${g.rSquared}`);
});
