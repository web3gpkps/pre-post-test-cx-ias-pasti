import type { Identity } from '../src/domain/identity.js';

export interface Progress extends Identity {
  namaNorm: string;
  mulaiAt: string;
  materiAt?: string;
  jtiPre: string;
  jtiPost?: string;
}

export interface TallyStatus {
  pre: boolean;
  post: boolean;
  skorPre?: number;
  skorPost?: number;
}

/** Gerbang ke Sheet. Implementasi: Apps Script (produksi) atau berkas JSON (lokal). */
export interface Gateway {
  getProgress(nip: string): Promise<Progress | null>;
  /** Upsert: pertama menang, tidak menimpa identitas yang sudah ada. */
  createProgress(identity: Identity, namaNorm: string, jtiPre: string): Promise<Progress>;
  markMateri(nip: string, jtiPost: string): Promise<Progress>;
  getTally(nip: string): Promise<TallyStatus>;
  /** Peserta lain yang No Pegawai-nya berkerabat (6 digit terakhir vs lengkap). */
  findRelated(nip: string): Promise<Progress[]>;
}

export class GatewayUnavailable extends Error {
  constructor(message = 'Gerbang Sheet tidak tersedia') {
    super(message);
  }
}
