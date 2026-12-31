import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
const html = read('graphpad-prism-alternative/index.html');
const app = read('app.js');
const sitemap = read('sitemap.xml');
const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);

test('Prism alternative page has SEO basics for "graphpad prism alternative online"', () => {
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /^Free GraphPad Prism Alternative Online/);
  assert.ok(title.length <= 60, `title ${title.length}`);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(desc.length <= 155, `description ${desc.length}`);
  assert.match(desc, /GraphPad Prism alternative online/i);
  assert.match(html, /<h1>Free GraphPad Prism Alternative Online<\/h1>/);
  assert.match(html, /rel="canonical" href="https:\/\/ic50\.jarbaslabs\.dev\/graphpad-prism-alternative\/"/);
  assert.match(html, /<!-- Cloudflare Web Analytics/);
  assert.match(html, /href="\.\.\/style\.css"/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html), 'no local paths or outside e-mails');
});

test('FAQPage schema with the four questions, and the trademark disclaimer', () => {
  const faq = ld['@graph'].find(n => n['@type'] === 'FAQPage');
  const qs = faq.mainEntity.map(q => q.name).join(' | ');
  for (const q of [/free/i, /leave the browser/i, /cite/i, /different from GraphPad Prism/i]) assert.match(qs, q);
  assert.ok(ld['@graph'].some(n => n['@type'] === 'WebApplication'));
  assert.match(html, /GraphPad Prism is a trademark of GraphPad Software \/ Dotmatics\. Not affiliated\./);
});

test('the real IC50 calculator is on the page (every id app.js uses, same script)', () => {
  assert.match(html, /<script type="module" src="\.\.\/app\.js"><\/script>/);
  for (const id of [...app.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1])) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  assert.ok(html.indexOf('id="data"') < html.indexOf('id="compare"'), 'calculator comes before the comparison');
});

test('no promises the engine cannot keep; Prism price has its source and date', () => {
  assert.ok(!/TIFF export/i.test(html));
  assert.ok(!/multiple curves/i.test(html));
  assert.ok(!/\bpro\b plan|pricing|upgrade/i.test(html), 'no paid plan of ours');
  assert.ok(!/EC10|EC90|TIFF|1\/Y|weight|ANOVA/i.test(JSON.stringify(ld['@graph'][0])), 'no unsupported claims in WebApplication');
  // every "not" feature row says No on our side
  for (const f of ['Several curves on one graph', 'TIFF files', 'Weighted fits', 'EC10 to EC90', 'ANOVA', 'Saved projects']) {
    const row = html.match(new RegExp(`<tr><th scope="row">${f}[^<]*</th><td>([^<]*)`));
    assert.ok(row, `row ${f}`); assert.match(row[1], /^No\b/, f);
  }
  assert.match(html, /US\$265 per year, or US\$50 per month/);
  assert.doesNotMatch(html, /US\$530 per year \(corporate\)/);
  assert.match(html, /US\$50 per month/);
  assert.match(html, /as listed on graphpad\.com on Dec 30, 2026/);
  assert.match(html, /href="https:\/\/www\.graphpad\.com\/how-to-buy\/"/);
  for (const alt of [/drc/, /curve_fit/, /AAT Bioquest/]) assert.match(html, alt);
});

test('the other pages link to it and the sitemap lists it', () => {
  for (const p of ['index.html', 'ec50-calculator/index.html', '4pl-calculator/index.html']) assert.match(read(p), /href="\/graphpad-prism-alternative\/"/, p);
  assert.match(sitemap, /<loc>https:\/\/ic50\.jarbaslabs\.dev\/graphpad-prism-alternative\/<\/loc>/);
});
