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
        const h = getRuntime().handlers;
        const routes: Record<string, (r: never) => Promise<unknown>> = {
          '/api/session': h.session,
          '/api/lookup': h.lookup,
          '/api/resume': h.resume,
          '/api/status': h.status,
          '/api/materi-done': h.materiDone,
          '/api/quiz': h.quiz,
          '/api/submit': h.submit,
          '/api/laporan': h.laporan,
          '/api/ulang': h.restart,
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
