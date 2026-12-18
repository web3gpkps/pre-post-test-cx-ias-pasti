import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { nipRelated, type Identity } from '../src/domain/identity.js';
import { GatewayUnavailable, type Attempt, type Gateway, type Progress, type QuizItem, type ReportRow, type Scores } from './gateway.js';

interface Db {
  progress: Record<string, Progress>;
  pre: Record<string, Attempt & { jawaban: number[] }>;
  post: Record<string, Attempt & { jawaban: number[] }>;
}

/**
 * Pengganti database untuk jalan lokal: berkas JSON. Hanya untuk pengembangan dan tes.
 * Soal dibaca dari `quizFile` (mis. .data/soal.json) atau diberikan langsung lewat `quiz`.
 */
export class MockGateway implements Gateway {
  constructor(
    private file: string,
    private quiz: QuizItem[] | string = [],
  ) {}

  private load(): Db {
    if (!existsSync(this.file)) return { progress: {}, pre: {}, post: {} };
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Db;
    } catch {
      throw new GatewayUnavailable('Berkas data lokal rusak');
    }
  }
  private save(db: Db) {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(db, null, 2));
  }

  async getProgress(nip: string) {
    return this.load().progress[nip] ?? null;
  }

  async createProgress(identity: Identity, namaNorm: string) {
    const db = this.load();
    const existing = db.progress[identity.nip];
    if (existing) return existing;
    const p: Progress = { ...identity, namaNorm, mulaiAt: new Date().toISOString() };
    db.progress[identity.nip] = p;
    this.save(db);
    return p;
  }

  async getState(nip: string) {
    const progress = await this.getProgress(nip);
    return progress ? { progress, scores: await this.getScores(nip) } : null;
  }

  async findRelated(nip: string) {
    return Object.values(this.load().progress).filter((p) => nipRelated(p.nip, nip));
  }

  async markMateri(nip: string) {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) throw new Error('progress tidak ada');
    if (!p.materiAt) {
      p.materiAt = new Date().toISOString();
      this.save(db);
    }
    return p;
  }

  async getScores(nip: string): Promise<Scores> {
    const db = this.load();
    if (!db.progress[nip]) return { pre: false, post: false };
    const pre = db.pre[nip];
    const post = db.post[nip];
    return { pre: !!pre, post: !!post, skorPre: pre?.skor, skorPost: post?.skor };
  }

  async getReport(): Promise<ReportRow[]> {
    const db = this.load();
    return Object.values(db.progress).map((p) => {
      const pre = db.pre[p.nip];
      const post = db.post[p.nip];
      return {
        nip: p.nip, nama: p.nama, unit: p.unit, station: p.station, kode_cabang: p.kodeCabang ?? '', hp: p.hp,
        mulai_at: p.mulaiAt, materi_at: p.materiAt ?? null,
        benar_pre: pre?.benar ?? null, skor_pre: pre?.skor ?? null, benar_post: post?.benar ?? null, skor_post: post?.skor ?? null,
        selisih: pre && post ? Math.round((post.skor - pre.skor) * 100) / 100 : null,
        tahap: post ? 'selesai' : p.materiAt ? 'post test' : pre ? 'materi' : 'pre test',
      };
    });
  }

  async getQuiz(): Promise<QuizItem[]> {
    if (typeof this.quiz !== 'string') return this.quiz;
    if (!existsSync(this.quiz)) throw new GatewayUnavailable('Berkas soal lokal tidak ada (.data/soal.json)');
    return JSON.parse(readFileSync(this.quiz, 'utf8')) as QuizItem[];
  }

  async saveAttempt(nip: string, stage: 'pre' | 'post', answers: number[], r: Attempt) {
    const db = this.load();
    const kept = db[stage][nip];
    if (kept) return { benar: kept.benar, total: kept.total, skor: kept.skor };
    db[stage][nip] = { ...r, jawaban: answers };
    this.save(db);
    return r;
  }
}
