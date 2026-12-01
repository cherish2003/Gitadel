import type { Design, Report } from '../game/tactics/rules';
/** Every run owns a worker. Abort, timeout, success and errors all dispose it. */
export function runTactics(design: Design, round: number, signal: AbortSignal): Promise<Report> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('Cancelled')); return; }
    const worker = new Worker(new URL('../game/tactics/verify.worker.ts', import.meta.url), { type: 'module' });
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); worker.terminate(); };
    const abort = () => { cleanup(); reject(new Error('Cancelled')); };
    const timer = setTimeout(() => { cleanup(); reject(new Error('Verification timed out. Your move was not spent; try again.')); }, 5000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<Report>) => { cleanup(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); };
    worker.onerror = () => { cleanup(); reject(new Error('Verification could not run. Your move was not spent.')); };
    worker.postMessage({ design, round });
  });
}
