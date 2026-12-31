// Minimal OpenAPI 3.1 for the JSON API (same tools as the MCP server).
import { TOOLS } from './tools.js';
const schema = (name) => TOOLS.find((t) => t.name === name).inputSchema;
const op = (id, summary, name) => ({ post: { operationId: id, summary, description: TOOLS.find((t) => t.name === name).description,
  requestBody: { required: true, content: { 'application/json': { schema: schema(name) } } },
  responses: { 200: { description: 'Result' }, 400: { description: 'Invalid input: {error}' }, 413: { description: 'Body over 256 KB' }, 429: { description: 'Rate limited (30 calls/min per IP), see Retry-After' } } } });
export const OPENAPI = {
  openapi: '3.1.0',
  info: { title: 'IC50 Calculator API (4PL)', version: '0.1.0', description: 'Free, keyless 4PL dose-response fit (IC50/EC50 with 95% CI) and inverse 4PL sample interpolation. One curve per call. By Jarbas Labs. Remote MCP: https://ic50.jarbaslabs.dev/mcp' },
  servers: [{ url: 'https://ic50.jarbaslabs.dev' }],
  paths: {
    '/api/fit': op('fitDoseResponse', 'Fit one 4PL dose-response curve', 'fit_dose_response'),
    '/api/interpolate': op('interpolateSamples', 'Back-calculate sample concentrations from a 4PL curve', 'interpolate_samples'),
  },
};
