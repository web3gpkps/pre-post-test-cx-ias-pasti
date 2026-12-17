import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../shared/api';

const BACKOFF = [2000, 3000, 5000, 8000];
const MAX_WAIT_MS = 30_000;

interface Props {
  stage: 'pre' | 'post';
  url: string;
  token: string;
  onVerified: (newToken: string) => void;
  onBack: () => void;
}

function isSubmitEvent(data: unknown): boolean {
  try {
    const d = typeof data === 'string' ? JSON.parse(data) : data;
    return !!d && typeof d === 'object' && (d as { event?: string }).event === 'Tally.FormSubmitted';
  } catch {
    return false;
  }
}

/**
 * Hanya dev server: Tally asli tidak menulis ke penyimpanan lokal, jadi event
 * Tally.FormSubmitted dicatat ke gerbang lokal agar alur bisa diuji. Tidak ada di build produksi.
 */
function scoreFromEvent(data: unknown): number | undefined {
  try {
    const d = (typeof data === 'string' ? JSON.parse(data) : data) as {
      payload?: { fields?: { title?: string; type?: string; answer?: { value?: unknown } }[] };
    };
    const f = d.payload?.fields?.find((x) => x.type === 'CALCULATED_FIELDS' && /^skor$/i.test(x.title ?? ''));
    const n = Number(f?.answer?.value);
    return f && Number.isFinite(n) ? n : undefined;
  } catch {
    return undefined;
  }
}

async function devRecordSubmit(stage: 'pre' | 'post', url: string, skor?: number) {
  const q = new URL(url, window.location.href).searchParams;
  await fetch('/api/dev/tally-submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stage, nip: q.get('nip'), token: q.get('token'), skor }),
  }).catch(() => undefined);
}

export function TestFrame({ stage, url, token, onVerified, onBack }: Props) {
  const [phase, setPhase] = useState<'form' | 'verifying' | 'slow'>('form');
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState('');
  const tokenRef = useRef(token);
  const origin = new URL(url, window.location.href).origin;
  const cancelled = useRef(false);

  const verify = useCallback(async () => {
    setPhase('verifying');
    setMsg('');
    const started = Date.now();
    for (let i = 0; !cancelled.current; i++) {
      try {
        const s = await api.status(tokenRef.current);
        tokenRef.current = s.token;
        if ((stage === 'pre' && s.pre) || (stage === 'post' && s.post)) {
          if (!cancelled.current) onVerified(s.token);
          return;
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setMsg('Sesi berakhir. Muat ulang halaman dan lanjutkan dengan No Pegawai.');
          setPhase('slow');
          return;
        }
        // 503 / jaringan: coba lagi
      }
      if (Date.now() - started > MAX_WAIT_MS) break;
      const base = BACKOFF[Math.min(i, BACKOFF.length - 1)]!;
      await new Promise((r) => setTimeout(r, base + Math.random() * 600));
    }
    if (!cancelled.current) setPhase('slow');
  }, [stage, onVerified]);

  useEffect(() => {
    cancelled.current = false;
    function onMessage(ev: MessageEvent) {
      if (ev.origin !== origin || !isSubmitEvent(ev.data)) return; // hanya Tally.FormSubmitted dari origin form
      if (import.meta.env.DEV) void devRecordSubmit(stage, url, scoreFromEvent(ev.data)).finally(() => void verify());
      else void verify();
    }
    window.addEventListener('message', onMessage);
    return () => {
      cancelled.current = true;
      window.removeEventListener('message', onMessage);
    };
  }, [origin, verify]);

  const title = stage === 'pre' ? 'Pre test' : 'Post test';

  if (phase !== 'form') {
    return (
      <section className="card center">
        <div className={phase === 'verifying' ? 'spinner' : 'spinner stop'} aria-hidden="true" />
        <h1>{phase === 'verifying' ? 'Memeriksa jawaban Anda…' : 'Jawaban sedang diproses'}</h1>
        <p className="lead" role="status">
          {phase === 'verifying'
            ? 'Mohon tunggu, jangan tutup halaman ini.'
            : msg || 'Pengiriman Anda tercatat di Tally, tetapi belum muncul di data kami. Tunggu sebentar lalu cek lagi.'}
        </p>
        {phase === 'slow' && (
          <button className="btn primary" onClick={() => void verify()}>
            Cek lagi
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="frame-wrap">
      <div className="frame-head">
        <button className="btn back" onClick={onBack}>
          ‹ Kembali
        </button>
        <h1>{title}</h1>
        <p>Isi dan kirim jawaban di bawah.</p>
      </div>
      {loadFailed ? (
        <div className="card center">
          <p>Form gagal dimuat. Periksa koneksi lalu coba lagi.</p>
          <button className="btn primary" onClick={() => { setLoadFailed(false); setReload((n) => n + 1); }}>Muat ulang form</button>
          <a className="btn link" href={url} target="_blank" rel="noopener noreferrer">Buka form di tab baru</a>
        </div>
      ) : (
        <iframe
          key={reload}
          title={title}
          src={url}
          className="frame"
          referrerPolicy="no-referrer"
          // Tanpa allow-popups dan allow-top-navigation: tautan "Dibuat dengan Tally" tidak bisa membuka situs lain.
          sandbox="allow-scripts allow-same-origin allow-forms"
          onError={() => setLoadFailed(true)}
        />
      )}
    </section>
  );
}
