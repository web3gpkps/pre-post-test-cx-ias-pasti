import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiRequest, ApiResponse } from './handlers.js';

/**
 * Batas laju per IP (per instance, upaya terbaik) agar skrip nakal atau salah pakai tidak membanjiri
 * Vercel dan Supabase. Longgar: satu ruang pelatihan sering berbagi satu IP kantor.
 */
const LIMIT = 300; // permintaan per menit per IP
const WINDOW_MS = 60_000;
const hits = new Map<string, { n: number; reset: number }>();
export function overLimit(ip: string, now = Date.now()): number {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  const h = hits.get(ip);
  if (!h || h.reset <= now) {
    hits.set(ip, { n: 1, reset: now + WINDOW_MS });
    return 0;
  }
  h.n++;
  return h.n > LIMIT ? Math.ceil((h.reset - now) / 1000) : 0;
}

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
      const query = Object.fromEntries(new URL(req.url ?? '/', 'http://x').searchParams);
      const ip = (headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() || req.socket.remoteAddress || 'unknown';
      const wait = overLimit(ip);
      if (wait) {
        res.statusCode = 429;
        res.setHeader('Retry-After', String(wait));
        res.setHeader('Content-Type', 'application/problem+json');
        res.end(JSON.stringify({ title: 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.', status: 429 }));
        return;
      }
      out = await handler({ method: req.method ?? 'GET', headers, body: await readBody(req), query });
    } catch (e) {
      console.error('[api] error', e instanceof Error ? e.message : e);
      out = { status: 500, body: { title: 'Terjadi kesalahan di server', status: 500 } };
    }
    res.statusCode = out.status;
    res.setHeader('Cache-Control', 'no-store');
    const ct = out.headers?.['Content-Type'] ?? 'application/json; charset=utf-8';
    res.setHeader('Content-Type', ct);
    if (out.status === 503) res.setHeader('Retry-After', '5');
    res.end(ct.startsWith('text/') ? String(out.body) : JSON.stringify(out.body));
  };
}
