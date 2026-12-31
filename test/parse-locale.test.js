import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTable } from '../src/parse.js';

test('pt-BR thousands with comma decimals: 1.000 is a thousand', () => {
  const t = parseTable('Conc\tOD\n0,5\t0,12\n1.000\t1,85\n1.000,5\t1,9');
  assert.deepEqual(t.doses, [0.5, 1000, 1000.5]);
  assert.deepEqual(t.responses[1], [1.85]);
});

test('US thousands with dot decimals in a tab paste: 1,000 is a thousand', () => {
  const t = parseTable('0.01\t2.1\n1,000\t98.5');
  assert.deepEqual(t.doses, [0.01, 1000]);
});

test('ambiguous single-mark tables keep the old reading', () => {
  assert.deepEqual(parseTable('0,5\t20\n1\t50').doses, [0.5, 1]);
  assert.deepEqual(parseTable('0.5\t20\n1\t50').doses, [0.5, 1]);
});

test('missing-value markers count as empty response cells', () => {
  const t = parseTable('0.1\t10\tNA\t12\n1\t#N/A\t50\t52\n10\tn.d.\t90\tnan');
  assert.deepEqual(t.responses, [[10, null, 12], [null, 50, 52], [null, 90, null]]);
});

test('a bad response cell is named in the error', () => {
  assert.throws(() => parseTable('0.1\t10\n1\tabc'), /"abc"\. Leave the cell empty/);
});

test('English CSV with an integer-only row is still comma-delimited', () => {
  const t = parseTable('0.01,2.1\n1,55\n10,97.3');
  assert.deepEqual(t.doses, [0.01, 1, 10]);
  assert.deepEqual(t.responses[1], [55]);
});

test('a header with a comma number does not pick the locale', () => {
  const t = parseTable('dose\tconc 0,5 mM\n0.25\t1,000\n0.1\t2');
  assert.deepEqual(t.responses, [[1000], [2]]);
});
