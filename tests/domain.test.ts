import { describe, expect, it } from 'vitest';
import { neutralizeCell, normalizeName, sessionInputSchema, toFullIdentity } from '../src/domain/identity';
import { deriveStage } from '../src/domain/stage';
import { issueToken, signToken, verifyToken } from '../src/domain/token';

describe('identitas', () => {
  it('menormalkan nama', () => {
    expect(normalizeName("  Siti  Nur-Aini, S.Kom ")).toBe('siti nuraini skom');
    expect(normalizeName('José')).toBe('jose');
  });
  it('menolak NIP selain 5–10 digit', () => {
    for (const nip of ['', '1234', 'abc123456', '12345678901'])
      expect(sessionInputSchema.safeParse({ nip, nama: 'Budi' }).success).toBe(false);
    expect(sessionInputSchema.safeParse({ nip: '123456', nama: 'Budi' }).success).toBe(true);
  });
  it('menolak nama berisi rumus', () => {
    expect(sessionInputSchema.safeParse({ nip: '123456', nama: '=HYPERLINK("x")' }).success).toBe(false);
  });
  it('mewajibkan identitas lengkap untuk peserta baru', () => {
    const r = toFullIdentity({ nip: '123456', nama: 'Budi' });
    expect(r).toEqual({ ok: false, missing: ['unit', 'hp'] });
  });
  it('Station opsional, tetapi Isi Cabang Manual mewajibkan kode cabang', () => {
    const base = { nip: '123456', nama: 'Budi', unit: 'OCS', hp: '081234567890' };
    expect(toFullIdentity(base).ok).toBe(true);
    expect(toFullIdentity({ ...base, station: 'Isi Cabang Manual' })).toEqual({ ok: false, missing: ['kodeCabang'] });
    const ok = toFullIdentity({ ...base, station: 'Isi Cabang Manual', kodeCabang: 'KPS' });
    expect(ok.ok && ok.value.kodeCabang).toBe('KPS');
    // kode cabang diabaikan bila bukan Isi Cabang Manual
    const cgk = toFullIdentity({ ...base, station: '( CGK ) - Cengkareng, Bandara Int. Soekarno-Hatta', kodeCabang: 'KPS' });
    expect(cgk.ok && cgk.value.kodeCabang).toBe('');
  });
  it('menolak station di luar daftar Tally', () => {
    expect(sessionInputSchema.safeParse({ nip: '123456', nama: 'Budi', station: 'CGK' }).success).toBe(false);
  });
  it('menetralkan awalan rumus', () => {
    expect(neutralizeCell('=1+1')).toBe("'=1+1");
    expect(neutralizeCell('+62')).toBe("'+62");
    expect(neutralizeCell('aman')).toBe('aman');
  });
});

describe('tahap', () => {
  it('berurutan dan tidak melompat', () => {
    expect(deriveStage({ preDone: false, materiDone: false, postDone: false })).toBe('pre');
    expect(deriveStage({ preDone: true, materiDone: false, postDone: false })).toBe('materi');
    expect(deriveStage({ preDone: true, materiDone: true, postDone: false })).toBe('post');
    expect(deriveStage({ preDone: true, materiDone: true, postDone: true })).toBe('done');
    // post tercatat tanpa pre sah tetap dianggap tahap pre
    expect(deriveStage({ preDone: false, materiDone: true, postDone: true })).toBe('pre');
  });
});

describe('token', () => {
  const secret = 's3cret';
  it('valid bolak-balik', () => {
    const t = issueToken('123456', 'materi', secret);
    expect(verifyToken(t, secret)).toMatchObject({ nip: '123456', stage: 'materi' });
  });
  it('menolak secret salah, rusak, dan kedaluwarsa', () => {
    const t = issueToken('123456', 'pre', secret);
    expect(verifyToken(t, 'lain')).toBeNull();
    expect(verifyToken(t + 'x', secret)).toBeNull();
    expect(verifyToken('abc', secret)).toBeNull();
    const old = signToken({ nip: '123456', stage: 'pre', exp: 1 }, secret);
    expect(verifyToken(old, secret)).toBeNull();
  });
  it('menolak payload yang diubah', () => {
    const t = issueToken('123456', 'pre', secret);
    const [, sig] = t.split('.');
    const forged = `${Buffer.from('99999|post|9999999999').toString('base64url')}.${sig}`;
    expect(verifyToken(forged, secret)).toBeNull();
  });
});
