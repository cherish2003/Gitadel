import { verify } from './verify';
import type { Design, Report } from './rules';
self.onmessage = (event: MessageEvent<{ design: Design; round: number }>) => {
  try { self.postMessage(verify(event.data.design, event.data.round)); }
  catch (error) { self.postMessage({ checks: [], operations: 0, passed: false, error: String(error) } satisfies Report); }
};
