import { getRuntime } from '../server/context.js';
import { toNode } from '../server/http.js';

export default toNode((req) => getRuntime().handlers.materiDone(req));
