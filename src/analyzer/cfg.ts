import type { CfgEdge, CfgEdgeKind, CfgNode, CfgNodeKind } from '../contract';
import type { Family } from './languages';
import { endLine, field, named, startLine, type SyntaxNode } from './parser';

/** A statement, classified into the few shapes control flow cares about. */
type Stmt =
  | { t: 'simple'; a: number; b: number; text: string }
  | { t: 'jump'; a: number; b: number; text: string; jump: 'break' | 'continue' }
  | { t: 'return' | 'throw'; a: number; b: number; text: string }
  | { t: 'if'; a: number; b: number; cond: string; then: Stmt[]; els: Stmt[] | null }
  | { t: 'loop'; a: number; b: number; head: string; body: Stmt[]; els?: Stmt[] }
  | { t: 'switch'; a: number; b: number; head: string; cases: { a: number; label: string; body: Stmt[]; isDefault: boolean }[]; fallthrough: boolean }
  | { t: 'try'; a: number; b: number; body: Stmt[]; handlers: { a: number; label: string; body: Stmt[] }[]; els?: Stmt[]; fin: { a: number; body: Stmt[] } | null };

const firstLine = (s: string) => {
  const t = s.split('\n', 1)[0].trim();
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
};

const BRACED = new Set(['statement_block', 'block', 'constructor_body', 'switch_body', 'switch_block', 'class_body']);

class Classifier {
  constructor(private readonly family: Family) {}

  /** Header line range of a compound statement: from its first line to where its body begins. */
  head(n: SyntaxNode, body: SyntaxNode | null, upTo?: SyntaxNode | null): [number, number] {
    const a = startLine(n);
    if (upTo) return [a, Math.max(a, endLine(upTo))];
    if (!body) return [a, a];
    const braced = BRACED.has(body.type) && !(this.family === 'python' && body.type === 'block');
    return [a, Math.max(a, braced ? startLine(body) : startLine(body) - 1)];
  }

  /** Statements of a body node (a block, a statement list or a single statement). */
  stmts(body: SyntaxNode | null): SyntaxNode[] {
    if (!body) return [];
    if (BRACED.has(body.type) || body.type === 'statement_list') {
      const out: SyntaxNode[] = [];
      for (const c of named(body)) {
        if (c.type === 'comment' || c.type === 'line_comment' || c.type === 'block_comment') continue;
        if (c.type === 'statement_list') out.push(...this.stmts(c));
        else out.push(c);
      }
      return out;
    }
    return [body];
  }

  all(nodes: readonly SyntaxNode[]): Stmt[] {
    const out: Stmt[] = [];
    for (const n of nodes) {
      const s = this.one(n);
      if (Array.isArray(s)) out.push(...s);
      else out.push(s);
    }
    return out;
  }

  body(n: SyntaxNode | null): Stmt[] {
    return this.all(this.stmts(n));
  }

  simple(n: SyntaxNode): Stmt {
    return { t: 'simple', a: startLine(n), b: endLine(n), text: firstLine(n.text) };
  }

  one(n: SyntaxNode): Stmt | Stmt[] {
    const a = startLine(n);
    const b = endLine(n);
    const text = firstLine(n.text);
    const t = n.type;
    // shared shapes
    if (t === 'return_statement') return { t: 'return', a, b, text };
    if (t === 'throw_statement' || t === 'raise_statement') return { t: 'throw', a, b, text };
    if (t === 'break_statement') return { t: 'jump', a, b, text, jump: 'break' };
    if (t === 'continue_statement') return { t: 'jump', a, b, text, jump: 'continue' };
    if (BRACED.has(t) || t === 'statement_list') return this.body(n);
    if (t === 'labeled_statement') {
      const inner = field(n, 'body') ?? named(n).at(-1) ?? null;
      return inner && inner.id !== n.id ? this.one(inner) : this.simple(n);
    }
    switch (this.family) {
      case 'js':
        return this.js(n) ?? this.simple(n);
      case 'python':
        return this.python(n) ?? this.simple(n);
      case 'go':
        return this.go(n) ?? this.simple(n);
      case 'java':
        return this.java(n) ?? this.simple(n);
    }
  }

  private loop(n: SyntaxNode, body: SyntaxNode | null, els?: SyntaxNode | null): Stmt {
    const [a, b] = this.head(n, body);
    return { t: 'loop', a, b, head: firstLine(n.text), body: this.body(body), ...(els ? { els: this.body(els) } : {}) };
  }

  private js(n: SyntaxNode): Stmt | Stmt[] | null {
    switch (n.type) {
      case 'if_statement': {
        const cond = field(n, 'condition');
        const alt = field(n, 'alternative');
        const elseBody = alt ? (alt.type === 'else_clause' ? (named(alt)[0] ?? null) : alt) : null;
        const [a, b] = this.head(n, field(n, 'consequence'), cond);
        return { t: 'if', a, b, cond: firstLine(cond?.text ?? n.text), then: this.body(field(n, 'consequence')), els: elseBody ? this.body(elseBody) : null };
      }
      case 'for_statement':
      case 'for_in_statement':
      case 'while_statement':
      case 'do_statement':
        return this.loop(n, field(n, 'body'));
      case 'switch_statement': {
        const body = field(n, 'body');
        const cases = body
          ? named(body)
              .filter((c) => c.type === 'switch_case' || c.type === 'switch_default')
              .map((c) => ({ a: startLine(c), label: firstLine(c.text), body: this.all(c.childrenForFieldName('body').filter((x): x is SyntaxNode => !!x)), isDefault: c.type === 'switch_default' }))
          : [];
        const [a, b] = this.head(n, body);
        return { t: 'switch', a, b, head: firstLine(n.text), cases, fallthrough: true };
      }
      case 'try_statement': {
        const handler = field(n, 'handler');
        const fin = field(n, 'finalizer');
        const [a, b] = this.head(n, field(n, 'body'));
        return {
          t: 'try',
          a,
          b,
          body: this.body(field(n, 'body')),
          handlers: handler ? [{ a: startLine(handler), label: firstLine(handler.text).replace(/\{.*$/, '').trim(), body: this.body(field(handler, 'body')) }] : [],
          fin: fin ? { a: startLine(fin), body: this.body(field(fin, 'body')) } : null,
        };
      }
      default:
        return null;
    }
  }

  private python(n: SyntaxNode): Stmt | Stmt[] | null {
    switch (n.type) {
      case 'if_statement': {
        const alts = n.childrenForFieldName('alternative').filter((x): x is SyntaxNode => !!x);
        const chain = (k: number): Stmt[] | null => {
          const alt = alts[k];
          if (!alt) return null;
          if (alt.type === 'else_clause') return this.body(field(alt, 'body'));
          const cons = field(alt, 'consequence');
          const [a, b] = this.head(alt, cons, field(alt, 'condition'));
          return [{ t: 'if', a, b, cond: firstLine(field(alt, 'condition')?.text ?? alt.text), then: this.body(cons), els: chain(k + 1) }];
        };
        const cons = field(n, 'consequence');
        const [a, b] = this.head(n, cons, field(n, 'condition'));
        return { t: 'if', a, b, cond: firstLine(field(n, 'condition')?.text ?? n.text), then: this.body(cons), els: chain(0) };
      }
      case 'for_statement':
      case 'while_statement': {
        const els = field(n, 'alternative');
        return this.loop(n, field(n, 'body'), els ? field(els, 'body') : null);
      }
      case 'try_statement': {
        const parts = named(n);
        const handlers = parts
          .filter((c) => c.type === 'except_clause' || c.type === 'except_group_clause')
          .map((c) => ({ a: startLine(c), label: firstLine(c.text).replace(/:\s*$/, ''), body: this.body(named(c).filter((x) => x.type === 'block').at(-1) ?? null) }));
        const els = parts.find((c) => c.type === 'else_clause');
        const fin = parts.find((c) => c.type === 'finally_clause');
        const [a, b] = this.head(n, field(n, 'body'));
        return {
          t: 'try',
          a,
          b,
          body: this.body(field(n, 'body')),
          handlers,
          ...(els ? { els: this.body(field(els, 'body')) } : {}),
          fin: fin ? { a: startLine(fin), body: this.body(named(fin).filter((x) => x.type === 'block').at(-1) ?? null) } : null,
        };
      }
      case 'with_statement': {
        const body = field(n, 'body');
        const [a, b] = this.head(n, body);
        return [{ t: 'simple', a, b, text: firstLine(n.text) }, ...this.body(body)];
      }
      case 'match_statement': {
        const body = field(n, 'body');
        const cases = (body ? named(body) : [])
          .filter((c) => c.type === 'case_clause')
          .map((c) => ({ a: startLine(c), label: firstLine(c.text).replace(/:\s*$/, ''), body: this.body(field(c, 'consequence')), isDefault: /^case\s+_\s*:/.test(c.text) }));
        const [a, b] = this.head(n, body);
        return { t: 'switch', a, b, head: firstLine(n.text), cases, fallthrough: false };
      }
      default:
        return null;
    }
  }

  private go(n: SyntaxNode): Stmt | Stmt[] | null {
    switch (n.type) {
      case 'if_statement': {
        const cond = field(n, 'condition');
        const alt = field(n, 'alternative');
        const [a, b] = this.head(n, field(n, 'consequence'), cond);
        const els = alt ? (alt.type === 'if_statement' ? this.all([alt]) : this.body(alt)) : null;
        return { t: 'if', a, b, cond: firstLine(cond?.text ?? n.text), then: this.body(field(n, 'consequence')), els };
      }
      case 'for_statement':
        return this.loop(n, field(n, 'body'));
      case 'expression_switch_statement':
      case 'type_switch_statement':
      case 'select_statement': {
        const cases = named(n)
          .filter((c) => /_case$/.test(c.type))
          .map((c) => {
            const stmts: SyntaxNode[] = [];
            const count = c.childCount;
            for (let i = 0; i < count; i++) {
              const x = c.child(i);
              if (!x || !x.isNamed) continue;
              const f = c.fieldNameForChild(i);
              if (f === 'value' || f === 'type' || f === 'communication' || x.type === 'comment') continue;
              stmts.push(...(x.type === 'statement_list' ? this.stmts(x) : [x]));
            }
            return { a: startLine(c), label: firstLine(c.text), body: this.all(stmts), isDefault: c.type === 'default_case' };
          });
        const firstCase = named(n).find((c) => /_case$/.test(c.type)) ?? null;
        const a = startLine(n);
        return { t: 'switch', a, b: firstCase ? Math.max(a, startLine(firstCase) - 1) : a, head: firstLine(n.text), cases, fallthrough: false };
      }
      case 'expression_statement':
        return /^panic\s*\(/.test(n.text) ? { t: 'throw', a: startLine(n), b: endLine(n), text: firstLine(n.text) } : null;
      default:
        return null;
    }
  }

  private java(n: SyntaxNode): Stmt | Stmt[] | null {
    switch (n.type) {
      case 'if_statement': {
        const cond = field(n, 'condition');
        const alt = field(n, 'alternative');
        const [a, b] = this.head(n, field(n, 'consequence'), cond);
        return { t: 'if', a, b, cond: firstLine(cond?.text ?? n.text), then: this.body(field(n, 'consequence')), els: alt ? this.body(alt) : null };
      }
      case 'for_statement':
      case 'enhanced_for_statement':
      case 'while_statement':
      case 'do_statement':
        return this.loop(n, field(n, 'body'));
      case 'switch_expression':
      case 'switch_statement': {
        const body = field(n, 'body');
        let fallthrough = true;
        const cases = (body ? named(body) : [])
          .filter((c) => c.type === 'switch_block_statement_group' || c.type === 'switch_rule')
          .map((c) => {
            const parts = named(c);
            const label = parts.find((x) => x.type === 'switch_label');
            if (c.type === 'switch_rule') fallthrough = false;
            const rest = parts.filter((x) => x.type !== 'switch_label');
            return { a: startLine(c), label: firstLine(label?.text ?? c.text), body: this.all(rest), isDefault: /^default\b/.test(label?.text ?? '') };
          });
        const [a, b] = this.head(n, body);
        return { t: 'switch', a, b, head: firstLine(n.text), cases, fallthrough };
      }
      case 'try_statement':
      case 'try_with_resources_statement': {
        const parts = named(n);
        const handlers = parts.filter((c) => c.type === 'catch_clause').map((c) => ({ a: startLine(c), label: firstLine(c.text).replace(/\{.*$/, '').trim(), body: this.body(field(c, 'body')) }));
        const fin = parts.find((c) => c.type === 'finally_clause');
        const [a, b] = this.head(n, field(n, 'body'));
        return { t: 'try', a, b, body: this.body(field(n, 'body')), handlers, fin: fin ? { a: startLine(fin), body: this.body(named(fin).find((x) => x.type === 'block') ?? null) } : null };
      }
      case 'synchronized_statement':
        return this.body(field(n, 'body'));
      default:
        return null;
    }
  }
}

// ------------------------------------------------------------------------------------------------ builder

interface Pending {
  from: string;
  kind: CfgEdgeKind;
}

interface Breakable {
  breaks: Pending[];
  /** Loop node for `continue` (null for switch). */
  loop: string | null;
}

class Builder {
  nodes: CfgNode[] = [];
  edges: CfgEdge[] = [];
  private k = 0;
  private readonly breakables: Breakable[] = [];
  private readonly catches: string[] = [];

  constructor(readonly exitId: string) {}

  node(kind: CfgNodeKind, lines: [number, number], label: string | undefined, dead: boolean): string {
    const id = `n${this.k++}`;
    const n: CfgNode = { id, kind, lines: [lines[0], Math.max(lines[0], lines[1])] };
    if (label) n.label = label;
    if (dead) n.dead = true;
    this.nodes.push(n);
    return id;
  }

  link(preds: readonly Pending[], to: string) {
    for (const p of preds) this.edges.push({ from: p.from, to, kind: p.kind });
  }

  seq(stmts: readonly Stmt[], preds: Pending[]): Pending[] {
    let cur = preds;
    let block: { a: number; b: number; label: string } | null = null;
    const flush = () => {
      if (!block) return;
      const id = this.node('block', [block.a, block.b], block.label, cur.length === 0);
      this.link(cur, id);
      cur = [{ from: id, kind: 'next' }];
      block = null;
    };
    for (const st of stmts) {
      if (st.t === 'simple' || st.t === 'jump') {
        if (block) block.b = Math.max(block.b, st.b);
        else block = { a: st.a, b: st.b, label: st.text };
        if (st.t === 'jump') {
          flush();
          const target = st.jump === 'continue' ? [...this.breakables].reverse().find((x) => x.loop) : this.breakables.at(-1);
          if (target && st.jump === 'continue' && target.loop) this.link(cur.map((p) => ({ ...p, kind: 'back' as const })), target.loop);
          else if (target) target.breaks.push(...cur);
          cur = [];
        }
        continue;
      }
      flush();
      const dead = cur.length === 0;
      switch (st.t) {
        case 'return':
        case 'throw': {
          const id = this.node(st.t, [st.a, st.b], st.text, dead);
          this.link(cur, id);
          if (st.t === 'return') this.link([{ from: id, kind: 'return' }], this.exitId);
          else this.link([{ from: id, kind: 'exception' }], this.catches.at(-1) ?? this.exitId);
          cur = [];
          break;
        }
        case 'if': {
          const id = this.node('branch', [st.a, st.b], st.cond, dead);
          this.link(cur, id);
          const thenOut = this.seq(st.then, [{ from: id, kind: 'true' }]);
          const elseOut = st.els ? this.seq(st.els, [{ from: id, kind: 'false' }]) : [{ from: id, kind: 'false' as const }];
          cur = [...thenOut, ...elseOut];
          break;
        }
        case 'loop': {
          const id = this.node('loop', [st.a, st.b], st.head, dead);
          this.link(cur, id);
          const scope: Breakable = { breaks: [], loop: id };
          this.breakables.push(scope);
          const bodyOut = this.seq(st.body, [{ from: id, kind: 'loop' }]);
          this.breakables.pop();
          this.link(
            bodyOut.map((p) => ({ ...p, kind: 'back' as const })),
            id,
          );
          const exit: Pending[] = [{ from: id, kind: 'false' }];
          cur = st.els ? [...this.seq(st.els, exit), ...scope.breaks] : [...exit, ...scope.breaks];
          break;
        }
        case 'switch': {
          const id = this.node('switch', [st.a, st.b], st.head, dead);
          this.link(cur, id);
          const scope: Breakable = { breaks: [], loop: null };
          this.breakables.push(scope);
          const outs: Pending[] = [];
          let carry: Pending[] = [];
          for (const c of st.cases) {
            const out = this.seq(c.body, [{ from: id, kind: 'case' }, ...carry]);
            if (st.fallthrough) carry = out;
            else outs.push(...out);
          }
          this.breakables.pop();
          if (st.fallthrough) outs.push(...carry);
          if (!st.cases.some((c) => c.isDefault)) outs.push({ from: id, kind: 'false' });
          cur = [...outs, ...scope.breaks];
          break;
        }
        case 'try': {
          const id = this.node('try', [st.a, st.b], 'try', dead);
          this.link(cur, id);
          const handlerIds = st.handlers.map((h) => {
            const hid = this.node('catch', [h.a, h.a], h.label, dead);
            this.link([{ from: id, kind: 'exception' }], hid);
            return hid;
          });
          if (handlerIds.length) this.catches.push(handlerIds[0]);
          let bodyOut = this.seq(st.body, [{ from: id, kind: 'next' }]);
          if (handlerIds.length) this.catches.pop();
          if (st.els) bodyOut = this.seq(st.els, bodyOut);
          const handlerOut = st.handlers.flatMap((h, i) => this.seq(h.body, [{ from: handlerIds[i], kind: 'next' }]));
          if (st.fin) {
            const fid = this.node('finally', [st.fin.a, st.fin.a], 'finally', dead);
            this.link([...bodyOut, ...handlerOut], fid);
            cur = this.seq(st.fin.body, [{ from: fid, kind: 'next' }]);
          } else cur = [...bodyOut, ...handlerOut];
          break;
        }
      }
    }
    flush();
    return cur;
  }
}

/** Body of a function-like node, and whether it is a single expression (`x => x + 1`). */
function bodyOf(fn: SyntaxNode): { body: SyntaxNode | null; expression: boolean } {
  const body = field(fn, 'body');
  if (!body) return { body: null, expression: false };
  return { body, expression: !BRACED.has(body.type) };
}

/**
 * Control-flow graph of one function, in the same shape the mock generator produces: an entry node on the
 * signature, blocks of straight-line statements, branch/loop/switch/try/catch/finally/return/throw nodes and an exit
 * node on the last line. Unreachable statements are marked `dead`.
 */
export function buildCfg(fn: SyntaxNode, family: Family, name: string): { nodes: CfgNode[]; edges: CfgEdge[] } {
  const b = new Builder('exit');
  const c = new Classifier(family);
  const first = startLine(fn);
  const last = endLine(fn);
  const { body, expression } = bodyOf(fn);
  const sigEnd = body ? (expression ? startLine(body) : c.head(fn, body)[1]) : first;
  const entry = b.node('entry', [first, Math.max(first, Math.min(sigEnd, last))], name, false);
  let outs: Pending[] = [{ from: entry, kind: 'next' }];
  if (body && expression) {
    const id = b.node('return', [startLine(body), endLine(body)], firstLine(body.text), false);
    b.link(outs, id);
    b.link([{ from: id, kind: 'return' }], 'exit');
    outs = [];
  } else if (body) {
    outs = b.seq(c.body(body), outs);
  }
  b.nodes.push({ id: 'exit', kind: 'exit', lines: [last, last], label: 'exit' });
  b.link(outs, 'exit');
  return { nodes: b.nodes, edges: b.edges };
}

/** Lines where a statement starts (for line instrumentation): first line of every statement in the function. */
export function statementLines(fn: SyntaxNode, family: Family): number[] {
  const c = new Classifier(family);
  const out = new Set<number>();
  const visit = (stmts: readonly Stmt[]) => {
    for (const s of stmts) {
      out.add(s.a);
      if (s.t === 'if') {
        visit(s.then);
        if (s.els) visit(s.els);
      } else if (s.t === 'loop') {
        visit(s.body);
        if (s.els) visit(s.els);
      } else if (s.t === 'switch') for (const k of s.cases) visit(k.body);
      else if (s.t === 'try') {
        visit(s.body);
        for (const h of s.handlers) visit(h.body);
        if (s.els) visit(s.els);
        if (s.fin) visit(s.fin.body);
      }
    }
  };
  const { body, expression } = bodyOf(fn);
  if (body && !expression) visit(c.body(body));
  return [...out].sort((x, y) => x - y);
}
