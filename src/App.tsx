import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, type SessionResult, type Stage } from './shared/api';
import { Welcome } from './features/start/Welcome';
import { NipStep } from './features/start/NipStep';
import { IdentityForm } from './features/form/IdentityForm';
import { TestFrame } from './features/form/TestFrame';
import { Reader } from './features/reader/Reader';
import { Done } from './features/done/Done';
import { Shell } from './shared/Shell';
import { clearDraft, clearResume, loadResume } from './shared/storage';

type View =
  | { name: 'loading' }
  | { name: 'welcome' }
  | { name: 'nip' }
  | { name: 'identity'; nip: string }
  | { name: 'test'; stage: 'pre' | 'post' }
  | { name: 'reader' }
  | { name: 'done' };

const STEPS: Record<View['name'], number> = { loading: 0, welcome: 0, nip: 1, identity: 1, test: 2, reader: 3, done: 5 };

export function App() {
  // Bila ada sesi tersimpan di perangkat, pulihkan otomatis (seperti membuka lagi Google Form).
  const [view, setView] = useState<View>(() => (loadResume() ? { name: 'loading' } : { name: 'welcome' }));
  // Token hanya di memori.
  const [token, setToken] = useState('');
  // Iframe Tally tetap terpasang (disembunyikan) saat peserta berpindah layar, agar isian tidak hilang.
  const [frames, setFrames] = useState<{ pre?: string; post?: string }>({});
  const [notice, setNotice] = useState('');
  const [nipDraft, setNipDraft] = useState('');

  const route = useCallback((r: { stage: Stage; token: string; tallyUrl?: string }) => {
    setToken(r.token);
    if ((r.stage === 'pre' || r.stage === 'post') && r.tallyUrl) {
      const stage = r.stage;
      const url = r.tallyUrl;
      setFrames((f) => ({ ...f, [stage]: f[stage] ?? url }));
      setView({ name: 'test', stage });
    } else if (r.stage === 'materi') setView({ name: 'reader' });
    else setView({ name: 'done' });
  }, []);

  useEffect(() => {
    const saved = loadResume();
    if (!saved || view.name !== 'loading') return;
    let off = false;
    api.resume(saved.nip).then(
      (r) => !off && route(r),
      (e) => {
        if (off) return;
        if (e instanceof ApiError && (e.status === 404 || e.status === 409 || e.status === 422)) clearResume();
        else setNotice('Sesi tersimpan belum bisa dipulihkan. Masuk lagi dengan No Pegawai.');
        setView({ name: 'welcome' });
      },
    );
    return () => {
      off = true;
    };
    // hanya sekali saat pertama dibuka
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logout = () => {
    clearResume();
    clearDraft();
    setToken('');
    setFrames({});
    setNotice('');
    setNipDraft('');
    setView({ name: 'welcome' });
  };

  // Tombol Back browser/HP bergerak seperti tombol "Kembali" di layar, bukan keluar dari portal.
  const back = useCallback(() => {
    setView((v) => {
      if (v.name === 'test') return v.stage === 'pre' ? { name: 'nip' } : { name: 'reader' };
      if (v.name === 'identity') return { name: 'nip' };
      if (v.name === 'nip') return { name: 'welcome' };
      return v;
    });
  }, []);
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    history.pushState({ guard: true }, '');
    const onPop = () => {
      if (viewRef.current.name === 'welcome') return; // di halaman awal, Back boleh keluar
      history.pushState({ guard: true }, '');
      back();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [back]);

  let step = STEPS[view.name];
  if (view.name === 'test' && view.stage === 'post') step = 4;
  const loggedIn = view.name === 'test' || view.name === 'reader' || view.name === 'done';

  const frame = (stage: 'pre' | 'post') => {
    const url = frames[stage];
    if (!url) return null;
    return (
      <div hidden={!(view.name === 'test' && view.stage === stage)} className="frame-slot">
        <TestFrame
          stage={stage}
          url={url}
          token={token}
          onBack={back}
          onVerified={(t) => {
            setToken(t);
            if (stage === 'pre') setView({ name: 'reader' });
            else setView({ name: 'done' });
            setFrames((f) => ({ ...f, [stage]: undefined }));
          }}
        />
      </div>
    );
  };

  return (
    <Shell step={step} onLogout={loggedIn || view.name === 'identity' || view.name === 'nip' ? logout : undefined}>
      {view.name === 'loading' && (
        <section className="card center">
          <div className="spinner" aria-hidden="true" />
          <h1>Memulihkan sesi Anda…</h1>
          <p className="lead" role="status">Melanjutkan dari tahap terakhir.</p>
        </section>
      )}
      {view.name === 'welcome' && (
        <Welcome
          notice={notice}
          onStart={() => setView({ name: 'nip' })}
        />
      )}
      {view.name === 'nip' && (
        <NipStep
          initial={nipDraft || loadResume()?.nip}
          onNew={(nip) => {
            setNipDraft(nip);
            setView({ name: 'identity', nip });
          }}
          onResult={(r: SessionResult) => route(r)}
          onBack={() => setView({ name: 'welcome' })}
        />
      )}
      {view.name === 'identity' && (
        <IdentityForm nip={view.nip} onBack={() => setView({ name: 'nip' })} onResult={(r: SessionResult) => route(r)} />
      )}
      {frame('pre')}
      {frame('post')}
      {view.name === 'reader' && (
        <Reader
          token={token}
          onNext={(r) => {
            setToken(r.token);
            route({ stage: 'post', token: r.token, tallyUrl: r.tallyUrl });
          }}
        />
      )}
      {view.name === 'done' && <Done token={token} />}
    </Shell>
  );
}
