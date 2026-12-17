import type { ReactNode } from 'react';

const LABELS = ['Mulai', 'Identitas', 'Pre test', 'Materi', 'Post test', 'Selesai'];

export function Shell({ step, onLogout, children }: { step: number; onLogout?: () => void; children: ReactNode }) {
  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <img src="/gapura-logo.png" alt="Gapura Airport Services" width={81} height={44} />
          <div className="ttl">
            <strong>CX IAS PASTI</strong>
            <small>Internalisasi Service Value</small>
          </div>
        </div>
        <ol className="steps" aria-label="Tahapan">
          {LABELS.map((l, i) => (
            <li key={l} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
              <span className="dot" />
              <span className="lbl">{l}</span>
            </li>
          ))}
        </ol>
      </header>
      <main className="main">{children}</main>
      {onLogout && (
        <footer className="foot">
          <button className="btn link inline" onClick={onLogout}>Bukan Anda? Keluar dan hapus data di perangkat ini</button>
        </footer>
      )}
    </div>
  );
}
