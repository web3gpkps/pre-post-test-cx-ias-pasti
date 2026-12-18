import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Menjalankan fungsi api/* di dev server (tanpa vercel CLI), memakai kode yang sama dengan produksi. */
function localApi(): Plugin {
  return {
    name: 'local-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (!path?.startsWith('/api/')) return next();
        const { getRuntime } = await server.ssrLoadModule('/server/context.ts');
        const { toNode } = await server.ssrLoadModule('/server/http.ts');
        const rt = getRuntime();
        const h = rt.handlers;
        const routes: Record<string, (r: never) => Promise<unknown>> = {
          '/api/session': h.session,
          '/api/lookup': h.lookup,
          '/api/resume': h.resume,
          '/api/status': h.status,
          '/api/materi-done': h.materiDone,
          // Hanya mode lokal: pengganti tulisan Tally ke Sheet untuk form tiruan.
          '/api/dev/tally-submit': async (r: { body: { stage: 'pre' | 'post'; nip: string; token: string; skor?: number } }) => {
            if (!rt.mock) return { status: 404, body: { title: 'Tidak ada' } };
            const skor = Number.isFinite(Number(r.body.skor)) && r.body.skor !== null ? Number(r.body.skor) : undefined;
            rt.mock.recordTally(r.body.stage, String(r.body.nip), String(r.body.token), skor);
            return { status: 200, body: { ok: true } };
          },
        };
        const route = routes[path];
        if (!route) return next();
        return toNode(route as never)(req, res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApi()],
  server: { host: true, port: 5173 },
  build: { target: 'es2022', sourcemap: false },
  test: { include: ['tests/**/*.test.ts'] },
} as never);
