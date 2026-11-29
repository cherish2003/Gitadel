import type { SymbolKind } from '../contract';
import type { Family } from './languages';
import { endLine, field, named, startLine, type SyntaxNode, type Tree } from './parser';

export interface ImportFact {
  /** Module specifier as written: './util', 'react', 'a.b.c', '.models', 'github.com/x/y', 'java.util.List'. */
  spec: string;
  line: number;
  /** Local names the import binds (for resolving calls). */
  names: string[];
  /** Python `from x import a, b`: the imported names, which may be submodules. */
  members?: string[];
  /** Java `import a.b.*` / Go dot import. */
  wildcard?: boolean;
}

export interface CallFact {
  name: string;
  /** Receiver identifier (`ns.fn()` → ns, `this.m()` → this). */
  object?: string;
  line: number;
}

export interface SymbolFact {
  id: string;
  name: string;
  kind: SymbolKind;
  lines: [number, number];
  parentId?: string;
  complexity: number;
  maxNesting: number;
  exported: boolean;
  params: number;
  calls: CallFact[];
  /** Function-like with a body: gets control flow in FileDetail. */
  callable: boolean;
  /** The defining node, only while the tree is alive (`keepNodes`). */
  node?: SyntaxNode;
}

export interface FileFacts {
  imports: ImportFact[];
  symbols: SymbolFact[];
  /** Sum of function complexities plus top-level decisions. */
  complexity: number;
  maxFunctionComplexity: number;
  longFunctions: number;
  deepNesting: number;
  manyParams: number;
  maxClassMethods: number;
  /** Java package / Go package name. */
  pkg?: string;
  /** The parse tree has syntax errors (results are best effort). */
  parseErrors: boolean;
}

interface FamilySpec {
  fn: ReadonlySet<string>;
  cls: ReadonlySet<string>;
  decision: ReadonlySet<string>;
  nest: ReadonlySet<string>;
  call: ReadonlySet<string>;
  /** Anonymous operator tokens that add a decision when their parent is `logicalParent`. */
  logical: ReadonlySet<string>;
  logicalParent: string;
}

const set = (...xs: string[]) => new Set(xs);

const SPECS: Record<Family, FamilySpec> = {
  js: {
    fn: set('function_declaration', 'generator_function_declaration', 'function_expression', 'function', 'generator_function', 'arrow_function', 'method_definition'),
    cls: set('class_declaration', 'class', 'abstract_class_declaration'),
    decision: set('if_statement', 'for_statement', 'for_in_statement', 'while_statement', 'do_statement', 'catch_clause', 'ternary_expression', 'switch_case'),
    nest: set('if_statement', 'for_statement', 'for_in_statement', 'while_statement', 'do_statement', 'switch_statement', 'try_statement'),
    call: set('call_expression'),
    logical: set('&&', '||', '??'),
    logicalParent: 'binary_expression',
  },
  python: {
    fn: set('function_definition'),
    cls: set('class_definition'),
    decision: set('if_statement', 'elif_clause', 'for_statement', 'while_statement', 'except_clause', 'conditional_expression', 'case_clause', 'if_clause', 'boolean_operator'),
    nest: set('if_statement', 'for_statement', 'while_statement', 'try_statement', 'with_statement', 'match_statement'),
    call: set('call'),
    logical: set(),
    logicalParent: '',
  },
  go: {
    fn: set('function_declaration', 'method_declaration', 'func_literal'),
    cls: set('type_spec'),
    decision: set('if_statement', 'for_statement', 'expression_case', 'type_case', 'communication_case'),
    nest: set('if_statement', 'for_statement', 'expression_switch_statement', 'type_switch_statement', 'select_statement'),
    call: set('call_expression'),
    logical: set('&&', '||'),
    logicalParent: 'binary_expression',
  },
  java: {
    fn: set('method_declaration', 'constructor_declaration', 'compact_constructor_declaration', 'lambda_expression'),
    cls: set('class_declaration', 'interface_declaration', 'enum_declaration', 'record_declaration'),
    decision: set('if_statement', 'for_statement', 'enhanced_for_statement', 'while_statement', 'do_statement', 'catch_clause', 'ternary_expression', 'switch_label'),
    nest: set('if_statement', 'for_statement', 'enhanced_for_statement', 'while_statement', 'do_statement', 'switch_expression', 'switch_statement', 'try_statement', 'try_with_resources_statement'),
    call: set('method_invocation'),
    logical: set('&&', '||'),
    logicalParent: 'binary_expression',
  },
};

const JS_SUITES = set('describe', 'context', 'suite');
const JS_TESTS = set('it', 'test', 'specify', 'bench');
const JAVA_TEST_ANNOTATIONS = set('Test', 'ParameterizedTest', 'RepeatedTest', 'TestFactory', 'TestTemplate');
/** Anonymous callbacks shorter than this fold into their enclosing function. */
const MIN_CALLBACK_LINES = 4;
const MAX_CALLS = 60;

const unquote = (s: string) => s.replace(/^[`'"]|[`'"]$/g, '');
const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

interface Frame {
  sym: SymbolFact | null;
  /** Nesting depth when the frame opened. */
  base: number;
  cc: number;
}

/**
 * One pass over a syntax tree: symbols (functions, methods, classes, tests), imports, calls, cyclomatic complexity
 * and nesting depth. Small anonymous functions fold into the function around them.
 */
export function extractFacts(tree: Tree, family: Family, opts: { isTest: boolean; keepNodes?: boolean }): FileFacts {
  const spec = SPECS[family];
  const symbols: SymbolFact[] = [];
  const imports: ImportFact[] = [];
  const ids = new Set<string>();
  const types: string[] = [];
  const classes: { sym: SymbolFact; methods: number; exported: boolean }[] = [];
  const module: Frame = { sym: null, base: 0, cc: 0 };
  const frames: Frame[] = [module];
  let depth = 0;
  let pkg: string | undefined;
  let maxClassMethods = 0;

  const uniqueId = (base: string) => {
    let id = base || 'anonymous';
    for (let k = 2; ids.has(id); k++) id = `${base}~${k}`;
    ids.add(id);
    return id;
  };

  const addSymbol = (node: SyntaxNode, name: string, kind: SymbolKind, callable: boolean, exported: boolean, params: number, rangeNode = node): SymbolFact => {
    const cls = classes[classes.length - 1];
    const parent = frames[frames.length - 1].sym ?? cls?.sym;
    const qualified = cls && (kind === 'method' || kind === 'constructor') ? `${cls.sym.name}.${name}` : name;
    const sym: SymbolFact = {
      id: uniqueId(qualified),
      name: qualified,
      kind,
      lines: [startLine(rangeNode), Math.max(startLine(rangeNode), endLine(rangeNode))],
      ...(parent ? { parentId: parent.id } : {}),
      complexity: 1,
      maxNesting: 0,
      exported,
      params,
      calls: [],
      callable,
      ...(opts.keepNodes ? { node } : {}),
    };
    symbols.push(sym);
    return sym;
  };

  // ------------------------------------------------------------------ per-family recognisers

  /** Name, kind and export flag of a function-like node; null = fold into the enclosing function. */
  const describeFunction = (n: SyntaxNode): { name: string; kind: SymbolKind; exported: boolean; params: number; range?: SyntaxNode } | null => {
    const inClass = classes.length > 0 && frames[frames.length - 1].sym === classes[classes.length - 1].sym;
    const classExported = classes[classes.length - 1]?.exported ?? false;
    if (family === 'js') {
      const params = field(n, 'parameters')?.namedChildCount ?? (field(n, 'parameter') ? 1 : 0);
      const exportedDecl = (x: SyntaxNode | null) => {
        for (let p = x; p; p = p.parent) {
          if (p.type === 'export_statement') return true;
          if (p.type === 'program' || p.type === 'statement_block' || p.type === 'class_body') return false;
        }
        return false;
      };
      if (n.type === 'method_definition') {
        const name = unquote(field(n, 'name')?.text ?? 'method');
        if (!classes.length) return { name, kind: 'function', exported: false, params };
        return { name, kind: name === 'constructor' ? 'constructor' : 'method', exported: classExported, params };
      }
      const own = field(n, 'name');
      if (own && n.type !== 'arrow_function') return { name: own.text, kind: 'function', exported: exportedDecl(n), params };
      const p = n.parent;
      if (!p) return null;
      if (p.type === 'variable_declarator') return { name: field(p, 'name')?.text ?? 'anonymous', kind: 'function', exported: exportedDecl(p), params };
      if (p.type === 'pair') return { name: unquote(field(p, 'key')?.text ?? 'anonymous'), kind: 'function', exported: false, params };
      if (p.type === 'assignment_expression') {
        const left = field(p, 'left');
        const name = left?.type === 'member_expression' ? (field(left, 'property')?.text ?? left.text) : (left?.text ?? 'anonymous');
        return { name, kind: 'function', exported: /^(module\.)?exports\b/.test(left?.text ?? ''), params };
      }
      if (p.type === 'public_field_definition' || p.type === 'field_definition') {
        const name = (field(p, 'name') ?? field(p, 'property'))?.text ?? 'field';
        return { name, kind: inClass || classes.length ? 'method' : 'function', exported: classExported, params };
      }
      if (p.type === 'export_statement') return { name: 'default', kind: 'function', exported: true, params };
      if (p.type === 'arguments') {
        const call = p.parent;
        const callee = call ? field(call, 'function') : null;
        const base = callee ? calleeBase(callee) : '';
        const first = p.namedChild(0);
        if (opts.isTest && (JS_SUITES.has(base) || JS_TESTS.has(base)) && first && first.id !== n.id) {
          const label = first.type === 'string' || first.type === 'template_string' ? unquote(first.text) : first.text;
          return { name: clip(label), kind: JS_SUITES.has(base) ? 'suite' : 'test', exported: false, params, range: call ?? n };
        }
        if (endLine(n) - startLine(n) + 1 < MIN_CALLBACK_LINES) return null;
        return { name: `${clip(callee?.text ?? 'callback', 40)} callback`, kind: 'function', exported: false, params };
      }
      if (endLine(n) - startLine(n) + 1 < MIN_CALLBACK_LINES) return null;
      return { name: 'anonymous', kind: 'function', exported: false, params };
    }
    if (family === 'python') {
      const name = field(n, 'name')?.text ?? 'function';
      const params = Math.max(0, (field(n, 'parameters')?.namedChildCount ?? 0) - (inClass ? 1 : 0));
      const range = n.parent?.type === 'decorated_definition' ? n.parent : undefined;
      if (opts.isTest && name.startsWith('test')) return { name, kind: 'test', exported: false, params, range };
      if (inClass) return { name, kind: name === '__init__' ? 'constructor' : 'method', exported: classExported && !name.startsWith('_'), params, range };
      return { name, kind: 'function', exported: frames.length === 1 && !name.startsWith('_'), params, range };
    }
    if (family === 'go') {
      const params = countGoParams(field(n, 'parameters'));
      if (n.type === 'function_declaration') {
        const name = field(n, 'name')?.text ?? 'func';
        if (opts.isTest && /^(Test|Benchmark|Fuzz|Example)/.test(name)) return { name, kind: 'test', exported: false, params };
        return { name, kind: 'function', exported: /^[A-Z]/.test(name), params };
      }
      if (n.type === 'method_declaration') {
        const name = field(n, 'name')?.text ?? 'method';
        const recv = field(n, 'receiver')?.text.match(/\*?\s*([A-Za-z_]\w*)(\[[^\]]*\])?\s*\)\s*$/)?.[1];
        return { name: recv ? `${recv}.${name}` : name, kind: 'method', exported: /^[A-Z]/.test(name), params };
      }
      if (endLine(n) - startLine(n) + 1 < MIN_CALLBACK_LINES) return null;
      const p = n.parent;
      const owner = p?.type === 'expression_list' ? p.parent : p;
      if (owner && (owner.type === 'short_var_declaration' || owner.type === 'assignment_statement' || owner.type === 'var_spec')) {
        const left = field(owner, 'left') ?? field(owner, 'name');
        if (left) return { name: left.text.split(',')[0].trim(), kind: 'function', exported: false, params };
      }
      const stmt = p?.parent?.parent;
      const verb = stmt?.type === 'go_statement' ? 'go func' : stmt?.type === 'defer_statement' ? 'defer func' : 'func literal';
      return { name: verb, kind: 'function', exported: false, params };
    }
    // java
    const params = field(n, 'parameters')?.namedChildCount ?? 0;
    if (n.type === 'lambda_expression') {
      if (endLine(n) - startLine(n) + 1 < MIN_CALLBACK_LINES) return null;
      return { name: 'lambda', kind: 'function', exported: false, params };
    }
    const name = field(n, 'name')?.text ?? 'method';
    const mods = named(n).find((c) => c.type === 'modifiers');
    const isPublic = /\bpublic\b/.test(mods?.text ?? '');
    if (opts.isTest && mods && named(mods).some((a) => (a.type === 'marker_annotation' || a.type === 'annotation') && JAVA_TEST_ANNOTATIONS.has(field(a, 'name')?.text ?? ''))) {
      return { name, kind: 'test', exported: false, params };
    }
    return { name, kind: n.type === 'method_declaration' ? 'method' : 'constructor', exported: isPublic && classExported, params };
  };

  const describeClass = (n: SyntaxNode): { name: string; kind: SymbolKind; exported: boolean } | null => {
    if (family === 'go') {
      const t = field(n, 'type');
      if (!t || (t.type !== 'struct_type' && t.type !== 'interface_type')) return null;
      const name = field(n, 'name')?.text ?? 'type';
      return { name, kind: 'class', exported: /^[A-Z]/.test(name) };
    }
    const name = field(n, 'name')?.text ?? 'class';
    if (family === 'python') {
      return { name, kind: opts.isTest && name.startsWith('Test') ? 'suite' : 'class', exported: frames.length === 1 && !name.startsWith('_') };
    }
    if (family === 'java') {
      const mods = named(n).find((c) => c.type === 'modifiers');
      return { name, kind: opts.isTest ? 'suite' : 'class', exported: /\bpublic\b/.test(mods?.text ?? '') };
    }
    let exported = false;
    for (let p = n.parent; p && p.type !== 'program'; p = p.parent) if (p.type === 'export_statement') exported = true;
    return { name, kind: 'class', exported };
  };

  const recordImport = (n: SyntaxNode) => {
    const line = startLine(n);
    if (family === 'js') {
      if (n.type === 'import_statement' || n.type === 'export_statement') {
        const src = field(n, 'source');
        if (!src) return;
        const names: string[] = [];
        const clause = named(n).find((c) => c.type === 'import_clause');
        if (clause) {
          for (const c of named(clause)) {
            if (c.type === 'identifier') names.push(c.text);
            else if (c.type === 'namespace_import') names.push(...named(c).map((x) => x.text));
            else if (c.type === 'named_imports') for (const s of named(c)) if (s.type === 'import_specifier') names.push((field(s, 'alias') ?? field(s, 'name'))?.text ?? '');
          }
        }
        imports.push({ spec: unquote(src.text), line, names: names.filter(Boolean) });
        return;
      }
      // require('x') / import('x')
      const fn = field(n, 'function');
      if (!fn || (fn.text !== 'require' && fn.type !== 'import')) return;
      const arg = field(n, 'arguments')?.namedChild(0);
      if (!arg || arg.type !== 'string') return;
      const names: string[] = [];
      const decl = n.parent?.type === 'variable_declarator' ? n.parent : n.parent?.type === 'await_expression' && n.parent.parent?.type === 'variable_declarator' ? n.parent.parent : null;
      const target = decl ? field(decl, 'name') : null;
      if (target?.type === 'identifier') names.push(target.text);
      else if (target?.type === 'object_pattern') for (const c of named(target)) names.push((field(c, 'value') ?? c).text);
      imports.push({ spec: unquote(arg.text), line, names });
      return;
    }
    if (family === 'python') {
      if (n.type === 'import_statement') {
        for (const c of named(n)) {
          if (c.type === 'dotted_name') imports.push({ spec: c.text, line, names: [c.text.split('.')[0]] });
          else if (c.type === 'aliased_import') imports.push({ spec: field(c, 'name')?.text ?? '', line, names: [field(c, 'alias')?.text ?? ''] });
        }
        return;
      }
      const mod = field(n, 'module_name');
      if (!mod) return;
      const names: string[] = [];
      const members: string[] = [];
      for (const c of n.childrenForFieldName('name')) {
        if (!c) continue;
        if (c.type === 'aliased_import') {
          members.push(field(c, 'name')?.text ?? '');
          names.push(field(c, 'alias')?.text ?? '');
        } else {
          members.push(c.text);
          names.push(c.text);
        }
      }
      const wildcard = named(n).some((c) => c.type === 'wildcard_import');
      imports.push({ spec: mod.text, line, names, members, ...(wildcard ? { wildcard } : {}) });
      return;
    }
    if (family === 'go') {
      const path = field(n, 'path');
      if (!path) return;
      const spec = unquote(path.text);
      const alias = field(n, 'name')?.text;
      imports.push({ spec, line, names: [alias && alias !== '.' && alias !== '_' ? alias : spec.slice(spec.lastIndexOf('/') + 1)], ...(alias === '.' ? { wildcard: true } : {}) });
      return;
    }
    const text = n.text.replace(/^import\s+(static\s+)?/, '').replace(/;\s*$/, '').replace(/\s+/g, '');
    const wildcard = text.endsWith('.*');
    const spec = wildcard ? text.slice(0, -2) : text;
    imports.push({ spec, line, names: wildcard ? [] : [spec.slice(spec.lastIndexOf('.') + 1)], ...(wildcard ? { wildcard } : {}), ...(/^import\s+static\b/.test(n.text) ? { members: [spec.slice(spec.lastIndexOf('.') + 1)] } : {}) });
  };

  const recordCall = (n: SyntaxNode) => {
    const frame = frames[frames.length - 1];
    if (!frame.sym || frame.sym.calls.length >= MAX_CALLS) return;
    const fn = family === 'java' ? n : field(n, 'function');
    if (!fn) return;
    let name = '';
    let object: string | undefined;
    if (family === 'java') {
      name = field(n, 'name')?.text ?? '';
      object = field(n, 'object')?.text;
    } else if (fn.type === 'identifier') name = fn.text;
    else if (fn.type === 'member_expression') {
      name = field(fn, 'property')?.text ?? '';
      object = field(fn, 'object')?.text;
    } else if (fn.type === 'attribute') {
      name = field(fn, 'attribute')?.text ?? '';
      object = field(fn, 'object')?.text;
    } else if (fn.type === 'selector_expression') {
      name = field(fn, 'field')?.text ?? '';
      object = field(fn, 'operand')?.text;
    }
    if (!name) return;
    frame.sym.calls.push({ name, ...(object && object.length <= 40 ? { object } : {}), line: startLine(n) });
  };

  // ------------------------------------------------------------------ the walk

  const enter = (type: string, isNamed: boolean, cursorNode: () => SyntaxNode): (() => void) | null => {
    const frame = frames[frames.length - 1];
    const parentType = types[types.length - 2];
    // keyword tokens share names with node types (`class`, `function`): only operators matter among them
    if (!isNamed) {
      if (spec.logical.has(type) && parentType === spec.logicalParent) frame.cc++;
      return null;
    }
    if (spec.decision.has(type)) {
      if (!(type === 'switch_label' && !/^case\b/.test(cursorNode().text))) frame.cc++;
    }

    let closeNest: (() => void) | null = null;
    if (spec.nest.has(type) && !(type === 'if_statement' && (parentType === 'else_clause' || parentType === 'if_statement'))) {
      depth++;
      const sym = frame.sym;
      if (sym) sym.maxNesting = Math.max(sym.maxNesting, depth - frame.base);
      closeNest = () => {
        depth--;
      };
    }

    if (spec.fn.has(type)) {
      const node = cursorNode();
      const d = describeFunction(node);
      if (d) {
        const sym = addSymbol(node, d.name, d.kind, true, d.exported, d.params, d.range ?? node);
        const cls = classes[classes.length - 1];
        if (cls && (d.kind === 'method' || d.kind === 'constructor')) cls.methods++;
        const f: Frame = { sym, base: depth, cc: 1 };
        frames.push(f);
        return () => {
          frames.pop();
          sym.complexity = f.cc;
          closeNest?.();
        };
      }
    } else if (spec.cls.has(type)) {
      const node = cursorNode();
      const d = describeClass(node);
      if (d) {
        const range = family === 'python' && node.parent?.type === 'decorated_definition' ? node.parent : family === 'go' ? (node.parent ?? node) : node;
        const sym = addSymbol(node, d.name, d.kind, false, d.exported, 0, range);
        const entry = { sym, methods: 0, exported: d.exported };
        classes.push(entry);
        const f: Frame = { sym, base: depth, cc: 0 };
        frames.push(f);
        return () => {
          frames.pop();
          classes.pop();
          maxClassMethods = Math.max(maxClassMethods, entry.methods);
          frame.cc += f.cc; // field initialisers etc. count for the enclosing scope
          closeNest?.();
        };
      }
    } else if (spec.call.has(type)) {
      const node = cursorNode();
      recordCall(node);
      if (family === 'js') recordImport(node);
    } else if (
      (family === 'js' && (type === 'import_statement' || (type === 'export_statement' && parentType === 'program'))) ||
      (family === 'python' && (type === 'import_statement' || type === 'import_from_statement')) ||
      (family === 'go' && type === 'import_spec') ||
      (family === 'java' && type === 'import_declaration')
    ) {
      recordImport(cursorNode());
    } else if (type === 'package_declaration' && family === 'java') {
      pkg = named(cursorNode()).find((c) => c.type === 'scoped_identifier' || c.type === 'identifier')?.text;
    } else if (type === 'package_clause' && family === 'go') {
      pkg = named(cursorNode())[0]?.text;
    }
    return closeNest;
  };

  const cursor = tree.walk();
  let parseErrors = false;
  const walk = () => {
    const type = cursor.nodeType;
    if (type === 'ERROR') parseErrors = true;
    types.push(type);
    const close = enter(type, cursor.nodeIsNamed, () => cursor.currentNode);
    if (cursor.gotoFirstChild()) {
      do walk();
      while (cursor.gotoNextSibling());
      cursor.gotoParent();
    }
    close?.();
    types.pop();
  };
  try {
    walk();
  } finally {
    cursor.delete();
  }

  // Go methods live outside their struct: attach them to a struct declared in the same file
  if (family === 'go') {
    const structs = new Map(symbols.filter((s) => s.kind === 'class').map((s) => [s.name, s]));
    for (const s of symbols) {
      const owner = s.kind === 'method' && !s.parentId ? structs.get(s.name.slice(0, s.name.indexOf('.'))) : undefined;
      if (owner) s.parentId = owner.id;
    }
  }

  // classes: complexity = sum of their methods; file totals
  const byId = new Map(symbols.map((s) => [s.id, s]));
  for (const s of symbols) if (s.kind === 'class' || s.kind === 'suite') s.complexity = 0;
  let complexity = module.cc;
  let maxFn = 0;
  let longFunctions = 0;
  let deepNesting = 0;
  let manyParams = 0;
  for (const s of symbols) {
    if (!s.callable) continue;
    complexity += s.complexity;
    maxFn = Math.max(maxFn, s.complexity);
    if (s.lines[1] - s.lines[0] + 1 > 80) longFunctions++;
    if (s.maxNesting >= 5) deepNesting++;
    if (s.params > 6) manyParams++;
    for (let p = s.parentId ? byId.get(s.parentId) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (p.kind === 'class' || p.kind === 'suite') {
        p.complexity += s.complexity;
        break;
      }
    }
  }
  for (const s of symbols) if ((s.kind === 'class' || s.kind === 'suite') && s.complexity === 0) s.complexity = 1;
  return {
    imports,
    symbols,
    complexity: Math.max(1, complexity),
    maxFunctionComplexity: maxFn,
    longFunctions,
    deepNesting,
    manyParams,
    maxClassMethods,
    ...(pkg ? { pkg } : {}),
    parseErrors,
  };
}

/** `describe.skip(...)` → describe, `it.each([...])(...)` → it, `test` → test. */
function calleeBase(callee: SyntaxNode): string {
  let c: SyntaxNode | null = callee;
  while (c) {
    if (c.type === 'identifier') return c.text;
    if (c.type === 'member_expression') c = field(c, 'object');
    else if (c.type === 'call_expression') c = field(c, 'function');
    else return '';
  }
  return '';
}

function countGoParams(list: SyntaxNode | null): number {
  if (!list) return 0;
  let n = 0;
  for (const p of named(list)) {
    const names = p.childrenForFieldName('name').filter(Boolean).length;
    n += Math.max(1, names);
  }
  return n;
}
