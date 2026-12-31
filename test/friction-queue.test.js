import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { fitDoseResponse, checkCurveData } from '../worker/tools.js';

const BASE = 'https://ic50.jarbaslabs.dev';
const env = { ASSETS: { fetch: async () => new Response('asset') } };
const post = (path, body) => worker.fetch(new Request(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }), env);
const doses = [0.01, 0.03, 0.1, 0.3, 1, 3, 10];
const inh = [2, 5, 15, 40, 72, 90, 97]; // rising % inhibition

test('API: null replicates and null doses are left out, with a warning', () => {
  const r = fitDoseResponse({ doses, responses: [[2, null], [5, 6], null, [40, 41], [72, null], [90, 91], [97, 96]] });
  assert.equal(r.n, 10);
  assert.ok(r.warnings.some((w) => /3 missing values \(null\)/.test(w)));
  assert.equal(checkCurveData({ doses: [1, 2], responses: [[null], 3] }).doses.length, 1);
});

test('API: strings say to use null', () => {
  assert.throws(() => fitDoseResponse({ doses, responses: ['NA', ...inh.slice(1)] }), /use null for a missing value/);
  assert.throws(() => fitDoseResponse({ doses, responses: [[1, 'NA'], ...inh.slice(1)] }), /use null/);
});

test('API: label overrides the slope name; bad label refused', () => {
  assert.equal(fitDoseResponse({ doses, responses: inh }).label, 'EC50');
  assert.equal(fitDoseResponse({ doses, responses: inh, label: 'IC50' }).label, 'IC50');
  assert.throws(() => fitDoseResponse({ doses, responses: inh, label: '<b>' }), /label must be/);
});

test('API: NaN in the body gets a hint, plain bad JSON does not', async () => {
  const a = await (await post('/api/fit', '{"doses":[1,2],"responses":[NaN,1]}')).json();
  assert.match(a.error, /NaN and Infinity are not valid JSON; send null/);
  const b = await (await post('/api/fit', '{"doses":')).json();
  assert.equal(b.error, 'invalid JSON body');
  const m = await (await post('/mcp', '{"jsonrpc":"2.0","id":1,"x":NaN}')).json();
  assert.match(m.error.message, /^parse error: NaN/);
});

test('page: IC50 label on IC50 pages, zero doses dropped, paste fits', () => {
  const s = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  assert.match(s, /pageLabel = document\.body\.dataset\.example === 'ec50' \? 'EC50' : 'IC50'/);
  assert.match(s, /lastFit\.label = pageLabel/);
  assert.match(s, /zero-dose row/);
  // Only exact zeros are dropped quietly; a negative dose must still reach fit4pl and error (not be called a zero dose).
  assert.match(s, /t\.doses\.map\(d => d !== 0\)/);
  assert.match(s, /addEventListener\('paste'/);
});
