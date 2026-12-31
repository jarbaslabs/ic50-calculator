import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTable } from '../src/parse.js';
import { fit4pl, model } from '../src/fit4pl.js';
import { renderSVG, resultsTable, methodsText, PRESETS } from '../src/plot.js';
import { setPngDpi, crc32 } from '../src/pngdpi.js';

test('parses Excel TSV with header and empty replicate cells', () => {
  const t = parseTable('Conc (nM)\tRep1\tRep2\tRep3\n1\t98\t101\t\n10\t80\t83\t79\r\n100\t40\t45\t42\n');
  assert.deepEqual(t.header, ['Conc (nM)', 'Rep1', 'Rep2', 'Rep3']);
  assert.deepEqual(t.doses, [1, 10, 100]);
  assert.deepEqual(t.responses[0], [98, 101, null]);
});

test('parses CSV, semicolon CSV with decimal commas, and scientific notation', () => {
  assert.deepEqual(parseTable('1e-9,100,98\n1e-8,90,91').doses, [1e-9, 1e-8]);
  const s = parseTable('dose;r1\n0,5;99,5\n1,5;80');
  assert.deepEqual(s.doses, [0.5, 1.5]);
  assert.deepEqual(s.responses[0], [99.5]);
  assert.deepEqual(parseTable('1 100 98\n2 90 91').responses[1], [90, 91]);
});

test('parse errors name the line', () => {
  assert.throws(() => parseTable(''), /Paste some data/);
  assert.throws(() => parseTable('dose\tr\n1\t5\nabc\t4'), /Line 3/);
  assert.throws(() => parseTable('1\t5\n2\tx'), /Line 2: a response/);
  assert.throws(() => parseTable('1\t\n'), /no response/);
});

test('SVG has journal size in mm, curve, IC50 marker, error bars; escapes labels', () => {
  const doses = [1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4];
  const p = [0, 100, -7, -1];
  const f = fit4pl(doses, doses.map(d => [model(p, Math.log10(d)) + 2, model(p, Math.log10(d)) - 2]));
  const svg = renderSVG(f, { preset: 'single', xLabel: '[Drug] (M) <b>', yLabel: 'Viability (%)', title: 'A & B' });
  assert.match(svg, /^<svg[^>]*width="85mm"/);
  assert.match(svg, /<path d="M/);
  assert.match(svg, /IC50 = 1e?/i);
  assert.match(svg, /&lt;b&gt;/);
  assert.match(svg, /A &amp; B/);
  assert.ok(!svg.includes('NaN'));
  assert.match(renderSVG(f, { preset: 'double' }), /width="180mm"/);
  assert.equal(PRESETS.single.widthMm, 85);
  const rows = resultsTable(f, 'M');
  assert.equal(rows[1][0], 'IC50 (M)');
  assert.match(methodsText(f), /four-parameter logistic/);
});

test('PNG DPI chunk: inserted after IHDR with valid CRC and 300 dpi', () => {
  // Minimal 1x1 PNG (IHDR + IDAT + IEND), built here.
  const chunk = (type, data) => {
    const b = new Uint8Array(12 + data.length); const dv = new DataView(b.buffer);
    dv.setUint32(0, data.length); b.set([...type].map(c => c.charCodeAt(0)), 4); b.set(data, 8);
    dv.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length))); return b;
  };
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ihdr), ...chunk('IDAT', new Uint8Array([1, 2])), ...chunk('IEND', new Uint8Array())]);
  const out = setPngDpi(png, 300);
  const type = String.fromCharCode(...out.subarray(33 + 4, 33 + 8));
  assert.equal(type, 'pHYs');
  const dv = new DataView(out.buffer);
  assert.equal(dv.getUint32(33 + 8), 11811); // 300 dpi = 11811 px/m
  assert.equal(dv.getUint32(33 + 17), crc32(out.subarray(33 + 4, 33 + 17)));
  assert.equal(setPngDpi(out, 600).length, out.length); // replaces, does not duplicate
  assert.throws(() => setPngDpi(new Uint8Array([1, 2, 3]), 300), /not a PNG/);
});

test('security: safeCell neutralises formula injection in copied sample labels', async () => {
  const { safeCell } = await import('../src/parse.js');
  assert.equal(safeCell('=HYPERLINK("http://x","y")'), `'=HYPERLINK("http://x","y")`);
  assert.equal(safeCell('+1'), "'+1");
  assert.equal(safeCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(safeCell('S1'), 'S1');
  assert.equal(safeCell('a\tb'), 'a b');
  assert.equal(safeCell(0.5), 0.5);
  for (const v of [' =1+1', '\u00a0=1+1', '\u3000=1+1', '"=1+1', '\uff1d1+1', '\uff0b1', '\uff0d1', '\uff20SUM(A1)', '  \u00a0@x']) assert.equal(safeCell(v), "'" + v, JSON.stringify(v));
  assert.equal(safeCell(' S1'), ' S1');
  for (const v of ['\u200e=1', '\u200f+1', '\u061c-1', '\u00ad@x', '\u180e=1', '\u2066=1']) assert.equal(safeCell(v), "'" + v, JSON.stringify(v));
  assert.equal(safeCell('\u200eS1'), '\u200eS1');
  for (const v of ["\u2003=1", "\ufeff=1", "\u200b@x", "\u2060+1"]) assert.equal(safeCell(v), "'" + v, JSON.stringify(v));
  const t0 = Date.now(); safeCell('\u00a0'.repeat(400000) + 'x'); assert.ok(Date.now() - t0 < 200);
});
