# Portal Pre Test, Materi, Post Test — CX IAS PASTI

Portal pre test, materi, post test. Vite + React + TypeScript, Vercel Functions di `api/`, gerbang Google Apps Script di `apps-script/`.

## Slide materi

`public/slides/` tidak ada di repo (materi internal, repo publik). Buat dengan `python scripts/render-slides.py <file.pdf> public/slides` (butuh PyMuPDF dan Pillow).

## Jalan lokal

```
npm install
npm run dev        # http://localhost:5173
npm test           # 21 tes domain dan handler
npm run build
```

Tanpa env, portal memakai **mode lokal**: data di `.data/mock-db.json` dan soal dari `.data/soal.json` (keduanya diabaikan git). Soal dan kunci jawaban tidak ada di repo; buat `.data/soal.json` dengan `python -I scripts/extract-key.py <html-tally> .data/soal.json`. Hapus `.data/mock-db.json` untuk mengulang dari awal.

Di Windows dengan `&` pada path folder, `npx` gagal; pakai `node node_modules/vite/bin/vite.js`.

## Mode terhubung (Supabase)

Jalankan `supabase/migrations/001_portal.sql` di SQL Editor, lalu isi tabel `soal` (berkas seed lokal berisi kunci jawaban, tidak di repo). Isi env (lihat `.env.example`): `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TOKEN_SECRET`. Pre dan post test dikerjakan di portal; server menilai (`skor = benar × 100 / jumlah soal`) dan menyimpan satu hasil per No Pegawai per tahap di tabel `hasil`. Laporan siap pakai: view `laporan`.

## Catatan rancangan

- Token sesi web: HMAC 12 jam. Kunci jawaban hanya ada di server dan database, tidak pernah dikirim ke peserta.
- Rate limit per IP/per NIP belum ada di kode: pasang Vercel Firewall saat deploy.
