const MARKS: Record<string, string> = {
  TypeScript: 'TS',
  JavaScript: 'JS',
  Go: 'GO',
  'Go Module': 'GO',
  Python: 'PY',
  Java: 'JV',
  Kotlin: 'KT',
  Rust: 'RS',
  'C#': 'C#',
  'C++': '++',
  C: 'C',
  Ruby: 'RB',
  PHP: 'PH',
  Swift: 'SW',
  Dart: 'DT',
  Scala: 'SC',
  Vue: 'VU',
  Svelte: 'SV',
  CSS: '#',
  SCSS: 'S#',
  HTML: '<>',
  Markdown: 'MD',
  YAML: 'Y',
  JSON: '{}',
  TOML: 'TM',
  XML: 'XM',
  HCL: 'TF',
  Shell: '$',
  Dockerfile: 'DK',
  Makefile: 'MK',
  'Protocol Buffer': 'PB',
  SVG: 'SV',
  Text: 'TX',
  Binary: '01',
};

export const langMark = (language: string) => MARKS[language] ?? language.slice(0, 2).toUpperCase();

export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return Math.round(n).toLocaleString();
}

export const fmtPct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : 'n/a');

export function fmtDate(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toISOString().slice(0, 10);
}

export function fmtAgo(ms: number, now: number): string {
  const d = Math.max(0, (now - ms) / 86_400_000);
  if (d < 1) return 'today';
  if (d < 45) return `${Math.round(d)}d ago`;
  if (d < 600) return `${Math.round(d / 30)}mo ago`;
  return `${(d / 365).toFixed(1)}y ago`;
}

export const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1) || p;
export const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '/');

export function rgbCss(c: [number, number, number]): string {
  return `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})`;
}

export function alpha(hex: string, a: number): string {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${a})`;
}
