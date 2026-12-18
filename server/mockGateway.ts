import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { nipRelated, type Identity } from '../src/domain/identity.js';
import { GatewayUnavailable, type Attempt, type Gateway, type Progress, type QuizItem, type ReportRow, type Scores } from './gateway.js';

type Stored = Attempt & { jawaban: number[] };
type Person = Omit<Progress, 'mulaiAt' | 'materiAt'>;
interface Run {
  mulaiAt: string;
  materiAt?: string;
}
interface Db {
  progress: Record<string, Person>;
  runs: Record<string, Run>; // kunci `${nip}#${putaran}`
  pre: Record<string, Stored>;
  post: Record<string, Stored>;
}
const key = (nip: string, no: number) => `${nip}#${no}`;
const MAX_PUTARAN = 10;

/**
 * Pengganti database untuk jalan lokal: berkas JSON. Hanya untuk pengembangan dan tes.
 * Soal dibaca dari berkas (mis. .data/soal.json) atau diberikan langsung lewat `quiz`.
 */
export class MockGateway implements Gateway {
  constructor(
    private file: string,
    private quiz: QuizItem[] | string = [],
  ) {}

  private load(): Db {
    if (!existsSync(this.file)) return { progress: {}, runs: {}, pre: {}, post: {} };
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
  private compose(db: Db, p: Person): Progress {
    const run = db.runs[key(p.nip, p.putaran)]!;
    return { ...p, mulaiAt: run.mulaiAt, materiAt: run.materiAt };
  }

  async getProgress(nip: string) {
    const db = this.load();
    const p = db.progress[nip];
    return p ? this.compose(db, p) : null;
  }

  async createProgress(identity: Identity, namaNorm: string) {
    const db = this.load();
    const existing = db.progress[identity.nip];
    if (existing) return this.compose(db, existing);
    const p: Person = { ...identity, namaNorm, putaran: 1 };
    db.progress[identity.nip] = p;
    db.runs[key(identity.nip, 1)] = { mulaiAt: new Date().toISOString() };
    this.save(db);
    return this.compose(db, p);
  }

  async getState(nip: string) {
    const progress = await this.getProgress(nip);
    return progress ? { progress, scores: await this.getScores(nip) } : null;
  }

  async findRelated(nip: string) {
    const db = this.load();
    return Object.values(db.progress)
      .filter((p) => nipRelated(p.nip, nip))
      .map((p) => this.compose(db, p));
  }

  async markMateri(nip: string) {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) throw new Error('progress tidak ada');
    const run = db.runs[key(nip, p.putaran)]!;
    if (!run.materiAt) {
      run.materiAt = new Date().toISOString();
      this.save(db);
    }
    return this.compose(db, p);
  }

  async restart(nip: string) {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) throw new Error('progress tidak ada');
    if (p.putaran < MAX_PUTARAN && db.post[key(nip, p.putaran)]) {
      p.putaran += 1;
      db.runs[key(nip, p.putaran)] = { mulaiAt: new Date().toISOString() };
      this.save(db);
    }
    return this.compose(db, p);
  }

  async getScores(nip: string): Promise<Scores> {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) return { pre: false, post: false };
    const pre = db.pre[key(nip, p.putaran)];
    const post = db.post[key(nip, p.putaran)];
    return { pre: !!pre, post: !!post, skorPre: pre?.skor, skorPost: post?.skor };
  }

  async getReport(): Promise<ReportRow[]> {
    const db = this.load();
    const rows: ReportRow[] = [];
    for (const p of Object.values(db.progress)) {
      for (let no = 1; no <= p.putaran; no++) {
        const run = db.runs[key(p.nip, no)]!;
        const pre = db.pre[key(p.nip, no)];
        const post = db.post[key(p.nip, no)];
        rows.push({
          nip: p.nip, nama: p.nama, unit: p.unit, station: p.station, kode_cabang: p.kodeCabang ?? '', hp: p.hp,
          putaran: no,
          penanda: no === 1 ? 'Data asli' : `Testing ulang ke-${no - 1} (orang yang sama dengan putaran 1)`,
          mulai_at: run.mulaiAt, materi_at: run.materiAt ?? null,
          benar_pre: pre?.benar ?? null, skor_pre: pre?.skor ?? null, benar_post: post?.benar ?? null, skor_post: post?.skor ?? null,
          selisih: pre && post ? Math.round((post.skor - pre.skor) * 100) / 100 : null,
          tahap: post ? 'selesai' : run.materiAt ? 'post test' : pre ? 'materi' : 'pre test',
        });
      }
    }
    return rows.sort((a, b) => String(a.mulai_at).localeCompare(String(b.mulai_at)));
  }

  async getQuiz(): Promise<QuizItem[]> {
    if (typeof this.quiz !== 'string') return this.quiz;
    if (!existsSync(this.quiz)) throw new GatewayUnavailable('Berkas soal lokal tidak ada (.data/soal.json)');
    return JSON.parse(readFileSync(this.quiz, 'utf8')) as QuizItem[];
  }

  async saveAttempt(nip: string, stage: 'pre' | 'post', answers: number[], r: Attempt) {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) throw new Error('progress tidak ada');
    const k = key(nip, p.putaran);
    const kept = db[stage][k];
    if (kept) return { benar: kept.benar, total: kept.total, skor: kept.skor };
    db[stage][k] = { ...r, jawaban: answers };
    this.save(db);
    return r;
  }
}
