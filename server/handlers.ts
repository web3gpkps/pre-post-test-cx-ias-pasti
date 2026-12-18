import { createHash, timingSafeEqual } from 'node:crypto';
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
import { GatewayUnavailable, type Gateway, type Progress, type QuizItem, type ReportRow, type Scores } from './gateway.js';

export interface ApiRequest {
  method: string;
  headers: Record<string, string | undefined>;
  body: unknown;
  query?: Record<string, string>;
}
export interface ApiResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface Deps {
  gateway: Gateway;
  tokenSecret: string;
  /** Kunci laporan untuk Google Sheet (IMPORTDATA). Kosong = endpoint laporan mati. */
  reportKey?: string;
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

const QUIZ_TTL_MS = 10 * 60_000;
const REPORT_TTL_MS = 5 * 60_000;

export function createHandlers(deps: Deps) {
  const now = deps.now ?? Date.now;
  const cacheMs = deps.statusCacheMs ?? 5000;
  type State = { progress: Progress; scores: Scores } | null;
  const stateCache = new Map<string, { at: number; value: Promise<State> }>();

  /** Progress + skor dalam satu panggilan, cache 5 detik dan digabung bila bersamaan. */
  function state(nip: string): Promise<State> {
    const hit = stateCache.get(nip);
    if (hit && now() - hit.at < cacheMs) return hit.value;
    const value = deps.gateway.getState(nip);
    stateCache.set(nip, { at: now(), value });
    value.catch(() => stateCache.delete(nip));
    return value;
  }
  const invalidate = (nip: string) => {
    stateCache.delete(nip);
  };

  /** Soal + kunci di memori server, disegarkan tiap 10 menit. */
  let quizCache: { at: number; value: Promise<QuizItem[]> } | undefined;
  function quiz(): Promise<QuizItem[]> {
    if (quizCache && now() - quizCache.at < QUIZ_TTL_MS) return quizCache.value;
    const value = deps.gateway.getQuiz();
    quizCache = { at: now(), value };
    value.catch(() => {
      quizCache = undefined;
    });
    return value;
  }

  const stageOf = (p: Progress, t: Scores): Stage =>
    deriveStage({ preDone: t.pre, materiDone: !!p.materiAt, postDone: t.post });

  function bearer(req: ApiRequest) {
    const h = req.headers['authorization'] ?? '';
    const m = /^Bearer (.+)$/.exec(h);
    return m ? verifyToken(m[1]!, deps.tokenSecret, now()) : null;
  }

  function stageResponse(p: Progress, stage: Stage): ApiResponse {
    return { status: 200, body: { stage, token: issueToken(p.nip, stage, deps.tokenSecret, now()) } };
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
        p = await deps.gateway.createProgress(full.value, norm);
        if (p.namaNorm !== norm) return problem(409, MSG_MISMATCH); // balapan: pendaftar lain lebih dulu
      }
      const t = await deps.gateway.getScores(p.nip);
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
      const s = await state(nip);
      if (!s) return { status: 200, body: { found: false } };
      // Hasil masuk ikut dikirim: layar "Ini Anda?" tidak perlu panggilan kedua ke database.
      const r = stageResponse(s.progress, stageOf(s.progress, s.scores));
      return { status: 200, body: { found: true, hint: maskName(s.progress.nama), session: r.body } };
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
      const s = await state(nip);
      if (!s) return problem(404, 'No Pegawai belum terdaftar.');
      console.log(`[resume] nip=${maskNip(nip)} stage=${stageOf(s.progress, s.scores)}`);
      return stageResponse(s.progress, stageOf(s.progress, s.scores));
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
      const s = await state(claims.nip);
      if (!s) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      const { progress: p, scores: t } = s;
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
      invalidate(claims.nip);
      const s = await state(claims.nip); // satu panggilan, selalu segar
      if (!s) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      let p = s.progress;
      const t = s.scores;
      if (!t.pre) return problem(403, 'Pre test belum dikerjakan.'); // tidak ada jalan pintas ke post test
      if (!p.materiAt) p = await deps.gateway.markMateri(p.nip);
      invalidate(p.nip);
      const stage = stageOf(p, t);
      return { status: 200, body: { ok: true, ...(stageResponse(p, stage).body as object) } };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  /**
   * Testing ulang: hanya setelah satu putaran selesai. Membuka putaran baru untuk No Pegawai yang sama
   * (hasil lama tetap tersimpan dan ditandai di laporan). Ketuk ganda aman: tidak membuat putaran kedua.
   */
  async function restart(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'POST') return problem(405, 'Method tidak diizinkan');
    const claims = bearer(req);
    if (!claims) return problem(401, 'Sesi tidak valid. Masuk lagi.');
    try {
      invalidate(claims.nip);
      const s = await state(claims.nip);
      if (!s) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      if (stageOf(s.progress, s.scores) !== 'done') {
        // Belum selesai (atau sudah diulang): tidak ada yang diulang, kembalikan keadaan terkini.
        return stageResponse(s.progress, stageOf(s.progress, s.scores));
      }
      const p = await deps.gateway.restart(claims.nip);
      invalidate(claims.nip);
      const fresh = await state(claims.nip);
      console.log(`[restart] nip=${maskNip(claims.nip)} putaran=${p.putaran}`);
      return stageResponse(p, fresh ? stageOf(fresh.progress, fresh.scores) : 'pre');
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  /** Soal tahap berjalan, TANPA kunci jawaban. */
  async function quizHandler(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'GET') return problem(405, 'Method tidak diizinkan');
    const claims = bearer(req);
    if (!claims) return problem(401, 'Sesi tidak valid. Masuk lagi.');
    try {
      const s = await state(claims.nip);
      if (!s) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      const stage = stageOf(s.progress, s.scores);
      if (stage !== 'pre' && stage !== 'post') return problem(409, 'Tidak ada tes yang perlu dikerjakan.', { stage });
      const items = await quiz();
      return {
        status: 200,
        body: { stage, questions: items.map(({ no, q, options }) => ({ no, q, options })) },
      };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  const submitSchema = z.object({
    stage: z.enum(['pre', 'post']),
    answers: z.array(z.number().int().min(0).max(25)).min(1).max(100),
  });

  /** Nilai di server dan simpan. Satu hasil per peserta per tahap, pre dan post terikat ke No Pegawai yang sama. */
  async function submit(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'POST') return problem(405, 'Method tidak diizinkan');
    const claims = bearer(req);
    if (!claims) return problem(401, 'Sesi tidak valid. Masuk lagi.');
    const parsed = submitSchema.safeParse(req.body);
    if (!parsed.success) return problem(422, 'Jawaban belum lengkap');
    const { stage, answers } = parsed.data;
    try {
      invalidate(claims.nip);
      const s = await state(claims.nip); // selalu segar
      if (!s) return problem(401, 'Sesi tidak valid. Masuk lagi.');
      const cur = stageOf(s.progress, s.scores);
      // Kirim ganda (ketuk dua kali, sinyal putus lalu ulang): tahap itu sudah selesai, kembalikan keadaan terkini.
      const already = stage === 'pre' ? cur !== 'pre' : cur === 'done';
      if (already) return { status: 200, body: { ok: true, ...(stageResponse(s.progress, cur).body as object) } };
      if (cur !== stage) return problem(409, 'Selesaikan tahap sebelumnya lebih dulu.', { stage: cur });

      const items = await quiz();
      if (answers.length !== items.length) return problem(422, 'Jawaban belum lengkap');
      if (answers.some((a, i) => a >= items[i]!.options.length)) return problem(422, 'Jawaban tidak valid');
      const benar = answers.reduce((n, a, i) => n + (a === items[i]!.correct ? 1 : 0), 0);
      const total = items.length;
      const skor = Math.round(((benar * 100) / total) * 100) / 100;
      await deps.gateway.saveAttempt(claims.nip, stage, answers, { benar, total, skor });
      invalidate(claims.nip);
      const next = stageOf(s.progress, { ...s.scores, [stage]: true });
      console.log(`[submit] nip=${maskNip(claims.nip)} stage=${stage} benar=${benar}/${total}`);
      return { status: 200, body: { ok: true, ...(stageResponse(s.progress, next).body as object) } };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  const REPORT_COLS = [
    'nip', 'nama', 'unit', 'station', 'kode_cabang', 'hp', 'putaran', 'penanda', 'mulai_at', 'materi_at',
    'benar_pre', 'skor_pre', 'benar_post', 'skor_post', 'selisih', 'tahap',
  ];
  const REPORT_HEAD = [
    'No Pegawai', 'Nama', 'Unit', 'Station', 'Kode Cabang', 'No HP', 'Putaran', 'Penanda', 'Mulai', 'Selesai Materi',
    'Benar Pre', 'Skor Pre', 'Benar Post', 'Skor Post', 'Selisih', 'Tahap',
  ];
  /** Sel teks aman untuk Sheet: tolak awalan rumus (= + - @), kutip bila perlu. */
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return '';
    let t = String(v);
    if (/^[=+\-@\t\r]/.test(t) && typeof v === 'string') t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  let reportCache: { at: number; value: Promise<ReportRow[]> } | undefined;
  const sha = (x: string) => createHash('sha256').update(x).digest();

  /** CSV seluruh peserta untuk Google Sheet: =IMPORTDATA("…/api/laporan?key=…"). 404 bila kunci salah. */
  async function laporan(req: ApiRequest): Promise<ApiResponse> {
    if (req.method !== 'GET') return problem(405, 'Method tidak diizinkan');
    const given = req.query?.key ?? '';
    if (!deps.reportKey || !timingSafeEqual(sha(given), sha(deps.reportKey))) return problem(404, 'Tidak ditemukan');
    try {
      // Cache 5 menit dan gabung permintaan bersamaan: Google bisa memuat ulang rumus berkali-kali.
      if (!reportCache || now() - reportCache.at >= REPORT_TTL_MS) {
        const value = deps.gateway.getReport();
        reportCache = { at: now(), value };
        value.catch(() => {
          reportCache = undefined;
        });
      }
      const rows = await reportCache.value;
      const lines = [REPORT_HEAD.map(cell).join(',')];
      for (const r of rows) lines.push(REPORT_COLS.map((c) => cell(r[c])).join(','));
      return { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' }, body: lines.join('\n') + '\n' };
    } catch (e) {
      if (e instanceof GatewayUnavailable) return unavailable();
      throw e;
    }
  }

  return { session, lookup, resume, status, materiDone, quiz: quizHandler, submit, laporan, restart };
}
