import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { nipRelated, type Identity } from '../src/domain/identity.js';
import { GatewayUnavailable, type Gateway, type Progress, type TallyStatus } from './gateway.js';

interface TallyRow {
  nip: string;
  token: string;
  at: string;
  skor?: number;
}
interface Db {
  progress: Record<string, Progress>;
  pre: TallyRow[];
  post: TallyRow[];
}

/** Pengganti Sheet untuk jalan lokal: berkas JSON. Hanya untuk pengembangan. */
export class MockGateway implements Gateway {
  constructor(private file: string) {}

  private load(): Db {
    if (!existsSync(this.file)) return { progress: {}, pre: [], post: [] };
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

  async createProgress(identity: Identity, namaNorm: string, jtiPre: string) {
    const db = this.load();
    const existing = db.progress[identity.nip];
    if (existing) return existing;
    const p: Progress = { ...identity, namaNorm, mulaiAt: new Date().toISOString(), jtiPre };
    db.progress[identity.nip] = p;
    this.save(db);
    return p;
  }

  async findRelated(nip: string) {
    return Object.values(this.load().progress).filter((p) => nipRelated(p.nip, nip));
  }

  async markMateri(nip: string, jtiPost: string) {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) throw new Error('progress tidak ada');
    if (!p.materiAt) {
      p.materiAt = new Date().toISOString();
      p.jtiPost = jtiPost;
      this.save(db);
    }
    return p;
  }

  async getTally(nip: string): Promise<TallyStatus> {
    const db = this.load();
    const p = db.progress[nip];
    if (!p) return { pre: false, post: false };
    const pre = db.pre.find((r) => r.nip === nip && r.token === p.jtiPre);
    const post = p.jtiPost ? db.post.find((r) => r.nip === nip && r.token === p.jtiPost) : undefined;
    return { pre: !!pre, post: !!post, skorPre: pre?.skor, skorPost: post?.skor };
  }

  /**
   * Meniru tulisan Tally ke Sheet (hanya dev lokal). Skor berasal dari event Tally asli
   * atau dari form tiruan; tanpa skor, baris tersimpan tanpa skor (tidak ada angka karangan).
   */
  recordTally(stage: 'pre' | 'post', nip: string, token: string, skor?: number) {
    const db = this.load();
    const row: TallyRow = { nip, token, at: new Date().toISOString(), skor };
    db[stage].push(row);
    this.save(db);
  }
}
