import { validateCityModel } from '../../contract';
import { generateMockCity, type MockPreset } from '../../mock/generator';
import { prepareCity } from '../data/prepare';
import { collectTransferables } from '../data/types';

export type WorkerRequest =
  | { type: 'generate'; preset: MockPreset; seed: number; files?: number }
  | { type: 'load-json'; text: string }
  | { type: 'load-url'; url: string }
  | { type: 'load-object'; model: unknown };

export type WorkerResponse =
  | { type: 'progress'; stage: string; fraction: number }
  | { type: 'ready'; data: import('../data/types').CityData }
  | { type: 'error'; message: string; details: string[] };

interface WorkerScope {
  postMessage(message: WorkerResponse, transfer: Transferable[]): void;
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
}
const ctx = self as unknown as WorkerScope;
const post = (msg: WorkerResponse, transfer: Transferable[] = []) => ctx.postMessage(msg, transfer);
const progress = (stage: string, fraction: number) => post({ type: 'progress', stage, fraction });

ctx.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    let input: unknown;
    if (req.type === 'generate') {
      progress('Generating mock repository', 0.02);
      input = generateMockCity({ preset: req.preset, seed: req.seed, files: req.files });
    } else if (req.type === 'load-url') {
      progress('Downloading city model', 0.02);
      const res = await fetch(req.url);
      if (!res.ok) throw new Error(`Failed to fetch ${req.url}: ${res.status} ${res.statusText}`);
      input = await res.json();
    } else if (req.type === 'load-object') {
      input = req.model;
    } else {
      progress('Parsing JSON', 0.02);
      input = JSON.parse(req.text);
    }
    progress('Validating contract', 0.06);
    const result = validateCityModel(input);
    if (!result.ok || !result.model) {
      post({ type: 'error', message: 'The city model does not match the CityModel contract.', details: result.errors });
      return;
    }
    const data = prepareCity(result.model, result.warnings, progress);
    progress('Uploading to the GPU', 0.95);
    post({ type: 'ready', data }, collectTransferables(data));
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err), details: [] });
  }
};
