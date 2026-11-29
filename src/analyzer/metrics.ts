import type { DebtBreakdown, FileRole } from '../contract';
import type { LanguageSpec } from './languages';

const sat = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

export interface LineIssueFact {
  line: number;
  kind: 'lint' | 'todo';
  rule?: string;
  message: string;
}

export interface LineFacts {
  lines: number;
  blank: number;
  comment: number;
  /** Lines with code (not blank, not only a comment). */
  code: number;
  /** Per line: 0 blank, 1 comment only, 2 code. */
  kinds: Uint8Array;
  issues: LineIssueFact[];
}

const TODO_RE = /\b(TODO|FIXME|HACK|XXX)\b[:\s]*(.*)$/;

/** Splits text into lines (handles \r\n) without the trailing empty line of a final newline. */
export function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Heuristic lint rules: a cheap, honest stand-in for real linters (rule ids start with `cc/`). */
function lintLine(line: string, lang: string, isTest: boolean): [string, string] | null {
  if (line.length > 160 && !/https?:\/\//.test(line)) return ['cc/max-len', `Line is ${line.length} characters long.`];
  if (lang === 'TypeScript' || lang === 'JavaScript') {
    if (/@ts-(ignore|nocheck)\b/.test(line)) return ['cc/ts-ignore', 'Type checking is switched off here.'];
    if (/eslint-disable/.test(line)) return ['cc/suppression', 'A lint rule is switched off here.'];
    if (/^\s*debugger\s*;?\s*$/.test(line)) return ['cc/debugger', 'Leftover debugger statement.'];
    if (!isTest && /\bconsole\.(log|debug)\(/.test(line)) return ['cc/no-console', 'Leftover console output.'];
    if (lang === 'TypeScript' && /(:\s*any\b|\bas any\b|<any>)/.test(line)) return ['cc/no-explicit-any', 'Unexpected any: the type checker cannot help here.'];
    if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(line)) return ['cc/empty-catch', 'Errors are swallowed silently.'];
  } else if (lang === 'Python') {
    if (/^\s*except\s*:/.test(line)) return ['cc/bare-except', 'Bare except also catches KeyboardInterrupt and SystemExit.'];
    if (/#\s*(noqa|type:\s*ignore)/.test(line)) return ['cc/suppression', 'A check is switched off here.'];
    if (/^\s*from\s+\S+\s+import\s+\*/.test(line)) return ['cc/wildcard-import', 'Wildcard import hides where names come from.'];
    if (/^\s*global\s/.test(line)) return ['cc/global', 'Mutable global state.'];
  } else if (lang === 'Go') {
    if (/\/\/\s*nolint/.test(line)) return ['cc/suppression', 'A linter is switched off here.'];
    if (/^\s*_\s*=\s*err\b/.test(line)) return ['cc/ignored-error', 'Error value is discarded.'];
  } else if (lang === 'Java') {
    if (!isTest && /System\.(out|err)\.print/.test(line)) return ['cc/no-console', 'Leftover console output.'];
    if (/\.printStackTrace\(\)/.test(line)) return ['cc/print-stack', 'Stack trace printed instead of handled.'];
    if (/@SuppressWarnings/.test(line)) return ['cc/suppression', 'Compiler warnings are switched off here.'];
    if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(line)) return ['cc/empty-catch', 'Errors are swallowed silently.'];
  }
  return null;
}

/**
 * Classifies each line as blank (0), comment only (1) or code (2) with a small scanner that understands strings
 * (so `"/src/*path"` does not open a block comment), multi-line template strings and Python triple quotes.
 */
export function lineKinds(lines: readonly string[], spec: LanguageSpec): Uint8Array {
  const kinds = new Uint8Array(lines.length);
  const [open, close] = spec.block ?? ['', ''];
  const python = spec.name === 'Python';
  const strings = spec.code;
  let inBlock = false;
  let inString: string | null = null;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const n = line.length;
    let code = false;
    let comment = false;
    let i = 0;
    while (i < n) {
      if (inBlock) {
        comment = true;
        const end = line.indexOf(close, i);
        if (end < 0) break;
        inBlock = false;
        i = end + close.length;
        continue;
      }
      if (inString) {
        code = true;
        const end = findStringEnd(line, i, inString);
        if (end < 0) break;
        inString = null;
        i = end;
        continue;
      }
      const ch = line.charCodeAt(i);
      if (ch === 32 || ch === 9) {
        i++;
        continue;
      }
      if (spec.line.some((p) => line.startsWith(p, i))) {
        comment = true;
        break;
      }
      if (open && line.startsWith(open, i)) {
        inBlock = true;
        comment = true;
        i += open.length;
        continue;
      }
      code = true;
      if (strings && (ch === 34 || ch === 39 || ch === 96)) {
        const q = line[i];
        const delim = python && line.startsWith(q.repeat(3), i) ? q.repeat(3) : q;
        const end = findStringEnd(line, i + delim.length, delim);
        if (end >= 0) i = end;
        else {
          // only template literals and triple quotes may span lines; a broken ordinary string ends with the line
          if (delim === '`' || delim.length === 3) inString = delim;
          break;
        }
        continue;
      }
      i++;
    }
    kinds[li] = code ? 2 : comment ? 1 : !line.trim() ? 0 : inBlock ? 1 : 2;
  }
  return kinds;
}

/** Index just past the closing delimiter, or -1 when the string continues past the line. */
function findStringEnd(line: string, from: number, delim: string): number {
  for (let i = from; i < line.length; i++) {
    if (line.charCodeAt(i) === 92) {
      i++;
      continue;
    }
    if (line.startsWith(delim, i)) return i + delim.length;
  }
  return -1;
}

/** Counts blank / comment / code lines and collects TODOs and heuristic lint issues. */
export function lineFacts(lines: readonly string[], spec: LanguageSpec, isTest = false): LineFacts {
  const kinds = lineKinds(lines, spec);
  const issues: LineIssueFact[] = [];
  let blank = 0;
  let comment = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const kind = kinds[i];
    if (kind === 0) blank++;
    else if (kind === 1) comment++;
    if (kind !== 0) {
      const todo = TODO_RE.exec(raw);
      // in program text only comments count; in prose (Markdown, YAML) a TODO anywhere is unfinished work
      if (todo && (!spec.code || kind === 1 || spec.line.some((p) => raw.includes(p)) || (spec.block && raw.includes(spec.block[0])))) {
        issues.push({ line: i + 1, kind: 'todo', message: `${todo[1]}${todo[2] ? `: ${todo[2].replace(/\*\/\s*$/, '').trim()}` : ''}`.slice(0, 140) });
      }
      if (kind === 2 && spec.code) {
        const lint = lintLine(raw, spec.name, isTest);
        if (lint) issues.push({ line: i + 1, kind: 'lint', rule: lint[0], message: lint[1] });
      }
    }
  }
  return { lines: lines.length, blank, comment, code: lines.length - blank - comment, kinds, issues };
}

/** Keyword-based cyclomatic complexity for languages without a grammar (lizard-style approximation). */
export function estimateComplexity(lines: readonly string[], kinds: Uint8Array): number {
  const re = /\b(if|elif|elsif|for|foreach|while|case|catch|except|rescue|when|guard)\b|&&|\|\||\?\?|\band\b|\bor\b/g;
  let n = 1;
  for (let i = 0; i < lines.length; i++) {
    if (kinds[i] !== 2) continue;
    const m = lines[i].match(re);
    if (m) n += m.length;
  }
  return n;
}

// ------------------------------------------------------------------------------------------------ duplication

const WINDOW = 6;

function normalize(line: string): string | null {
  const t = line.trim().replace(/\s+/g, ' ');
  if (t.length < 8) return null; // braces, `else`, `end`, short returns
  if (/^(import|from|using|#include|package|require|export \* from)\b/.test(t)) return null;
  return t;
}

function fnv(s: string, h = 0x811c9dc5): number {
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Copy-paste detector (jscpd-style): every window of 6 consecutive meaningful lines is hashed; a window seen in two
 * places marks all its lines as duplicated. Returns the duplicated line count per file.
 */
export class DuplicationIndex {
  private readonly windows = new Map<number, number>();
  private readonly files: { lines: number[]; hashes: number[] }[] = [];

  /** Adds a file's code lines; returns a handle for `duplicatedLines`. */
  add(lines: readonly string[], kinds: Uint8Array): number {
    const keep: number[] = [];
    const norm: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (kinds[i] !== 2) continue;
      const n = normalize(lines[i]);
      if (n === null) continue;
      keep.push(i);
      norm.push(n);
    }
    const hashes: number[] = [];
    const lineHashes = norm.map((s) => fnv(s));
    for (let i = 0; i + WINDOW <= norm.length; i++) {
      let h = 0x811c9dc5;
      for (let k = 0; k < WINDOW; k++) h = Math.imul(h ^ lineHashes[i + k], 0x01000193) >>> 0;
      hashes.push(h);
    }
    // count each window once per file, so repeated blocks inside one file still count twice
    for (const h of hashes) this.windows.set(h, (this.windows.get(h) ?? 0) + 1);
    this.files.push({ lines: keep, hashes });
    return this.files.length - 1;
  }

  duplicatedLines(handle: number): number {
    const f = this.files[handle];
    if (!f) return 0;
    const dup = new Uint8Array(f.lines.length);
    f.hashes.forEach((h, i) => {
      if ((this.windows.get(h) ?? 0) > 1) dup.fill(1, i, i + WINDOW);
    });
    let n = 0;
    for (const d of dup) n += d;
    return n;
  }
}

// ------------------------------------------------------------------------------------------------ debt

export interface DebtInputs {
  role: FileRole;
  code: boolean;
  loc: number;
  complexity: number;
  /** Highest cyclomatic complexity of a single function (0 when unknown). */
  maxFunctionComplexity: number;
  duplicatedLines: number;
  todos: number;
  lintIssues: number;
  /** Import hops from the nearest test: 1 = a test imports it directly, 2-3 = through other files, 0 = no test reaches it. */
  testDepth: number;
  /** The repository has any test file at all. */
  repoHasTests: boolean;
  longFunctions: number;
  deepNesting: number;
  manyParams: number;
  maxClassMethods: number;
}

/**
 * Debt severities 0-100 per kind and the overall score. Same weights as the mock generator, minus outdated
 * dependencies (needs a package registry, so always 0 here).
 */
export function debtOf(d: DebtInputs): { score: number; breakdown: DebtBreakdown } {
  const b: DebtBreakdown = { complexity: 0, duplication: 0, todos: 0, lint: 0, outdatedDeps: 0, missingTests: 0, smells: 0 };
  const per100 = (n: number) => (n * 100) / Math.max(40, d.loc);
  const program = d.role === 'source' || d.role === 'entry' || d.role === 'test';
  if (program && d.code) {
    const density = d.complexity / Math.max(25, d.loc);
    b.complexity = Math.round(100 * sat(0.6 * sat((d.maxFunctionComplexity - 10) / 30) + 0.4 * sat((density - 0.15) / 0.35)));
    // tests repeat their setup by nature: only heavy copy-paste counts
    b.duplication = Math.round(100 * sat(d.duplicatedLines / Math.max(1, d.loc) / (d.role === 'test' ? 0.7 : 0.35)));
    b.todos = Math.round(100 * sat(0.6 * sat(d.todos / 6) + 0.4 * sat(per100(d.todos) / 2)));
    b.lint = Math.round(100 * sat(per100(d.lintIssues) / 5));
    if (d.role !== 'test' && d.testDepth !== 1 && d.complexity > 2) {
      const reach = d.testDepth === 2 ? 0.35 : d.testDepth === 3 ? 0.55 : 1;
      b.missingTests = Math.round(100 * reach * sat(0.3 + d.complexity / 70));
    }
    b.smells = Math.round(
      100 * sat(0.32 * sat(d.longFunctions / 3) + 0.22 * sat(d.deepNesting / 2) + 0.16 * sat(d.manyParams / 3) + 0.18 * sat((d.loc - 400) / 1100) + 0.12 * sat((d.maxClassMethods - 15) / 25)),
    );
  } else if (d.code || d.role === 'build' || d.role === 'config') {
    b.todos = Math.round(100 * sat(d.todos / 6));
    b.lint = Math.round(100 * sat(per100(d.lintIssues) / 5));
    b.complexity = Math.round(100 * sat((d.complexity - 10) / 60));
  } else {
    b.todos = Math.round(100 * sat(d.todos / 8));
  }
  let score: number;
  if (d.role === 'source' || d.role === 'entry') {
    score = 0.25 * b.complexity + 0.12 * b.duplication + 0.08 * b.todos + 0.1 * b.lint + (d.repoHasTests ? 0.17 : 0.12) * b.missingTests + 0.28 * b.smells;
    score = score * 1.55 - 4;
  } else if (d.role === 'test') {
    score = (0.3 * b.complexity + 0.15 * b.duplication + 0.15 * b.todos + 0.15 * b.lint + 0.25 * b.smells) * 1.5;
  } else {
    score = (0.3 * b.lint + 0.3 * b.todos + 0.3 * b.complexity) * 1.2;
  }
  return { score: Math.round(Math.max(0, Math.min(100, score))), breakdown: b };
}
