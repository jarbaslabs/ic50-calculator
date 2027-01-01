// /ja/: Japanese IC50 page ("ic50 計算", "ic50 計算 サイト", "ic50 計算 ソフト", "ic50 計算 prism"), same app.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';

const read = p => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
const ja = read('ja/index.html'), root = read('index.html'), app = read('app.js'), css = read('style.css');

test('Japanese page: lang ja, keyword in title/H1, canonical, description', () => {
  assert.match(ja, /<html lang="ja">/);
  const title = ja.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /^IC50 計算サイト/);
  assert.match(ja, /<h1>IC50 計算サイト<span class="nw">（無料・登録不要）<\/span><\/h1>/);
  assert.equal((ja.match(/<h1[\s>]/g) || []).length, 1);
  const desc = ja.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.match(desc, /IC50/); assert.match(desc, /計算/);
  assert.ok(desc.length <= 160, `description ${desc.length}`);
  assert.match(ja, /<link rel="canonical" href="https:\/\/ic50\.jarbaslabs\.dev\/ja\/">/);
  assert.match(ja, /<!-- Cloudflare Web Analytics:/);
  assert.match(ja, /<a class="mark" href="\/ja\/"><img src="\/favicon.svg" alt="" width="24" height="24">IC50 Calculator<\/a>/);
  assert.match(ja, /<ul class="trust"[^>]*>[\s\S]*<code>drc<\/code>[\s\S]*github\.com\/jarbaslabs\/ic50-calculator[\s\S]*<\/ul>/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(ja), 'no local paths or outside e-mails');
});

test('hreflang is reciprocal between / and /ja/ with x-default on /', () => {
  for (const h of [root, ja]) {
    assert.match(h, /<link rel="alternate" hreflang="ja" href="https:\/\/ic50\.jarbaslabs\.dev\/ja\/">/);
    assert.match(h, /<link rel="alternate" hreflang="en" href="https:\/\/ic50\.jarbaslabs\.dev\/">/);
    assert.match(h, /<link rel="alternate" hreflang="x-default" href="https:\/\/ic50\.jarbaslabs\.dev\/">/);
  }
  const rootFooter = root.slice(root.indexOf('<footer'), root.indexOf('</footer>'));
  const jaFooter = ja.slice(ja.indexOf('<footer'), ja.indexOf('</footer>'));
  assert.match(rootFooter, /<a href="\/ja\/" hreflang="ja" lang="ja">日本語<\/a>/);
  assert.match(jaFooter, /<a href="\/" hreflang="en" lang="en">English<\/a>/);
});

test('the real calculator runs on /ja/: every id app.js needs, relative app.js and style.css', () => {
  for (const id of new Set([...app.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1]))) assert.match(ja, new RegExp(`id="${id}"`), `missing #${id}`);
  assert.match(ja, /<script type="module" src="\.\.\/app\.js"><\/script>/);
  assert.match(ja, /href="\.\.\/style\.css"/);
  // the calculator sits before the explanations (above the fold)
  assert.ok(ja.indexOf('id="data"') < ja.indexOf('id="h-steps"'));
  // select values must match the English page, app.js reads them
  for (const v of ['sd', 'sem', 'none', 'mean', 'reps']) assert.match(ja, new RegExp(`<option value="${v}">`));
  assert.doesNotMatch(ja, /<body data-example=/, 'uses the IC50 example');
});

test('the default example still fits as an IC50 (same engine as /)', () => {
  const ex = app.match(/const EXAMPLE = `([^`]+)`/)[1].replace(/\\t/g, '\t');
  const t = parseTable(ex);
  const f = fit4pl(t.doses, t.responses);
  assert.ok(f.ic50 > 0.1 && f.ic50 < 0.5, `IC50 ${f.ic50}`);
  assert.ok(f.rSquared > 0.99);
});

test('JSON-LD parses, FAQPage in Japanese, no unsupported claims', () => {
  const ld = JSON.parse(ja.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  const app_ = ld['@graph'].find(n => n['@type'] === 'WebApplication');
  assert.equal(app_.url, 'https://ic50.jarbaslabs.dev/ja/');
  assert.equal(app_.inLanguage, 'ja');
  const faq = ld['@graph'].find(n => n['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 3 && faq.mainEntity.length <= 5);
  for (const q of faq.mainEntity) assert.match(q.name, /[぀-ヿ]/, 'question in Japanese');
  const ldText = JSON.stringify(ld);
  assert.doesNotMatch(ldText, /TIFF|EC10|EC90|1\/Y|US\$/);
  // TIFF and weighting only appear as things it does NOT do
  const cant = ja.slice(ja.indexOf('<h3>できないこと</h3>'), ja.indexOf('id="h-model"'));
  assert.match(cant, /TIFF/); assert.match(cant, /重み付け/); assert.match(cant, /複数の曲線/);
  assert.equal((ja.match(/TIFF/g) || []).length, 1);
});

test('Japanese system font stack, no web font; sitemaps and llms.txt list /ja/', () => {
  assert.match(css, /html:lang\(ja\) body \{ font-family: [^}]*"Hiragino Sans"[^}]*"Noto Sans JP"[^}]*"Yu Gothic"/);
  assert.doesNotMatch(css, /@import|url\(|@font-face/);
  assert.doesNotMatch(ja, /fonts\.googleapis|@font-face|<link[^>]+font/i);
  // sitemap-entry.xml exists only in the deploy copy; checked only when present.
  for (const f of ['sitemap.xml', 'sitemap-entry.xml']) {
    if (!existsSync(new URL('../site/' + f, import.meta.url))) continue;
    assert.match(read(f), /<loc>https:\/\/ic50\.jarbaslabs\.dev\/ja\/<\/loc>/, f);
  }
  assert.match(read('llms.txt'), /https:\/\/ic50\.jarbaslabs\.dev\/ja\//);
  // no inline scripts besides JSON-LD (CSP script-src 'self')
  assert.equal([...ja.matchAll(/<script(?![^>]*(type="application\/ld\+json"|src="\.\.\/app\.js"))[^>]*>/g)].filter(m => !m[0].includes('beacon')).length, 0);
});
