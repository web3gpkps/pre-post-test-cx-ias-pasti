import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHandlers, type ApiRequest } from '../server/handlers';
import { GatewayUnavailable, type Gateway } from '../server/gateway';
import { MockGateway } from '../server/mockGateway';
import type { Progress } from '../server/gateway';

const full = { nip: '123456', nama: 'Budi Santoso', unit: 'OCS', station: '( CGK ) - Cengkareng, Bandara Int. Soekarno-Hatta', hp: '081234567890' };
const post = (body: unknown, token?: string): ApiRequest => ({
  method: 'POST',
  headers: token ? { authorization: `Bearer ${token}` } : {},
  body,
});
const get = (token?: string): ApiRequest => ({ method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, body: undefined });

let gw: MockGateway;
let h: ReturnType<typeof createHandlers>;
beforeEach(() => {
  gw = new MockGateway(join(mkdtempSync(join(tmpdir(), 'pt-')), 'db.json'));
  h = createHandlers({
    gateway: gw,
    tokenSecret: 'test-secret',
    tallyUrl: (stage: 'pre' | 'post', p: Progress, jti: string) => `https://tally.test/${stage}?nip=${p.nip}&token=${jti}`,
    statusCacheMs: 0,
  });
});

async function startAndPre() {
  const s = await h.session(post(full));
  const b = s.body as { stage: string; token: string; tallyUrl: string };
  const tok = new URL(b.tallyUrl).searchParams.get('token')!;
  return { ...b, jti: tok };
}

describe('alur penuh J1', () => {
  it('pre → materi → post → selesai', async () => {
    const s = await startAndPre();
    expect(s.stage).toBe('pre');
    gw.recordTally('pre', '123456', s.jti, 60);
    const st = (await h.status(get(s.token))).body as { stage: string; token: string };
    expect(st.stage).toBe('materi');
    const m = (await h.materiDone(post({}, st.token))).body as { ok: boolean; stage: string; token: string; tallyUrl: string };
    expect(m).toMatchObject({ ok: true, stage: 'post' });
    gw.recordTally('post', '123456', new URL(m.tallyUrl).searchParams.get('token')!, 85);
    const fin = (await h.status(get(m.token))).body as { stage: string; skorPre: number; skorPost: number };
    expect(fin.stage).toBe('done');
    expect(fin.skorPre).toBe(60);
    expect(fin.skorPost).toBe(85);
  });
  it('J1-AC6: materi-done ditolak sebelum pre terverifikasi, tidak ada token post', async () => {
    const s = await startAndPre();
    const r = await h.materiDone(post({}, s.token));
    expect(r.status).toBe(403);
    expect((await gw.getProgress('123456'))?.jtiPost).toBeUndefined();
  });
  it('baris Tally dengan token salah dianggap di luar alur', async () => {
    const s = await startAndPre();
    gw.recordTally('pre', '123456', 'token-palsu');
    const st = (await h.status(get(s.token))).body as { stage: string };
    expect(st.stage).toBe('pre');
  });
  it('skor tidak muncul sebelum selesai', async () => {
    const s = await startAndPre();
    gw.recordTally('pre', '123456', s.jti);
    const st = (await h.status(get(s.token))).body as Record<string, unknown>;
    expect(st.skorPre).toBeUndefined();
  });
});

describe('J2 masuk lagi', () => {
  it('lanjut ke materi setelah pre (J2-AC1) tanpa identitas lengkap', async () => {
    const s = await startAndPre();
    gw.recordTally('pre', '123456', s.jti);
    const r = await h.session(post({ nip: '123456', nama: 'budi  santoso' }));
    expect(r.status).toBe(200);
    expect((r.body as { stage: string }).stage).toBe('materi');
  });
  it('J2-AC4: nama beda ditolak, pesan sama dengan NIP tak dikenal', async () => {
    await startAndPre();
    const salah = await h.session(post({ nip: '123456', nama: 'Orang Lain' }));
    const asing = await h.session(post({ nip: '999999', nama: 'Orang Lain' }));
    expect(salah.status).toBe(409);
    expect(asing.status).toBe(409);
    expect((salah.body as { title: string }).title).toBe((asing.body as { title: string }).title);
  });
  it('tidak menimpa identitas yang sudah ada dan tidak membocorkan HP/unit/station', async () => {
    await startAndPre();
    const r = await h.session(post({ ...full, unit: 'LAIN', hp: '089999999999' }));
    expect(JSON.stringify(r.body)).not.toContain('081234567890');
    expect((await gw.getProgress('123456'))?.unit).toBe('OCS');
  });
  it('J2-AC3: NIP tidak valid → 422', async () => {
    const r = await h.session(post({ nip: 'abc', nama: 'Budi' }));
    expect(r.status).toBe(422);
  });
});

describe('masuk dengan No Pegawai saja', () => {
  it('lookup: terdaftar → hint nama tersamar tanpa membocorkan data lain', async () => {
    await startAndPre();
    const r = await h.lookup(post({ nip: '123456' }));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ found: true, hint: 'Bu••• Sa•••' });
    expect(JSON.stringify(r.body)).not.toContain('081234567890');
  });
  it('lookup: tidak terdaftar → found false; NIP tak valid → 422', async () => {
    expect((await h.lookup(post({ nip: '999999' }))).body).toEqual({ found: false });
    expect((await h.lookup(post({ nip: 'abc' }))).status).toBe(422);
  });
  it('resume: NIP terdaftar langsung ke tahap terakhir, 404 bila tidak ada', async () => {
    const s = await startAndPre();
    gw.recordTally('pre', '123456', s.jti);
    const r = await h.resume(post({ nip: '123456' }));
    expect(r.status).toBe(200);
    expect((r.body as { stage: string }).stage).toBe('materi');
    expect((await h.resume(post({ nip: '555555' }))).status).toBe(404);
  });
  it('NIP 6 digit vs lengkap + nama sama → orang yang sama (tidak membuat baris baru)', async () => {
    const s = await startAndPre(); // terdaftar "123456"
    gw.recordTally('pre', '123456', s.jti);
    const r = await h.session(post({ ...full, nip: '0123456' }));
    expect((r.body as { stage: string }).stage).toBe('materi');
    expect(await gw.getProgress('0123456')).toBeNull();
  });
  it('NIP berkerabat tetapi nama beda → orang lain, daftar baru', async () => {
    await startAndPre();
    const r = await h.session(post({ ...full, nip: '0123456', nama: 'Siti Aminah' }));
    expect((r.body as { stage: string }).stage).toBe('pre');
    expect((await gw.getProgress('0123456'))?.nama).toBe('Siti Aminah');
  });
});

describe('keamanan', () => {
  it('menolak tanpa token dan token palsu', async () => {
    expect((await h.status(get())).status).toBe(401);
    expect((await h.status(get('x.y'))).status).toBe(401);
    expect((await h.materiDone(post({}, 'x.y'))).status).toBe(401);
  });
  it('method salah → 405', async () => {
    expect((await h.session(get())).status).toBe(405);
  });
});

describe('degradasi', () => {
  it('Apps Script mati → 503', async () => {
    const down: Gateway = {
      getProgress: async () => { throw new GatewayUnavailable(); },
      createProgress: async () => { throw new GatewayUnavailable(); },
      markMateri: async () => { throw new GatewayUnavailable(); },
      getTally: async () => { throw new GatewayUnavailable(); },
      findRelated: async () => { throw new GatewayUnavailable(); },
    };
    const hd = createHandlers({ gateway: down, tokenSecret: 's', tallyUrl: () => '' });
    expect((await hd.session(post(full))).status).toBe(503);
  });
  it('cache 5 detik menggabungkan panggilan getTally', async () => {
    let calls = 0;
    const base = gw;
    const counting: Gateway = {
      getProgress: (n) => base.getProgress(n),
      createProgress: (a, b, c) => base.createProgress(a, b, c),
      markMateri: (a, b) => base.markMateri(a, b),
      getTally: (n) => { calls++; return base.getTally(n); },
      findRelated: (n) => base.findRelated(n),
    };
    let t = 1000;
    const hc = createHandlers({ gateway: counting, tokenSecret: 's', tallyUrl: () => '', now: () => t, statusCacheMs: 5000 });
    const s = (await hc.session(post(full))).body as { token: string };
    calls = 0;
    await Promise.all([hc.status(get(s.token)), hc.status(get(s.token)), hc.status(get(s.token))]);
    expect(calls).toBe(0); // dilayani dari cache hasil session
    t += 6000;
    await Promise.all([hc.status(get(s.token)), hc.status(get(s.token))]);
    expect(calls).toBe(1);
  });
});
