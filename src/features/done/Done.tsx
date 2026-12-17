import { useEffect, useState } from 'react';
import { ApiError, api, type StatusResult } from '../../shared/api';

const fmt = (n: number) => String(Math.round(n * 100) / 100);

// Batas sama dengan logika skor di form Tally: >= 80 lulus, 60 sampai < 80 perlu peningkatan, < 60 belum lulus.
type Band = { cls: string; label: string };
const band = (n: number): Band =>
  n >= 80 ? { cls: 'pass', label: 'Lulus' } : n >= 60 ? { cls: 'improve', label: 'Perlu peningkatan' } : { cls: 'fail', label: 'Belum lulus' };

function Score({ title, value }: { title: string; value?: number }) {
  if (value == null) return <div className="score"><small>{title}</small><strong>–</strong></div>;
  const b = band(value);
  return (
    <div className={`score ${b.cls}`}>
      <small>{title}</small>
      <strong>{fmt(value)}</strong>
      <span className="badge">{b.label}</span>
    </div>
  );
}

export function Done({ token }: { token: string }) {
  const [s, setS] = useState<StatusResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let off = false;
    api.status(token).then(
      (r) => !off && setS(r),
      (e) => !off && setError(e instanceof ApiError ? e.message : 'Gagal memuat skor'),
    );
    return () => { off = true; };
  }, [token]);

  const gain = s?.skorPre != null && s?.skorPost != null ? s.skorPost - s.skorPre : null;
  return (
    <section className="card center">
      <div className="check-big" aria-hidden="true">✓</div>
      <h1>Selesai. Terima kasih!</h1>
      <p className="lead">Pre test, materi, dan post test Anda sudah tercatat. Tidak perlu mengulang.</p>
      {error && <p className="banner err" role="alert">{error}</p>}
      {!s && !error && <p className="lead" role="status">Memuat skor…</p>}
      {s && (
        <div className="scores" aria-label="Skor">
          <Score title="Pre test" value={s.skorPre} />
          <Score title="Post test" value={s.skorPost} />
          {gain !== null && (
            <div className="score delta"><small>Selisih</small><strong>{gain > 0 ? `+${fmt(gain)}` : fmt(gain)}</strong></div>
          )}
        </div>
      )}
    </section>
  );
}
