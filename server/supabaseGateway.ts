import type { Identity } from '../src/domain/identity.js';
import { GatewayUnavailable, type Attempt, type Gateway, type Progress, type QuizItem, type ReportRow, type Scores } from './gateway.js';

/**
 * Klien Supabase lewat PostgREST (fetch, tanpa SDK). Fungsi SQL `portal_*` menjawab satu panggilan per aksi.
 * Kunci secret hanya dipakai di server. Skema: supabase/migrations/001_portal.sql.
 */
export class SupabaseGateway implements Gateway {
  constructor(
    private url: string,
    private key: string,
    private fetchImpl: typeof fetch = fetch,
  ) {
    this.url = url.replace(/\/+$/, '');
  }

  private headers() {
    const h: Record<string, string> = { apikey: this.key, 'Content-Type': 'application/json' };
    if (this.key.startsWith('eyJ')) h.Authorization = `Bearer ${this.key}`; // kunci lama (JWT)
    return h;
  }

  private async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.url}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GatewayUnavailable();
    }
    if (!res.ok) throw new GatewayUnavailable(`Supabase ${res.status}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  getState(nip: string) {
    return this.rpc<{ progress: Progress; scores: Scores } | null>('portal_state', { p_nip: nip });
  }
  async getProgress(nip: string) {
    return (await this.getState(nip))?.progress ?? null;
  }
  async getScores(nip: string): Promise<Scores> {
    return (await this.getState(nip))?.scores ?? { pre: false, post: false };
  }
  createProgress(identity: Identity, namaNorm: string) {
    return this.rpc<Progress>('portal_create', { p: { identity, namaNorm } });
  }
  async markMateri(nip: string) {
    const p = await this.rpc<Progress | null>('portal_materi', { p_nip: nip });
    if (!p) throw new Error('progress tidak ada');
    return p;
  }
  async restart(nip: string) {
    const p = await this.rpc<Progress | null>('portal_ulang', { p_nip: nip });
    if (!p) throw new Error('progress tidak ada');
    return p;
  }
  findRelated(nip: string) {
    return this.rpc<Progress[]>('portal_related', { p_nip: nip });
  }
  async getReport(): Promise<ReportRow[]> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.url}/rest/v1/laporan?select=*&order=mulai_at.asc&limit=20000`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new GatewayUnavailable();
    }
    if (!res.ok) throw new GatewayUnavailable(`Supabase ${res.status}`);
    return (await res.json()) as ReportRow[];
  }
  getQuiz() {
    return this.rpc<QuizItem[]>('portal_soal');
  }
  saveAttempt(nip: string, stage: 'pre' | 'post', answers: number[], r: Attempt) {
    return this.rpc<Attempt>('portal_submit', {
      p_nip: nip,
      p_tahap: stage,
      p_jawaban: answers,
      p_benar: r.benar,
      p_total: r.total,
      p_skor: r.skor,
    });
  }
}
