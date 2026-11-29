import { createRequire } from 'node:module';
import { ParserPool, type GrammarLoader } from '../src/analyzer';

const require = createRequire(import.meta.url);

/** Grammar files straight from node_modules. */
export const nodeGrammarLoader: GrammarLoader = {
  grammar: (id) => require.resolve(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${id}.wasm`),
};

let pool: Promise<ParserPool> | null = null;

/** One parser pool per process. */
export function parsers(): Promise<ParserPool> {
  pool ??= ParserPool.create(nodeGrammarLoader);
  return pool;
}
