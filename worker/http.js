// Response helpers: security headers on every worker response, CORS only for /mcp and /api/*.
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};
export const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store',
};

export function json(body, status = 200, { cors = false, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY, ...(cors ? CORS : {}), ...headers },
  });
}
export function text(body, status = 200, { cors = false, headers = {} } = {}) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY, ...(cors ? CORS : {}), ...headers } });
}
export function empty(status, { cors = false, headers = {} } = {}) {
  return new Response(null, { status, headers: { ...SECURITY, ...(cors ? CORS : {}), ...headers } });
}

/** Reads the body as text, stopping as soon as it passes max bytes (works without Content-Length too). Null = too large. */
export async function readCapped(request, max) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > max) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { try { await reader.cancel(); } catch {} return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  return new TextDecoder().decode(all);
}
