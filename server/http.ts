import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiRequest, ApiResponse } from './handlers.js';

export type Handler = (req: ApiRequest) => Promise<ApiResponse>;

async function readBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body);
      } catch {
        return undefined;
      }
    }
    return req.body;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 16_384) return undefined;
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Adaptor Node (Vercel Functions dan dev server Vite memakai bentuk yang sama). */
export function toNode(handler: Handler) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    let out: ApiResponse;
    try {
      const headers: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v[0] : v;
      out = await handler({ method: req.method ?? 'GET', headers, body: await readBody(req) });
    } catch (e) {
      console.error('[api] error', e instanceof Error ? e.message : e);
      out = { status: 500, body: { title: 'Terjadi kesalahan di server', status: 500 } };
    }
    res.statusCode = out.status;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', out.headers?.['Content-Type'] ?? 'application/json; charset=utf-8');
    if (out.status === 503) res.setHeader('Retry-After', '5');
    res.end(JSON.stringify(out.body));
  };
}
