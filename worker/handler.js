// Routing for the worker paths (/mcp, /api/*, /openapi.json, /.well-known/*); everything else goes to static assets.
import { json, text, empty, readCapped } from './http.js';
import { handleMessage, rpcError } from './mcp.js';
import { fitDoseResponse, interpolateSamples, InputError } from './tools.js';
import { OPENAPI } from './openapi.js';

export const MAX_BODY = 256 * 1024;
// Public Ed25519 key for the official MCP Registry HTTP auth (same Jarbas Labs key as license-as-of).
export const REGISTRY_AUTH = 'v=MCPv1; k=ed25519; p=ejaMT/Pe9196doYWJ22ncHyDisrBXZjxrrMVxvJ0wIs=';
const LIMITED = 'rate limited: max 30 calls per minute per IP, try again in a minute';

/** Rate-limit key: IPv4 as is; IPv6 by its /64 (copied from license-as-of). */
export function ipKey(ip) {
  if (!ip) return 'unknown';
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
/** true unless the LIMITER Durable Object says no. No binding (dev) or a DO failure fails open. */
export async function allowed(request, env) {
  if (!env || !env.LIMITER) return true;
  try {
    const stub = env.LIMITER.get(env.LIMITER.idFromName(ipKey(request.headers.get('cf-connecting-ip'))));
    const r = await stub.fetch('https://limiter/?n=1');
    return (await r.json()).success !== false;
  } catch (e) { console.error('LIMITER failed open:', e && e.message); return true; }
}

// Usage counter (Workers Analytics Engine, dataset ic50_uso; same shape as license-as-of): door, call, outcome and the
// User-Agent's first product token only. No IP, no body, no data: it separates real tool calls from directory probes
// that only initialize/list. Never throws.
const METHODS = ['initialize', 'tools/list', 'tools/call', 'ping'];
export function uaToken(ua) { const t = String(ua || '').trim().split(/[\s/;(]/)[0].replace(/[^A-Za-z0-9._-]/g, '').slice(0, 32); return t || '(empty)'; }
export function count(env, request, door, event, outcome) {
  try {
    if (!env || !env.USO || typeof env.USO.writeDataPoint !== 'function') return;
    env.USO.writeDataPoint({ indexes: [door], blobs: [door, event, outcome, uaToken(request.headers.get('user-agent'))], doubles: [1] });
  } catch {}
}
const mcpEvent = (m) => (m && typeof m === 'object' && typeof m.method === 'string' ? (METHODS.includes(m.method) ? m.method : m.method.startsWith('notifications/') ? 'notification' : 'other') : 'invalid');
const mcpOutcome = (r) => (!r ? 'none' : r.error ? 'error' : r.result && r.result.isError ? 'tool-error' : 'ok');

async function readJson(request) {
  const t = await readCapped(request, MAX_BODY);
  if (t === null) return { tooLarge: true };
  try { return { body: JSON.parse(t) }; } catch { return { parseError: true, hint: /\b(NaN|-?Infinity)\b/.test(t.slice(0, MAX_BODY)) ? ': NaN and Infinity are not valid JSON; send null for a missing value (pandas: df.where(df.notna(), None))' : '' }; }
}

async function mcpRoute(request, env) {
  const cors = { cors: true };
  if (request.method === 'GET') return json({ error: 'POST JSON-RPC here (MCP Streamable HTTP, stateless). No SSE stream.' }, 405, { ...cors, headers: { Allow: 'POST, OPTIONS' } });
  if (request.method === 'DELETE') return empty(405, { ...cors, headers: { Allow: 'POST, OPTIONS' } });
  if (request.method !== 'POST') return json({ error: 'use POST' }, 405, { ...cors, headers: { Allow: 'POST, OPTIONS' } });
  const r = await readJson(request);
  if (r.tooLarge) { count(env, request, 'mcp', 'invalid', 'too-large'); return json(rpcError(null, -32600, 'request too large (max 256 KB)'), 413, cors); }
  if (r.parseError) { count(env, request, 'mcp', 'invalid', 'parse-error'); return json(rpcError(null, -32700, 'parse error' + r.hint), 400, cors); }
  const msg = r.body;
  if (Array.isArray(msg)) count(env, request, 'mcp', 'batch', 'error');
  if (Array.isArray(msg)) return json(rpcError(null, -32600, 'batch requests are not supported: send one JSON-RPC message per POST'), 400, cors);
  if (msg && typeof msg === 'object' && msg.method === 'tools/call' && msg.id !== undefined && !(await allowed(request, env))) {
    const id = typeof msg.id === 'string' || typeof msg.id === 'number' ? msg.id : null;
    count(env, request, 'mcp', 'tools/call', 'limited');
    return json(rpcError(id, -32000, LIMITED), 429, { ...cors, headers: { 'Retry-After': '60' } });
  }
  const out = handleMessage(msg);
  count(env, request, 'mcp', mcpEvent(msg), mcpOutcome(out));
  if (!out) return empty(202, cors);
  return json(out, out.error && out.error.code === -32600 ? 400 : 200, cors);
}

async function apiRoute(request, env, run, event) {
  const cors = { cors: true };
  if (request.method !== 'POST') return json({ error: 'use POST with a JSON body; see /openapi.json' }, 405, { ...cors, headers: { Allow: 'POST, OPTIONS' } });
  const r = await readJson(request);
  if (r.tooLarge) { count(env, request, 'api', event, 'too-large'); return json({ error: 'request too large (max 256 KB)' }, 413, cors); }
  if (r.parseError) { count(env, request, 'api', event, 'parse-error'); return json({ error: 'invalid JSON body' + r.hint }, 400, cors); }
  if (!(await allowed(request, env))) { count(env, request, 'api', event, 'limited'); return json({ error: LIMITED }, 429, { ...cors, headers: { 'Retry-After': '60' } }); }
  try { const out = run(r.body); count(env, request, 'api', event, 'ok'); return json(out, 200, cors); }
  catch (e) { count(env, request, 'api', event, e instanceof InputError ? 'bad-input' : 'error'); return e instanceof InputError ? json({ error: e.message }, 400, cors) : json({ error: 'internal error' }, 500, cors); }
}

export async function handle(request, env) {
  const { pathname } = new URL(request.url);
  const isApi = pathname === '/mcp' || pathname.startsWith('/api/');
  try {
    if (isApi && request.method === 'OPTIONS') return empty(204, { cors: true });
    if (pathname === '/mcp') return await mcpRoute(request, env);
    if (pathname === '/api/fit') return await apiRoute(request, env, fitDoseResponse, 'fit');
    if (pathname === '/api/interpolate') return await apiRoute(request, env, interpolateSamples, 'interpolate');
    if (pathname.startsWith('/api/')) return json({ error: 'not found: POST /api/fit or /api/interpolate' }, 404, { cors: true });
    if (pathname === '/openapi.json') return json(OPENAPI, 200, { headers: { 'Cache-Control': 'public, max-age=3600' } });
    if (pathname === '/.well-known/mcp-registry-auth') return text(REGISTRY_AUTH, 200, { headers: { 'Cache-Control': 'public, max-age=3600' } });
    if (pathname.startsWith('/.well-known/')) return text('not found', 404);
  } catch (e) {
    console.error('worker error:', e && e.message);
    return json({ error: 'internal error' }, 500, { cors: isApi });
  }
  return env.ASSETS.fetch(request);
}
