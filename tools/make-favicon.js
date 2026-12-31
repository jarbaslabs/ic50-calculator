// Writes site/favicon.svg and site/favicon.ico (32x32, 32-bit BMP inside ICO): a falling sigmoid (dose-response
// curve) in white on a blue rounded square. No dependencies. Run: node tools/make-favicon.js
import { writeFileSync } from 'node:fs';

const BG = [0x1d, 0x35, 0x57]; // RGB
const sig = t => 1 / (1 + Math.exp(10 * (t - 0.5))); // t, result in 0..1

// Curve in a 32-unit box: x from 5 to 27, y from 8 (top plateau) to 24 (bottom plateau).
const curve = [];
for (let i = 0; i <= 200; i++) { const t = i / 200; curve.push([5 + 22 * t, 24 - 16 * sig(t)]); }

const svgPath = curve.filter((_, i) => i % 10 === 0).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#1d3557"/>` +
  `<path d="${svgPath}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>\n`;
writeFileSync(new URL('../site/favicon.svg', import.meta.url), svg);

// Raster: 4x4 supersampling per pixel. Inside rounded square = BG; within 1.5 units of the curve = white.
const S = 32, R = 6;
function inRounded(x, y) {
  const cx = Math.min(Math.max(x, R), S - R), cy = Math.min(Math.max(y, R), S - R);
  return (x - cx) ** 2 + (y - cy) ** 2 <= R * R;
}
function nearCurve(x, y) {
  for (const [cx, cy] of curve) if ((x - cx) ** 2 + (y - cy) ** 2 <= 2.25) return true;
  return false;
}
const pixels = Buffer.alloc(S * S * 4);
for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
  let a = 0, w = 0;
  for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
    const x = px + (sx + 0.5) / 4, y = py + (sy + 0.5) / 4;
    if (!inRounded(x, y)) continue;
    a++; if (nearCurve(x, y)) w++;
  }
  const f = a ? w / a : 0;
  const rgb = BG.map(c => Math.round(c + (255 - c) * f));
  const row = S - 1 - py; // BMP rows are bottom-up
  const o = (row * S + px) * 4;
  pixels[o] = rgb[2]; pixels[o + 1] = rgb[1]; pixels[o + 2] = rgb[0]; pixels[o + 3] = Math.round(255 * a / 16);
}
const dib = Buffer.alloc(40);
dib.writeUInt32LE(40, 0); dib.writeInt32LE(S, 4); dib.writeInt32LE(S * 2, 8); dib.writeUInt16LE(1, 12); dib.writeUInt16LE(32, 14);
dib.writeUInt32LE(0, 16); dib.writeUInt32LE(S * S * 4 + S * 4, 20);
const andMask = Buffer.alloc(S * 4); // all 0: alpha channel decides transparency
const image = Buffer.concat([dib, pixels, andMask]);
const head = Buffer.alloc(22);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
head.writeUInt8(S, 6); head.writeUInt8(S, 7); head.writeUInt8(0, 8); head.writeUInt8(0, 9);
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(image.length, 14); head.writeUInt32LE(22, 18);
writeFileSync(new URL('../site/favicon.ico', import.meta.url), Buffer.concat([head, image]));
console.log('wrote site/favicon.svg and site/favicon.ico');
