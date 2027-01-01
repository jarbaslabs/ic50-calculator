import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSamples } from '../src/inverse4pl.js';
import { parseTable } from '../src/parse.js';

// Security review 2026-12-30: long digit runs / long "((((" headers made two regexes quadratic (40k chars = ~3 s).
test('parseSamples: a 200k-digit junk cell is linear', () => {
  const t = performance.now();
  const r = parseSamples('S1\t0.5\n' + '1'.repeat(200000) + 'x');
  assert.equal(r.length, 1);
  assert.ok(performance.now() - t < 500, 'took too long');
  assert.deepEqual(parseSamples('A\t1.\nB\t.5\nC\t2e3').map(s => s.signals[0]), [1, 0.5, 2000]);
});

test('header unit regex in the pages is linear and still reads the unit', () => {
  // since 2027-01-01 both pages take the unit from parseTable (src/parse.js headerUnit), which uses this regex
  const src = readFileSync(new URL('../src/parse.js', import.meta.url), 'utf8');
  assert.ok(src.includes('match(/\\(([^()]+)\\)/)'));
  const re = /\(([^()]+)\)/;
  assert.equal('Conc (µM)'.match(re)[1], 'µM');
  const t = performance.now(); '('.repeat(200000).match(re); 'a('.repeat(100000).match(re);
  assert.ok(performance.now() - t < 500);
});

// Security review 2026-12-30 (parse.js locale/missing regexes): linear on huge cells and 10000 rows; the bad cell
// echoed in the error is capped so a giant paste does not become a giant message.
test('parseTable: huge junk cells are linear and the echoed cell is short', async () => {
  const { parseTable } = await import('../src/parse.js');
  const t = performance.now();
  for (const bad of ['1'.repeat(400000) + 'x', '1,'.repeat(200000) + 'x', '1' + ',111'.repeat(100000) + ',11x', '1' + '.111'.repeat(100000) + ',11.x']) {
    assert.throws(() => parseTable('1\t' + bad), e => e.message.length < 200);
    assert.throws(() => parseTable(bad + '\t1'), e => e.message.length < 200);
  }
  parseTable(Array.from({ length: 10000 }, (_, i) => `${i},5\t1.000,5\t2,5`).join('\n'));
  assert.ok(performance.now() - t < 1000, 'took too long');
  assert.throws(() => parseTable('1\tabc'), /not a number: "abc"/);
  // 2027-01-01 additions: header unit (fullwidth/bracket/slash), trailing %, quoted cells
  const t2 = performance.now();
  parseTable('Conc ' + 'a/('.repeat(100000) + ' nM\tR\n1\t2');
  assert.throws(() => parseTable('1\t1' + ' '.repeat(200000) + 'x%'));
  assert.throws(() => parseTable('C,R\n1.5,"' + '""'.repeat(100000) + 'x"'), e => e.message.length < 200);
  assert.ok(performance.now() - t2 < 1000, 'took too long');
});

test('summary-column header regex stays linear on long runs of spaces (segurança 01/01 06:56)', () => {
  for (const name of ['n', 'sd', 'std dev', '% cv']) {
    const t0 = Date.now();
    parseTable('Conc\t' + name + ' '.repeat(200000) + 'x\tR\n1\t2\t3\n2\t3\t4');
    assert.ok(Date.now() - t0 < 200, `${name}: ${Date.now() - t0} ms`);
  }
});
