import { useEffect, useState } from 'react';
import { ApiError, api, type StatusResult } from '../../shared/api';

const fmt = (n: number) => String(Math.round(n * 100) / 100);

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
      {s && (
        <div className="scores" aria-label="Skor">
          <div><small>Pre test</small><strong>{s.skorPre != null ? fmt(s.skorPre) : '–'}</strong></div>
          <div><small>Post test</small><strong>{s.skorPost != null ? fmt(s.skorPost) : '–'}</strong></div>
          {gain !== null && <div><small>Selisih</small><strong>{gain > 0 ? `+${fmt(gain)}` : fmt(gain)}</strong></div>}
        </div>
      )}
    </section>
  );
}
