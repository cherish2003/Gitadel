import type { BugPattern, CfgNode } from '../contract';
import type { CodeStyle } from '../mock/symbols';

/** One way to break a line of code, the way real bugs look. */
export interface Mutation {
  pattern: BugPattern;
  /** 1-based line the bug lives on. */
  line: number;
  /** The buggy line (shown while the puzzle runs). */
  buggy: string;
  /** The correct line (revealed as the fix). */
  fixed: string;
  /** The room label after the bug is injected (rooms show their label). */
  label?: string;
  /** The identifier a bug report would talk about. */
  ident: string;
}

/** What each bug pattern is called and what it teaches. */
export const BUG_PATTERN_INFO: Record<BugPattern, { name: string; lesson: string }> = {
  'flipped-condition': {
    name: 'Flipped condition',
    lesson: 'A flipped condition is the most common logic slip: `x` and `not x` look alike at a glance, and the code still compiles. One test per branch catches it.',
  },
  'off-by-one': {
    name: 'Off-by-one boundary',
    lesson: 'Boundaries (`>` vs `>=`) are where off-by-one errors live. Test the edge value itself, not just values far away from it.',
  },
  'skipped-item': {
    name: 'Skipped item',
    lesson: 'Starting a loop one element late is a classic off-by-one. A test with a one-item list exposes it immediately.',
  },
  'wrong-operator': {
    name: 'Wrong operator',
    lesson: 'A single wrong operator (`+=` vs `-=`) compiles and reads fine. Assert on the actual values a function produces, not just that it ran.',
  },
  'missing-await': {
    name: 'Missing await',
    lesson: 'A missing `await` hands back a promise or coroutine instead of a value, so the bug depends on timing. Linters such as no-floating-promises catch this whole class.',
  },
  'wrong-return': {
    name: 'Wrong return value',
    lesson: 'Returning null where callers expect a value makes the crash happen somewhere else. The stack trace points at the victim; follow the value back to where it was produced.',
  },
};

const NOT_IDENT = new Set([
  'if', 'for', 'in', 'of', 'const', 'let', 'var', 'not', 'is', 'None', 'nil', 'null', 'undefined', 'true', 'false', 'len', 'isinstance',
  'self', 'this', 'options', 'return', 'await', 'range', 'iter', 'size', 'length', 'is_empty', 'is_none', 'isEmpty', 'isValid', 'Valid', 'mut',
]);

/** First meaningful identifier in a piece of code. */
export function firstIdent(text: string): string {
  for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) if (!NOT_IDENT.has(m[0])) return m[0];
  return 'value';
}

const clip = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);

/** Mutates an if-condition. Returns null when no realistic mutation applies. */
function mutateCond(c: string, style: CodeStyle): { cond: string; pattern: BugPattern } | null {
  const rel = /\s(>=|<=|>|<)\s/.exec(c);
  if (rel) {
    const swap: Record<string, string> = { '>': '>=', '>=': '>', '<': '<=', '<=': '<' };
    return { cond: `${c.slice(0, rel.index)} ${swap[rel[1]]} ${c.slice(rel.index + rel[0].length)}`, pattern: 'off-by-one' };
  }
  const eq = /\s(===|!==|==|!=)\s(nil|null|undefined|None)\b/.exec(c);
  if (eq) {
    const swap: Record<string, string> = { '===': '!==', '!==': '===', '==': '!=', '!=': '==' };
    return { cond: c.replace(eq[0], ` ${swap[eq[1]]} ${eq[2]}`), pattern: 'flipped-condition' };
  }
  if (/\bis not None\b/.test(c)) return { cond: c.replace(/\bis not None\b/, 'is None'), pattern: 'flipped-condition' };
  if (/\bis None\b/.test(c)) return { cond: c.replace(/\bis None\b/, 'is not None'), pattern: 'flipped-condition' };
  if (c.includes('.is_none()')) return { cond: c.replace('.is_none()', '.is_some()'), pattern: 'flipped-condition' };
  if (c.includes('.is_some()')) return { cond: c.replace('.is_some()', '.is_none()'), pattern: 'flipped-condition' };
  if (/^!(?!=)/.test(c)) return { cond: c.slice(1), pattern: 'flipped-condition' };
  if (style === 'py' && c.startsWith('not ')) return { cond: c.slice(4), pattern: 'flipped-condition' };
  if (/[&|]{2}|\band\b|\bor\b/.test(c)) return null;
  return { cond: style === 'py' ? `not ${c}` : `!${c}`, pattern: 'flipped-condition' };
}

function branch(text: string, style: CodeStyle): { buggy: string; cond: string; buggyCond: string; pattern: BugPattern } | null {
  const m = /^(\s*)if \((.*)\) \{$/.exec(text) ?? /^(\s*)if (.*) \{$/.exec(text) ?? /^(\s*)if (.*):$/.exec(text);
  if (!m) return null;
  const r = mutateCond(m[2], style);
  if (!r) return null;
  const buggy = text.endsWith(':') ? `${m[1]}if ${r.cond}:` : text.includes('if (') ? `${m[1]}if (${r.cond}) {` : `${m[1]}if ${r.cond} {`;
  return { buggy, cond: m[2], buggyCond: r.cond, pattern: r.pattern };
}

function loop(text: string): { buggy: string; coll: string } | null {
  let m = /^(\s*)for (\w+) in (\w+):$/.exec(text);
  if (m) return { buggy: `${m[1]}for ${m[2]} in ${m[3]}[1:]:`, coll: m[3] };
  m = /^(\s*)for \(const (\w+) of (\w+)\) \{$/.exec(text);
  if (m) return { buggy: `${m[1]}for (const ${m[2]} of ${m[3]}.slice(1)) {`, coll: m[3] };
  m = /^(\s*)for _, (\w+) := range (\w+) \{$/.exec(text);
  if (m) return { buggy: `${m[1]}for _, ${m[2]} := range ${m[3]}[1:] {`, coll: m[3] };
  m = /^(\s*)for \((\w+) (\w+) : (\w+)\) \{$/.exec(text);
  if (m) return { buggy: `${m[1]}for (${m[2]} ${m[3]} : ${m[4]}.subList(1, ${m[4]}.size())) {`, coll: m[4] };
  m = /^(\s*)for (\w+) in (\w+)\.iter\(\) \{$/.exec(text);
  if (m) return { buggy: `${m[1]}for ${m[2]} in ${m[3]}.iter().skip(1) {`, coll: m[3] };
  return null;
}

function ret(text: string, style: CodeStyle): string | null {
  if (style === 'py') {
    const m = /^(\s*)return (.+)$/.exec(text);
    return m && m[2] !== 'None' ? `${m[1]}return None` : null;
  }
  if (style === 'go') {
    const m = /^(\s*)return (\w+), nil$/.exec(text);
    return m && m[2] !== 'nil' ? `${m[1]}return nil, nil` : null;
  }
  if (style === 'ts' || style === 'java') {
    const m = /^(\s*)return (.+);$/.exec(text);
    return m && !/^(null|undefined)$/.test(m[2]) ? `${m[1]}return null;` : null;
  }
  return null;
}

/**
 * Every realistic bug that can be injected into a control-flow node, given the file's source lines. Branches get
 * flipped conditions or off-by-one boundaries, loops skip their first item, awaited calls lose their `await`, blocks
 * get a wrong operator and returns hand back null.
 */
export function mutationsFor(node: CfgNode, source: string[], style: CodeStyle): Mutation[] {
  const out: Mutation[] = [];
  const at = (l: number) => source[l - 1] ?? '';
  const first = node.lines[0];
  const text = at(first);
  const relabel = (buggy: string) => (node.label !== undefined && clip(text.trim()) === node.label ? clip(buggy.trim()) : node.label);
  switch (node.kind) {
    case 'branch': {
      const b = branch(text, style);
      if (b) out.push({ pattern: b.pattern, line: first, buggy: b.buggy, fixed: text, label: node.label === clip(b.cond) ? clip(b.buggyCond) : relabel(b.buggy), ident: firstIdent(b.cond) });
      break;
    }
    case 'loop': {
      const l = loop(text);
      if (l) out.push({ pattern: 'skipped-item', line: first, buggy: l.buggy, fixed: text, label: relabel(l.buggy), ident: l.coll });
      break;
    }
    case 'await': {
      const m = /await (?:self\.|this\.)?([\w.]+)\(/.exec(text);
      if (m) {
        const buggy = text.replace('await ', '');
        out.push({ pattern: 'missing-await', line: first, buggy, fixed: text, label: node.label?.replace('await ', ''), ident: m[1].split('.').pop()! });
      }
      break;
    }
    case 'return': {
      const buggy = ret(text, style);
      if (buggy) out.push({ pattern: 'wrong-return', line: first, buggy, fixed: text, label: relabel(buggy), ident: firstIdent(text.replace(/^\s*return\s*/, '')) });
      break;
    }
    case 'block': {
      for (let l = node.lines[0]; l <= node.lines[1]; l++) {
        const t = at(l);
        const m = /^(\s*)([\w.]+) \+= (.+)$/.exec(t);
        if (!m) continue;
        const buggy = `${m[1]}${m[2]} -= ${m[3]}`;
        out.push({ pattern: 'wrong-operator', line: l, buggy, fixed: t, label: l === first ? relabel(buggy) : node.label, ident: m[2].replace(/^(self|this)\./, '') });
      }
      break;
    }
  }
  return out;
}

/**
 * Bug report wording per pattern: the symptom as a user or a failing test would describe it, about a feature (the
 * file), never the function or the variable at fault. Easy puzzles add the variable involved as a clue.
 */
export function reportFor(pattern: BugPattern, feature: string, ident: string, clue: boolean): { title: string; body: string; error: string } {
  const hint = clue ? ` The value involved is \`${ident}\`.` : '';
  switch (pattern) {
    case 'flipped-condition':
      return {
        title: `${feature}: missing values take the wrong path`,
        body: `When an optional value is empty or missing, ${feature} behaves as if it were present, and the other way round.${hint}`,
        error: 'AssertionError: took the wrong branch for an empty value',
      };
    case 'off-by-one':
      return {
        title: `${feature}: breaks exactly at the limit`,
        body: `Small and large inputs work. The boundary value itself is handled wrong.${hint}`,
        error: 'AssertionError: boundary case failed',
      };
    case 'skipped-item':
      return {
        title: `${feature}: the first item is ignored`,
        body: `With a list of items, everything except the first one is processed.${hint}`,
        error: 'AssertionError: expected the first item to be processed',
      };
    case 'wrong-operator':
      return {
        title: `${feature}: a running total goes negative`,
        body: `A count that should grow every time this runs shrinks instead, and ends up below zero.${hint}`,
        error: 'AssertionError: expected total >= 0, got -12',
      };
    case 'missing-await':
      return {
        title: `${feature}: results sometimes arrive empty`,
        body: `Intermittent: about half the time a result is missing, as if something was not awaited.${hint}`,
        error: 'AssertionError: result is still pending',
      };
    case 'wrong-return':
      return {
        title: `${feature}: returns nothing for valid input`,
        body: `Callers get null back even though the input is valid, and crash further down the line.${hint}`,
        error: 'TypeError: result is null',
      };
  }
}
