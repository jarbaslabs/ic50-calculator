// Parse pasted dose-response data (Excel copy = TSV, CSV, semicolon CSV, spaces).
// First column = dose, other columns = replicate responses. Optional header row.
// Pure ES module.

// Same cap as the fit engine (src/fit4pl.js MAX_POINTS); +1 allows a header line.
export const MAX_ROWS = 10000;

export function parseTable(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Paste some data first: dose in the first column, responses in the next columns.');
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
  const rows = lines.map(l => l.split(delim));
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
    if (t === '') return null;
    if (commaDecimal) {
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
  const MISSING = /^(na|n\/a|#n\/a|nan|n\.d\.|nd|null)$/i;
  const rep = s => MISSING.test(String(s).trim().replace(/^"|"$/g, '')) ? null : num(s);
  // Echo a bad cell in the error, shortened: a pasted 400k-char cell must not fill the page.
  const show = c => { const t = String(c).trim(); return t.length > 40 ? t.slice(0, 40) + '…' : t; };
  let header = null;
  if (rows.length && Number.isNaN(num(rows[0][0]) ?? NaN)) header = rows.shift().map(s => s.trim().replace(/^"|"$/g, ''));
  const doses = [], responses = [];
  rows.forEach((r, i) => {
    const d = num(r[0]);
    if (d === null || Number.isNaN(d)) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: the first column (dose) is not a number: "${show(r[0])}"`);
    const reps = r.slice(1).map(rep);
    const bad = r.slice(1).find((c, j) => Number.isNaN(reps[j]));
    if (bad !== undefined) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: a response is not a number: "${show(bad)}". Leave the cell empty for a missing value.`);
    if (!reps.some(v => v !== null)) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: no response values.`);
    doses.push(d);
    responses.push(reps);
  });
  if (!doses.length) throw new Error('No data rows found.');
  return { header, doses, responses };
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
