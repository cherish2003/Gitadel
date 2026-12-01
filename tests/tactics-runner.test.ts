import { afterEach, expect, test, vi } from 'vitest';
import { runTactics } from '../src/app/tactics-runner';
import { newMatch, type Report } from '../src/game/tactics/rules';
class FakeWorker {
  static latest: FakeWorker;
  onmessage: ((event: { data: Report }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() { FakeWorker.latest = this; }
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
test('successful verification disposes its worker', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const promise = runTactics(newMatch().design, 0, new AbortController().signal);
  const worker = FakeWorker.latest;
  const report: Report = { passed: true, checks: [], operations: 20 };
  worker.onmessage?.({ data: report });
  expect(await promise).toEqual(report); expect(worker.terminate).toHaveBeenCalledOnce();
});
test('leaving a match cancels its verification worker', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  const controller = new AbortController();
  const promise = runTactics(newMatch().design, 0, controller.signal);
  const rejected = expect(promise).rejects.toThrow('Cancelled');
  controller.abort(); await rejected;
  expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
});
test('a stalled worker times out and is disposed', async () => {
  vi.useFakeTimers(); vi.stubGlobal('Worker', FakeWorker);
  const promise = runTactics(newMatch().design, 0, new AbortController().signal);
  const rejected = expect(promise).rejects.toThrow('timed out');
  await vi.advanceTimersByTimeAsync(5000); await rejected;
  expect(FakeWorker.latest.terminate).toHaveBeenCalledOnce();
});
