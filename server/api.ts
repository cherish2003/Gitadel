import { serve } from '@hono/node-server';
import { pathToFileURL } from 'node:url';
import { createApp } from './app';
import { loadConfig, type Config } from './config';
import { Store } from './db';
import { dbPath } from './worker';

/** Starts the HTTP API; returns a function that stops it. */
export function startApi(config: Config, store: Store): () => Promise<void> {
  const app = createApp({ config, store });
  const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
    const url = `http://localhost:${info.port}`;
    console.log(config.staticDir ? `[api] Gitadel: ${url}` : `[api] API on ${url}/api (no built app found: run "npm run build", or "npm run dev" for the app)`);
  });
  return () => new Promise<void>((resolve) => server.close(() => resolve()));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const store = new Store(dbPath(config));
  const stop = startApi(config, store);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      void stop().finally(() => {
        store.close();
        process.exit(0);
      });
    });
  }
}
