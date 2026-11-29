import runtimeUrl from 'web-tree-sitter/tree-sitter.wasm?url';
import javascriptUrl from '@vscode/tree-sitter-wasm/wasm/tree-sitter-javascript.wasm?url';
import typescriptUrl from '@vscode/tree-sitter-wasm/wasm/tree-sitter-typescript.wasm?url';
import tsxUrl from '@vscode/tree-sitter-wasm/wasm/tree-sitter-tsx.wasm?url';
import pythonUrl from '@vscode/tree-sitter-wasm/wasm/tree-sitter-python.wasm?url';
import goUrl from '@vscode/tree-sitter-wasm/wasm/tree-sitter-go.wasm?url';
import javaUrl from '@vscode/tree-sitter-wasm/wasm/tree-sitter-java.wasm?url';
import type { GrammarId } from './languages';
import type { GrammarLoader } from './parser';

const URLS: Record<GrammarId, string> = {
  javascript: javascriptUrl,
  typescript: typescriptUrl,
  tsx: tsxUrl,
  python: pythonUrl,
  go: goUrl,
  java: javaUrl,
};

const absolute = (url: string) => new URL(url, self.location.href).href;

/** Grammar files bundled by Vite (fetched on first use). */
export const browserGrammarLoader: GrammarLoader = {
  locateRuntime: () => absolute(runtimeUrl),
  grammar: (id) => absolute(URLS[id]),
};
