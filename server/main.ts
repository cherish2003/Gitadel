import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startApi } from './api';
import { loadConfig } from './config';
import { Store } from './db';
import { dbPath } from './worker';

/**
 * One command for local use: the API plus `WORKERS` analysis worker processes (restarted if they crash).
 * In Docker Compose the API and the workers run as separate services instead.
 */
const config = loadConfig();
const store = new Store(dbPath(config));
const stopApi = startApi(config, store);
const workerFile = fileURLToPath(new URL('./worker.ts', import.meta.url));
const workers = new Set<ChildProcess>();
let stopping = false;

function spawnWorker(delay = 0) {
  setTimeout(() => {
    if (stopping) return;
    // fork inherits the tsx loader through execArgv
    const child = fork(workerFile, [], { stdio: 'inherit' });
    workers.add(child);
    child.on('exit', (code) => {
      workers.delete(child);
      if (!stopping) {
        console.error(`[main] worker ${child.pid} exited (${code}); restarting`);
        spawnWorker(2000);
      }
    });
  }, delay);
}

for (let i = 0; i < config.workers; i++) spawnWorker();

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    stopping = true;
    for (const w of workers) w.kill('SIGTERM');
    void stopApi().finally(() => {
      store.close();
      process.exit(0);
    });
  });
}
