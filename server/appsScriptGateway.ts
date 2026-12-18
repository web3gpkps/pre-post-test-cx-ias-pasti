import { createHmac } from 'node:crypto';
import type { Identity } from '../src/domain/identity.js';
import { GatewayUnavailable, type Gateway, type Progress, type TallyStatus } from './gateway.js';

/** Klien Apps Script: POST JSON {aksi, payload, ts, sig}; sig = HMAC-SHA256(ts + "." + body). */
export class AppsScriptGateway implements Gateway {
  constructor(
    private url: string,
    private secret: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async call<T>(aksi: string, payload: unknown): Promise<T> {
    const ts = Date.now();
    const body = JSON.stringify({ aksi, payload });
    const sig = createHmac('sha256', this.secret).update(`${ts}.${body}`).digest('hex');
    let res: Response;
    try {
      res = await this.fetchImpl(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // hindari preflight CORS
        body: JSON.stringify({ aksi, payload, ts, sig }),
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new GatewayUnavailable();
    }
    if (!res.ok) throw new GatewayUnavailable(`Apps Script ${res.status}`);
    const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; busy?: boolean } | null;
    if (!json || json.busy || !json.ok) throw new GatewayUnavailable();
    return json.data as T;
  }

  getProgress(nip: string) {
    return this.call<Progress | null>('get', { nip });
  }
  createProgress(identity: Identity, namaNorm: string, jtiPre: string) {
    return this.call<Progress>('create', { identity, namaNorm, jtiPre });
  }
  markMateri(nip: string, jtiPost: string) {
    return this.call<Progress>('materi', { nip, jtiPost });
  }
  findRelated(nip: string) {
    return this.call<Progress[]>('cari', { nip });
  }
  getTally(nip: string) {
    return this.call<TallyStatus>('tally', { nip });
  }
}
