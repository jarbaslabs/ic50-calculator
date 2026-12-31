import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';

const html = readFileSync(new URL('../site/ec50-calculator/index.html', import.meta.url), 'utf8');
const root = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
const sitemap = readFileSync(new URL('../site/sitemap.xml', import.meta.url), 'utf8');

test('EC50 page has SEO basics for "ec50 calculator online"', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /^EC50 Calculator Online/);
  assert.ok(title.length <= 60, `title ${title.length}`);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(desc.length <= 155, `description ${desc.length}`);
  assert.match(desc, /EC50 calculator online/i);
  assert.match(html, /<h1>EC50 Calculator Online<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/ic50\.jarbaslabs\.dev\/ec50-calculator\/"/);
  assert.match(html, /"@type": "WebApplication"/);
  assert.match(html, /"@type": "FAQPage"/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  const faq = ld['@graph'].find(n => n['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 3 && faq.mainEntity.length <= 4);
  assert.match(html, /<!-- Cloudflare Web Analytics/);
  assert.match(html, /<body data-example="ec50">/);
  assert.match(html, /href="\.\.\/style\.css"/);
  assert.match(html, /src="\.\.\/app\.js"/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html), 'no local paths or outside e-mails');
});

test('EC50 page does not claim features the engine lacks', () => {
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1];
  assert.ok(!/EC10|EC90|TIFF|1\/Y|weight/i.test(ld), 'no unsupported claims in JSON-LD');
  assert.ok(!/TIFF/i.test(html));
});

test('root and EC50 pages link to each other; sitemap lists the EC50 page', () => {
  assert.match(root, /href="\/ec50-calculator\/"/);
  assert.match(html, /href="\/"/);
  assert.match(sitemap, /<loc>https:\/\/ic50\.jarbaslabs\.dev\/ec50-calculator\/<\/loc>/);
});

test('every element app.js looks up exists in the EC50 page', () => {
  for (const id of [...app.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1])) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
});

test('the agonist example fits as an EC50 (R² > 0.99, no warnings)', () => {
  const ex = app.match(/const EXAMPLE_EC50 = `([^`]+)`/)[1].replace(/\\t/g, '\t');
  const t = parseTable(ex);
  const f = fit4pl(t.doses, t.responses);
  assert.equal(f.label, 'EC50');
  assert.ok(f.ic50 > 0.05 && f.ic50 < 0.5, `EC50 ${f.ic50}`);
  assert.ok(f.rSquared > 0.99, `R² ${f.rSquared}`);
  assert.equal(f.warnings.length, 0, f.warnings.join(' '));
});

test('app.js picks the example from body data-example', () => {
  assert.match(app, /document\.body\.dataset\.example/);
  assert.match(app, /ec50: EXAMPLE_EC50/);
});
