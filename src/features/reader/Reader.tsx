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
  const [full, setFull] = useState(true); // terbuka langsung dalam layar penuh
  const portraitPhone = '(orientation: portrait) and (max-width: 700px)';
  // HP tegak: slide diputar otomatis agar memenuhi layar; bisa dimatikan dengan tombol putar.
  const [rot, setRot] = useState(() => typeof matchMedia === 'function' && matchMedia(portraitPhone).matches);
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

  const closeFull = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    try { screen.orientation?.unlock?.(); } catch { /* tidak didukung */ }
  }, []);

  // Layar penuh sungguhan milik perangkat (butuh sentuhan pengguna); di HP dicoba dikunci mendatar.
  const deviceFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      await document.documentElement.requestFullscreen();
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape');
    } catch { /* ditolak atau tidak didukung: tampilan overlay tetap berfungsi */ }
  }, []);

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(portraitPhone);
    const on = () => setRot(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [portraitPhone]);

  // Kunci gulir halaman di belakang overlay.
  useEffect(() => {
    if (!full) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [full]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(i + 1);
      if (e.key === 'ArrowLeft') go(i - 1);
      if (e.key === 'Escape' && full) closeFull();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i, go, full, closeFull]);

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

  const swipe = {
    onTouchStart: (e: React.TouchEvent) => {
      if (e.touches.length > 1) { touch.current = null; return; } // cubit untuk zoom: jangan pindah slide
      const t = e.touches[0]!; touch.current = { x: t.clientX, y: t.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s0 = touch.current; touch.current = null;
      if (!s0) return;
      const t = e.changedTouches[0]!;
      const dx = t.clientX - s0.x;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(t.clientY - s0.y)) go(i + (dx < 0 ? 1 : -1));
    },
  };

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
      <div className="slide" {...swipe} onClick={() => setFull(true)} role="button" tabIndex={0} aria-label="Buka slide dalam layar penuh"
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setFull(true); }}>
        <img key={i} src={src(i)} alt={`Slide ${i} dari ${TOTAL_SLIDES}`} width={960} height={540} decoding="async" draggable={false} />
      </div>
      <button className="btn" onClick={() => setFull(true)}>⛶ Layar penuh</button>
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
      {full && (
        <div className="fs" role="dialog" aria-modal="true" aria-label="Materi layar penuh">
          <div className="fs-top">
            <span aria-live="polite">Slide {i} dari {TOTAL_SLIDES}</span>
            <div className="fs-actions">
              <button type="button" className="fs-btn" onClick={() => setRot((r) => !r)} aria-label="Putar tampilan slide" aria-pressed={rot}>⟳</button>
              <button type="button" className="fs-btn" onClick={() => void deviceFullscreen()} aria-label="Layar penuh perangkat">⛶</button>
              <button type="button" className="fs-btn fs-close" onClick={closeFull} aria-label="Tutup layar penuh" autoFocus>✕</button>
            </div>
          </div>
          <div className="fs-bar" aria-hidden="true"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
          <div className="fs-stage" {...swipe}>
            <img className={rot ? 'rot' : ''} key={i} src={src(i)} alt={`Slide ${i} dari ${TOTAL_SLIDES}`} decoding="async" draggable={false} />
          </div>
          <p className="fs-hint">Slide diputar agar lebih besar. Ketuk ⟳ untuk mengembalikan, atau putar HP ke mendatar. Geser untuk pindah slide.</p>
          <div className="fs-nav">
            <button type="button" className="fs-go" onClick={() => go(i - 1)} disabled={i === 1} aria-label="Slide sebelumnya">‹ Sebelumnya</button>
            {i === TOTAL_SLIDES && canContinue ? (
              <button type="button" className="fs-go next" onClick={() => result && onNext(result)} disabled={busy}>Lanjut ke post test</button>
            ) : (
              <button type="button" className="fs-go next" onClick={() => go(i + 1)} disabled={i === TOTAL_SLIDES} aria-label="Slide berikutnya">Berikutnya ›</button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
