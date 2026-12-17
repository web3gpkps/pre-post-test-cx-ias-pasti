import { useEffect, useState, type FormEvent } from 'react';
import { STATIONS, STATION_OTHER } from '../../domain/stations';
import { ApiError, api, type SessionBody, type SessionResult } from '../../shared/api';
import { clearDraft, loadDraft, saveDraft, saveResume } from '../../shared/storage';
import { Combobox } from './Combobox';

const NIP = /^\d{6,10}$/;
const HP = /^\+?\d{9,15}$/;
const REQUIRED = 'Harap masukkan nilai'; // teks galat yang sama dengan Tally

interface Props {
  mode: 'new' | 'resume';
  onSwitch: (m: 'new' | 'resume') => void;
  onBack: () => void;
  onResult: (r: SessionResult) => void;
}

type Values = { nip: string; nama: string; unit: string; station: string; kodeCabang: string; hp: string };

export function IdentityForm({ mode, onSwitch, onBack, onResult }: Props) {
  const [v, setV] = useState<Values>(
    () => loadDraft() ?? { nip: '', nama: '', unit: '', station: '', kodeCabang: '', hp: '' },
  );
  // Simpan setiap perubahan, supaya isian tetap ada bila tab tertutup atau halaman dibuka ulang.
  useEffect(() => saveDraft(v), [v]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const full = mode === 'new';
  const isOther = v.station === STATION_OTHER;
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  function validate() {
    const e: Record<string, string> = {};
    if (v.nama.trim().length < 2) e.nama = REQUIRED;
    if (!v.nip.trim()) e.nip = REQUIRED;
    else if (!NIP.test(v.nip.trim())) e.nip = '6 digit terakhir atau tulis lengkap (angka, 6–10 digit)';
    if (full) {
      if (!v.unit.trim()) e.unit = REQUIRED;
      if (isOther && !/^[A-Z]{3}$/.test(v.kodeCabang.trim())) e.kodeCabang = v.kodeCabang.trim() ? 'Kode cabang 3 huruf kapital. Contoh: KPS' : REQUIRED;
      if (!v.hp.trim()) e.hp = REQUIRED;
      else if (!HP.test(v.hp.trim())) e.hp = 'No HP 9–15 digit, boleh diawali +';
    }
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setFormError('');
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      document.getElementById(Object.keys(e)[0]!)?.focus(); // J2-AC3: tanpa request bila tidak valid
      return;
    }
    const body: SessionBody = { nip: v.nip.trim(), nama: v.nama.trim() };
    if (full) {
      Object.assign(body, {
        unit: v.unit.trim(),
        hp: v.hp.trim(),
        station: v.station,
        kodeCabang: isOther ? v.kodeCabang.trim() : '',
      });
    }
    setBusy(true);
    try {
      const r = await api.session(body);
      clearDraft();
      saveResume({ nip: body.nip, nama: body.nama });
      onResult(r);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errors) setErrors(err.errors);
        setFormError(err.needFull ? 'Data tidak cocok. Kalau ini pertama kali, pilih "Isi identitas baru".' : err.message);
      } else setFormError('Terjadi kesalahan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  const label = (k: string, text: string, required = true) => (
    <label htmlFor={k} className="q">
      {text}
      {required && <span className="req" role="img" aria-label="wajib diisi" />}
    </label>
  );
  const err = (k: string) =>
    errors[k] ? (
      <small id={`${k}-e`} className="err" role="alert">
        {errors[k]}
      </small>
    ) : null;
  const input = (k: keyof Values, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={k} name={k} value={v[k]} onChange={set(k)} aria-invalid={!!errors[k]} aria-describedby={errors[k] ? `${k}-e` : undefined} {...props} />
  );

  return (
    <section className="card tally">
      <h1>{full ? 'Data Peserta' : 'Lanjutkan sesi'}</h1>
      <p className="sub">
        {full ? 'Isi identitas Anda sebelum mulai mengerjakan.' : 'Masukkan nama dan No Pegawai yang sama seperti saat pertama kali.'}
      </p>
      <form onSubmit={submit} noValidate>
        <div className="field">
          {label('nama', 'Nama')}
          {input('nama', { placeholder: 'Nama lengkap', autoComplete: 'name', maxLength: 60 })}
          {err('nama')}
        </div>
        <div className="field">
          {label('nip', 'No Pegawai')}
          {input('nip', { placeholder: '6 Digit Terakhir / Tulis Lengkap', inputMode: 'numeric', autoComplete: 'off', maxLength: 10 })}
          {err('nip')}
        </div>
        {full && (
          <>
            <div className="field">
              {label('unit', 'Dedicated / Unit / Bagian')}
              {input('unit', { placeholder: 'Contoh: MF CZ', maxLength: 60 })}
              {err('unit')}
            </div>
            <div className="field">
              {label('station', 'Station / Cabang Bandara', false)}
              <Combobox id="station" fallback={STATION_OTHER} value={v.station} options={[...STATIONS, STATION_OTHER].filter((o, i, a) => a.indexOf(o) === i)} onChange={(s) => setV({ ...v, station: s, kodeCabang: s === STATION_OTHER ? v.kodeCabang : '' })} />
            </div>
            {isOther && (
              <div className="field">
                {label('kodeCabang', 'Kode Cabang (Lainnya)')}
                <input
                  id="kodeCabang"
                  name="kodeCabang"
                  value={v.kodeCabang}
                  onChange={(e) => setV({ ...v, kodeCabang: e.target.value.toUpperCase() })}
                  placeholder="Tulis kode cabang dengan huruf kapital. Contoh: KPS"
                  maxLength={3}
                  autoCapitalize="characters"
                  aria-invalid={!!errors.kodeCabang}
                  aria-describedby={errors.kodeCabang ? 'kodeCabang-e' : undefined}
                />
                {err('kodeCabang')}
              </div>
            )}
            <div className="field">
              {label('hp', 'No Handphone')}
              {input('hp', { placeholder: 'Nomor Wajib Aktif', type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 16 })}
              {err('hp')}
            </div>
          </>
        )}
        {formError && <p className="banner err" role="alert">{formError}</p>}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? 'Memproses…' : full ? 'Lanjut ke pre test' : 'Lanjutkan'}
        </button>
      </form>
      <button className="btn link" onClick={() => onSwitch(full ? 'resume' : 'new')}>
        {full ? 'Sudah pernah mulai? Lanjutkan' : 'Isi identitas baru'}
      </button>
      <button className="btn link" onClick={onBack}>Kembali</button>
    </section>
  );
}
