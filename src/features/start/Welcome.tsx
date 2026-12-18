const VALUES = [
  { k: 'P', t: 'Peduli', d: 'Pahami kebutuhan dengan empati' },
  { k: 'A', t: 'Andal', d: 'Berikan layanan yang prima secara konsisten' },
  { k: 'S', t: 'Solutif', d: 'Penuhi kebutuhan secara tepat hingga tuntas' },
  { k: 'T', t: 'Tanggap', d: 'Bertindak cepat untuk memberikan respons yang tepat' },
  { k: 'I', t: 'Informatif', d: 'Komunikasi jelas, akurat, dan transparan' },
];

export function Welcome({ onStart, notice }: { onStart: () => void; notice?: string }) {
  return (
    <section className="card">
      {notice && <p className="banner err" role="alert">{notice}</p>}
      <p className="eyebrow">Internalisasi Service Value</p>
      <h1>“Melayani Sepenuh Hati, Memberi Layanan PASTI”</h1>
      <p className="lead">
        Sebagai penyedia layanan aviasi, kualitas layanan IAS memengaruhi pengalaman Airlines, Airport, dan penumpang.
        Tujuan pelatihan ini: memahami dan menerapkan nilai layanan <b>PASTI</b> agar setiap layanan memenuhi standar
        secara konsisten.
      </p>
      <ul className="pasti" aria-label="Nilai layanan PASTI">
        {VALUES.map((v) => (
          <li key={v.k}>
            <span className="ltr" aria-hidden="true">{v.k}</span>
            <span>
              <b>{v.t}</b>
              <small>{v.d}</small>
            </span>
          </li>
        ))}
      </ul>
      <ol className="flow">
        <li><b>Pre test</b> mengukur pemahaman awal.</li>
        <li><b>Materi</b> 35 slide, wajib dibuka sampai slide terakhir.</li>
        <li><b>Post test</b> terbuka setelah materi selesai.</li>
      </ol>
      <p className="lead small">Masuk dengan No Pegawai. Kalau terjeda, masuk lagi dengan No Pegawai yang sama dan portal melanjutkan dari tahap terakhir.</p>
      <button className="btn primary" onClick={onStart}>
        Mulai
      </button>
    </section>
  );
}
