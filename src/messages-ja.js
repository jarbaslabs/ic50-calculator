// Japanese versions of the calculator's error and warning messages, for /ja/ only (app.js picks it by <html lang>).
// A message with no entry stays in English. Captured pieces (line numbers, cell text) are passed through as text.
const JA = [
  [/^Paste some data first/, () => '先にデータを貼り付けてください：1 列目に濃度、2 列目以降に反応値。'],
  [/^Too many rows \(max (\d+)\)/, (m) => `行が多すぎます（最大 ${m[1]} 行）。用量反応曲線は 1 本ずつ貼り付けてください。`],
  [/^Line (\d+): the first column \(dose\) is not a number: "([\s\S]*)"$/, (m) => `${m[1]} 行目：1 列目（濃度）が数値ではありません：「${m[2]}」。1 列目は濃度にしてください。`],
  [/^Line (\d+): a response is not a number: "([\s\S]*)"\./, (m) => `${m[1]} 行目：反応値が数値ではありません：「${m[2]}」。欠損値はセルを空にしてください。`],
  [/^Line (\d+): no response values\.$/, (m) => `${m[1]} 行目：反応値がありません。`],
  [/^No data rows found\.$/, () => 'データ行が見つかりません。'],
  [/^All doses are zero or negative/, () => '濃度がすべて 0 以下です。常用対数（log）の値のようです。対数変換前の濃度を貼り付けてください（例：-8 ではなく 1e-8）。'],
  [/^Line (\d+): the dose is negative \(([\s\S]*)\)\./, (m) => `${m[1]} 行目：濃度が負の値です（${m[2]}）。対数変換前の濃度を貼り付けてください（例：-8 ではなく 1e-8）。`],
  [/^Only summary columns/, () => '濃度の後が要約統計量（SD、SEM、n）の列だけです。反復の値か平均値の列を貼り付けてください。'],
  [/^Left out (\d+) columns? that looks? like summary statistics, not replicates: ([\s\S]*?)\.( The mean column)?/, (m) => `要約統計量の列と判断し、反復として扱わずに除外しました：${m[2]}。` + (m[3] ? '平均値の列を 1 つの反応値としてフィッティングしました。正しい信頼区間のためには反復の値を貼り付けてください。' : '')],
  [/^Could not read the dose unit from the header "([\s\S]*)":/, (m) => `見出し「${m[1]}」から濃度の単位を読み取れませんでした。結果を使う前に「濃度の単位」欄（初期値 µM）を確認してください。`],
  [/^(\d+) zero-dose rows? left out of the fit/, (m) => `濃度 0 の行（${m[1]} 行）は対数軸に置けないため、フィッティングから除外しました。正規化に使ってください。`],
  [/^need at least 4 different doses \(got (\d+)\)/, (m) => `異なる濃度が 4 つ以上必要です（現在 ${m[1]} つ）。`],
  [/^all responses are identical/, () => '反応値がすべて同じです。フィッティングする曲線がありません。'],
  [/^need more data points than fitted parameters/, () => 'データ点の数がパラメータの数より多い必要があります。'],
  [/^The Hill slope is extremely steep/, () => 'ヒル係数が非常に急です。変化全体が 2 つの濃度の間にあるため、IC50 はその範囲までしか決まりません。その範囲に濃度を追加するか、ヒル係数を固定してください。'],
  [/^The fit did not fully converge/, () => 'フィッティングが完全には収束しませんでした。データと結果を確認してください。'],
  [/^The IC50 lies outside the tested dose range/, () => 'IC50 が測定した濃度範囲の外にあります。外挿のため、信頼区間は信頼できません。'],
  [/^The confidence interval could not be computed/, () => '信頼区間を計算できませんでした（フィッティングが不定です）。Top や Bottom の固定を試してください。'],
  [/^The IC50 is poorly determined/, () => 'IC50 の精度が低いです（信頼区間が広い）。中間付近の濃度を増やすか、Top / Bottom を固定すると改善します。'],
  [/^Copied\.$/, () => 'コピーしました。'],
  [/^Copy failed/, () => 'コピーできませんでした。テキストを選択して手動でコピーしてください。'],
];

export function toJa(msg) {
  const s = String(msg);
  for (const [re, f] of JA) { const m = s.match(re); if (m) return f(m); }
  return s;
}
