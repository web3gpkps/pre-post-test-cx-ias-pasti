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

Tanpa env, portal memakai **mode lokal**: data di `.data/mock-db.json` (diabaikan git) dan **iframe Tally asli**. Karena Tally tidak menulis ke penyimpanan lokal, dev server mencatat event `Tally.FormSubmitted` ke gerbang lokal. Setel `TALLY_MODE=fake` untuk memakai form tiruan `public/fake-tally.html`. Hapus `.data/` untuk mengulang dari awal.

Di Windows dengan `&` pada path folder, `npx` gagal; pakai `node node_modules/vite/bin/vite.js`.

## Mode terhubung (Apps Script + Tally asli)

Isi env (lihat `.env.example`): `APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET`, `TOKEN_SECRET`. Script Properties Apps Script: `APPS_SCRIPT_SECRET`. Tab Tally harus punya kolom `No Pegawai`, `token`, `Skor`. `apps-script/Code.gs` belum diuji terhadap Sheet nyata.

## Catatan rancangan

- Hidden field `token` berisi `jti` acak yang dicatat di tab Progress (Apps Script tidak memegang `TOKEN_SECRET`). Token sesi web tetap HMAC 12 jam.
- Rate limit per IP/per NIP belum ada di kode: pasang Vercel Firewall saat deploy.
