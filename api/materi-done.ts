import { getRuntime } from '../server/context';
import { toNode } from '../server/http';

export default toNode((req) => getRuntime().handlers.materiDone(req));
