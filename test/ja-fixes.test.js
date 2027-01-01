// Fixes from the /ja/ customer and design reviews (2027-01-01). Parser fixes hold for every page (same src/parse.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTable, headerUnit } from '../src/parse.js';
import { fit4pl } from '../src/fit4pl.js';
import { toJa } from '../src/messages-ja.js';

const read = p => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
const ja = read('ja/index.html'), app = read('app.js'), pl = read('4pl.js'), css = read('style.css');
const curve = d => 100 / (1 + d / 300); // IC50 300 nM, Hill 1
const DOSES = [1, 3, 10, 30, 100, 300, 1000, 3000];

test('1. dose unit read from fullwidth (nM), [nM], /nM and "conc nM" headers; unit-like header not read warns', () => {
  for (const h of ['濃度（nM）', '濃度 [nM]', '濃度/nM', 'Conc / nM', 'Conc (nM)', 'conc nM', '濃度 （ｎＭ）']) assert.equal(headerUnit(h).unit, 'nM', h);
  assert.equal(headerUnit('Conc (μM)').unit, 'µM', 'Greek mu maps to the micro sign');
  assert.equal(headerUnit('Conc ng/mL').unit, 'ng/mL');
  assert.deepEqual(headerUnit('Dose/Response'), { unit: null, unread: false });
  assert.deepEqual(headerUnit('Conc'), { unit: null, unread: false });
  assert.equal(headerUnit('濃度 nM単位').unread, true);
  const t = parseTable('濃度（nM）\tR1\n' + DOSES.map(d => `${d}\t${curve(d)}`).join('\n'));
  assert.equal(t.unit, 'nM'); assert.deepEqual(t.warnings, []);
  const w = parseTable('濃度 nM単位\tR1\n1\t90\n10\t50').warnings;
  assert.match(w[0], /Could not read the dose unit/);
  assert.ok(headerUnit('('.repeat(1e5) + 'x'.repeat(1e5)) !== undefined, 'long header is fast');
  // both pages take the unit from the parser, not from their own "(...)" regex
  assert.match(app, /if \(t\.unit\) \{ \$\('unit'\)\.value = t\.unit;/);
  assert.match(pl, /if \(t\.unit\) \$\('unit'\)\.value = t\.unit;/);
  assert.doesNotMatch(app + pl, /header\[0\]\.match\(/);
});

test('2. mean/SD/SEM/n columns are left out with a visible warning, not fitted as replicates', () => {
  const rows = DOSES.map(d => { const y = curve(d); return `${d}\t${y - 2}\t${y}\t${y + 2}\t${y}\t2\t3`; });
  for (const hdr of ['濃度 (nM)\tn1\tn2\tn3\t平均\tSD\tn', 'Conc (nM)\tRep1\tRep2\tRep3\tMean\tSEM\tN']) {
    const t = parseTable(hdr + '\n' + rows.join('\n'));
    assert.equal(t.responses[0].length, 3);
    assert.match(t.warnings[0], /Left out 3 columns that look like summary statistics/);
    const f = fit4pl(t.doses, t.responses);
    assert.ok(Math.abs(f.ic50 / 300 - 1) < 0.02, `IC50 ${f.ic50}`);
  }
  // only mean + SD: the mean is the response, SD left out
  const t = parseTable('濃度 (nM)\t平均\tSD\n' + DOSES.map(d => `${d}\t${curve(d)}\t3`).join('\n'));
  assert.deepEqual(t.responses.map(r => r.length), DOSES.map(() => 1));
  assert.match(t.warnings[0], /"SD"[\s\S]*mean column is fitted as a single response/);
  assert.ok(Math.abs(fit4pl(t.doses, t.responses).ic50 / 300 - 1) < 0.01);
  assert.throws(() => parseTable('Conc\tSD\tn\n1\t2\t3\n2\t2\t3'), /Only summary columns/);
  // replicate headers that merely start like a stat word stay
  assert.equal(parseTable('Conc\tsensor\tNeg\n1\t2\t3\n2\t4\t5').responses[0].length, 2);
  // the app shows the parser's warnings
  assert.match(app, /lastFit\.warnings\.unshift\(\.\.\.t\.warnings\)/);
  assert.match(pl, /lastFit\.warnings\.unshift\(\.\.\.t\.warnings\)/);
});

test('3. quoted CSV cells with a thousands comma: "1,000" is 1000', () => {
  const t = parseTable('Conc,Rep1,Rep2\n"1,000",50,"51"\n"0,5",90,91\n0.1,"99",98');
  assert.deepEqual(t.doses, [1000, 0.5, 0.1]);
  assert.deepEqual(t.responses[0], [50, 51]);
  assert.throws(() => parseTable('Conc,R\n1,20\n2.5,"a ""q"""'), /response is not a number: "a "q""/);
});

test('4. NFKC: fullwidth digits, point, minus, percent', () => {
  const t = parseTable('０．１\t98％\n1E－8\t0．5\n1\t 50 %');
  assert.deepEqual(t.doses, [0.1, 1e-8, 1]);
  assert.deepEqual(t.responses, [[98], [0.5], [50]]);
});

test('5. a lone dash (-, －, —, –) is a missing value', () => {
  const t = parseTable('1\t50\t-\n2\t－\t40\n3\t—\t30\n4\t–\t20');
  assert.deepEqual(t.responses, [[50, null], [null, 40], [null, 30], [null, 20]]);
});

test('6. negative doses: message says log, not zero dose', () => {
  assert.throws(() => parseTable('-8\t90\n-7\t70\n-6\t30'), e => /log10 concentrations/.test(e.message) && !/zero-dose/.test(e.message));
  assert.throws(() => parseTable('1\t90\n-7\t70'), /Line 2: the dose is negative/);
});

test('7. Japanese wording from the customer review', () => {
  for (const s of ['>計算する<', '>サンプルで試す<', '4PL フィッティングによる', '濃度（対数変換前の値）', '阻害率', '生存率', '1 カラム幅 85 mm',
    '1 カラム（85 mm）', '濃度 0 のコントロール', 'ヒル係数（Hill slope）', 'データが正規化済みで', 'プラトーに達していない', 'Prism ほど多機能ではありませんが', '× HillSlope'])
    assert.ok(ja.includes(s), s);
  for (const s of ['フィットする', '実数', '段幅', '対照', '届いていない', 'もっと多くのこと', ' x HillSlope', '1 段']) assert.ok(!ja.includes(s), s);
  // first visible ヒル係数 (after <body>) carries the English term
  const body = ja.slice(ja.indexOf('<body'));
  assert.equal(body.indexOf('ヒル係数'), body.indexOf('ヒル係数（Hill slope）'));
  assert.match(ja.match(/<label>Y 軸ラベル[^<]*/)[0], /阻害率[\s\S]*生存率/);
});

test('8. design: nowrap H1 tail, no spurious space in lede, line-height 1.7 for ja, logo to /ja/', () => {
  assert.match(css, /\.nw \{ white-space: nowrap; \}/);
  assert.match(css, /html:lang\(ja\) body \{[^}]*line-height: 1\.7;/);
  assert.match(ja, /得られます。1 本のカーブなら/);
  assert.match(ja, /<a class="mark" href="\/ja\/">/);
});

test('optional: Japanese errors and warnings on /ja/ only', () => {
  assert.match(app, /const tr = document\.documentElement\.lang === 'ja' \? toJa : m => m;/);
  assert.match(app, /showError\(tr\(e\.message\)\)/);
  assert.match(app, /li\.textContent = tr\(w\)/);
  const msg = f => { try { f(); } catch (e) { return e.message; } };
  assert.match(toJa(msg(() => parseTable("1\t2\n０．０１x\t1"))), /^2 行目：1 列目（濃度）が数値ではありません：「0.01x」/);
  assert.match(toJa(msg(() => parseTable('-8\t1\n-7\t2'))), /常用対数/);
  assert.match(toJa(parseTable('Conc\tR\tSD\n1\t2\t3').warnings[0]), /除外しました：\"SD\"/);
  assert.match(toJa('2 zero-dose rows left out of the fit (no place on a log axis); use them to normalize instead.'), /濃度 0 の行（2 行）/);
  assert.equal(toJa('Copied.'), 'コピーしました。');
  assert.equal(toJa('something new'), 'something new', 'unknown messages stay in English');
  // every fit4pl warning has a Japanese version
  for (const w of [...readFileSync(new URL('../src/fit4pl.js', import.meta.url), 'utf8').matchAll(/warnings\.push\('([^']+)'\)/g)].map(m => m[1]))
    assert.notEqual(toJa(w), w, w);
});

test('2b. replicate headers "n=1", "n 1", "ｎ＝１", "SD 1", "SE 1" stay replicates (cético 01/01 06:54)', () => {
  for (const hdr of ['Conc\tn=1\tn=2\tn=3', 'Conc\tn 1\tn 2\tn 3', '濃度\tｎ＝１\tｎ＝２\tｎ＝３', 'Conc\tSD 1\tSD 2\tSD 3', 'Conc\tSE 1\tSE 2\tSE 3']) {
    const t = parseTable(hdr + '\n1\t10\t11\t12\n10\t50\t51\t52\n100\t90\t91\t92');
    assert.equal(t.responses[0].length, 3, hdr);
  }
  const t = parseTable('Conc\tRep1\tRep2\tMean\tSD\tn\n1\t10\t12\t11\t1\t2\n10\t50\t52\t51\t1\t2\n100\t90\t92\t91\t1\t2');
  assert.equal(t.responses[0].length, 2);
});
