// Design guardrails (31/12/2026 pass): same frame on every page, trust facts we can prove, ids the scripts need,
// one H1, focus ring and dark theme in the shared CSS, no blocking dialogs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const site = new URL('../site/', import.meta.url);
const read = p => readFileSync(new URL(p, site), 'utf8');
const pages = ['index.html', 'ec50-calculator/index.html', '4pl-calculator/index.html', 'graphpad-prism-alternative/index.html',
  'hill-slope/index.html', 'how-to-calculate-ic50-in-excel/index.html', 'elisa-standard-curve-calculator/index.html'];
const allPages = [...pages, 'ja/index.html'];
const css = read('style.css');

test('every page has the same header frame, one H1 and the trust line', () => {
  for (const p of pages) {
    const h = read(p);
    assert.equal((h.match(/<h1[\s>]/g) || []).length, 1, p);
    assert.match(h, /<a class="mark" href="\/"><img src="\/favicon.svg" alt="" width="24" height="24">IC50 Calculator<\/a>/, p);
    assert.match(h, /<ul class="trust"[^>]*>[\s\S]*validated against R <code>drc<\/code>[\s\S]*github\.com\/jarbaslabs\/ic50-calculator[\s\S]*<\/ul>/, p);
    assert.match(h, /<link rel="canonical" href="https:\/\/ic50\.jarbaslabs\.dev\//, p);
    assert.match(h, /<!-- Cloudflare Web Analytics:/, p);
    assert.doesNotMatch(h, /\b(alert|confirm|prompt)\(/, p);
  }
});

test('every id the scripts query still exists on the pages that load them', () => {
  const ids = src => [...new Set([...src.matchAll(/\$\('([A-Za-z0-9]+)'\)/g)].map(m => m[1]))];
  const appIds = ids(read('app.js')), fplIds = ids(read('4pl.js'));
  for (const p of allPages) {
    const h = read(p);
    const need = h.includes('4pl.js') ? fplIds : h.includes('app.js') ? appIds : [];
    for (const id of need) assert.match(h, new RegExp(`id="${id}"`), `${p} lost #${id}`);
  }
});

test('shared CSS: visible focus, dark theme, reduced motion, 44 px targets, no external resources', () => {
  assert.match(css, /:focus-visible \{ outline: 3px solid var\(--focus\)/);
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /button \{[^}]*min-height: 44px/);
  assert.doesNotMatch(css, /@import|url\(|https?:\/\//);
});

test('home footer links the API and the Glama connector listing (backlink for awesome-remote-mcp-servers)', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  assert.ok(footer.includes('href="https://glama.ai/mcp/connectors/dev.jarbaslabs.ic50/ic50-calculator"'));
  assert.ok(footer.includes('href="/openapi.json"'));
});

test('4PL samples table stacks the status on its own line on phones, keeps it for screen readers, desktop untouched', () => {
  const m = css.match(/@media \(max-width: 479px\) \{([\s\S]*?)\n\}/);
  assert.ok(m, 'phone block for the samples table');
  const b = m[1];
  assert.match(b, /#sampleResults tr \{ display: grid;/);
  assert.match(b, /#sampleResults td:last-child \{ grid-column: 1 \/ -1;/);
  // the Status header is visually hidden, never display:none, so each status cell keeps its column name
  assert.match(b, /#sampleResults thead th:last-child \{ position: absolute;[^}]*clip:/);
  assert.doesNotMatch(b, /thead th:last-child \{[^}]*display: none/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\s*#sampleResults tr\.flag/);
  assert.match(css, /#sampleResults\[hidden\] \{ display: none; \}/);
  // the markup the CSS relies on is unchanged: 4 header cells in this order
  assert.match(read('4pl-calculator/index.html'), /<thead><tr><th>Sample<\/th><th>Mean signal<\/th><th id="concHead">Concentration<\/th><th>Status<\/th><\/tr><\/thead>/);
});
