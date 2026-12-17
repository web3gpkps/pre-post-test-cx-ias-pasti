import { resolve } from 'node:path';
import type { Progress } from './gateway.js';
import { AppsScriptGateway } from './appsScriptGateway.js';
import { MockGateway } from './mockGateway.js';
import { createHandlers } from './handlers.js';

const PRE_ID = process.env.TALLY_PRE_ID ?? 'OQPBga';
const POST_ID = process.env.TALLY_POST_ID ?? 'dbAZYd';

export interface Runtime {
  handlers: ReturnType<typeof createHandlers>;
  mock?: MockGateway;
  mode: 'apps-script' | 'mock';
}

function buildTallyUrl(live: boolean) {
  return (stage: 'pre' | 'post', p: Progress, jti: string) => {
    const q = new URLSearchParams();
    if (live) {
      q.set('hideTitle', '1');
      q.set('transparentBackground', '1');
    } else {
      q.set('stage', stage);
    }
    // Nama hidden field dipakai juga di form Tally.
    q.set('nip', p.nip);
    q.set('nama', p.nama);
    if (stage === 'pre') {
      q.set('unit', p.unit);
      q.set('station', p.station);
      if (p.kodeCabang) q.set('kode_cabang', p.kodeCabang);
      q.set('hp', p.hp);
    }
    q.set('token', jti);
    return live
      ? `https://tally.so/embed/${stage === 'pre' ? PRE_ID : POST_ID}?${q}`
      : `/fake-tally.html?${q}`;
  };
}

let cached: Runtime | undefined;

/** Satu runtime per proses. Tanpa APPS_SCRIPT_URL → mode lokal berbasis berkas JSON. */
export function getRuntime(): Runtime {
  if (cached) return cached;
  const url = process.env.APPS_SCRIPT_URL;
  const secret = process.env.APPS_SCRIPT_SECRET;
  // Mode lokal (berkas JSON) hanya untuk pengembangan. Di Vercel tanpa konfigurasi, jangan jalan diam-diam.
  if (!url && (process.env.VERCEL || process.env.NODE_ENV === 'production')) {
    throw new Error('APPS_SCRIPT_URL, APPS_SCRIPT_SECRET, dan TOKEN_SECRET belum diisi di environment');
  }
  const tokenSecret = process.env.TOKEN_SECRET ?? (url ? '' : 'dev-only-token-secret-change-me');
  if (!tokenSecret) throw new Error('TOKEN_SECRET wajib diisi');
  if (url && !secret) throw new Error('APPS_SCRIPT_SECRET wajib diisi');

  if (url && secret) {
    const live = (process.env.TALLY_MODE ?? 'live') === 'live';
    cached = {
      mode: 'apps-script',
      handlers: createHandlers({ gateway: new AppsScriptGateway(url, secret), tokenSecret, tallyUrl: buildTallyUrl(live) }),
    };
  } else {
    const mock = new MockGateway(resolve(process.cwd(), '.data/mock-db.json'));
    const live = process.env.TALLY_MODE !== 'fake'; // lokal: Tally asli kecuali TALLY_MODE=fake
    cached = {
      mode: 'mock',
      mock,
      handlers: createHandlers({ gateway: mock, tokenSecret, tallyUrl: buildTallyUrl(live), statusCacheMs: 0 }),
    };
  }
  return cached;
}
