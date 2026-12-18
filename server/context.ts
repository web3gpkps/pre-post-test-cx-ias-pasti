import { resolve } from 'node:path';
import { MockGateway } from './mockGateway.js';
import { SupabaseGateway } from './supabaseGateway.js';
import { createHandlers } from './handlers.js';

export interface Runtime {
  handlers: ReturnType<typeof createHandlers>;
  mode: 'supabase' | 'mock';
}

let cached: Runtime | undefined;

/** Satu runtime per proses. Tanpa SUPABASE_URL → mode lokal berbasis berkas JSON (hanya pengembangan). */
export function getRuntime(): Runtime {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  // Mode lokal hanya untuk pengembangan. Di Vercel tanpa konfigurasi, jangan jalan diam-diam.
  if (!url && (process.env.VERCEL || process.env.NODE_ENV === 'production')) {
    throw new Error('SUPABASE_URL, SUPABASE_SECRET_KEY, dan TOKEN_SECRET belum diisi di environment');
  }
  const tokenSecret = process.env.TOKEN_SECRET ?? (url ? '' : 'dev-only-token-secret-change-me');
  if (!tokenSecret) throw new Error('TOKEN_SECRET wajib diisi');
  if (url && !key) throw new Error('SUPABASE_SECRET_KEY wajib diisi');

  if (url && key) {
    cached = { mode: 'supabase', handlers: createHandlers({ gateway: new SupabaseGateway(url, key), tokenSecret, reportKey: process.env.LAPORAN_KEY }) };
  } else {
    const gateway = new MockGateway(resolve(process.cwd(), '.data/mock-db.json'), resolve(process.cwd(), '.data/soal.json'));
    cached = { mode: 'mock', handlers: createHandlers({ gateway, tokenSecret, statusCacheMs: 0, reportKey: process.env.LAPORAN_KEY }) };
  }
  return cached;
}
