import { z } from 'zod';
import { STATIONS, STATION_OTHER } from './stations.js';

export const MSG_MISMATCH = 'Data tidak cocok, hubungi admin.';

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1, 'Wajib diisi')
    .max(max, `Maksimal ${max} karakter`)
    .regex(/^[\p{L}\p{N}\s./&,()'’-]+$/u, 'Hanya huruf, angka, spasi, dan . / & , ( ) - yang boleh');

export const nipSchema = z
  .string()
  .trim()
  .regex(/^\d{6,10}$/, 'No Pegawai: 6 digit terakhir atau tulis lengkap (6–10 angka)');

export const namaSchema = z
  .string()
  .trim()
  .min(2, 'Nama minimal 2 huruf')
  .max(60, 'Nama maksimal 60 karakter')
  .regex(/^[\p{L}\s.'’-]+$/u, 'Nama hanya boleh huruf, spasi, titik, apostrof, atau strip');

export const hpSchema = z
  .string()
  .trim()
  .regex(/^\+?\d{9,15}$/, 'No HP 9–15 digit, boleh diawali +');

export const kodeCabangSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Kode cabang 3 huruf');

/** Masuk lagi: cukup NIP + nama. Peserta baru: semua field wajib kecuali kode cabang. */
export const sessionInputSchema = z.object({
  nip: nipSchema,
  nama: namaSchema,
  unit: text(60).optional(),
  station: z
    .string()
    .refine((v) => v === '' || STATIONS.includes(v), 'Station tidak dikenal')
    .optional(),
  kodeCabang: z.union([kodeCabangSchema, z.literal('')]).optional(),
  hp: hpSchema.optional(),
});
export type SessionInput = z.infer<typeof sessionInputSchema>;

export interface Identity {
  nip: string;
  nama: string;
  unit: string;
  station: string;
  kodeCabang: string;
  hp: string;
}

/** Mengembalikan identitas lengkap, atau daftar field yang kurang. */
export function toFullIdentity(i: SessionInput): { ok: true; value: Identity } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  if (!i.unit) missing.push('unit');
  if (!i.hp) missing.push('hp');
  // Sama dengan Tally: Station opsional, tetapi memilih "Isi Cabang Manual" mewajibkan Kode Cabang.
  if (i.station === STATION_OTHER && !i.kodeCabang) missing.push('kodeCabang');
  if (missing.length) return { ok: false, missing };
  return {
    ok: true,
    value: {
      nip: i.nip,
      nama: i.nama,
      unit: i.unit!,
      station: i.station ?? '',
      kodeCabang: i.station === STATION_OTHER ? (i.kodeCabang ?? '') : '',
      hp: i.hp!,
    },
  };
}

/** Normalisasi nama untuk pencocokan: tanpa aksen, huruf kecil, tanpa tanda baca, spasi tunggal. */
export function normalizeName(nama: string): string {
  return nama
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Netralkan sel yang bisa dibaca spreadsheet sebagai rumus. */
export function neutralizeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/**
 * Dua No Pegawai dianggap berkerabat bila yang pendek (min. 6 digit) adalah ekor dari yang panjang.
 * Contoh: "456789" dan "123456789". Tanpa pencocokan nama, hubungan ini TIDAK cukup untuk masuk.
 */
export function nipRelated(a: string, b: string): boolean {
  if (a === b) return false;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 6 && l.length > s.length && l.endsWith(s);
}

/** Petunjuk nama untuk konfirmasi "Ini Anda?": "Budi Santoso" → "Bu••• Sa•••". */
export function maskName(nama: string): string {
  return nama
    .trim()
    .split(/\s+/)
    .map((w) => {
      const c = Array.from(w);
      return c.length <= 2 ? `${c[0] ?? ''}•` : `${c.slice(0, 2).join('')}•••`;
    })
    .join(' ');
}

export function maskNip(nip: string): string {
  return nip.length <= 4 ? '****' : `${'*'.repeat(nip.length - 4)}${nip.slice(-4)}`;
}
