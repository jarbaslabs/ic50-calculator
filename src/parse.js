// Parse pasted dose-response data (Excel copy = TSV, CSV, semicolon CSV, spaces).
// First column = dose, other columns = replicate responses. Optional header row.
// Pure ES module.

// Same cap as the fit engine (src/fit4pl.js MAX_POINTS); +1 allows a header line.
export const MAX_ROWS = 10000;

export function parseTable(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Paste some data first: dose in the first column, responses in the next columns.');
  // NFKC turns fullwidth input from Japanese/Chinese Excel (０．１, 1E－8, 98％, （nM）, ideographic space) into ASCII;
  // it also maps the micro sign to Greek mu, so map it back (the app's default unit is written with the micro sign).
  text = text.normalize('NFKC').replace(/\u03bc/g, '\u00b5');
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim() !== '');
  if (lines.length > MAX_ROWS + 1) throw new Error(`Too many rows (max ${MAX_ROWS}). Paste one dose-response curve at a time.`);
  const sample = lines.slice(0, 5).join('\n');
  let delim;
  if (sample.includes('\t')) delim = '\t';
  else if (sample.includes(';')) delim = ';';
  // A lone "1,55" line reads as one comma-decimal number, unless other lines use dot decimals (English CSV).
  else if (sample.includes(',') && !(/^\s*[-+]?\d+,\d+\s*$/m.test(sample) && !/\d\.\d/.test(sample))) delim = ',';
  else delim = /\s+/;
  // With tab/semicolon/space separators a comma is a decimal mark (European Excel).
  const commaDecimal = delim !== ',';
  const rows = lines.map(l => splitLine(l, delim));
  // Which mark is the decimal, decided for the whole table: "0,5" anywhere means comma decimals (then "1.000" is a
  // thousand), "0.01" anywhere means dot decimals (then "1,000" is a thousand). A cell with both: the last one is decimal.
  let locale = null;
  if (commaDecimal) {
    // Only number-like cells count, so a header such as "conc 0,5 mM" cannot pick the locale.
    const cells = rows.flat().map(c => c.trim().replace(/^"|"$/g, '')).filter(c => /^[-+]?[\d.,]+([eE][-+]?\d+)?$/.test(c));
    const br = cells.some(c => /\d,\d/.test(c) && !/^[-+]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(c));
    const us = cells.some(c => /\d\.\d/.test(c) && !/^[-+]?\d{1,3}(\.\d{3})+(,\d*)?$/.test(c));
    if (br && !us) locale = 'comma'; else if (us && !br) locale = 'dot';
  }
  const num = s => {
    let t = String(s).trim().replace(/^"|"$/g, '');
    if (t.endsWith('%')) t = t.slice(0, -1).trim(); // "98%": no regex, a long space run must stay linear
    if (t === '') return null;
    if (!commaDecimal && t.includes(',')) {
      // A comma inside a quoted CSV cell: "1,000" is a thousands separator, a lone "0,5" a decimal comma.
      t = /^[-+]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
    } else if (commaDecimal) {
      const both = t.includes(',') && t.includes('.');
      const mark = both ? (t.lastIndexOf(',') > t.lastIndexOf('.') ? 'comma' : 'dot') : locale;
      if (mark === 'comma') t = t.replace(/\./g, '').replace(',', '.');
      else if (mark === 'dot') t = t.replace(/,/g, '');
      else t = t.replace(',', '.');
    }
    const v = Number(t);
    return Number.isFinite(v) ? v : NaN;
  };
  // Missing-value markers from Excel/R/pandas count as an empty cell in the response columns.
  // A lone dash (hyphen, en/em dash, minus sign; fullwidth ones are hyphens after NFKC) also means missing.
  const MISSING = /^(na|n\/a|#n\/a|nan|n\.d\.|nd|null|[-\u2010-\u2015\u2212\u30fc])$/i;
  const rep = s => MISSING.test(String(s).trim().replace(/^"|"$/g, '')) ? null : num(s);
  // Echo a bad cell in the error, shortened: a pasted 400k-char cell must not fill the page.
  const show = c => { const t = String(c).trim(); return t.length > 40 ? t.slice(0, 40) + '…' : t; };
  let header = null;
  if (rows.length && Number.isNaN(num(rows[0][0]) ?? NaN)) header = rows.shift().map(s => s.trim().replace(/^"|"$/g, ''));
  const warnings = [];
  // Summary columns (mean, SD, SEM, n...) next to the replicates are not replicates: leave them out, say so. With no
  // replicate column left, the mean column (if any) is the response.
  if (header) {
    const stat = header.map((h, j) => j > 0 && SUMMARY.test(h.trim()));
    if (stat.some(Boolean)) {
      const keep = header.map((_, j) => j === 0 || !stat[j]);
      let meanOnly = false;
      if (keep.filter(Boolean).length === 1) {
        const m = header.findIndex((h, j) => j > 0 && MEAN.test(h.trim()));
        if (m < 0) throw new Error('Only summary columns (SD, SEM, n) after the dose: paste the replicate responses, or the mean, next to the dose.');
        keep[m] = true; meanOnly = true;
      }
      const dropped = header.filter((_, j) => !keep[j]);
      warnings.push(`Left out ${dropped.length} column${dropped.length > 1 ? 's' : ''} that look${dropped.length > 1 ? '' : 's'} like summary statistics, not replicates: ${dropped.map(h => '"' + show(h) + '"').join(', ')}.` +
        (meanOnly ? ' The mean column is fitted as a single response; paste the replicates for honest confidence intervals.' : ''));
      header = header.filter((_, j) => keep[j]);
      for (let i = 0; i < rows.length; i++) rows[i] = rows[i].filter((_, j) => keep[j] ?? true);
    }
  }
  const unitInfo = header && header[0] ? headerUnit(header[0]) : { unit: null, unread: false };
  if (unitInfo.unread) warnings.push(`Could not read the dose unit from the header "${show(header[0])}": check the unit box (default µM) before using the result.`);
  const doses = [], responses = [];
  rows.forEach((r, i) => {
    const d = num(r[0]);
    if (d === null || Number.isNaN(d)) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: the first column (dose) is not a number: "${show(r[0])}"`);
    if (d < 0) throw new Error(rows.every(x => !(num(x[0]) > 0))
      ? 'All doses are zero or negative: they look like log10 concentrations. Paste the concentration itself, not its log (for example 1e-8, not -8).'
      : `Line ${i + 1 + (header ? 1 : 0)}: the dose is negative (${show(r[0])}). Paste the concentration itself, not its log (for example 1e-8, not -8).`);
    const reps = r.slice(1).map(rep);
    const bad = r.slice(1).find((c, j) => Number.isNaN(reps[j]));
    if (bad !== undefined) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: a response is not a number: "${show(bad)}". Leave the cell empty for a missing value.`);
    if (!reps.some(v => v !== null)) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: no response values.`);
    doses.push(d);
    responses.push(reps);
  });
  if (!doses.length) throw new Error('No data rows found.');
  return { header, doses, responses, unit: unitInfo.unit, warnings };
}

// Header names of summary columns: mean, SD, SEM, n, CV, median (English and Japanese).
const MEAN = /^(mean|average|avg|平均値?)(?![a-z0-9])/i;
const SUMMARY = /^(mean|average|avg|sd|s\.d\.?|stdev|std\.?\s*dev\.?|std|standard (deviation|error)|sem|s\.e\.m\.?|se|s\.e\.?|n|count|cv|%\s*cv|median|平均値?|標準偏差|標準誤差|中央値|偏差)(?![a-z0-9]|\s*(?:[=#_.\-]\s*)?\d)/i;

// A CSV/TSV line split on a string delimiter, keeping double-quoted cells ("1,000") whole; a doubled quote is a quote.
function splitLine(l, delim) {
  if (typeof delim !== 'string' || !l.includes('"')) return l.split(delim);
  const out = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) {
      if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"' && cur.trim() === '') { q = true; cur = ''; }
    else if (c === delim) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// Dose unit from the first header cell: "Conc (nM)", "濃度（nM）" (fullwidth, after NFKC), "Conc [nM]", "濃度/nM",
// "conc nM". unread = the header mentions something unit-like that was not read (so the default µM may be wrong).
const UNIT = /^(?:[fpnµu]?M|[fpnµum]?mol\/L|[pnµum]?g\/m?L|%|ppm)$/;
export function headerUnit(h) {
  h = String(h).normalize('NFKC').replace(/\u03bc/g, '\u00b5').trim().slice(0, 200); // cap: linear-time regexes below
  let m = h.match(/\(([^()]+)\)/) || h.match(/\[([^[\]]+)\]/);
  if (m && m[1].trim()) return { unit: m[1].trim(), unread: false };
  m = h.match(/^(.*?[^\s/,:_])\s*(?:\/|,|:|_|\s)\s*([^\s/,:_]+)$/);
  if (m && UNIT.test(m[2])) return { unit: m[2], unread: false };
  m = h.match(/\s(\S+)$/);
  if (m && UNIT.test(m[1])) return { unit: m[1], unread: false };
  return { unit: null, unread: /(^|[^a-z])[fpnµu]M(?![a-z])|mol\/?L|g\/m?L|molar/i.test(h) };
}

// Text cell for a TSV/CSV the user pastes into Excel/Sheets: a label starting with = + - @ (or tab/CR) would run as a
// formula there (CSV/formula injection), so prefix it with an apostrophe. Numbers are passed through unchanged.
export function safeCell(v) {
  if (typeof v !== 'string') return v;
  const s = v.replace(/[\t\r\n]/g, ' ');
  // Leading whitespace (any Unicode space, BOM), invisible format chars (\p{Cf}: zero-width, LRM/RLM, soft hyphen) or
  // quotes before =+-@ (or their fullwidth forms) still start a formula in Excel/Sheets.
  return /^[\s\p{Cf}"]*[=+\-@\uff1d\uff0b\uff0d\uff20]/u.test(s) ? "'" + s : s;
}
