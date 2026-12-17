import { useCallback, useEffect, useRef, useState } from 'react';
import { TOTAL_SLIDES } from '../../domain/slides';
import { ApiError, api, type MateriResult } from '../../shared/api';

const src = (n: number) => `/slides/${String(n).padStart(3, '0')}.webp`;

export function Reader({ token, onNext }: { token: string; onNext: (r: MateriResult) => void }) {
  const [i, setI] = useState(1);
  const [reached, setReached] = useState(1);
  const [result, setResult] = useState<MateriResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const sent = useRef(false);
  const tokenRef = useRef(token);

  const go = useCallback((n: number) => {
    const c = Math.min(TOTAL_SLIDES, Math.max(1, n));
    setI(c);
    setReached((r) => Math.max(r, c));
  }, []);

  // Prefetch slide berikutnya.
  useEffect(() => {
    if (i < TOTAL_SLIDES) new Image().src = src(i + 1);
  }, [i]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i, go]);

  const finish = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setResult(await api.materiDone(tokenRef.current));
    } catch (e) {
      sent.current = false;
      setError(e instanceof ApiError && e.status !== 503 ? e.message : 'Gagal menyimpan progres. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }, []);

  // Slide terakhir dibuka → catat selesai materi.
  useEffect(() => {
    if (reached >= TOTAL_SLIDES && !sent.current) {
      sent.current = true;
      void finish();
    }
  }, [reached, finish]);

  const canContinue = reached >= TOTAL_SLIDES && !!result?.tallyUrl;
  const pct = Math.round((reached / TOTAL_SLIDES) * 100);

  return (
    <section className="reader">
      <div className="reader-head">
        <strong>Materi</strong>
        <span aria-live="polite">Slide {i} dari {TOTAL_SLIDES}</span>
      </div>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progres membaca">
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div
        className="slide"
        onTouchStart={(e) => { const t = e.touches[0]!; touch.current = { x: t.clientX, y: t.clientY }; }}
        onTouchEnd={(e) => {
          const s = touch.current; touch.current = null;
          if (!s) return;
          const t = e.changedTouches[0]!;
          const dx = t.clientX - s.x;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(t.clientY - s.y)) go(i + (dx < 0 ? 1 : -1));
        }}
      >
        <img key={i} src={src(i)} alt={`Slide ${i} dari ${TOTAL_SLIDES}`} width={960} height={540} decoding="async" draggable={false} />
      </div>
      <div className="nav">
        <button className="btn" onClick={() => go(i - 1)} disabled={i === 1} aria-label="Slide sebelumnya">‹ Sebelumnya</button>
        <button className="btn primary" onClick={() => go(i + 1)} disabled={i === TOTAL_SLIDES} aria-label="Slide berikutnya">Berikutnya ›</button>
      </div>
      {error && (
        <p className="banner err" role="alert">
          {error} <button className="btn link inline" onClick={() => { sent.current = true; void finish(); }}>Coba lagi</button>
        </p>
      )}
      <button className="btn primary wide" disabled={!canContinue || busy} onClick={() => result && onNext(result)}>
        {canContinue ? 'Lanjut ke post test' : reached >= TOTAL_SLIDES ? 'Menyimpan progres…' : `Buka sampai slide ${TOTAL_SLIDES} untuk lanjut`}
      </button>
    </section>
  );
}
