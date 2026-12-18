import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  MSG_MISMATCH,
  maskName,
  maskNip,
  nipSchema,
  normalizeName,
  sessionInputSchema,
  toFullIdentity,
} from '../src/domain/identity.js';
import { deriveStage, type Stage } from '../src/domain/stage.js';
import { issueToken, verifyToken } from '../src/domain/token.js';
import { GatewayUnavailable, type Gateway, type Progress, type TallyStatus } from './gateway.js';

export interface ApiRequest {
  method: string;
  headers: Record<string, string | undefined>;
  body: unknown;
}
export interface ApiResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface Deps {
  gateway: Gateway;
  tokenSecret: string;
  tallyUrl: (stage: 'pre' | 'post', p: Progress, jti: string) => string;
  now?: () => number;
  statusCacheMs?: number;
}

const problem = (status: number, title: string, extra: Record<string, unknown> = {}): ApiResponse => ({
  status,
  headers: { 'Content-Type': 'application/problem+json' },
  body: { type: 'about:blank', title, status, ...extra },
});
const unavailable = () =>
  problem(503, 'Layanan sedang sibuk. Coba lagi sebentar.', { retryAfter: 5 });

export function createHandlers(deps: Deps) {
  const now = deps.now ?? Date.now;
  const cacheMs = deps.statusCacheMs ?? 5000;
  const tallyCache = new Map<string, { at: number; value: Promise<TallyStatus> }>();

  /** Cache 5 detik per NIP + penggabungan request yang sedang berjalan. */
  function tally(nip: string): Promise<TallyStatus> {
    const hit = tallyCache.get(nip);
    if (hit && now() - hit.at < cacheMs) return hit.value;
    const value = deps.gateway.getTally(nip);
    tallyCache.set(nip, { at: now(), value });
    value.catch(() => tallyCache.delete(nip));
    return value;
  }
  const invalidate = (nip: string) => tallyCache.delete(nip);

  const stageOf = (p: Progress, t: TallyStatus): Stage =>
    deriveStage({ preDone: t.pre, materiDone: !!p.materiAt, postDone: t.post });

  function bearer(req: ApiRequest) {
    const h = req.headers['authorization'] ?? '';
    const m = /^Bearer (.+)$/.exec(h);
    return m ? verifyToken(m[1]!, deps.tokenSecret, now()) : null;
  }

  function stageResponse(p: Progress, stage: Stage): ApiResponse {
    const tallyUrl =
      stage === 'pre' ? deps.tallyUrl('pre', p, p.jtiPre) : stage === 'post' && p.jtiPost ? deps.tallyUrl('post', p, p.jtiPost) : undefined;
    return {
      status: 200,
      body: { stage, token: issueToken(p.nip, stage, deps.tokenSecret, now()), tallyUrl },
    };
  }

  async function session(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'POST') return problem(405, 'Method tidak diizinkan');
    const parsed = sessionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const i of parsed.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
      return problem(422, 'Isian belum valid', { errors });
    }
    const input = parsed.data;
    const norm = normalizeName(input.nama);
    try {
      let p = await deps.gateway.getProgress(input.nip);
      if (!p) {
        // 6 digit terakhir vs nomor lengkap: orang yang sama bila namanya juga sama.
        const related = await deps.gateway.findRelated(input.nip);
        p = related.find((r) => r.namaNorm === norm) ?? null;
      }
      if (p) {
        // Pesan sama untuk NIP tak dikenal dan nama salah (tidak membuka enumerasi).
        if (p.namaNorm !== norm) return problem(409, MSG_MISMATCH);
      } else {
        const full = toFullIdentity(input);
        if (!full.ok) {
          // Peserta baru tanpa identitas lengkap: pesan seragam.
          return problem(409, MSG_MISMATCH, { needFull: true });
        }
        p = await deps.gateway.createProgress(full.value, norm, randomUUID());
        if (p.namaNorm !== norm) return problem(409, MSG_MISMATCH); // balapan: pendaftar lain lebih dulu
      }
      const t = await tally(p.nip);
      console.log(`[session] nip=${maskNip(p.nip)} stage=${stageOf(p, t)}`);
      return stageResponse(p, stageOf(p, t));
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  const nipOnly = (req: ApiRequest) => {
    const parsed = z.object({ nip: nipSchema }).safeParse(req.body);
    return parsed.success ? parsed.data.nip : null;
  };

  /** Cek No Pegawai: ada atau tidak. Bila ada, kembalikan petunjuk nama tersamar untuk konfirmasi. */
  async function lookup(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'POST') return problem(405, 'Method tidak diizinkan');
    const nip = nipOnly(req);
    if (!nip) return problem(422, 'Isian belum valid', { errors: { nip: 'No Pegawai: 6 digit terakhir atau tulis lengkap (6–10 angka)' } });
    try {
      const p = await deps.gateway.getProgress(nip);
      return { status: 200, body: p ? { found: true, hint: maskName(p.nama) } : { found: false } };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  /** Masuk lagi hanya dengan No Pegawai yang sudah terdaftar (setelah peserta mengonfirmasi petunjuk nama). */
  async function resume(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'POST') return problem(405, 'Method tidak diizinkan');
    const nip = nipOnly(req);
    if (!nip) return problem(422, 'Isian belum valid');
    try {
      const p = await deps.gateway.getProgress(nip);
      if (!p) return problem(404, 'No Pegawai belum terdaftar.');
      const t = await tally(p.nip);
      console.log(`[resume] nip=${maskNip(p.nip)} stage=${stageOf(p, t)}`);
      return stageResponse(p, stageOf(p, t));
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  async function status(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'GET') return problem(405, 'Method tidak diizinkan');
    const claims = bearer(req);
    if (!claims) return problem(401, 'Sesi tidak valid. Masuk lagi.');
    try {
      const p = await deps.gateway.getProgress(claims.nip);
      if (!p) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      const t = await tally(p.nip);
      const stage = stageOf(p, t);
      const done = stage === 'done';
      return {
        status: 200,
        body: {
          stage,
          pre: t.pre,
          materi: !!p.materiAt,
          post: t.post,
          skorPre: done ? t.skorPre : undefined,
          skorPost: done ? t.skorPost : undefined,
          token: issueToken(p.nip, stage, deps.tokenSecret, now()),
        },
      };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  async function materiDone(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'POST') return problem(405, 'Method tidak diizinkan');
    const claims = bearer(req);
    if (!claims) return problem(401, 'Sesi tidak valid. Masuk lagi.');
    try {
      let p = await deps.gateway.getProgress(claims.nip);
      if (!p) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      invalidate(p.nip);
      const t = await tally(p.nip);
      if (!t.pre) return problem(403, 'Pre test belum terverifikasi.'); // J1-AC6: tidak ada token post
      if (!p.materiAt) p = await deps.gateway.markMateri(p.nip, randomUUID());
      invalidate(p.nip);
      const stage = stageOf(p, t);
      return { status: 200, body: { ok: true, ...(stageResponse(p, stage).body as object) } };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  return { session, lookup, resume, status, materiDone };
}
