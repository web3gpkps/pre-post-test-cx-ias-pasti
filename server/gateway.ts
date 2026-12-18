import type { Identity } from '../src/domain/identity.js';

export interface Progress extends Identity {
  namaNorm: string;
  mulaiAt: string;
  materiAt?: string;
  /** Putaran ke-berapa (1 = asli, 2 dst. = testing ulang oleh orang yang sama). */
  putaran: number;
}

export interface Scores {
  pre: boolean;
  post: boolean;
  skorPre?: number;
  skorPost?: number;
}

/** Soal beserta kunci. Kunci (`correct`) hanya hidup di server. */
export interface QuizItem {
  no: number;
  q: string;
  options: string[];
  correct: number;
}

export interface Attempt {
  benar: number;
  total: number;
  skor: number;
}

/** Satu baris laporan (kolom view `laporan`). */
export type ReportRow = Record<string, string | number | null>;

/** Gerbang ke database. Implementasi: Supabase (produksi) atau berkas JSON (lokal). */
export interface Gateway {
  getProgress(nip: string): Promise<Progress | null>;
  /** Upsert: pertama menang, tidak menimpa identitas yang sudah ada. */
  createProgress(identity: Identity, namaNorm: string): Promise<Progress>;
  markMateri(nip: string): Promise<Progress>;
  /** Mulai putaran baru bila putaran berjalan sudah selesai; bila belum, tidak berbuat apa-apa. */
  restart(nip: string): Promise<Progress>;
  getScores(nip: string): Promise<Scores>;
  /** Progress + skor dalam SATU panggilan (null bila belum terdaftar). */
  getState(nip: string): Promise<{ progress: Progress; scores: Scores } | null>;
  getQuiz(): Promise<QuizItem[]>;
  /** Simpan hasil satu tahap. Pertama menang: kirim ulang mengembalikan hasil yang sudah tersimpan. */
  saveAttempt(nip: string, stage: 'pre' | 'post', answers: number[], result: Attempt): Promise<Attempt>;
  /** Seluruh peserta untuk laporan admin, urut waktu mulai. */
  getReport(): Promise<ReportRow[]>;
  /** Peserta lain yang No Pegawai-nya berkerabat (6 digit terakhir vs lengkap). */
  findRelated(nip: string): Promise<Progress[]>;
}

export class GatewayUnavailable extends Error {
  constructor(message = 'Database tidak tersedia') {
    super(message);
  }
}
