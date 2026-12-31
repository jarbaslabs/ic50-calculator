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
  else if (sample.includes(',') && !/^\s*[-+]?\d+,\d+\s*$/m.test(sample)) delim = ',';
  else delim = /\s+/;
  // With tab/semicolon/space separators a comma is a decimal mark (European Excel).
  const commaDecimal = delim !== ',';
  const num = s => {
    let t = String(s).trim();
    if (t === '') return null;
    if (commaDecimal) t = t.replace(',', '.');
    t = t.replace(/^"|"$/g, '');
    const v = Number(t);
    return Number.isFinite(v) ? v : NaN;
  };
  const rows = lines.map(l => l.split(delim));
  let header = null;
  if (rows.length && Number.isNaN(num(rows[0][0]) ?? NaN)) header = rows.shift().map(s => s.trim().replace(/^"|"$/g, ''));
  const doses = [], responses = [];
  rows.forEach((r, i) => {
    const d = num(r[0]);
    if (d === null || Number.isNaN(d)) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: the first column (dose) is not a number: "${r[0]}"`);
    const reps = r.slice(1).map(num);
    if (reps.some(v => Number.isNaN(v))) throw new Error(`Line ${i + 1 + (header ? 1 : 0)}: a response is not a number.`);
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
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
