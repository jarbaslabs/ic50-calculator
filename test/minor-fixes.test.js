import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fit4pl, model, MAX_POINTS } from '../src/fit4pl.js';
import { parseSamples, MAX_SAMPLES } from '../src/inverse4pl.js';
import { parseTable } from '../src/parse.js';

test('samples: "Sample 3 0.84" with spaces only gives label "Sample 3" and value 0.84', () => {
  const s = parseSamples('Sample 3 0.84\nSample 4 0,91 0,93\nS5 1.2 1.3\nWell 12000 11000');
  assert.deepEqual(s.map(x => x.label), ['Sample 3', 'Sample 4', 'S5', 'Well']);
  assert.deepEqual(s[0].signals, [0.84]);
  assert.deepEqual(s[1].signals, [0.91, 0.93]);
  assert.deepEqual(s[2].signals, [1.2, 1.3]);
  assert.deepEqual(s[3].signals, [12000, 11000]);
  // Tabs stay unambiguous: the 3 is a signal there.
  assert.deepEqual(parseSamples('Sample\t3\t0.84')[0].signals, [3, 0.84]);
});

test('samples: lines without a number are reported, the first header line is not', () => {
  const s = parseSamples('Sample\tOD\nS1\t0.5\nfailed well\nS2\t0.7\nn/a');
  assert.equal(s.length, 2);
  assert.deepEqual(s.ignored, [3, 5]);
  assert.deepEqual(parseSamples('S1 0.5').ignored, []);
  const src = readFileSync(new URL('../site/4pl.js', import.meta.url), 'utf8');
  assert.match(src, /ignored \(no number found\)/);
});

test('falling curve: Bottom is the lower plateau and Top the upper one', () => {
  const doses = [0.1, 0.3, 1, 3, 10, 30, 100, 300];
  const ys = doses.map(d => model([0.2, 2.5, Math.log10(5), -1.1], Math.log10(d)));
  const f = fit4pl(doses, ys);
  assert.ok(f.bottom < f.top);
  assert.ok(Math.abs(f.bottom - 0.2) < 1e-4 && Math.abs(f.top - 2.5) < 1e-4);
  assert.ok(f.hill < 0 && f.direction === 'decreasing');
  const src = readFileSync(new URL('../site/4pl.js', import.meta.url), 'utf8');
  assert.match(src, /Top \(signal at zero\)/);
  assert.match(src, /Bottom \(signal at saturation\)/);
});

test('200k rows: clear "too many rows" error, no stack overflow', () => {
  const n = 200000;
  const doses = Array.from({ length: n }, (_, i) => 1 + (i % 50));
  const ys = doses.map(d => 100 / (1 + d / 10));
  assert.throws(() => fit4pl(doses, ys), new RegExp(`too many rows \\(max ${MAX_POINTS}\\)`));
  const text = doses.map((d, i) => `${d}\t${ys[i]}`).join('\n');
  assert.throws(() => parseTable(text), /Too many rows \(max 10000\)/);
  assert.throws(() => parseSamples(text), new RegExp(`too many rows \\(max ${MAX_SAMPLES}`));
  // Right at the cap the fit still runs.
  const m = 10000, d2 = Array.from({ length: m }, (_, i) => 1 + (i % 20));
  const f = fit4pl(d2, d2.map(d => 100 / (1 + d / 5)));
  assert.ok(Math.abs(f.ic50 - 5) < 1e-3);
});

test('favicon.ico is a valid 32x32 ICO and favicon.svg exists', () => {
  const ico = readFileSync(new URL('../site/favicon.ico', import.meta.url));
  assert.equal(ico.readUInt16LE(0), 0); assert.equal(ico.readUInt16LE(2), 1); assert.equal(ico.readUInt16LE(4), 1);
  assert.equal(ico[6], 32); assert.equal(ico[7], 32);
  assert.equal(ico.readUInt32LE(14) + ico.readUInt32LE(18), ico.length);
  assert.equal(ico.readUInt32LE(22), 40); // BITMAPINFOHEADER
  const svg = readFileSync(new URL('../site/favicon.svg', import.meta.url), 'utf8');
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
});

// 01/01 (segurança, baixo): the dilution field took '0x10' as 16 through Number().
import { backCalculate as bcDil } from '../src/inverse4pl.js';
import { fit4pl as fitDil } from '../src/fit4pl.js';
test('dilution factor: hex/binary/octal refused, plain decimals kept', () => {
  const doses = [0.1, 1, 10, 100, 1000, 10000], resp = doses.map(d => 0.1 + 2 / (1 + (100 / d)));
  const f = fitDil(doses, resp.map(r => [r]));
  for (const bad of ['0x10', '0b11', '0o7', '1,5', 'abc', 'Infinity', '-2', '0']) {
    assert.throws(() => bcDil(f, [{ label: 's', signals: [1] }], { dilution: bad }), /dilution/, bad);
  }
  for (const [ok, k] of [['2', 2], ['2.5', 2.5], ['1e3', 1000], ['.5', 0.5], [' 10 ', 10]]) {
    const one = bcDil(f, [{ label: 's', signals: [1] }], { dilution: '1' })[0].conc;
    const r = bcDil(f, [{ label: 's', signals: [1] }], { dilution: ok })[0].conc;
    assert.ok(Math.abs(r / one - k) < 1e-9, ok);
  }
});
