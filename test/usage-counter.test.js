import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { uaToken } from '../worker/handler.js';
import { readFileSync, existsSync } from 'node:fs';

const BASE = 'https://ic50.jarbaslabs.dev';
const ASSETS = { fetch: async () => new Response('asset', { status: 200 }) };
const lim = (ok = true) => ({ idFromName: (k) => k, get: () => ({ fetch: async () => Response.json({ success: ok }) }) });
const post = (path, body, e) => worker.fetch(new Request(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'python-httpx/0.28.1' }, body: typeof body === 'string' ? body : JSON.stringify(body) }), e);
const conc = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30], resp = [99, 97, 90, 72, 48, 22, 8, 3];

test('uaToken keeps only the first product token, sanitised', () => {
  assert.equal(uaToken('python-httpx/0.28.1'), 'python-httpx');
  assert.equal(uaToken('Claude-User (+https://x)'), 'Claude-User');
  assert.equal(uaToken(''), '(empty)');
  assert.equal(uaToken(undefined), '(empty)');
  assert.equal(uaToken('<script>alert(1)</script>'), 'scriptalert');
  assert.equal(uaToken('a'.repeat(100)).length, 32);
});

test('each door call writes one data point: door, event, outcome, ua; never the data', async () => {
  const pts = [];
  const e = { ASSETS, LIMITER: lim(), USO: { writeDataPoint: (p) => pts.push(p) } };
  await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, e);
  await post('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list' }, e);
  await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, e);
  await post('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fit_dose_response', arguments: { doses: conc, responses: resp } } }, e);
  await post('/mcp', { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope_secretcompound' } }, e);
  await post('/mcp', { jsonrpc: '2.0', id: 5, method: 'evil/secretcompound' }, e);
  await post('/mcp', '{bad', e);
  await post('/mcp', [{ jsonrpc: '2.0', id: 6, method: 'ping' }], e);
  await post('/api/fit', { doses: conc, responses: resp }, e);
  await post('/api/fit', { doses: [1], responses: [1] }, e);
  await post('/api/interpolate', '{bad', e);
  const rows = pts.map((p) => p.blobs.join(' '));
  assert.deepEqual(rows, [
    'mcp initialize ok python-httpx', 'mcp tools/list ok python-httpx', 'mcp notification none python-httpx',
    'mcp tools/call ok python-httpx', 'mcp tools/call error python-httpx', 'mcp other error python-httpx',
    'mcp invalid parse-error python-httpx', 'mcp batch error python-httpx',
    'api fit ok python-httpx', 'api fit bad-input python-httpx', 'api interpolate parse-error python-httpx',
  ]);
  for (const p of pts) { assert.deepEqual(p.doubles, [1]); assert.deepEqual(p.indexes, [p.blobs[0]]); }
  const all = JSON.stringify(pts);
  assert.ok(!all.includes('secretcompound') && !all.includes('0.03') && !all.includes('72'));
});

test('rate-limited calls are counted as limited', async () => {
  const pts = [];
  const e = { ASSETS, LIMITER: lim(false), USO: { writeDataPoint: (p) => pts.push(p) } };
  assert.equal((await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'fit_dose_response', arguments: {} } }, e)).status, 429);
  assert.equal((await post('/api/fit', { doses: conc, responses: resp }, e)).status, 429);
  assert.deepEqual(pts.map((p) => p.blobs.slice(0, 3).join(' ')), ['mcp tools/call limited', 'api fit limited']);
});

test('no binding or a broken binding never breaks the request', async () => {
  const ok = await post('/api/fit', { doses: conc, responses: resp }, { ASSETS, LIMITER: lim() });
  assert.equal(ok.status, 200);
  const broken = await post('/api/fit', { doses: conc, responses: resp }, { ASSETS, LIMITER: lim(), USO: { writeDataPoint: () => { throw new Error('x'); } } });
  assert.equal(broken.status, 200);
  assert.ok(Number.isFinite((await broken.json()).ic50));
});

test('wrangler binds USO to dataset ic50_uso', () => {
  // wrangler.jsonc (deploy config) is not part of the public repo; checked only when present.
  if (!existsSync(new URL('../wrangler.jsonc', import.meta.url))) return;
  assert.match(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'), /"binding": "USO", "dataset": "ic50_uso"/);
});
