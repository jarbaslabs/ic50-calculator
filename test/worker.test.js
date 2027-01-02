import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { Limiter } from '../worker/index.js';
import { step } from '../worker/limiter.js';
import { REGISTRY_AUTH, ipKey } from '../worker/handler.js';
import { MAX_POINTS, MAX_SAMPLES } from '../worker/tools.js';
import { fit4pl } from '../src/fit4pl.js';
import { readFileSync, existsSync } from 'node:fs';

const BASE = 'https://ic50.factota.dev';
const ASSETS = { fetch: async () => new Response('asset', { status: 200 }) };
const env = (limited = false, calls = []) => ({ ASSETS, LIMITER: { idFromName: (k) => k, get: (id) => ({ fetch: async () => { calls.push(id); return Response.json({ success: !limited }); } }) } });
const post = (path, body, e = env(), headers = {}) => worker.fetch(new Request(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), e);
const rpc = async (method, params, id = 1, e) => { const r = await post('/mcp', { jsonrpc: '2.0', id, method, params }, e); return { status: r.status, body: await r.json(), r }; };

// drc ryegrass (same data as test/drc-validation.test.js; zero doses at 1e-9)
const conc = [0, 0, 0, 0, 0, 0, 0.94, 0.94, 0.94, 1.88, 1.88, 1.88, 3.75, 3.75, 3.75, 7.5, 7.5, 7.5, 15, 15, 15, 30, 30, 30].map((c) => (c === 0 ? 1e-9 : c));
const rootl = [7.58, 8, 8.328571429, 7.25, 7.375, 7.9625, 8.355555556, 6.914285714, 7.75, 6.871428571, 6.45, 5.922222222,
  1.925, 2.885714286, 4.233333333, 1.1875, 0.857142857, 1.057142857, 0.6875, 0.525, 0.825, 0.25, 0.22, 0.44];

test('initialize, notifications/initialized -> 202, ping, GET /mcp -> 405', async () => {
  const i = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(i.status, 200);
  assert.equal(i.body.result.protocolVersion, '2025-06-18');
  assert.equal(i.body.result.serverInfo.name, 'ic50-calculator');
  assert.ok(i.body.result.capabilities.tools);
  assert.equal(i.r.headers.get('access-control-allow-origin'), '*');
  assert.equal(i.r.headers.get('x-content-type-options'), 'nosniff');
  const u = await rpc('initialize', { protocolVersion: '1999-01-01' }, 2);
  assert.equal(u.body.result.protocolVersion, '2025-11-25');
  const n = await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(n.status, 202);
  assert.deepEqual((await rpc('ping', undefined, 'p')).body, { jsonrpc: '2.0', id: 'p', result: {} });
  const g = await worker.fetch(new Request(BASE + '/mcp'), env());
  assert.equal(g.status, 405);
  const o = await worker.fetch(new Request(BASE + '/mcp', { method: 'OPTIONS' }), env());
  assert.equal(o.status, 204);
  assert.match(o.headers.get('access-control-allow-headers'), /Mcp-Protocol-Version/);
});

test('tools/list: two tools with honest descriptions', async () => {
  const { body } = await rpc('tools/list', {});
  const names = body.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['fit_dose_response', 'interpolate_samples']);
  for (const t of body.result.tools) { assert.ok(t.inputSchema.type === 'object'); assert.ok(!('run' in t)); assert.match(t.description, /one curve per call/i); }
  assert.match(body.result.tools[0].description, /no 5PL/);
});

test('fit_dose_response on drc ryegrass matches src/fit4pl.js and drc', async () => {
  const { body } = await rpc('tools/call', { name: 'fit_dose_response', arguments: { doses: conc, responses: rootl } });
  const s = body.result.structuredContent;
  const f = fit4pl(conc, rootl);
  assert.equal(body.result.isError, undefined);
  assert.equal(s.ic50, f.ic50); assert.equal(s.hill, f.hill); assert.equal(s.bottom, f.bottom); assert.equal(s.top, f.top);
  assert.deepEqual(s.ic50_ci95, f.ic50CI);
  assert.equal(s.r_squared, f.rSquared); assert.equal(s.n, 24);
  assert.ok(Math.abs(s.ic50 / 3.05796 - 1) < 0.001); // drc e
  assert.match(body.result.content[0].text, /^IC50 = 3\.05/);
  assert.deepEqual(JSON.parse(body.result.content[0].text.split('\n\n')[1]), s);
});

test('fit with fixed Hill, replicates, and /api/fit gives the same numbers', async () => {
  const doses = [0.01, 0.1, 1, 10, 100, 1000], responses = [[100, 98], [95, 93], [70, 72], [30, 28], [5, 6], [1, 2]];
  const r = await post('/api/fit', { doses, responses, fix_hill: -1 });
  assert.equal(r.status, 200);
  const a = await r.json();
  const f = fit4pl(doses, responses, { fixHill: -1 });
  assert.equal(a.hill, -1); assert.equal(a.ic50, f.ic50); assert.equal(a.n, 12); assert.deepEqual(a.fixed, { hill: -1 });
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
});

test('interpolate_samples from curve parameters and from standards, with flags and dilution', async () => {
  const curve = { bottom: 0.05, top: 2.5, hill: 1.2, ic50: 100, standard_range: [10, 1000] };
  const samples = [{ name: 'S1', y: 1.275 }, { name: 'S2', y: [0.01, 0.02] }, { name: 'S3', y: 3 }, { name: 'S4', y: 0.15 }, { name: 'S5', y: 1.275, dilution: 10 }];
  const { body } = await rpc('tools/call', { name: 'interpolate_samples', arguments: { curve, samples, dilution: 2 } });
  const s = body.result.structuredContent;
  const by = Object.fromEntries(s.results.map((x) => [x.name, x]));
  assert.ok(Math.abs(by.S1.concentration - 200) < 1e-6); // midpoint = IC50, times dilution 2
  assert.equal(by.S1.status, 'ok');
  assert.equal(by.S2.status, 'below'); assert.equal(by.S2.concentration, null);
  assert.equal(by.S3.status, 'above');
  assert.equal(by.S4.status, 'extrapolated');
  // more than 2x past the standards: null, flagged (item e of the friction queue)
  const far = (await rpc('tools/call', { name: 'interpolate_samples', arguments: { curve, samples: [{ name: 'hi', y: 2.45 }, { name: 'lo', y: 0.06 }] } })).body.result.structuredContent;
  assert.deepEqual(far.results.map((x) => [x.status, x.concentration]), [['above', null], ['below', null]]);
  assert.ok(Math.abs(by.S5.concentration - 1000) < 1e-6);
  assert.deepEqual(s.counts, { ok: 2, extrapolated: 1, below: 1, above: 1, invalid: 0 });
  // standards path
  const r = await post('/api/interpolate', { doses: [1, 3, 10, 30, 100, 300, 1000], responses: [0.08, 0.2, 0.5, 1.1, 1.7, 2.2, 2.4], samples: [{ y: 1.1 }] });
  const a = await r.json();
  assert.equal(r.status, 200);
  assert.equal(a.curve.source, 'fitted from standards');
  assert.deepEqual(a.curve.standard_range, [1, 1000]);
  assert.equal(a.results[0].name, 'Sample 1');
  assert.ok(a.results[0].concentration > 10 && a.results[0].concentration < 100);
  // no range given: never flagged extrapolated, and says so
  const n = await (await post('/api/interpolate', { curve: { bottom: 0, top: 1, hill: 1, logIC50: 0 }, samples: [{ y: 0.001 }] })).json();
  assert.equal(n.results[0].status, 'ok'); assert.match(n.results[0].note, /not checked/);
});

test('errors: parse error, invalid request, unknown method/tool, batch, bad input as isError', async () => {
  let r = await post('/mcp', '{"jsonrpc":"2.0",');
  assert.equal(r.status, 400); assert.equal((await r.json()).error.code, -32700);
  r = await post('/mcp', { id: 1, method: 'ping' });
  assert.equal((await r.json()).error.code, -32600);
  r = await post('/mcp', { jsonrpc: '2.0', id: { a: 1 }, method: 'ping' });
  const j = await r.json(); assert.equal(j.error.code, -32600); assert.equal(j.id, null);
  assert.equal((await rpc('nope', {})).body.error.code, -32601);
  assert.equal((await rpc('tools/call', { name: 'x' })).body.error.code, -32602);
  r = await post('/mcp', [{ jsonrpc: '2.0', id: 1, method: 'ping' }]);
  assert.equal(r.status, 400); assert.equal((await r.json()).error.code, -32600);
  const cases = [
    { doses: [1, 2, 3, 4, 5], responses: [1, 2, null, 4, 5] },
    { doses: [1, 2, 3, 4, 5], responses: [1, 2, '3', 4, 5] },
    { doses: [1, 2, 3, 4, 5], responses: [1, 2, 3, 4] },
    { doses: [0, 2, 3, 4, 5], responses: [1, 2, 3, 4, 5] },
    { doses: [1, 2, 3], responses: [1, 2, 3] },
    { doses: [1, 2, 3, 4, 5], responses: [1, 2, 3, 4, 5], fix_hill: 'x' },
  ];
  for (const a of cases) {
    const { body } = await rpc('tools/call', { name: 'fit_dose_response', arguments: a });
    assert.equal(body.result.isError, true, JSON.stringify(a));
    const api = await post('/api/fit', a);
    assert.equal(api.status, 400);
  }
  // non-finite numbers cannot even be written in JSON; 1e999 parses to Infinity and is rejected
  r = await post('/api/fit', '{"doses":[1,2,3,4,1e999],"responses":[1,2,3,4,5]}');
  assert.equal(r.status, 400); assert.match((await r.json()).error, /finite/);
  r = await post('/api/fit', 'not json');
  assert.equal(r.status, 400);
  r = await worker.fetch(new Request(BASE + '/api/fit'), env());
  assert.equal(r.status, 405);
  r = await post('/api/other', {});
  assert.equal(r.status, 404);
});

test('no unescaped echo of input: error messages do not repeat user strings', async () => {
  const evil = '<script>alert(1)</script>';
  const { body } = await rpc('tools/call', { name: 'interpolate_samples', arguments: { curve: { bottom: 0, top: 1, hill: 1, ic50: 1 }, samples: [{ name: 5, y: evil }] } });
  assert.equal(body.result.isError, true);
  assert.ok(!body.result.content[0].text.includes('<script>'));
  const r = await post('/api/fit', { doses: [evil], responses: [1] });
  const t = await r.text();
  assert.ok(!t.includes('<script>'));
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  // names are JSON-escaped, control chars removed, capped at 100 chars
  const a = await (await post('/api/interpolate', { curve: { bottom: 0, top: 1, hill: 1, ic50: 1 }, samples: [{ name: 'a\u0000b' + 'x'.repeat(500), y: 0.5 }] })).json();
  assert.equal(a.results[0].name.length, 100); assert.ok(!a.results[0].name.includes('\u0000'));
});

test('limits: points, samples, body size; 100k chars answered under 500 ms', async () => {
  const many = Array.from({ length: MAX_POINTS + 1 }, (_, i) => i + 1);
  let r = await post('/api/fit', { doses: many, responses: many });
  assert.equal(r.status, 400); assert.match((await r.json()).error, /max 400/);
  const d = Array.from({ length: 100 }, (_, i) => i + 1);
  r = await post('/api/fit', { doses: d, responses: d.map(() => [1, 2, 3, 4, 5]) });
  assert.equal(r.status, 400); assert.match((await r.json()).error, /data points/);
  const samples = Array.from({ length: MAX_SAMPLES + 1 }, () => ({ y: 0.5 }));
  r = await post('/api/interpolate', { curve: { bottom: 0, top: 1, hill: 1, ic50: 1 }, samples });
  assert.equal(r.status, 400); assert.match((await r.json()).error, /max 2000/);
  // max samples accepted
  r = await post('/api/interpolate', { curve: { bottom: 0, top: 1, hill: 1, ic50: 1 }, samples: samples.slice(1) });
  assert.equal(r.status, 200); assert.equal((await r.json()).results.length, MAX_SAMPLES);
  // over 256 KB, with and without Content-Length
  const big = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(300 * 1024) } });
  r = await post('/mcp', big);
  assert.equal(r.status, 413); assert.equal((await r.json()).error.code, -32600);
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new TextEncoder().encode('x'.repeat(30 * 1024))); c.close(); } });
  r = await worker.fetch(new Request(BASE + '/api/fit', { method: 'POST', body: stream, duplex: 'half' }), env());
  assert.equal(r.status, 413);
  // 100k chars of junk and of a long valid-looking payload
  for (const body of ['['.repeat(100000), JSON.stringify({ doses: Array(25000).fill(1), responses: [] }), '"' + 'a'.repeat(100000) + '"']) {
    const t = performance.now();
    for (const p of ['/mcp', '/api/fit', '/api/interpolate']) { const x = await post(p, body); assert.ok(x.status >= 400, p); }
    assert.ok(performance.now() - t < 500, 'slow on 100k input');
  }
});

test('fit at the point cap of realistic data stays fast', async () => {
  const doses = [], responses = [];
  for (let i = 0; i < MAX_POINTS; i++) { const dd = 10 ** (-3 + 6 * (i % 40) / 40); doses.push(dd); responses.push(100 / (1 + dd) + ((i * 7) % 5)); }
  await post('/api/fit', { doses, responses }); // warm up
  const t = performance.now();
  const r = await post('/api/fit', { doses, responses });
  const ms = performance.now() - t;
  assert.equal(r.status, 200);
  assert.ok(ms < 50, `fit of ${MAX_POINTS} points took ${ms} ms`);
});

test('rate limit: tools/call and /api count, denied -> 429; initialize/list do not call the limiter', async () => {
  const calls = [];
  await rpc('initialize', {}, 1, env(true, calls));
  await rpc('tools/list', {}, 2, env(true, calls));
  assert.equal(calls.length, 0);
  const l = await rpc('tools/call', { name: 'fit_dose_response', arguments: { doses: conc, responses: rootl } }, 7, env(true, calls));
  assert.equal(l.status, 429); assert.equal(l.body.error.code, -32000); assert.equal(l.body.id, 7);
  assert.equal(l.r.headers.get('retry-after'), '60');
  const a = await post('/api/fit', { doses: conc, responses: rootl }, env(true, calls), { 'cf-connecting-ip': '2001:db8:1:2:3:4:5:6' });
  assert.equal(a.status, 429);
  assert.equal(calls.at(-1), '2001:db8:1:2::/64');
  assert.equal(ipKey('2001:db8::1'), '2001:db8:0:0::/64');
  // limiter failure fails open
  const broken = { ASSETS, LIMITER: { idFromName: (k) => k, get: () => ({ fetch: async () => { throw new Error('down'); } }) } };
  const orig = console.error; console.error = () => {};
  try { assert.equal((await post('/api/fit', { doses: conc, responses: rootl }, broken)).status, 200); } finally { console.error = orig; }
});

test('Limiter DO: counts in memory, never touches storage', async () => {
  const writes = []; let stored;
  const ctx = { storage: { get: async () => stored, put: async (k, v) => { writes.push(v); stored = v; } } };
  const lim = new Limiter(ctx);
  for (let i = 0; i < 30; i++) assert.equal((await (await lim.fetch(new Request('https://limiter/?n=1'))).json()).success, true);
  for (let i = 0; i < 5; i++) assert.equal((await (await lim.fetch(new Request('https://limiter/?n=1'))).json()).success, false);
  assert.equal(writes.length, 0); // no DO storage rows written, allowed or denied
  assert.equal(step({ start: 0, count: 30 }, 1, 60_001).success, true); // new window
});

test('openapi, registry auth, other paths go to assets', async () => {
  const o = await worker.fetch(new Request(BASE + '/openapi.json'), env());
  const spec = await o.json();
  assert.equal(spec.openapi, '3.1.0'); assert.ok(spec.paths['/api/fit'].post); assert.ok(spec.paths['/api/interpolate'].post);
  assert.equal(o.headers.get('access-control-allow-origin'), null);
  const k = await worker.fetch(new Request(BASE + '/.well-known/mcp-registry-auth'), env());
  assert.equal(await k.text(), REGISTRY_AUTH);
  const a = await worker.fetch(new Request(BASE + '/ec50-calculator/'), env());
  assert.equal(await a.text(), 'asset');
});

test('wrangler.jsonc and registry/server.json', () => {
  // wrangler.jsonc (deploy config) is not part of the public repo; checked only when present.
  if (existsSync(new URL('../wrangler.jsonc', import.meta.url))) {
    const w = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    assert.equal(w.main, 'worker/index.js'); assert.equal(w.assets.binding, 'ASSETS');
    assert.deepEqual(w.assets.run_worker_first, ['/mcp', '/api/*', '/openapi.json', '/.well-known/*']);
    assert.equal(w.migrations[0].new_sqlite_classes[0], 'Limiter');
  }
  const s = JSON.parse(readFileSync(new URL('../registry/server.json', import.meta.url), 'utf8'));
  assert.equal(s.name, 'dev.factota.ic50/ic50-calculator');
  assert.ok(s.description.length <= 100);
  assert.deepEqual(s.remotes, [{ type: 'streamable-http', url: 'https://ic50.factota.dev/mcp' }]);
  assert.equal(s.version, '0.1.1');
  assert.match(readFileSync(new URL('../site/llms.txt', import.meta.url), 'utf8'), /ic50\.factota\.dev\/mcp/);
});

test('tools declare read-only, idempotent, closed-world annotations', async () => {
  const { publicTools } = await import('../worker/tools.js');
  for (const t of publicTools) {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
    assert.equal(t.annotations.idempotentHint, true);
    assert.equal(t.annotations.openWorldHint, false);
  }
});
