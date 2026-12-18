import { useState, type FormEvent } from 'react';
import { ApiError, api, type SessionResult } from '../../shared/api';
import { saveResume } from '../../shared/storage';

const NIP = /^\d{6,10}$/;

interface Props {
  initial?: string;
  onNew: (nip: string) => void;
  onResult: (r: SessionResult) => void;
  onBack: () => void;
}

/** Langkah 1: hanya No Pegawai. Terdaftar → konfirmasi nama tersamar → lanjut di tahap terakhir. */
export function NipStep({ initial = '', onNew, onResult, onBack }: Props) {
  const [nip, setNip] = useState(initial);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function check(ev: FormEvent) {
    ev.preventDefault();
    setError('');
    const n = nip.trim();
    if (!n) return setError('Harap masukkan nilai');
    if (!NIP.test(n)) return setError('6 digit terakhir atau tulis lengkap (angka, 6–10 digit)');
    setBusy(true);
    try {
      const r = await api.lookup(n);
      if (r.found) setHint(r.hint ?? '');
      else onNew(n);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setError('');
    setBusy(true);
    try {
      const r = await api.resume(nip.trim());
      saveResume({ nip: nip.trim() });
      onResult(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Terjadi kesalahan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  if (hint !== null) {
    return (
      <section className="card tally">
        <h1>Ini Anda?</h1>
        <p className="sub">No Pegawai <b>{nip.trim()}</b> sudah terdaftar atas nama:</p>
        <p className="who">{hint || '(tanpa nama)'}</p>
        {error && <p className="banner err" role="alert">{error}</p>}
        <button className="btn primary" onClick={confirm} disabled={busy}>
          {busy ? 'Memproses…' : 'Ya, lanjutkan'}
        </button>
        <button className="btn link" onClick={() => { setHint(null); setError(''); }} disabled={busy}>
          Bukan saya, ganti No Pegawai
        </button>
      </section>
    );
  }

  return (
    <section className="card tally">
      <h1>Masuk dengan No Pegawai</h1>
      <p className="sub">Belum terdaftar? Anda akan diminta mengisi identitas sekali saja.</p>
      <form onSubmit={check} noValidate>
        <div className="field">
          <label htmlFor="nip" className="q">
            No Pegawai<span className="req" role="img" aria-label="wajib diisi" />
          </label>
          <input
            id="nip"
            name="nip"
            value={nip}
            onChange={(e) => setNip(e.target.value)}
            placeholder="6 Digit Terakhir / Tulis Lengkap"
            inputMode="numeric"
            autoComplete="off"
            maxLength={10}
            aria-invalid={!!error}
            aria-describedby={error ? 'nip-e' : undefined}
            autoFocus
          />
          {error && <small id="nip-e" className="err" role="alert">{error}</small>}
        </div>
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Memeriksa…' : 'Lanjut'}
        </button>
      </form>
      <button className="btn link" onClick={onBack}>Kembali</button>
    </section>
  );
}
