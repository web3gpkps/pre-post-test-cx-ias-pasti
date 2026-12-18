export type Stage = 'pre' | 'materi' | 'post' | 'done';

export interface SessionBody {
  nip: string;
  nama: string;
  unit?: string;
  station?: string;
  kodeCabang?: string;
  hp?: string;
}
export interface SessionResult {
  stage: Stage;
  token: string;
}
export interface StatusResult {
  stage: Stage;
  pre: boolean;
  materi: boolean;
  post: boolean;
  skorPre?: number;
  skorPost?: number;
  token: string;
}
export interface MateriResult extends SessionResult {
  ok: boolean;
}

export interface QuizQuestion {
  no: number;
  q: string;
  options: string[];
}
export interface QuizResult {
  stage: 'pre' | 'post';
  questions: QuizQuestion[];
}
export interface SubmitResult extends SessionResult {
  ok: boolean;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public errors?: Record<string, string>,
    public needFull?: boolean,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      headers: {
        ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch {
    throw new ApiError(0, 'Tidak ada koneksi. Periksa sinyal lalu coba lagi.');
  }
  const json = (await res.json().catch(() => ({}))) as {
    title?: string;
    errors?: Record<string, string>;
    needFull?: boolean;
  };
  if (!res.ok) throw new ApiError(res.status, json.title ?? 'Terjadi kesalahan', json.errors, json.needFull);
  return json as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ulangi 503 dengan backoff (tulis: session, submit, materi-done). */
async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 503 || i >= tries - 1) throw e;
      await sleep(1000 * 2 ** i + Math.random() * 400);
    }
  }
}

export interface LookupResult {
  found: boolean;
  hint?: string;
  session?: SessionResult;
}

export const api = {
  lookup: (nip: string) =>
    withRetry(() => request<LookupResult>('/api/lookup', { method: 'POST', body: JSON.stringify({ nip }) })),
  resume: (nip: string) =>
    withRetry(() => request<SessionResult>('/api/resume', { method: 'POST', body: JSON.stringify({ nip }) })),
  session: (body: SessionBody) =>
    withRetry(() => request<SessionResult>('/api/session', { method: 'POST', body: JSON.stringify(body) })),
  status: (token: string) => request<StatusResult>('/api/status', { token }),
  quiz: (token: string) => request<QuizResult>('/api/quiz', { token }),
  submit: (token: string, stage: 'pre' | 'post', answers: number[]) =>
    withRetry(() => request<SubmitResult>('/api/submit', { method: 'POST', body: JSON.stringify({ stage, answers }), token })),
  restart: (token: string) =>
    withRetry(() => request<SessionResult>('/api/ulang', { method: 'POST', body: '{}', token })),
  materiDone: (token: string) =>
    withRetry(() => request<MateriResult>('/api/materi-done', { method: 'POST', body: '{}', token })),
};
