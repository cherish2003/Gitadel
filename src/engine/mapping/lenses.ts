export const LENS_IDS = ['none', 'debt', 'exposure', 'churn', 'coverage', 'ownership', 'busFactor', 'age', 'language', 'complexity'] as const;
export type LensId = (typeof LENS_IDS)[number];

export type Ramp = readonly (readonly [number, string])[];

export interface LensDef {
  id: LensId;
  label: string;
  icon: string;
  description: string;
  ramp?: Ramp;
  legend: { color: string; label: string }[];
}

export const DEBT_RAMP: Ramp = [
  [0, '#2e7d32'],
  [0.2, '#7cb342'],
  [0.4, '#fdd835'],
  [0.6, '#fb8c00'],
  [0.8, '#e53935'],
  [1, '#6a1b9a'],
];
export const EXPOSURE_RAMP: Ramp = [
  [0, '#e8f5e9'],
  [0.4, '#b39ddb'],
  [0.7, '#7e57c2'],
  [1, '#311b92'],
];
export const CHURN_RAMP: Ramp = [
  [0, '#1a237e'],
  [0.35, '#1e88e5'],
  [0.65, '#fff59d'],
  [1, '#ff6f00'],
];
export const COVERAGE_RAMP: Ramp = [
  [0, '#c62828'],
  [0.5, '#fdd835'],
  [0.8, '#7cb342'],
  [1, '#1b5e20'],
];
export const AGE_RAMP: Ramp = [
  [0, '#b9f6ca'],
  [0.5, '#a1887f'],
  [1, '#4e342e'],
];
export const NO_DATA_COLOR = '#8d8d8d';

export const LENSES: Record<LensId, LensDef> = {
  none: {
    id: 'none',
    label: 'Village',
    icon: '🏰',
    description: 'Natural look: materials show maturity, condition shows technical debt.',
    legend: [],
  },
  complexity: {
    id: 'complexity', label: 'Complexity', icon: '⑂',
    description: 'Highest reported function complexity at HEAD. More independent control-flow paths mean more cases to inspect. Grey means no symbol summary.',
    ramp: DEBT_RAMP, legend: [{ color: '#2e7d32', label: '1 path' }, { color: '#6a1b9a', label: '20+ paths' }, { color: NO_DATA_COLOR, label: 'unknown' }],
  },
  debt: {
    id: 'debt',
    label: 'Debt',
    icon: '🔥',
    description: 'Own technical debt score of each building (0–100).',
    ramp: DEBT_RAMP,
    legend: [
      { color: '#2e7d32', label: '0 pristine' },
      { color: '#fdd835', label: '40 cracked' },
      { color: '#e53935', label: '80 critical' },
      { color: '#6a1b9a', label: '100' },
    ],
  },
  exposure: {
    id: 'exposure',
    label: 'Exposure',
    icon: '🌫️',
    description: 'Debt inherited from dependencies (1–2 hops), weighted by import strength.',
    ramp: EXPOSURE_RAMP,
    legend: [
      { color: '#e8f5e9', label: 'isolated' },
      { color: '#7e57c2', label: 'exposed' },
      { color: '#311b92', label: 'contaminated' },
    ],
  },
  churn: {
    id: 'churn',
    label: 'Churn',
    icon: '🔨',
    description: 'Lines changed in the last 90 days (log scale).',
    ramp: CHURN_RAMP,
    legend: [
      { color: '#1a237e', label: 'quiet' },
      { color: '#fff59d', label: 'active' },
      { color: '#ff6f00', label: 'hot' },
    ],
  },
  coverage: {
    id: 'coverage',
    label: 'Coverage',
    icon: '🛡️',
    description: 'Test coverage. Towers defend the buildings their tests cover; low coverage breaks walls.',
    ramp: COVERAGE_RAMP,
    legend: [
      { color: '#c62828', label: '0%' },
      { color: '#fdd835', label: '50%' },
      { color: '#1b5e20', label: '100%' },
      { color: NO_DATA_COLOR, label: 'n/a' },
    ],
  },
  ownership: {
    id: 'ownership',
    label: 'Owners',
    icon: '🚩',
    description: 'Banner colour of the top contributor of each building.',
    legend: [],
  },
  busFactor: {
    id: 'busFactor',
    label: 'Bus factor',
    icon: '🚌',
    description: 'How many people own more than half of each file. 1 = knowledge silo.',
    legend: [
      { color: '#e53935', label: '1 person' },
      { color: '#fb8c00', label: '2 people' },
      { color: '#43a047', label: '3+' },
    ],
  },
  age: {
    id: 'age',
    label: 'Age',
    icon: '⏳',
    description: 'When the file was first created.',
    ramp: AGE_RAMP,
    legend: [
      { color: '#b9f6ca', label: 'new' },
      { color: '#a1887f', label: 'mid' },
      { color: '#4e342e', label: 'ancient' },
    ],
  },
  language: {
    id: 'language',
    label: 'Language',
    icon: '🔤',
    description: 'Primary language of each file (GitHub linguist colours).',
    legend: [],
  },
};

const hexCache = new Map<string, [number, number, number]>();
export function hexToRgb(hex: string): [number, number, number] {
  let c = hexCache.get(hex);
  if (!c) {
    const v = parseInt(hex.slice(1), 16);
    c = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
    hexCache.set(hex, c);
  }
  return c;
}

/** Samples a ramp at t∈[0,1], writing sRGB 0..1 into out. */
export function sampleRamp(ramp: Ramp, t: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const x = Math.min(1, Math.max(0, t));
  let i = 1;
  while (i < ramp.length - 1 && ramp[i][0] < x) i++;
  const [t0, c0] = ramp[i - 1];
  const [t1, c1] = ramp[i];
  const k = t1 > t0 ? Math.min(1, Math.max(0, (x - t0) / (t1 - t0))) : 0;
  const a = hexToRgb(c0);
  const b = hexToRgb(c1);
  out[0] = a[0] + (b[0] - a[0]) * k;
  out[1] = a[1] + (b[1] - a[1]) * k;
  out[2] = a[2] + (b[2] - a[2]) * k;
  return out;
}
