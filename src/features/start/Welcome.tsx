import { useState } from 'react';

export function Welcome({ onStart, onResume, notice }: { onStart: () => void; onResume: () => void; notice?: string }) {
  const [agree, setAgree] = useState(false);
  return (
    <section className="card">
      {notice && <p className="banner err" role="alert">{notice}</p>}
      <h1>Pre test, materi, lalu post test</h1>
      <p className="lead">
        Satu alur berurutan. Identitas cukup diisi sekali dan otomatis terbawa ke kedua test.
      </p>
      <ol className="flow">
        <li><b>Pre test</b> mengukur pemahaman awal.</li>
        <li><b>Materi</b> 35 slide, wajib dibuka sampai slide terakhir.</li>
        <li><b>Post test</b> terbuka setelah materi selesai.</li>
      </ol>
      <div className="notice">
        <strong>Pemberitahuan data pribadi</strong>
        <p>
          Kami mengumpulkan nama, No Pegawai, unit, station, dan No HP untuk mencocokkan hasil pre dan post test.
          Data disimpan di Google Sheet milik tim Learning/HC dan diproses melalui Tally serta Vercel. Data hanya
          untuk evaluasi pelatihan ini. Permintaan akses, koreksi, atau hapus data lewat admin Learning/HC.
        </p>
      </div>
      <label className="check">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>Saya sudah membaca dan menyetujui pemberitahuan di atas.</span>
      </label>
      <button className="btn primary" disabled={!agree} onClick={onStart}>
        Mulai
      </button>
      <button className="btn link" onClick={onResume}>
        Sudah pernah mulai? Lanjutkan dengan No Pegawai
      </button>
    </section>
  );
}
