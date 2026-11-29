import type { CityData } from '../data/types';
import type { WorkerRequest, WorkerResponse } from './city.worker';

export type CitySource = Exclude<WorkerRequest, never>;

export class CityLoadError extends Error {
  constructor(
    message: string,
    readonly details: string[],
  ) {
    super(message);
  }
}

/** Runs generation/validation/layout in a Web Worker and resolves with transferable CityData. */
export function loadCityInWorker(source: WorkerRequest, onProgress?: (stage: string, fraction: number) => void): Promise<CityData> {
  const worker = new Worker(new URL('./city.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<CityData>((resolve, reject) => {
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') onProgress?.(msg.stage, msg.fraction);
      else if (msg.type === 'ready') {
        worker.terminate();
        resolve(msg.data);
      } else {
        worker.terminate();
        reject(new CityLoadError(msg.message, msg.details));
      }
    };
    worker.onerror = (ev) => {
      worker.terminate();
      reject(new CityLoadError(ev.message || 'City worker crashed', []));
    };
    worker.postMessage(source);
  });
}
