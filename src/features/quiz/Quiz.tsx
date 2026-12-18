import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, type QuizQuestion, type SessionResult } from '../../shared/api';
import { clearQuizDraft, loadQuizDraft, saveQuizDraft } from '../../shared/storage';

interface Props {
  stage: 'pre' | 'post';
  token: string;
  onToken: (t: string) => void;
  onDone: (r: SessionResult) => void;
  onBack: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

/** No Pegawai dari token (hanya untuk menamai draf di perangkat; server tetap memeriksa tanda tangan). */
function nipOf(token: string): string {
  try {
    const body = token.split('.')[0] ?? '';
    return atob(body.replace(/-/g, '+').replace(/_/g, '/')).split('|')[0] ?? '';
  } catch {
    return '';
  }
}

export function Quiz({ stage, token, onToken, onDone, onBack }: Props) {
  const nip = useMemo(() => nipOf(token), [token]);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const [questions, setQuestions] = useState<QuizQuestion[] | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [i, setI] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  // Ambil soal (tanpa kunci jawaban), lalu pulihkan draf jawaban bila ada.
  useEffect(() => {
    let off = false;
    setLoadError('');
    api.quiz(tokenRef.current).then(
      (r) => {
        if (off) return;
        const draft = nip ? loadQuizDraft(nip, stage) : null;
        const n = r.questions.length;
        const restored =
          draft && draft.answers.length === n ? draft.answers.map((a) => (typeof a === 'number' ? a : null)) : Array<number | null>(n).fill(null);
        setQuestions(r.questions);
        setAnswers(restored);
        setI(draft && draft.answers.length === n ? Math.min(Math.max(draft.i, 0), n - 1) : 0);
      },
      (e) => !off && setLoadError(e instanceof ApiError ? e.message : 'Soal gagal dimuat.'),
    );
    return () => {
      off = true;
    };
  }, [stage, nip, reload]);

  // Setiap jawaban langsung disimpan di perangkat.
  useEffect(() => {
    if (questions && nip) saveQuizDraft(nip, stage, { answers, i });
  }, [answers, i, questions, nip, stage]);

  const submit = useCallback(async () => {
    if (!questions || answers.some((a) => a === null)) return;
    setSending(true);
    setError('');
    const payload = answers as number[];
    try {
      let r;
      try {
        r = await api.submit(tokenRef.current, stage, payload);
      } catch (e) {
        // Sesi berakhir saat peserta jeda lama: masuk ulang diam-diam dengan No Pegawai yang sama, lalu kirim lagi.
        if (!(e instanceof ApiError) || e.status !== 401 || !nip) throw e;
        const fresh = await api.resume(nip);
        tokenRef.current = fresh.token;
        onToken(fresh.token);
        r = await api.submit(fresh.token, stage, payload);
      }
      if (nip) clearQuizDraft(nip, stage);
      onDone(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Jawaban belum terkirim. Jawaban Anda aman di perangkat ini, coba kirim lagi.');
      setSending(false);
    }
  }, [answers, questions, stage, nip, onDone, onToken]);

  const title = stage === 'pre' ? 'Pre test' : 'Post test';

  if (loadError) {
    return (
      <section className="card center">
        <h1>{title}</h1>
        <p className="banner err" role="alert">{loadError}</p>
        <button className="btn primary" onClick={() => setReload((n) => n + 1)}>Muat ulang soal</button>
        <button className="btn link" onClick={onBack}>‹ Kembali</button>
      </section>
    );
  }
  if (!questions) {
    return (
      <section className="card center">
        <div className="spinner" aria-hidden="true" />
        <h1>Menyiapkan {title.toLowerCase()}…</h1>
      </section>
    );
  }

  const q = questions[i]!;
  const answered = answers.filter((a) => a !== null).length;
  const total = questions.length;
  const last = i === total - 1;
  const firstOpen = answers.findIndex((a) => a === null);
  const pick = (idx: number) => setAnswers((a) => a.map((v, k) => (k === i ? idx : v)));

  return (
    <section className="card quiz">
      <button className="btn back" onClick={onBack} disabled={sending}>‹ Kembali</button>
      <div className="quiz-head">
        <h1>{title}</h1>
        <p className="lead small">
          Soal {i + 1} dari {total} · Terjawab {answered}/{total}
        </p>
        <div className="quiz-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered} aria-label="Soal terjawab">
          <span style={{ width: `${(answered / total) * 100}%` }} />
        </div>
      </div>

      <fieldset className="quiz-q" disabled={sending}>
        <legend>{q.q}</legend>
        {q.options.map((o, idx) => (
          <label key={idx} className={answers[i] === idx ? 'opt on' : 'opt'}>
            <input type="radio" name={`q${q.no}`} checked={answers[i] === idx} onChange={() => pick(idx)} />
            <span className="opt-key" aria-hidden="true">{LETTERS[idx]}</span>
            <span className="opt-txt">{o}</span>
          </label>
        ))}
      </fieldset>

      {error && <p className="banner err" role="alert">{error}</p>}

      <div className="quiz-nav">
        <button className="btn" onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0 || sending}>Sebelumnya</button>
        {!last ? (
          <button className="btn primary" onClick={() => setI((n) => Math.min(total - 1, n + 1))} disabled={sending}>Berikutnya</button>
        ) : answered === total ? (
          <button className="btn primary" onClick={() => void submit()} disabled={sending}>
            {sending ? 'Mengirim…' : 'Kirim jawaban'}
          </button>
        ) : (
          <button className="btn primary" onClick={() => setI(firstOpen)} disabled={sending}>
            Masih {total - answered} soal belum dijawab
          </button>
        )}
      </div>

      <div className="quiz-dots" aria-label="Pilih nomor soal">
        {questions.map((x, k) => (
          <button
            key={x.no}
            className={`dot${k === i ? ' now' : ''}${answers[k] !== null ? ' ok' : ''}`}
            onClick={() => setI(k)}
            disabled={sending}
            aria-label={`Soal ${k + 1}${answers[k] !== null ? ', sudah dijawab' : ', belum dijawab'}`}
            aria-current={k === i ? 'true' : undefined}
          >
            {k + 1}
          </button>
        ))}
      </div>
    </section>
  );
}
