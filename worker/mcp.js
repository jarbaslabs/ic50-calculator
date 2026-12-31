// MCP over Streamable HTTP, stateless, JSON responses only (no SSE, no sessions). One JSON-RPC message per POST.
import { TOOLS, publicTools, InputError } from './tools.js';

export const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER = { name: 'ic50-calculator', title: 'IC50 Calculator (4PL)', version: '0.1.1', websiteUrl: 'https://ic50.jarbaslabs.dev/' };
const INSTRUCTIONS = 'Dose-response math for data analysis agents. fit_dose_response fits one 4PL curve and returns IC50/EC50 with a 95% CI, Hill slope, plateaus, R² and warnings. interpolate_samples back-calculates unknown sample concentrations from a 4PL standard curve (ELISA). One curve per call, 4PL only. Free, no key; 30 tool calls per minute per IP.';

const validId = (id) => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)) || id === null;

/** Returns a JSON-RPC response object, or null for notifications and client responses (HTTP 202). */
export function handleMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return rpcError(null, -32600, 'invalid request');
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id');
  const id = hasId && validId(msg.id) ? msg.id : null;
  if (msg.jsonrpc !== '2.0' || (hasId && !validId(msg.id))) return rpcError(id, -32600, 'invalid request');
  if (typeof msg.method !== 'string') {
    if (hasId && ('result' in msg || 'error' in msg)) return null; // a response from the client: accept
    return rpcError(id, -32600, 'invalid request');
  }
  if (!hasId) return null; // notification, e.g. notifications/initialized
  const params = msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params) ? msg.params : {};
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: publicTools });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return rpcError(id, -32602, 'unknown tool: use fit_dose_response or interpolate_samples');
      const args = params.arguments === undefined ? {} : params.arguments;
      try {
        const r = tool.run(args);
        return ok({ content: [{ type: 'text', text: summaryLine(tool.name, r) + '\n\n' + JSON.stringify(r) }], structuredContent: r });
      } catch (e) {
        const m = e instanceof InputError ? e.message : 'internal error';
        return ok({ isError: true, content: [{ type: 'text', text: m }] });
      }
    }
    default: return rpcError(id, -32601, 'method not found');
  }
}

export const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

const g = (v) => (v === null ? 'n/a' : Number(v).toPrecision(4));
function summaryLine(name, r) {
  if (name === 'fit_dose_response') return `${r.label} = ${g(r.ic50)} (95% CI ${g(r.ic50_ci95[0])} to ${g(r.ic50_ci95[1])}), Hill ${g(r.hill)}, bottom ${g(r.bottom)}, top ${g(r.top)}, R² ${g(r.r_squared)}, n ${r.n}` + (r.warnings.length ? `. Warnings: ${r.warnings.length}` : '');
  const c = r.counts;
  return `${r.results.length} samples: ${c.ok} ok, ${c.extrapolated} extrapolated, ${c.below} below range, ${c.above} above range, ${c.invalid} invalid`;
}
