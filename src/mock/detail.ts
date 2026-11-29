import {
  SCHEMA_VERSION,
  type CallSite,
  type CfgEdge,
  type CfgEdgeKind,
  type CfgNode,
  type CfgNodeKind,
  type FileDetail,
  type FileDetailSymbol,
  type LineIssue,
  type SymbolSummary,
} from '../contract';
import { Rng, hashString } from '../shared/random';
import { ADJECTIVES, NOUNS } from './words';
import { VERBS, camel, fileStem, pascal, snake, styleFor, type CodeStyle } from './symbols';

export interface DetailInput {
  fileId: string;
  path: string;
  language: string;
  loc: number;
  /** File coverage 0..1, null when unknown (then no hit counts are produced). */
  coverage: number | null;
  /** 0..100 severities from the file's debt breakdown. */
  lintSeverity: number;
  todoSeverity: number;
  createdAt: number;
  modifiedAt: number;
  now: number;
  /** Contributor ids, main author first. */
  authors: string[];
  symbols: SymbolSummary[];
  seed: number;
}

// ------------------------------------------------------------------------------------------------ vocabulary

const RESERVED = new Set(['import', 'export', 'delete', 'default', 'switch', 'case', 'new', 'class', 'package', 'interface', 'function', 'return', 'type']);

class Words {
  constructor(readonly rng: Rng) {}
  noun = () => this.rng.pick(NOUNS);
  private ident = () => {
    const n = this.noun();
    return RESERVED.has(n) ? `${n}Job` : n;
  };
  v = () => camel(this.ident());
  sv = () => snake(this.ident());
  T = () => pascal(this.noun());
  n = () => String(this.rng.pick([0, 1, 2, 3, 5, 10, 32, 100, 1000]));
  verb = () => this.rng.pick(VERBS);
  m = () => `${this.verb()}${pascal(this.noun())}`;
  phrase = () => `${this.verb()} ${this.noun()} ${this.rng.pick(['done', 'failed', 'skipped', 'started', 'cached'])}`;
  msg = () => `${this.rng.pick(ADJECTIVES)} ${this.noun()} is not ${this.rng.pick(['allowed', 'ready', 'valid', 'found', 'supported'])}`;
  label = () => this.noun();
  todo = () =>
    this.rng.pick([
      `TODO: handle ${this.noun()} retries`,
      `TODO: remove once ${this.noun()} v2 ships`,
      `FIXME: ${this.noun()} can be stale here`,
      `TODO(${this.rng.pick(ADJECTIVES)}): cache ${this.noun()} lookups`,
      `HACK: workaround for ${this.noun()} race`,
      `TODO: validate ${this.noun()} input`,
    ]);
}

interface Lang {
  close: boolean;
  hasTry: boolean;
  caseEnd: boolean;
  indent: string;
  comment: (t: string) => string;
  fnHeader: (s: SymbolSummary, parent: SymbolSummary | undefined, w: Words, async: boolean) => string;
  fnClose: (s: SymbolSummary) => string;
  containerHeader: (s: SymbolSummary) => string;
  containerClose: (s: SymbolSummary) => string;
  ifOpen: (c: string) => string;
  elseLine: string;
  loopOpen: (w: Words) => string;
  tryOpen: string;
  catchLine: (w: Words) => string;
  switchOpen: (w: Words) => string;
  caseLine: (label: string) => string;
  caseEndLine: string;
  ret: (w: Words) => string;
  throwStmt: (w: Words) => string;
  callStmt: (name: string, self: boolean, wait: boolean, w: Words) => string;
  extCall: (w: Words, wait: boolean) => { text: string; name: string };
  simple: ((w: Words) => string)[];
  testSimple: ((w: Words) => string)[];
  cond: ((w: Words) => string)[];
  imports: ((w: Words, stem: string) => string)[];
  field: (w: Words) => string;
  doc: (s: SymbolSummary, w: Words) => string;
}

const ts: Lang = {
  close: true,
  hasTry: true,
  caseEnd: true,
  indent: '  ',
  comment: (t) => `// ${t}`,
  fnHeader: (s, parent, w, async) => {
    if (s.kind === 'test') return `it('${s.name}', async () => {`;
    if (s.kind === 'constructor') return `constructor(private readonly ${w.v()}Repo: ${w.T()}Repository) {`;
    const params = `${w.v()}: ${w.T()}${w.rng.chance(0.4) ? `, options?: ${w.T()}Options` : ''}`;
    const ret = async ? `Promise<${w.T()}>` : w.rng.chance(0.3) ? 'void' : w.T();
    if (s.kind === 'method' || parent) return `${s.exported ? '' : 'private '}${async ? 'async ' : ''}${s.name}(${params}): ${ret} {`;
    return `${s.exported ? 'export ' : ''}${async ? 'async ' : ''}function ${s.name}(${params}): ${ret} {`;
  },
  fnClose: (s) => (s.kind === 'test' ? '});' : '}'),
  containerHeader: (s) => (s.kind === 'suite' ? `describe('${s.name}', () => {` : `export class ${s.name} {`),
  containerClose: (s) => (s.kind === 'suite' ? '});' : '}'),
  ifOpen: (c) => `if (${c}) {`,
  elseLine: '} else {',
  loopOpen: (w) => `for (const ${w.v()} of ${w.v()}s) {`,
  tryOpen: 'try {',
  catchLine: () => '} catch (err) {',
  switchOpen: (w) => `switch (${w.v()}.kind) {`,
  caseLine: (l) => `case '${l}':`,
  caseEndLine: 'break;',
  ret: (w) => `return ${w.rng.pick([w.v(), `{ ...${w.v()}, ${w.v()} }`, 'result', `${w.v()} ?? null`])};`,
  throwStmt: (w) => `throw new Error('${w.msg()}');`,
  callStmt: (name, self, wait, w) => `${w.rng.chance(0.5) ? `const ${w.v()} = ` : ''}${wait ? 'await ' : ''}${self ? 'this.' : ''}${name}(${w.v()});`,
  extCall: (w, wait) => {
    const name = `${w.v()}Client.${w.m()}`;
    return { name, text: `const ${w.v()} = ${wait ? 'await ' : ''}${name}(${w.v()});` };
  },
  simple: [
    (w) => `const ${w.v()} = ${w.v()}.${w.m()}(${w.v()});`,
    (w) => `${w.v()}s.push(${w.v()});`,
    (w) => `logger.debug('${w.phrase()}', { ${w.v()} });`,
    (w) => `let ${w.v()} = ${w.n()};`,
    (w) => `${w.v()} += ${w.v()}.length;`,
    (w) => `const ${w.v()} = new Map<string, ${w.T()}>();`,
    (w) => `this.${w.v()} = ${w.v()};`,
  ],
  testSimple: [(w) => `expect(${w.v()}).toBe(${w.n()});`, (w) => `const ${w.v()} = make${w.T()}();`, (w) => `expect(${w.v()}).toEqual(${w.v()});`],
  cond: [(w) => `!${w.v()}`, (w) => `${w.v()}.length > ${w.n()}`, (w) => `${w.v()} === undefined`, (w) => `options?.${w.v()}`, (w) => `${w.v()} > ${w.n()}`],
  imports: [(w) => `import { ${w.T()}, ${w.T()} } from '../${w.noun()}';`, (w) => `import { ${w.v()} } from './${w.noun()}';`, (w) => `import type { ${w.T()} } from '@acme/${w.noun()}';`],
  field: (w) => `private readonly ${w.v()} = new Map<string, ${w.T()}>();`,
  doc: (s, w) => `/** ${pascal(w.verb())}s the ${w.noun()} for ${s.name}. */`,
};

const go: Lang = {
  close: true,
  hasTry: false,
  caseEnd: false,
  indent: '\t',
  comment: (t) => `// ${t}`,
  fnHeader: (s, _p, w) => {
    if (s.kind === 'test') return `func ${s.name}(t *testing.T) {`;
    if (s.kind === 'method') return `func (s *${w.T()}) ${s.name}(ctx context.Context, ${w.v()} ${w.T()}) error {`;
    return `func ${s.name}(${w.v()} ${w.T()}) (${w.T()}, error) {`;
  },
  fnClose: () => '}',
  containerHeader: (s) => `type ${s.name} struct {`,
  containerClose: () => '}',
  ifOpen: (c) => `if ${c} {`,
  elseLine: '} else {',
  loopOpen: (w) => `for _, ${w.v()} := range ${w.v()}s {`,
  tryOpen: '',
  catchLine: () => '',
  switchOpen: (w) => `switch ${w.v()}.Kind {`,
  caseLine: (l) => `case "${l}":`,
  caseEndLine: '',
  ret: (w) => `return ${w.rng.pick(['nil', 'err', `${w.v()}, nil`])}`,
  throwStmt: (w) => `return fmt.Errorf("${w.msg()}: %w", err)`,
  callStmt: (name, self, _wait, w) => `${w.v()}, err := ${self ? 's.' : ''}${name}(ctx, ${w.v()})`,
  extCall: (w) => {
    const name = `${w.v()}.${pascal(w.m())}`;
    return { name, text: `${w.v()}, err := ${name}(ctx)` };
  },
  simple: [
    (w) => `${w.v()} := ${w.v()}.${pascal(w.m())}(${w.v()})`,
    (w) => `${w.v()}s = append(${w.v()}s, ${w.v()})`,
    (w) => `log.Printf("${w.phrase()}: %v", ${w.v()})`,
    (w) => `${w.v()}.${w.T()} = ${w.v()}`,
    (w) => `defer ${w.v()}.Close()`,
  ],
  testSimple: [() => `require.NoError(t, err)`, (w) => `assert.Equal(t, ${w.n()}, ${w.v()})`, (w) => `${w.v()} := new${w.T()}(t)`],
  cond: [() => 'err != nil', (w) => `${w.v()} == nil`, (w) => `len(${w.v()}s) > ${w.n()}`, (w) => `!${w.v()}.Valid()`, (w) => `${w.v()} >= ${w.n()}`],
  imports: [(w) => `\t"github.com/acme/${w.noun()}"`, (w) => `\t"${w.rng.pick(['context', 'fmt', 'errors', 'time', 'sync'])}"`],
  field: (w) => `\t${w.T()} ${w.T()}`,
  doc: (s, w) => `// ${s.name} ${w.verb()}s the ${w.noun()}.`,
};

const py: Lang = {
  close: false,
  hasTry: true,
  caseEnd: false,
  indent: '    ',
  comment: (t) => `# ${t}`,
  fnHeader: (s, parent, w, async) => {
    const a = async ? 'async ' : '';
    if (s.kind === 'test') return parent ? `def ${s.name}(self):` : `def ${s.name}():`;
    if (s.kind === 'constructor') return `def __init__(self, ${w.sv()}):`;
    if (parent) return `${a}def ${s.name}(self, ${w.sv()}):`;
    return `${a}def ${s.name}(${w.sv()}, ${w.sv()}=None):`;
  },
  fnClose: () => '',
  containerHeader: (s) => `class ${s.name}:`,
  containerClose: () => '',
  ifOpen: (c) => `if ${c}:`,
  elseLine: 'else:',
  loopOpen: (w) => `for ${w.sv()} in ${w.sv()}s:`,
  tryOpen: 'try:',
  catchLine: (w) => `except ${w.T()}Error as err:`,
  switchOpen: (w) => `match ${w.sv()}.kind:`,
  caseLine: (l) => `case "${l}":`,
  caseEndLine: '',
  ret: (w) => `return ${w.rng.pick([w.sv(), 'result', 'None', `{**${w.sv()}}`])}`,
  throwStmt: (w) => `raise ${w.T()}Error("${w.msg()}")`,
  callStmt: (name, self, wait, w) => `${w.sv()} = ${wait ? 'await ' : ''}${self ? 'self.' : ''}${name}(${w.sv()})`,
  extCall: (w, wait) => {
    const name = `${w.sv()}_client.${snake(w.m())}`;
    return { name, text: `${w.sv()} = ${wait ? 'await ' : ''}${name}(${w.sv()})` };
  },
  simple: [
    (w) => `${w.sv()} = ${w.sv()}.${snake(w.m())}(${w.sv()})`,
    (w) => `${w.sv()}s.append(${w.sv()})`,
    (w) => `logger.debug("${w.phrase()}", ${w.sv()})`,
    (w) => `${w.sv()} += len(${w.sv()}s)`,
    (w) => `self.${w.sv()} = ${w.sv()}`,
  ],
  testSimple: [(w) => `assert ${w.sv()} == ${w.n()}`, (w) => `${w.sv()} = make_${w.sv()}()`, (w) => `assert ${w.sv()}.${w.sv()} is not None`],
  cond: [(w) => `not ${w.sv()}`, (w) => `len(${w.sv()}s) > ${w.n()}`, (w) => `${w.sv()} is None`, (w) => `isinstance(${w.sv()}, ${w.T()})`, (w) => `${w.sv()} > ${w.n()}`],
  imports: [(w) => `from ${w.sv()}.${w.sv()} import ${w.T()}`, (w) => `import ${w.rng.pick(['logging', 'json', 'datetime', 'typing', 'asyncio'])}`],
  field: (w) => `${w.sv()}: ${w.T()} = None`,
  doc: (_s, w) => `# ${pascal(w.verb())}s the ${w.noun()}.`,
};

const java: Lang = {
  close: true,
  hasTry: true,
  caseEnd: true,
  indent: '    ',
  comment: (t) => `// ${t}`,
  fnHeader: (s, _parent, w) => {
    if (s.kind === 'test') return `@Test void ${s.name}() {`;
    if (s.kind === 'constructor') return `public ${s.name}(${w.T()}Repository ${w.v()}Repository) {`;
    return `${s.exported ? 'public' : 'private'} ${w.T()} ${s.name}(${w.T()} ${w.v()}) {`;
  },
  fnClose: () => '}',
  containerHeader: (s) => (s.kind === 'suite' ? `class ${s.name} {` : `public class ${s.name} {`),
  containerClose: () => '}',
  ifOpen: (c) => `if (${c}) {`,
  elseLine: '} else {',
  loopOpen: (w) => `for (${w.T()} ${w.v()} : ${w.v()}s) {`,
  tryOpen: 'try {',
  catchLine: (w) => `} catch (${w.T()}Exception e) {`,
  switchOpen: (w) => `switch (${w.v()}.getKind()) {`,
  caseLine: (l) => `case ${snake(l).toUpperCase()}:`,
  caseEndLine: 'break;',
  ret: (w) => `return ${w.rng.pick([w.v(), 'result', 'null', `Optional.of(${w.v()})`])};`,
  throwStmt: (w) => `throw new IllegalStateException("${w.msg()}");`,
  callStmt: (name, self, _wait, w) => `var ${w.v()} = ${self ? 'this.' : ''}${name}(${w.v()});`,
  extCall: (w) => {
    const name = `${w.v()}Repository.${w.m()}`;
    return { name, text: `var ${w.v()} = ${name}(${w.v()});` };
  },
  simple: [
    (w) => `var ${w.v()} = ${w.v()}.${w.m()}(${w.v()});`,
    (w) => `${w.v()}s.add(${w.v()});`,
    (w) => `log.debug("${w.phrase()} {}", ${w.v()});`,
    (w) => `this.${w.v()} = ${w.v()};`,
  ],
  testSimple: [(w) => `assertEquals(${w.n()}, ${w.v()});`, (w) => `var ${w.v()} = new ${w.T()}();`, (w) => `assertNotNull(${w.v()});`],
  cond: [(w) => `${w.v()} == null`, (w) => `${w.v()}s.isEmpty()`, (w) => `${w.v()}s.size() > ${w.n()}`, (w) => `!${w.v()}.isValid()`, (w) => `${w.v()} > ${w.n()}`],
  imports: [(w) => `import com.acme.${w.noun()}.${w.T()};`, (w) => `import java.util.${w.rng.pick(['List', 'Map', 'Optional', 'Set'])};`],
  field: (w) => `private final ${w.T()} ${w.v()};`,
  doc: (_s, w) => `/** ${pascal(w.verb())}s the ${w.noun()}. */`,
};

const rs: Lang = {
  close: true,
  hasTry: false,
  caseEnd: true,
  indent: '    ',
  comment: (t) => `// ${t}`,
  fnHeader: (s, _p, w) => {
    if (s.kind === 'test') return `#[test] fn ${s.name}() {`;
    if (s.kind === 'constructor') return `pub fn new(${w.sv()}: ${w.T()}) -> Self {`;
    return `${s.exported ? 'pub ' : ''}fn ${s.name}(&self, ${w.sv()}: &${w.T()}) -> Result<${w.T()}> {`;
  },
  fnClose: () => '}',
  containerHeader: (s) => (s.kind === 'suite' ? 'mod tests {' : `${s.name} {`),
  containerClose: () => '}',
  ifOpen: (c) => `if ${c} {`,
  elseLine: '} else {',
  loopOpen: (w) => `for ${w.sv()} in ${w.sv()}s.iter() {`,
  tryOpen: '',
  catchLine: () => '',
  switchOpen: (w) => `match ${w.sv()}.kind {`,
  caseLine: (l) => `Kind::${pascal(l)} => {`,
  caseEndLine: '}',
  ret: (w) => `return Ok(${w.sv()});`,
  throwStmt: (w) => `return Err(anyhow!("${w.msg()}"));`,
  callStmt: (name, self, _wait, w) => `let ${w.sv()} = ${self ? 'self.' : ''}${name}(${w.sv()})?;`,
  extCall: (w) => {
    const name = `${w.sv()}::${snake(w.m())}`;
    return { name, text: `let ${w.sv()} = ${name}(&${w.sv()})?;` };
  },
  simple: [
    (w) => `let ${w.sv()} = ${w.sv()}.${snake(w.m())}(${w.sv()})?;`,
    (w) => `${w.sv()}s.push(${w.sv()});`,
    (w) => `tracing::debug!(${w.sv()} = ?${w.sv()}, "${w.phrase()}");`,
    (w) => `let mut ${w.sv()} = ${w.n()};`,
  ],
  testSimple: [(w) => `assert_eq!(${w.sv()}, ${w.n()});`, (w) => `let ${w.sv()} = make_${w.sv()}();`],
  cond: [(w) => `${w.sv()}s.is_empty()`, (w) => `${w.sv()}s.len() > ${w.n()}`, (w) => `${w.sv()}.is_none()`, (w) => `!self.${w.sv()}`, (w) => `${w.sv()} > ${w.n()}`],
  imports: [(w) => `use crate::${w.sv()}::${w.T()};`, (w) => `use std::${w.rng.pick(['collections::HashMap', 'sync::Arc', 'time::Duration'])};`],
  field: (w) => `    ${w.sv()}: ${w.T()},`,
  doc: (_s, w) => `/// ${pascal(w.verb())}s the ${w.noun()}.`,
};

const LANGS: Record<CodeStyle, Lang> = { ts, go, py, java, rs };

/** Self-check counters (used by tests): every generated function must fill exactly its line range. */
export const detailStats = { budgetMismatches: 0 };

// ------------------------------------------------------------------------------------------------ AST

type Stmt =
  | { t: 'simple'; text: string; exec: boolean; todo: boolean; line: number }
  | { t: 'call'; text: string; target?: string; ext?: string; wait: boolean; line: number }
  | { t: 'return'; text: string; line: number }
  | { t: 'throw'; text: string; line: number }
  | { t: 'if'; cond: string; then: Stmt[]; els: Stmt[] | null; p: number; dead: boolean; line: number; elseLine: number }
  | { t: 'loop'; head: string; body: Stmt[]; iters: number; line: number }
  | { t: 'try'; body: Stmt[]; handler: Stmt[]; pThrow: number; line: number; catchLine: number; catchText: string }
  | { t: 'switch'; subj: string; cases: { label: string; body: Stmt[]; line: number }[]; weights: number[]; line: number };

interface GenCtx {
  rng: Rng;
  w: Words;
  lang: Lang;
  cx: number;
  maxDepth: number;
  todos: number;
  wait: boolean;
  test: boolean;
  siblings: SymbolSummary[];
  /** 0..1, or -1 when unknown. */
  cov: number;
  messy: boolean;
}

function branchProb(ctx: GenCtx): number {
  if (ctx.cov >= 0 && ctx.rng.chance((1 - ctx.cov) * 0.8)) return ctx.rng.chance(0.5) ? 0 : 1;
  return ctx.rng.range(0.15, 0.9);
}

function leafStmt(ctx: GenCtx): Stmt {
  const { rng, w, lang } = ctx;
  if (ctx.todos > 0 && rng.chance(0.25)) {
    ctx.todos--;
    return { t: 'simple', text: lang.comment(w.todo()), exec: false, todo: true, line: 0 };
  }
  if (ctx.siblings.length && rng.chance(0.2)) {
    const target = rng.pick(ctx.siblings);
    const self = target.kind === 'method';
    const wait = ctx.wait && rng.chance(0.5);
    return { t: 'call', text: lang.callStmt(target.name, self, wait, w), target: target.id, wait, line: 0 };
  }
  if (rng.chance(ctx.wait ? 0.2 : 0.1)) {
    const wait = ctx.wait && rng.chance(0.7);
    const ext = lang.extCall(w, wait);
    return { t: 'call', text: ext.text, ext: ext.name, wait, line: 0 };
  }
  const pool = ctx.test && rng.chance(0.6) ? lang.testSimple : lang.simple;
  return { t: 'simple', text: rng.pick(pool)(w), exec: true, todo: false, line: 0 };
}

/** Generates statements whose rendered size is exactly `budget` lines. */
function gen(ctx: GenCtx, budget: number, depth: number): Stmt[] {
  const { rng, lang } = ctx;
  const closeC = lang.close ? 1 : 0;
  const caseEnd = lang.caseEnd ? 1 : 0;
  const out: Stmt[] = [];
  let b = budget;
  const inner = (avail: number, min = 1) => Math.max(min, Math.min(avail, Math.round(avail * rng.range(0.25, 0.7))));
  while (b > 0) {
    const canStruct = ctx.cx > 0 && depth < ctx.maxDepth;
    if (canStruct && rng.chance(Math.min(0.85, 0.25 + ctx.cx / Math.max(1, b / 2.5)))) {
      const options: string[] = [];
      const weights: number[] = [];
      const add = (k: string, wt: number) => (options.push(k), weights.push(wt));
      if (b >= 2 + closeC) {
        add('if', 4);
        add('loop', 2);
      }
      if (b >= 4 + closeC) add('ifelse', 2.5);
      if (lang.hasTry && b >= 4 + closeC) add('try', 1.3);
      if (b >= 1 + 2 * (2 + caseEnd) + closeC && ctx.cx >= 2) add('switch', 0.8);
      if (options.length) {
        const kind = rng.weighted(options, weights);
        ctx.cx--;
        if (kind === 'if') {
          const n = inner(b - 1 - closeC);
          let then: Stmt[];
          if (n === 1 && rng.chance(0.45)) then = [rng.chance(0.6) ? { t: 'return', text: lang.ret(ctx.w), line: 0 } : { t: 'throw', text: lang.throwStmt(ctx.w), line: 0 }];
          else then = gen(ctx, n, depth + 1);
          out.push({ t: 'if', cond: rng.pick(lang.cond)(ctx.w), then, els: null, p: branchProb(ctx), dead: ctx.messy && rng.chance(0.05), line: 0, elseLine: 0 });
          b -= 1 + n + closeC;
        } else if (kind === 'ifelse') {
          const total = inner(b - 2 - closeC, 2);
          const tn = 1 + Math.floor(rng.next() * (total - 1));
          out.push({ t: 'if', cond: rng.pick(lang.cond)(ctx.w), then: gen(ctx, tn, depth + 1), els: gen(ctx, total - tn, depth + 1), p: branchProb(ctx), dead: false, line: 0, elseLine: 0 });
          b -= 2 + total + closeC;
        } else if (kind === 'loop') {
          const n = inner(b - 1 - closeC);
          const zero = ctx.cov >= 0 && rng.chance((1 - ctx.cov) * 0.3);
          out.push({ t: 'loop', head: lang.loopOpen(ctx.w), body: gen(ctx, n, depth + 1), iters: zero ? 0 : Math.max(1, Math.round(rng.logNormal(3, 0.8))), line: 0 });
          b -= 1 + n + closeC;
        } else if (kind === 'try') {
          const total = inner(b - 2 - closeC, 2);
          const hn = Math.max(1, Math.min(total - 1, Math.round(total * rng.range(0.15, 0.4))));
          const body = gen(ctx, total - hn, depth + 1);
          const handler = hn === 1 ? [rng.chance(0.5) ? { t: 'throw' as const, text: lang.throwStmt(ctx.w), line: 0 } : leafStmt(ctx)] : gen(ctx, hn, depth + 1);
          const pThrow = ctx.cov >= 0 && rng.chance(ctx.cov * 0.6) ? rng.range(0.02, 0.3) : 0;
          out.push({ t: 'try', body, handler, pThrow, line: 0, catchLine: 0, catchText: lang.catchLine(ctx.w) });
          b -= 2 + total + closeC;
        } else {
          const avail = b - 1 - closeC;
          const maxN = Math.floor(avail / (2 + caseEnd));
          const n = Math.max(2, Math.min(maxN, ctx.cx + 2, 2 + Math.floor(rng.next() * 3)));
          const bodies = inner(avail - n * (1 + caseEnd), n);
          const sizes = new Array(n).fill(1);
          for (let r = bodies - n; r > 0; r--) sizes[Math.floor(rng.next() * n)]++;
          const cases = sizes.map((s) => ({ label: ctx.w.label(), body: gen(ctx, s, depth + 1), line: 0 }));
          const weights2 = cases.map(() => (ctx.cov >= 0 && rng.chance((1 - ctx.cov) * 0.6) ? 0 : rng.range(0.2, 1)));
          ctx.cx -= n - 2;
          out.push({ t: 'switch', subj: lang.switchOpen(ctx.w), cases, weights: weights2, line: 0 });
          b -= 1 + n * (1 + caseEnd) + bodies + closeC;
        }
        continue;
      }
    }
    out.push(leafStmt(ctx));
    b--;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ render

interface RenderOut {
  src: string[];
  exec: Uint8Array;
}

function renderSeq(stmts: Stmt[], lang: Lang, depth: number, line: number, out: RenderOut): number {
  const put = (text: string, d: number, exec: boolean) => {
    if (line >= 1 && line <= out.src.length) {
      out.src[line - 1] = lang.indent.repeat(d) + text;
      out.exec[line - 1] = exec ? 1 : 0;
    }
    return line++;
  };
  for (const st of stmts) {
    switch (st.t) {
      case 'simple':
        st.line = put(st.text, depth, st.exec);
        break;
      case 'call':
      case 'return':
      case 'throw':
        st.line = put(st.text, depth, true);
        break;
      case 'if':
        st.line = put(lang.ifOpen(st.cond), depth, true);
        line = renderSeq(st.then, lang, depth + 1, line, out);
        if (st.els) {
          st.elseLine = put(lang.elseLine, depth, false);
          line = renderSeq(st.els, lang, depth + 1, line, out);
        }
        if (lang.close) put('}', depth, false);
        break;
      case 'loop':
        st.line = put(st.head, depth, true);
        line = renderSeq(st.body, lang, depth + 1, line, out);
        if (lang.close) put('}', depth, false);
        break;
      case 'try':
        st.line = put(lang.tryOpen, depth, false);
        line = renderSeq(st.body, lang, depth + 1, line, out);
        st.catchLine = put(st.catchText, depth, true);
        line = renderSeq(st.handler, lang, depth + 1, line, out);
        if (lang.close) put('}', depth, false);
        break;
      case 'switch':
        st.line = put(st.subj, depth, true);
        for (const c of st.cases) {
          c.line = put(lang.caseLine(c.label), depth + 1, true);
          line = renderSeq(c.body, lang, depth + 2, line, out);
          if (lang.caseEnd) put(lang.caseEndLine, depth + 2, false);
        }
        if (lang.close) put('}', depth, false);
        break;
    }
  }
  return line;
}

// ------------------------------------------------------------------------------------------------ CFG + simulated hits

interface Pending {
  from: string;
  kind: CfgEdgeKind;
  hits: number;
}

class CfgBuilder {
  nodes: CfgNode[] = [];
  edges: CfgEdge[] = [];
  calls: CallSite[] = [];
  private k = 0;
  private catchStack: string[] = [];

  constructor(
    private readonly known: boolean,
    readonly exitId: string,
  ) {}

  node(kind: CfgNodeKind, lines: [number, number], label: string | undefined, hits: number, dead: boolean): string {
    const id = `n${this.k++}`;
    const n: CfgNode = { id, kind, lines };
    if (label) n.label = label.length > 60 ? `${label.slice(0, 57)}…` : label;
    if (this.known) n.hits = Math.max(0, Math.round(hits));
    if (dead) n.dead = true;
    this.nodes.push(n);
    return id;
  }

  link(preds: Pending[], to: string) {
    for (const p of preds) {
      const e: CfgEdge = { from: p.from, to, kind: p.kind };
      if (this.known) e.hits = Math.max(0, Math.round(p.hits));
      this.edges.push(e);
    }
  }

  seq(stmts: Stmt[], preds: Pending[], dead: boolean): Pending[] {
    let cur = preds;
    let block: { a: number; b: number; label: string } | null = null;
    const hitsOf = (ps: Pending[]) => ps.reduce((s, p) => s + p.hits, 0);
    const flush = () => {
      if (!block) return;
      const h = hitsOf(cur);
      const id = this.node('block', [block.a, block.b], block.label, h, dead || cur.length === 0);
      this.link(cur, id);
      cur = [{ from: id, kind: 'next', hits: h }];
      block = null;
    };
    for (const st of stmts) {
      if (st.t === 'simple') {
        if (block) block.b = st.line;
        else block = { a: st.line, b: st.line, label: st.text.trim() };
        continue;
      }
      flush();
      const h = hitsOf(cur);
      const isDead = dead || cur.length === 0;
      switch (st.t) {
        case 'call': {
          const id = this.node(st.wait ? 'await' : 'call', [st.line, st.line], st.target ? st.text.trim() : st.ext, h, isDead);
          this.link(cur, id);
          this.calls.push(st.target ? { line: st.line, symbolId: st.target } : { line: st.line, external: { name: st.ext ?? 'external' } });
          cur = [{ from: id, kind: 'next', hits: h }];
          break;
        }
        case 'return': {
          const id = this.node('return', [st.line, st.line], st.text.trim(), h, isDead);
          this.link(cur, id);
          this.link([{ from: id, kind: 'return', hits: h }], this.exitId);
          cur = [];
          break;
        }
        case 'throw': {
          const id = this.node('throw', [st.line, st.line], st.text.trim(), h, isDead);
          this.link(cur, id);
          const target = this.catchStack[this.catchStack.length - 1] ?? this.exitId;
          this.link([{ from: id, kind: 'exception', hits: h }], target);
          cur = [];
          break;
        }
        case 'if': {
          const id = this.node('branch', [st.line, st.line], st.cond, h, isDead);
          this.link(cur, id);
          const p = st.dead ? 0 : st.p;
          const th = Math.round(h * p);
          const thenOut = this.seq(st.then, [{ from: id, kind: 'true', hits: th }], isDead || st.dead);
          const elseOut = st.els ? this.seq(st.els, [{ from: id, kind: 'false', hits: h - th }], isDead) : [{ from: id, kind: 'false' as const, hits: h - th }];
          cur = [...thenOut, ...elseOut];
          break;
        }
        case 'loop': {
          const body = h * st.iters;
          const id = this.node('loop', [st.line, st.line], st.head.trim(), h + body, isDead);
          this.link(cur, id);
          const bodyOut = this.seq(st.body, [{ from: id, kind: 'loop', hits: body }], isDead);
          for (const p of bodyOut) this.link([{ ...p, kind: 'back' }], id);
          cur = [{ from: id, kind: 'false', hits: h }];
          break;
        }
        case 'try': {
          const thrown = Math.round(h * st.pThrow);
          const id = this.node('try', [st.line, st.line], 'try', h, isDead);
          this.link(cur, id);
          const catchId = this.node('catch', [st.catchLine, st.catchLine], st.catchText.replace(/[{}]/g, '').trim(), thrown, isDead);
          this.link([{ from: id, kind: 'exception', hits: thrown }], catchId);
          this.catchStack.push(catchId);
          const bodyOut = this.seq(st.body, [{ from: id, kind: 'next', hits: h - thrown }], isDead);
          this.catchStack.pop();
          const handlerOut = this.seq(st.handler, [{ from: catchId, kind: 'next', hits: thrown }], isDead);
          cur = [...bodyOut, ...handlerOut];
          break;
        }
        case 'switch': {
          const id = this.node('switch', [st.line, st.line], st.subj.replace(/[{:]$/, '').trim(), h, isDead);
          this.link(cur, id);
          const total = st.weights.reduce((a, b) => a + b, 0);
          const outs: Pending[] = [];
          let left = h;
          st.cases.forEach((c, i) => {
            const ch = i === st.cases.length - 1 ? left : total > 0 ? Math.round((h * st.weights[i]) / total) : 0;
            left -= ch;
            outs.push(...this.seq(c.body, [{ from: id, kind: 'case', hits: ch }], isDead));
          });
          cur = outs;
          break;
        }
      }
    }
    flush();
    return cur;
  }
}

// ------------------------------------------------------------------------------------------------ public API

const LINT_RULES: Record<CodeStyle, [string, string][]> = {
  ts: [
    ['@typescript-eslint/no-explicit-any', 'Unexpected any. Specify a different type.'],
    ['no-unused-vars', 'Variable is assigned a value but never used.'],
    ['complexity', 'Function has a complexity higher than allowed.'],
    ['prefer-const', 'Variable is never reassigned. Use const instead.'],
    ['no-console', 'Unexpected console statement.'],
  ],
  go: [
    ['errcheck', 'Error return value is not checked.'],
    ['ineffassign', 'Ineffectual assignment.'],
    ['gocyclo', 'Cyclomatic complexity is too high.'],
  ],
  py: [
    ['E501', 'Line too long (112 > 100 characters).'],
    ['F841', 'Local variable is assigned to but never used.'],
    ['C901', 'Function is too complex.'],
  ],
  java: [
    ['java:S1192', 'Define a constant instead of duplicating this literal.'],
    ['java:S3776', 'Refactor this method to reduce its Cognitive Complexity.'],
    ['java:S1481', 'Remove this unused local variable.'],
  ],
  rs: [
    ['clippy::unwrap_used', 'Used `unwrap()` on a `Result` value.'],
    ['clippy::too_many_arguments', 'This function has too many arguments.'],
    ['clippy::needless_return', 'Unneeded `return` statement.'],
  ],
};

/**
 * Synthesizes a realistic FileDetail (source, control flow, hit counts, blame, issues) that is consistent with the
 * CityModel symbols of a mock file: every symbol is rendered into exactly its line range.
 */
export function generateFileDetail(input: DetailInput): FileDetail {
  const rng = new Rng((hashString(input.path) ^ Math.imul(input.seed, 0x9e3779b1) ^ 0x51ed27) >>> 0);
  const w = new Words(rng);
  const style = styleFor(input.language);
  const L = Math.max(0, input.loc);
  const src: string[] = new Array(L).fill('');
  const exec = new Uint8Array(L);
  const knownCov = input.coverage !== null;
  const coverage: (number | null)[] = new Array(L).fill(null);
  const issues: LineIssue[] = [];
  const DAY = 86_400_000;
  const fileAge = Math.max(1, (input.now - input.createdAt) / DAY);
  const blameAgeDays: (number | null)[] = new Array(L).fill(null);
  const blameAuthor: (string | null)[] = new Array(L).fill(null);
  const authors = input.authors.length ? input.authors : ['c0'];

  if (!style || !input.symbols.length) {
    fillPlain(src, input.language, w, rng);
    for (let i = 0; i < L; i++) {
      blameAgeDays[i] = Math.round(fileAge * rng.range(0.05, 1));
      blameAuthor[i] = authors[0];
    }
    return { schemaVersion: SCHEMA_VERSION, fileId: input.fileId, path: input.path, language: input.language, lineCount: L, source: src, blameAgeDays, blameAuthor, issues, symbols: [] };
  }

  const lang = LANGS[style];
  const symbols = input.symbols.slice().sort((a, b) => a.lines[0] - b.lines[0] || b.lines[1] - a.lines[1]);
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const hasChild = new Set(symbols.map((s) => s.parentId).filter((x): x is string => !!x));
  const out: RenderOut = { src, exec };

  // header: imports / package declaration
  const firstStart = symbols[0].lines[0];
  const stem = fileStem(input.path);
  if (style === 'go' && firstStart > 3) {
    src[0] = `package ${snake(stem).split('_')[0] || 'main'}`;
    src[2] = 'import (';
    let l = 4;
    for (; l < firstStart - 1; l++) src[l - 1] = rng.pick(lang.imports)(w, stem);
    if (l - 1 < firstStart - 1) src[l - 1] = ')';
  } else if (style === 'java' && firstStart > 2) {
    src[0] = `package com.acme.${snake(stem).replace(/_/g, '')};`;
    for (let l = 3; l < firstStart - 1; l++) src[l - 1] = rng.pick(lang.imports)(w, stem);
  } else {
    for (let l = 1; l < firstStart - 1; l++) src[l - 1] = rng.pick(lang.imports)(w, stem);
  }

  const detailSymbols: FileDetailSymbol[] = [];
  for (const s of symbols) {
    const [a, b] = s.lines;
    const parent = s.parentId ? byId.get(s.parentId) : undefined;
    const depth = parent ? 1 : 0;
    // doc comment directly above, when the line is free
    if (a >= 2 && !src[a - 2] && rng.chance(0.55) && s.kind !== 'test' && s.kind !== 'suite') src[a - 2] = lang.indent.repeat(depth) + lang.doc(s, w);

    if (hasChild.has(s.id)) {
      src[a - 1] = lang.indent.repeat(depth) + lang.containerHeader(s);
      const close = lang.containerClose(s);
      if (close && b > a) src[b - 1] = lang.indent.repeat(depth) + close;
      // fields between the header and the first member
      const firstKid = symbols.find((x) => x.parentId === s.id);
      if (firstKid && s.kind === 'class') for (let l = a + 1; l < firstKid.lines[0] - 1; l++) if (!src[l - 1]) src[l - 1] = lang.indent.repeat(depth + 1) + lang.field(w);
      detailSymbols.push({ ...s, calls: [] });
      continue;
    }

    const covKnown = knownCov && s.coverage !== null && s.coverage !== undefined;
    const cov = covKnown ? (s.coverage as number) : -1;
    const wait = style === 'ts' || style === 'py' ? rng.chance(0.4) : false;
    const len = b - a + 1;
    const closeC = lang.close ? 1 : 0;
    const body = len - 1 - closeC;
    src[a - 1] = lang.indent.repeat(depth) + lang.fnHeader(s, parent, w, wait);
    exec[a - 1] = 1;
    if (lang.close && len >= 2) src[b - 1] = lang.indent.repeat(depth) + lang.fnClose(s);
    const siblings = symbols.filter((x) => x !== s && !hasChild.has(x.id) && x.kind !== 'test' && x.kind !== 'constructor' && x.parentId === s.parentId);
    const ctx: GenCtx = {
      rng,
      w,
      lang,
      cx: Math.max(0, s.complexity - 1),
      maxDepth: Math.max(1, s.maxNesting),
      todos: s.todos,
      wait,
      test: s.kind === 'test',
      siblings: siblings.slice(0, 6),
      cov,
      messy: input.lintSeverity > 55,
    };
    const stmts = body > 0 ? gen(ctx, body, 0) : [];
    // the last top-level statement of a function becomes its return
    const last = stmts[stmts.length - 1];
    if (last && last.t === 'simple' && last.exec && s.kind !== 'test' && s.kind !== 'constructor' && stmts.length > 1) {
      stmts[stmts.length - 1] = { t: 'return', text: lang.ret(w), line: 0 };
    }
    // place leftover TODOs on simple statements
    if (ctx.todos > 0) {
      const simples = stmts.filter((x): x is Extract<Stmt, { t: 'simple' }> => x.t === 'simple' && x.exec);
      for (const x of rng.shuffle(simples).slice(0, ctx.todos)) Object.assign(x, { text: lang.comment(w.todo()), exec: false, todo: true });
    }
    const end = renderSeq(stmts, lang, depth + 1, a + 1, out);
    if (body > 0 && end !== a + 1 + body) detailStats.budgetMismatches++;

    const entryHits = !covKnown ? 0 : cov === 0 || s.unused ? 0 : Math.max(1, Math.round(rng.logNormal(12, 1)));
    const builder = new CfgBuilder(covKnown, 'exit');
    const entry = builder.node('entry', [a, a], s.name, entryHits, false);
    const ends = builder.seq(stmts, [{ from: entry, kind: 'next', hits: entryHits }], false);
    const exitHits = entryHits;
    builder.nodes.push({ id: 'exit', kind: 'exit', lines: [b, b], label: 'exit', ...(covKnown ? { hits: exitHits } : {}) });
    builder.link(ends, 'exit');

    if (covKnown) {
      for (const n of builder.nodes) {
        if (n.kind === 'exit') continue;
        for (let l = n.lines[0]; l <= n.lines[1]; l++) if (exec[l - 1]) coverage[l - 1] = n.hits ?? 0;
      }
      // switch case labels execute with their case
      for (let l = a; l <= b; l++) if (exec[l - 1] && coverage[l - 1] === null) coverage[l - 1] = entryHits > 0 ? 1 : 0;
    }

    // blame: one recent chunk at the symbol's last change, the rest older
    const symAge = s.lastModifiedAt ? Math.max(0, (input.now - Date.parse(s.lastModifiedAt)) / DAY) : fileAge * rng.next();
    const chunk = Math.max(1, Math.round(len * rng.range(0.15, 0.45)));
    const chunkAt = a + Math.floor(rng.next() * Math.max(1, len - chunk));
    const recentAuthor = rng.pick(authors);
    for (let l = a; l <= b; l++) {
      const inChunk = l >= chunkAt && l < chunkAt + chunk;
      blameAgeDays[l - 1] = Math.round(inChunk ? symAge : Math.max(symAge, fileAge * rng.range(0.3, 1)));
      blameAuthor[l - 1] = inChunk ? recentAuthor : authors[rng.zipf(authors.length, 1.2)];
    }

    // issues: TODO comments + lint findings on executable lines
    for (let l = a; l <= b; l++) {
      const text = src[l - 1];
      if (/(TODO|FIXME|HACK)/.test(text)) issues.push({ line: l, kind: 'todo', message: text.trim().replace(/^(\/\/|#)\s*/, '') });
    }
    const execLines: number[] = [];
    for (let l = a; l <= b; l++) if (exec[l - 1]) execLines.push(l);
    for (let i = 0; i < s.lintIssues && execLines.length; i++) {
      const [rule, message] = rng.pick(LINT_RULES[style]);
      issues.push({ line: rng.pick(execLines), kind: rng.chance(0.15) ? 'warning' : 'lint', rule, message });
    }

    detailSymbols.push({ ...s, cfg: { nodes: builder.nodes, edges: builder.edges }, calls: builder.calls });
  }

  // lines outside every symbol: keep blank / trailing exports; blame them on the file's creation
  for (let i = 0; i < L; i++) {
    if (blameAgeDays[i] === null) {
      blameAgeDays[i] = Math.round(fileAge * rng.range(0.4, 1));
      blameAuthor[i] = authors[0];
    }
  }
  if (style === 'ts' && L >= 2 && !src[L - 1] && symbols.every((s) => s.lines[1] < L)) src[L - 1] = `export default ${camel(stem)};`;
  issues.sort((x, y) => x.line - y.line);

  return {
    schemaVersion: SCHEMA_VERSION,
    fileId: input.fileId,
    path: input.path,
    language: input.language,
    lineCount: L,
    source: src,
    ...(knownCov ? { coverage } : {}),
    blameAgeDays,
    blameAuthor,
    issues,
    symbols: detailSymbols,
  };
}

function fillPlain(src: string[], language: string, w: Words, rng: Rng) {
  for (let i = 0; i < src.length; i++) {
    if (rng.chance(0.12)) continue;
    switch (language) {
      case 'Markdown':
        src[i] = rng.chance(0.1) ? `## ${pascal(w.noun())} ${w.noun()}` : `The ${w.noun()} ${w.verb()}s every ${w.noun()} before ${w.noun()} is ${w.rng.pick(ADJECTIVES)}.`;
        break;
      case 'YAML':
        src[i] = `${'  '.repeat(rng.int(0, 2))}${w.sv()}: ${rng.chance(0.5) ? w.n() : w.sv()}`;
        break;
      case 'JSON':
        src[i] = `  "${w.v()}": ${rng.chance(0.5) ? w.n() : `"${w.noun()}"`},`;
        break;
      default:
        src[i] = `${w.sv()} = ${w.n()}`;
    }
  }
}
