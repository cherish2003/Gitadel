/** Grammars shipped by @vscode/tree-sitter-wasm that the analyzer understands. */
export const GRAMMARS = ['typescript', 'tsx', 'javascript', 'python', 'go', 'java'] as const;
export type GrammarId = (typeof GRAMMARS)[number];

/** Syntax family: grammars that share node types. */
export type Family = 'js' | 'python' | 'go' | 'java';

export interface LanguageSpec {
  /** Display name, matching the engine's language colours (src/engine/mapping/visual.ts). */
  name: string;
  /** tree-sitter grammar; files without one get line-based metrics only. */
  grammar?: GrammarId;
  /** Line comment prefixes. */
  line: readonly string[];
  /** Block comment delimiters. */
  block?: readonly [string, string];
  /** Program source: LOC excludes comments, complexity is estimated even without a grammar. */
  code: boolean;
}

const C_LIKE = { line: ['//'], block: ['/*', '*/'] as const, code: true };
const HASH = { line: ['#'], code: true };
const MARKUP = { line: [], block: ['<!--', '-->'] as const, code: false };
const DATA = { line: ['#'], code: false };

const EXT: Record<string, LanguageSpec> = {
  ts: { name: 'TypeScript', grammar: 'typescript', ...C_LIKE },
  mts: { name: 'TypeScript', grammar: 'typescript', ...C_LIKE },
  cts: { name: 'TypeScript', grammar: 'typescript', ...C_LIKE },
  tsx: { name: 'TypeScript', grammar: 'tsx', ...C_LIKE },
  js: { name: 'JavaScript', grammar: 'javascript', ...C_LIKE },
  mjs: { name: 'JavaScript', grammar: 'javascript', ...C_LIKE },
  cjs: { name: 'JavaScript', grammar: 'javascript', ...C_LIKE },
  jsx: { name: 'JavaScript', grammar: 'javascript', ...C_LIKE },
  py: { name: 'Python', grammar: 'python', ...HASH },
  pyi: { name: 'Python', grammar: 'python', ...HASH },
  go: { name: 'Go', grammar: 'go', ...C_LIKE },
  java: { name: 'Java', grammar: 'java', ...C_LIKE },
  kt: { name: 'Kotlin', ...C_LIKE },
  kts: { name: 'Kotlin', ...C_LIKE },
  rs: { name: 'Rust', ...C_LIKE },
  c: { name: 'C', ...C_LIKE },
  h: { name: 'C', ...C_LIKE },
  cc: { name: 'C++', ...C_LIKE },
  cpp: { name: 'C++', ...C_LIKE },
  cxx: { name: 'C++', ...C_LIKE },
  hpp: { name: 'C++', ...C_LIKE },
  hh: { name: 'C++', ...C_LIKE },
  cs: { name: 'C#', ...C_LIKE },
  swift: { name: 'Swift', ...C_LIKE },
  dart: { name: 'Dart', ...C_LIKE },
  scala: { name: 'Scala', ...C_LIKE },
  php: { name: 'PHP', line: ['//', '#'], block: ['/*', '*/'], code: true },
  rb: { name: 'Ruby', ...HASH },
  ex: { name: 'Elixir', ...HASH },
  exs: { name: 'Elixir', ...HASH },
  sh: { name: 'Shell', ...HASH },
  bash: { name: 'Shell', ...HASH },
  zsh: { name: 'Shell', ...HASH },
  vue: { name: 'Vue', ...C_LIKE },
  svelte: { name: 'Svelte', ...C_LIKE },
  css: { name: 'CSS', line: [], block: ['/*', '*/'], code: false },
  scss: { name: 'SCSS', line: ['//'], block: ['/*', '*/'], code: false },
  sass: { name: 'SCSS', line: ['//'], block: ['/*', '*/'], code: false },
  less: { name: 'CSS', line: ['//'], block: ['/*', '*/'], code: false },
  html: { name: 'HTML', ...MARKUP },
  htm: { name: 'HTML', ...MARKUP },
  xml: { name: 'XML', ...MARKUP },
  svg: { name: 'XML', ...MARKUP },
  md: { name: 'Markdown', ...MARKUP },
  mdx: { name: 'Markdown', ...MARKUP },
  yml: { name: 'YAML', ...DATA },
  yaml: { name: 'YAML', ...DATA },
  toml: { name: 'TOML', ...DATA },
  json: { name: 'JSON', line: [], code: false },
  tf: { name: 'HCL', line: ['#', '//'], block: ['/*', '*/'], code: false },
  hcl: { name: 'HCL', line: ['#', '//'], block: ['/*', '*/'], code: false },
};

const OTHER: LanguageSpec = { name: 'Other', line: [], code: false };
const DOCKERFILE: LanguageSpec = { name: 'Dockerfile', ...HASH, code: false };
const MAKEFILE: LanguageSpec = { name: 'Shell', ...HASH };

export function languageOf(path: string): LanguageSpec {
  const lower = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (lower === 'dockerfile' || lower.endsWith('.dockerfile')) return DOCKERFILE;
  if (lower === 'makefile') return MAKEFILE;
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return OTHER;
  return EXT[lower.slice(dot + 1)] ?? OTHER;
}

export function familyOf(grammar: GrammarId): Family {
  switch (grammar) {
    case 'typescript':
    case 'tsx':
    case 'javascript':
      return 'js';
    default:
      return grammar;
  }
}

/** Binary content (a NUL byte near the start). It still becomes a building, but is not read. */
export function isLikelyBinary(text: string): boolean {
  const n = Math.min(text.length, 8000);
  for (let i = 0; i < n; i++) if (text.charCodeAt(i) === 0) return true;
  return false;
}

/** Minified bundles: few, very long lines. */
export function isLikelyMinified(text: string): boolean {
  if (text.length < 4000) return false;
  let lines = 1;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lines++;
  return text.length / lines > 250;
}
