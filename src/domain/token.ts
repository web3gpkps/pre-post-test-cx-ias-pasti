import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Stage } from './stage.js';

export interface TokenClaims {
  nip: string;
  stage: Stage;
  exp: number; // epoch detik
}

export const TOKEN_TTL_SECONDS = 12 * 60 * 60;

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const sign = (body: string, secret: string) => createHmac('sha256', secret).update(body).digest('base64url');

/** Token: base64url(nip|tahap|exp).HMAC-SHA256 */
export function signToken(claims: TokenClaims, secret: string): string {
  const body = b64(`${claims.nip}|${claims.stage}|${claims.exp}`);
  return `${body}.${sign(body, secret)}`;
}

export function issueToken(nip: string, stage: Stage, secret: string, now = Date.now()): string {
  return signToken({ nip, stage, exp: Math.floor(now / 1000) + TOKEN_TTL_SECONDS }, secret);
}

export function verifyToken(token: string, secret: string, now = Date.now()): TokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [nip, stage, exp] = Buffer.from(body, 'base64url').toString('utf8').split('|');
  if (!nip || !stage || !exp) return null;
  if (!['pre', 'materi', 'post', 'done'].includes(stage)) return null;
  const expN = Number(exp);
  if (!Number.isFinite(expN) || expN * 1000 < now) return null;
  return { nip, stage: stage as Stage, exp: expN };
}
