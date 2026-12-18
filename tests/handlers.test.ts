import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHandlers, type ApiRequest } from '../server/handlers';
import { GatewayUnavailable, type Gateway, type QuizItem } from '../server/gateway';
import { MockGateway } from '../server/mockGateway';

const full = { nip: '123456', nama: 'Budi Santoso', unit: 'OCS', station: '( CGK ) - Cengkareng, Bandara Int. Soekarno-Hatta', hp: '081234567890' };
// 4 soal, kunci: B, A, D, C (indeks 1, 0, 3, 2).
const QUIZ: QuizItem[] = [1, 0, 3, 2].map((correct, k) => ({ no: k + 1, q: `Soal ${k + 1}?`, options: ['A', 'B', 'C', 'D'].map((o) => `${o}${k + 1}`), correct }));
const KEY = QUIZ.map((x) => x.correct);
const wrong = (a: number) => (a + 1) % 4;
const post = (body: unknown, token?: string): ApiRequest => ({
  method: 'POST',
  headers: token ? { authorization: `Bearer ${token}` } : {},
  body,
});
const get = (token?: string): ApiRequest => ({ method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, body: undefined });

let gw: MockGateway;
let h: ReturnType<typeof createHandlers>;
beforeEach(() => {
  gw = new MockGateway(join(mkdtempSync(join(tmpdir(), 'pt-')), 'db.json'), QUIZ);
  h = createHandlers({ gateway: gw, tokenSecret: 'test-secret', statusCacheMs: 0 });
});

async function start() {
  const s = await h.session(post(full));
  return s.body as { stage: string; token: string };
}
type Sub = { ok: boolean; stage: string; token: string };
const submitPre = async (token: string, answers = KEY) => (await h.submit(post({ stage: 'pre', answers }, token))).body as Sub;
const submitPost = async (token: string, answers = KEY) => (await h.submit(post({ stage: 'post', answers }, token))).body as Sub;
/** Peserta sampai di tahap materi dengan skor pre tertentu. */
async function toMateri(answers = KEY) {
  const s = await start();
  return submitPre(s.token, answers);
}

describe('alur penuh', () => {
  it('pre → materi → post → selesai, skor dinilai server', async () => {
    const s = await start();
    expect(s.stage).toBe('pre');
    const pre = await submitPre(s.token, [1, 0, 0, 0]); // 2 dari 4 benar → 50
    expect(pre).toMatchObject({ ok: true, stage: 'materi' });
    const m = (await h.materiDone(post({}, pre.token))).body as Sub;
    expect(m).toMatchObject({ ok: true, stage: 'post' });
    const fin = await submitPost(m.token, KEY); // semua benar → 100
    expect(fin.stage).toBe('done');
    const st = (await h.status(get(fin.token))).body as { stage: string; skorPre: number; skorPost: number };
    expect(st).toMatchObject({ stage: 'done', skorPre: 50, skorPost: 100 });
  });
  it('rumus skor = benar × 100 / jumlah soal, dibulatkan 2 desimal', async () => {
    const s = await start();
    await submitPre(s.token, [1, wrong(0), wrong(3), wrong(2)]); // 1 dari 4 = 25
    expect((await gw.getScores('123456')).skorPre).toBe(25);
  });
  it('materi-done ditolak sebelum pre dikerjakan, tidak ada jalan pintas ke post', async () => {
    const s = await start();
    expect((await h.materiDone(post({}, s.token))).status).toBe(403);
    expect((await h.submit(post({ stage: 'post', answers: KEY }, s.token))).status).toBe(409);
    expect((await gw.getScores('123456')).post).toBe(false);
  });
  it('skor tidak muncul sebelum selesai', async () => {
    const r = await toMateri();
    const st = (await h.status(get(r.token))).body as Record<string, unknown>;
    expect(st.skorPre).toBeUndefined();
    expect(st.pre).toBe(true);
  });
  it('pre dan post tersimpan pada No Pegawai yang sama', async () => {
    const r = await toMateri([1, 0, 3, wrong(2)]);
    const m = (await h.materiDone(post({}, r.token))).body as Sub;
    await submitPost(m.token, KEY);
    expect(await gw.getScores('123456')).toEqual({ pre: true, post: true, skorPre: 75, skorPost: 100 });
  });
});

describe('soal dan penilaian', () => {
  it('soal dikirim tanpa kunci jawaban', async () => {
    const s = await start();
    const r = await h.quiz(get(s.token));
    expect(r.status).toBe(200);
    const body = r.body as { stage: string; questions: Record<string, unknown>[] };
    expect(body.stage).toBe('pre');
    expect(body.questions).toHaveLength(4);
    expect(JSON.stringify(body)).not.toContain('correct');
    expect(Object.keys(body.questions[0]!).sort()).toEqual(['no', 'options', 'q']);
  });
  it('soal tidak bisa diambil saat tahap materi atau selesai', async () => {
    const r = await toMateri();
    expect((await h.quiz(get(r.token))).status).toBe(409);
  });
  it('jawaban kurang, kelebihan, atau di luar pilihan ditolak', async () => {
    const s = await start();
    expect((await h.submit(post({ stage: 'pre', answers: [1, 0, 3] }, s.token))).status).toBe(422);
    expect((await h.submit(post({ stage: 'pre', answers: [1, 0, 3, 2, 1] }, s.token))).status).toBe(422);
    expect((await h.submit(post({ stage: 'pre', answers: [1, 0, 3, 9] }, s.token))).status).toBe(422);
    expect((await h.submit(post({ stage: 'pre', answers: [1, 0, 3, -1] }, s.token))).status).toBe(422);
    expect((await h.submit(post({ stage: 'pre', answers: [1, 0, 3, null] }, s.token))).status).toBe(422);
    expect((await gw.getScores('123456')).pre).toBe(false);
  });
  it('kirim ganda tidak menimpa skor pertama', async () => {
    const s = await start();
    await submitPre(s.token, [1, 0, 3, 2]); // 100
    const again = await h.submit(post({ stage: 'pre', answers: [0, 1, 0, 0] }, s.token));
    expect(again.status).toBe(200);
    expect((again.body as Sub).stage).toBe('materi');
    expect((await gw.getScores('123456')).skorPre).toBe(100);
  });
  it('kirim post berulang setelah selesai tetap idempoten', async () => {
    const r = await toMateri();
    const m = (await h.materiDone(post({}, r.token))).body as Sub;
    await submitPost(m.token, [0, 1, 0, 0]);
    const again = await h.submit(post({ stage: 'post', answers: KEY }, m.token));
    expect((again.body as Sub).stage).toBe('done');
    expect((await gw.getScores('123456')).skorPost).toBe(0);
  });
  it('wajib token', async () => {
    expect((await h.quiz(get())).status).toBe(401);
    expect((await h.submit(post({ stage: 'pre', answers: KEY }))).status).toBe(401);
  });
});

describe('J2 masuk lagi', () => {
  it('lanjut ke materi setelah pre (J2-AC1) tanpa identitas lengkap', async () => {
    await toMateri();
    const r = await h.session(post({ nip: '123456', nama: 'budi  santoso' }));
    expect(r.status).toBe(200);
    expect((r.body as { stage: string }).stage).toBe('materi');
  });
  it('J2-AC4: nama beda ditolak, pesan sama dengan NIP tak dikenal', async () => {
    await start();
    const salah = await h.session(post({ nip: '123456', nama: 'Orang Lain' }));
    const asing = await h.session(post({ nip: '999999', nama: 'Orang Lain' }));
    expect(salah.status).toBe(409);
    expect(asing.status).toBe(409);
    expect((salah.body as { title: string }).title).toBe((asing.body as { title: string }).title);
  });
  it('tidak menimpa identitas yang sudah ada dan tidak membocorkan HP/unit/station', async () => {
    await start();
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
    await start();
    const r = await h.lookup(post({ nip: '123456' }));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ found: true, hint: 'Bu••• Sa•••' });
    expect(JSON.stringify(r.body)).not.toContain('081234567890');
  });
  it('lookup: ikut mengirim hasil masuk (stage + token) agar konfirmasi tanpa panggilan kedua', async () => {
    await start();
    const r = (await h.lookup(post({ nip: '123456' }))).body as { session: { stage: string; token: string } };
    expect(r.session.stage).toBe('pre');
    expect(r.session.token).toBeTruthy();
  });
  it('lookup: tidak terdaftar → found false; NIP tak valid → 422', async () => {
    expect((await h.lookup(post({ nip: '999999' }))).body).toEqual({ found: false });
    expect((await h.lookup(post({ nip: 'abc' }))).status).toBe(422);
  });
  it('resume: NIP terdaftar langsung ke tahap terakhir, 404 bila tidak ada', async () => {
    await toMateri();
    const r = await h.resume(post({ nip: '123456' }));
    expect(r.status).toBe(200);
    expect((r.body as { stage: string }).stage).toBe('materi');
    expect((await h.resume(post({ nip: '555555' }))).status).toBe(404);
  });
  it('NIP 6 digit vs lengkap + nama sama → orang yang sama (tidak membuat baris baru)', async () => {
    await toMateri(); // terdaftar "123456"
    const r = await h.session(post({ ...full, nip: '0123456' }));
    expect((r.body as { stage: string }).stage).toBe('materi');
    expect(await gw.getProgress('0123456')).toBeNull();
  });
  it('NIP berkerabat tetapi nama beda → orang lain, daftar baru', async () => {
    await start();
    const r = await h.session(post({ ...full, nip: '0123456', nama: 'Siti Aminah' }));
    expect((r.body as { stage: string }).stage).toBe('pre');
    expect((await gw.getProgress('0123456'))?.nama).toBe('Siti Aminah');
  });
});

/** Peserta menyelesaikan satu putaran penuh dan mengembalikan token tahap 'done'. */
async function finishRound(token: string, pre = KEY, postAns = KEY) {
  const a = await submitPre(token, pre);
  const m = (await h.materiDone(post({}, a.token))).body as Sub;
  return submitPost(m.token, postAns);
}

describe('testing ulang', () => {
  it('setelah selesai bisa mengulang: kembali ke pre, hasil lama tetap, data baru terpisah', async () => {
    const s = await start();
    const done = await finishRound(s.token, [1, 0, 0, 0], KEY); // 50 → 100
    expect(done.stage).toBe('done');
    const r = await h.restart(post({}, done.token));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ stage: 'pre' });
    expect((await gw.getProgress('123456'))?.putaran).toBe(2);
    // putaran 2: skor baru terpisah dari putaran 1
    const s2 = r.body as Sub;
    const d2 = await finishRound(s2.token, KEY, [wrong(1), wrong(0), 3, 2]); // 100 → 50
    expect(d2.stage).toBe('done');
    const st = (await h.status(get(d2.token))).body as { skorPre: number; skorPost: number };
    expect(st).toMatchObject({ skorPre: 100, skorPost: 50 });
    const rows = await gw.getReport();
    expect(rows).toHaveLength(2);
    expect(rows.map((x) => [x.putaran, x.skor_pre, x.skor_post])).toEqual([[1, 50, 100], [2, 100, 50]]);
    expect(rows[0]!.penanda).toBe('Data asli');
    expect(String(rows[1]!.penanda)).toContain('Testing ulang ke-1');
    expect(rows.every((x) => x.nip === '123456' && x.nama === 'Budi Santoso')).toBe(true);
  });
  it('belum selesai: tidak membuat putaran baru (tidak ada jalan pintas)', async () => {
    const s = await start();
    const r = await h.restart(post({}, s.token));
    expect(r.body).toMatchObject({ stage: 'pre' });
    expect((await gw.getProgress('123456'))?.putaran).toBe(1);
  });
  it('ketuk ganda hanya membuat satu putaran baru', async () => {
    const s = await start();
    const done = await finishRound(s.token);
    await h.restart(post({}, done.token));
    const again = await h.restart(post({}, done.token));
    expect(again.body).toMatchObject({ stage: 'pre' });
    expect((await gw.getProgress('123456'))?.putaran).toBe(2);
  });
  it('maksimal 10 putaran', async () => {
    let t = (await start()).token;
    for (let i = 0; i < 12; i++) {
      const d = await finishRound(t);
      const r = (await h.restart(post({}, d.token))).body as Sub;
      t = r.token;
      if (r.stage === 'done') break;
    }
    expect((await gw.getProgress('123456'))?.putaran).toBe(10);
  });
  it('wajib token', async () => {
    expect((await h.restart(post({}))).status).toBe(401);
  });
});

describe('laporan untuk Google Sheet', () => {
  const rep = (key?: string, method = 'GET'): ApiRequest => ({ method, headers: {}, body: undefined, query: key === undefined ? {} : { key } });
  const hr = () => createHandlers({ gateway: gw, tokenSecret: 's', statusCacheMs: 0, reportKey: 'kunci-rahasia' });
  it('mati bila kunci tidak diatur, 404 bila kunci salah', async () => {
    expect((await h.laporan(rep('apa-saja'))).status).toBe(404);
    expect((await hr().laporan(rep('salah'))).status).toBe(404);
    expect((await hr().laporan(rep())).status).toBe(404);
  });
  it('CSV berisi skor pre, post, selisih dari data yang sama', async () => {
    const r0 = await toMateri([1, 0, 3, wrong(2)]); // 75
    const m = (await h.materiDone(post({}, r0.token))).body as Sub;
    await submitPost(m.token, KEY); // 100
    const r = await hr().laporan(rep('kunci-rahasia'));
    expect(r.status).toBe(200);
    expect(r.headers?.['Content-Type']).toContain('text/csv');
    const [head, row] = (r.body as string).trim().split('\n');
    expect(head).toContain('Skor Pre');
    expect(row).toContain(',75,');
    expect(row).toContain(',100,25,selesai');
  });
  it('cache 5 menit: banyak permintaan laporan hanya satu panggilan ke database', async () => {
    let calls = 0;
    const counting = { ...gw, getReport: () => { calls++; return gw.getReport(); } } as unknown as Gateway;
    let t = 0;
    const hc = createHandlers({ gateway: counting, tokenSecret: 's', reportKey: 'k', now: () => t });
    await Promise.all([1, 2, 3, 4, 5].map(() => hc.laporan(rep('k'))));
    t += 60_000;
    await hc.laporan(rep('k'));
    expect(calls).toBe(1);
    t += 5 * 60_000;
    await hc.laporan(rep('k'));
    expect(calls).toBe(2);
  });
  it('sel berawalan rumus dinetralkan', async () => {
    await gw.createProgress({ ...full, kodeCabang: '', nip: '654321', nama: '=HYPERLINK("x")' }, 'x');
    const csv = (await hr().laporan(rep('kunci-rahasia'))).body as string;
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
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
  it('database mati → 503', async () => {
    const down: Gateway = {
      getProgress: async () => { throw new GatewayUnavailable(); },
      createProgress: async () => { throw new GatewayUnavailable(); },
      markMateri: async () => { throw new GatewayUnavailable(); },
      getScores: async () => { throw new GatewayUnavailable(); },
      findRelated: async () => { throw new GatewayUnavailable(); },
      getState: async () => { throw new GatewayUnavailable(); },
      getQuiz: async () => { throw new GatewayUnavailable(); },
      saveAttempt: async () => { throw new GatewayUnavailable(); },
      getReport: async () => { throw new GatewayUnavailable(); },
      restart: async () => { throw new GatewayUnavailable(); },
    };
    const hd = createHandlers({ gateway: down, tokenSecret: 's' });
    expect((await hd.session(post(full))).status).toBe(503);
  });
  it('cache 5 detik menggabungkan panggilan ke database', async () => {
    let calls = 0;
    const base = gw;
    const counting: Gateway = {
      getProgress: (n) => base.getProgress(n),
      createProgress: (a, b) => base.createProgress(a, b),
      markMateri: (a) => base.markMateri(a),
      getScores: (n) => base.getScores(n),
      getState: (n) => { calls++; return base.getState(n); },
      findRelated: (n) => base.findRelated(n),
      getQuiz: () => base.getQuiz(),
      saveAttempt: (a, b, c, d) => base.saveAttempt(a, b, c, d),
      getReport: () => base.getReport(),
      restart: (n) => base.restart(n),
    };
    let t = 1000;
    const hc = createHandlers({ gateway: counting, tokenSecret: 's', now: () => t, statusCacheMs: 5000 });
    const s = (await hc.session(post(full))).body as { token: string };
    calls = 0;
    await Promise.all([hc.status(get(s.token)), hc.status(get(s.token)), hc.status(get(s.token))]);
    expect(calls).toBe(1); // tiga request bersamaan digabung jadi satu panggilan database
    await hc.status(get(s.token));
    expect(calls).toBe(1); // masih dalam 5 detik: dari cache
    t += 6000;
    await Promise.all([hc.status(get(s.token)), hc.status(get(s.token))]);
    expect(calls).toBe(2);
  });
});
