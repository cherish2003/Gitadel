import { Language, Parser, type Node as SyntaxNode, type Tree } from 'web-tree-sitter';
import { GRAMMARS, type GrammarId } from './languages';

export type { SyntaxNode, Tree };

/**
 * Where the WebAssembly files live. The analyzer itself is environment-agnostic: Node passes file paths, the browser
 * passes URLs (Vite `?url` imports), tests may pass bytes. Grammars come from @vscode/tree-sitter-wasm (built with
 * tree-sitter 0.25), the runtime from web-tree-sitter 0.25 (an ES module that also works inside Web Workers).
 */
export interface GrammarLoader {
  /** Resolves the runtime file (tree-sitter.wasm); omit to use the runtime's default lookup (Node). */
  locateRuntime?: (file: string, folder: string) => string;
  /** Path, URL or bytes of tree-sitter-<id>.wasm. */
  grammar(id: GrammarId): string | Uint8Array | Promise<string | Uint8Array>;
}

let runtime: Promise<void> | null = null;

/** Parsers for every grammar, created once per loader. Parsing is synchronous once the pool is ready. */
export class ParserPool {
  private readonly parsers = new Map<GrammarId, Parser>();

  private constructor(private readonly languages: Map<GrammarId, Language>) {}

  /** Loads the runtime and the requested grammars (all of them by default). */
  static async create(loader: GrammarLoader, grammars: readonly GrammarId[] = GRAMMARS): Promise<ParserPool> {
    runtime ??= Parser.init(loader.locateRuntime ? { locateFile: loader.locateRuntime } : undefined).catch((err: unknown) => {
      runtime = null;
      throw err;
    });
    await runtime;
    const languages = new Map<GrammarId, Language>();
    await Promise.all(
      grammars.map(async (id) => {
        languages.set(id, await Language.load(await loader.grammar(id)));
      }),
    );
    return new ParserPool(languages);
  }

  has(id: GrammarId): boolean {
    return this.languages.has(id);
  }

  /** Parses source text; the caller must `delete()` the tree when done (it lives in WebAssembly memory). */
  parse(id: GrammarId, text: string): Tree | null {
    let parser = this.parsers.get(id);
    if (!parser) {
      const lang = this.languages.get(id);
      if (!lang) return null;
      parser = new Parser();
      parser.setLanguage(lang);
      this.parsers.set(id, parser);
    }
    return parser.parse(text);
  }

  dispose() {
    for (const p of this.parsers.values()) p.delete();
    this.parsers.clear();
  }
}

/** 1-based line of a node's first / last character. */
export const startLine = (n: SyntaxNode) => n.startPosition.row + 1;
export const endLine = (n: SyntaxNode) => n.endPosition.row + 1;

export function field(n: SyntaxNode, name: string): SyntaxNode | null {
  return n.childForFieldName(name);
}

/** Named children without the null holes of the binding. */
export function named(n: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  const count = n.namedChildCount;
  for (let i = 0; i < count; i++) {
    const c = n.namedChild(i);
    if (c) out.push(c);
  }
  return out;
}

export function children(n: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = [];
  const count = n.childCount;
  for (let i = 0; i < count; i++) {
    const c = n.child(i);
    if (c) out.push(c);
  }
  return out;
}
