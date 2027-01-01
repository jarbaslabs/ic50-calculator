// Security: the figure must never hang the tab. With huge Y values (1e20) y += step stopped changing y (infinite loop).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fit4pl } from '../src/fit4pl.js';
import { renderSVG } from '../src/plot.js';

test('renderSVG ends with huge Y and a zero-width user Y range', () => {
  const f = fit4pl([1, 2, 3, 4, 5], [1e20, 1e20 + 65536, 1e20 + 131072, 1e20 + 196608, 1e20 + 262144]);
  const t = Date.now();
  const svg = renderSVG(f, { yMin: '1e20', yMax: '1e20' });
  assert.ok(Date.now() - t < 1000);
  assert.ok(svg.startsWith('<svg') && svg.length < 200000);
});

test('static pages send anti-framing and nosniff headers', () => {
  const h = readFileSync(new URL('../site/_headers', import.meta.url), 'utf8');
  assert.match(h, /X-Frame-Options: DENY/);
  assert.match(h, /frame-ancestors 'none'/);
  assert.match(h, /X-Content-Type-Options: nosniff/);
});

test('static pages: CSP script-src allows only our files and the Web Analytics beacon; no inline scripts to break', () => {
  const h = readFileSync(new URL('../site/_headers', import.meta.url), 'utf8');
  assert.match(h, /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
  assert.doesNotMatch(h, /unsafe-inline|unsafe-eval/);
  const pages = ['index.html', ...readdirSync(new URL('../site/', import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name + '/index.html')];
  for (const p of pages) {
    const html = readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
    for (const tag of html.match(/<script\b[^>]*>/g) || []) assert.ok(/\bsrc=/.test(tag) || /type="application\/ld\+json"/.test(tag), p + ': inline script ' + tag);
    assert.doesNotMatch(html, /\son[a-z]+\s*=|javascript:/i, p);
  }
});
