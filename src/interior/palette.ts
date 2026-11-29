import type { CfgNodeKind } from '../contract';

/** Run state of a track or station: ran in the tests, never ran, or no coverage data. */
export type RunState = 'ran' | 'never' | 'unknown';

/** Track colours: ran = warm gold rails, never ran = rust dotted rails, unknown = slate. */
export const RUN_COLORS: Record<RunState, string> = {
  ran: '#ffc247',
  never: '#ff6a4f',
  unknown: '#8b98b0',
};

/** Station accent per control-flow node kind (stations, legend, tooltips). */
export const STATION_COLORS: Record<CfgNodeKind, string> = {
  entry: '#4fd1ff',
  exit: '#9aa5b8',
  block: '#c9b28a',
  branch: '#ffd24f',
  switch: '#ff9f43',
  loop: '#4fd18b',
  try: '#7aa2ff',
  catch: '#ff5d5d',
  finally: '#b48cff',
  return: '#5be37d',
  throw: '#ff4040',
  await: '#4fe0d0',
  call: '#c77dff',
};

/** What each station stands for (legend and tooltips). */
export const STATION_LABELS: Record<CfgNodeKind, string> = {
  entry: 'Departure — the signature',
  exit: 'End of the line',
  block: 'Stop — straight-line statements',
  branch: 'Junction — if / else: the line splits',
  switch: 'Fan junction — one siding per case',
  loop: 'Loop junction — trains come back around',
  try: 'Safety net — try',
  catch: 'Recovery siding — catch',
  finally: 'Always-stop — finally',
  return: 'Terminus — return',
  throw: 'Derailment — throw',
  await: 'Waiting platform — await',
  call: 'Transfer — call',
};

export const ISSUE_COLORS: Record<string, string> = { error: '#ff3b3b', warning: '#ffb020', lint: '#d9822b', todo: '#ffe14d' };

/** Training: the route the failing test took. */
export const FAILING_TEST_COLOR = '#ff4fd8';

function lerpHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) + (((pb >> s) & 255) - ((pa >> s) & 255)) * t);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

/** Coverage share → red / amber / green (NaN = slate). */
export function coverageColor(c: number): string {
  if (Number.isNaN(c)) return '#7c8aa3';
  const v = Math.max(0, Math.min(1, c));
  return v < 0.5 ? lerpHex('#e0523f', '#f0c05a', v / 0.5) : lerpHex('#f0c05a', '#5be37d', (v - 0.5) / 0.5);
}
