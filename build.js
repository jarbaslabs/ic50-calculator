// Builds dist/ (deployed as the Worker "ic50" at ic50.jarbaslabs.dev): site/* plus src/* as lib/.
// Optional: set CF_BEACON_TOKEN to turn the commented Cloudflare Web Analytics placeholder into a live beacon.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
const root = new URL('.', import.meta.url);
const dist = new URL('dist/', root);
rmSync(dist, { recursive: true, force: true });
mkdirSync(new URL('lib/', dist), { recursive: true });
cpSync(new URL('site/', root), dist, { recursive: true, filter: s => !s.endsWith('sitemap-entry.xml') });
cpSync(new URL('src/', root), new URL('lib/', dist), { recursive: true });

export function injectBeacon(html, token) {
  const block = /<!-- Cloudflare Web Analytics:[\s\S]*?-->/;
  const tag = `<!-- Cloudflare Web Analytics (no cookies) -->\n<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${token}"}'></script>`;
  return token ? html.replace(block, tag) : html;
}

const token = process.env.CF_BEACON_TOKEN || '';
const walk = dir => readdirSync(dir).flatMap(f => { const p = dir + '/' + f; return statSync(p).isDirectory() ? walk(p) : [p]; });
let n = 0;
for (const p of walk(dist.pathname.replace(/\/$/, '')).filter(p => p.endsWith('.html'))) {
  const out = injectBeacon(readFileSync(p, 'utf8'), token);
  writeFileSync(p, out); if (out.includes('beacon.min.js" data-cf-beacon') && !out.includes('"TOKEN"')) n++;
}
console.log(`built dist/ (${n} pages with Web Analytics${token ? '' : ', NO TOKEN FOUND'})`);
