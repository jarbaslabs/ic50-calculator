// Worker "ic50" entry: assets (dist/) + JSON API + remote MCP. Logic lives in handler.js.
import { handle } from './handler.js';
export { Limiter } from './limiter.js';

export default { fetch: (request, env) => handle(request, env) };
