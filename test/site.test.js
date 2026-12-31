import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTable } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';

const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');

test('page targets the channel keywords and has SEO basics', () => {
  assert.match(html, /<title>IC50 Calculator Online/);
  assert.match(html, /<h1>IC50 Calculator Online<\/h1>/);
  assert.match(html, /free GraphPad Prism alternative for dose-response/i);
  assert.match(html, /rel="canonical" href="https:\/\/ic50.jarbaslabs.dev\/"/);
  assert.match(html, /"@type": "WebApplication"/);
  assert.match(html, /"@type": "FAQPage"/);
  assert.match(html, /Cloudflare Web Analytics/);
  assert.ok(!/\/Users\/|[\w.+-]+@(?!jarbaslabs\.dev)[\w-]+\.[a-z]{2,}/i.test(html + app), 'no local paths or outside e-mails');
  for (const id of [...app.matchAll(/\$\('([a-zA-Z0-9]+)'\)/g)].map(m => m[1])) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
});

test('the example dataset in the page fits cleanly (IC50 near 0.27 µM, no warnings)', () => {
  const ex = app.match(/const EXAMPLE = `([^`]+)`/)[1].replace(/\\t/g, "\t");
  const t = parseTable(ex);
  const f = fit4pl(t.doses, t.responses);
  assert.ok(f.ic50 > 0.2 && f.ic50 < 0.32, `IC50 ${f.ic50}`);
  assert.ok(f.rSquared > 0.99);
  assert.equal(f.warnings.length, 0);
});
