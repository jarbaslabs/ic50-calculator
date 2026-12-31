// Security review 2026-12-31: null-only data stays a 400 (never 500), the NaN hint is constant and linear on 256 KB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../worker/handler.js';

const post = (path, body) => handle(new Request('https://ic50.jarbaslabs.dev' + path, { method: 'POST', body }), {});

test('security: all-null responses are a 400 on both endpoints, not a 500', async () => {
  const N = Array.from({ length: 400 }, (_, i) => i + 1);
  const a = await post('/api/fit', JSON.stringify({ doses: N, responses: N.map(() => Array(20).fill(null)) }));
  assert.equal(a.status, 400);
  const b = await post('/api/interpolate', JSON.stringify({ doses: [1, 2, 3, 4], responses: [null, null, null, null], samples: [{ y: 1 }] }));
  assert.equal(b.status, 400);
  assert.match((await b.json()).error, /at least 4 different doses/);
});

test('security: NaN hint never echoes the body and is fast on a 256 KB body', async () => {
  for (const body of ['<script>NaN' + 'N'.repeat(200000), 'NaNa'.repeat(60000), '-Infinit,'.repeat(28000), '{"x":NaN,"y":"<img src=x>"}']) {
    const t = performance.now();
    const j = await (await post('/api/fit', body)).json();
    assert.ok(performance.now() - t < 500);
    assert.ok(!j.error.includes('<'));
    assert.ok(j.error.length < 200);
  }
});
