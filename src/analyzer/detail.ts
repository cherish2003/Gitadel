import { SCHEMA_VERSION, type CallSite, type FileDetailInput, type LineIssue } from '../contract';
import { buildCfg } from './cfg';
import { extractFacts, type SymbolFact } from './extract';
import { familyOf, languageOf } from './languages';
import { lineFacts, splitLines } from './metrics';
import type { ParserPool } from './parser';
import { classifyRole } from '../shared/file-role';

export interface DetailInput {
  fileId: string;
  path: string;
  text: string;
  parsers: ParserPool | null;
  /** Import specifier → repository paths (from the analysis index), to link calls into other buildings. */
  imports?: Record<string, string[]>;
  idOfPath?: (path: string) => string;
}

const MAX_LINES = 40_000;
const MAX_CALLS = 40;

/**
 * Line-level detail of one file (contract FileDetail): source, TODO and heuristic lint issues, and every function
 * with its control-flow graph and the calls it makes. Coverage and blame are not known from source alone.
 */
export function buildFileDetail(input: DetailInput): FileDetailInput {
  const spec = languageOf(input.path);
  const isTest = classifyRole(input.path, spec.name) === 'test';
  let lines = splitLines(input.text);
  if (lines.length > MAX_LINES) lines = lines.slice(0, MAX_LINES);
  const lf = lineFacts(lines, spec, isTest);
  const issues: LineIssue[] = lf.issues.map((x) => ({ line: x.line, kind: x.kind, message: x.message, ...(x.rule ? { rule: x.rule } : {}) }));
  const detail: FileDetailInput = {
    schemaVersion: SCHEMA_VERSION,
    fileId: input.fileId,
    path: input.path,
    language: spec.name,
    lineCount: lines.length,
    source: lines,
    issues,
    symbols: [],
  };
  if (!spec.grammar || !input.parsers?.has(spec.grammar)) return detail;
  const tree = input.parsers.parse(spec.grammar, lines.join('\n'));
  if (!tree) return detail;
  try {
    const family = familyOf(spec.grammar);
    const facts = extractFacts(tree, family, { isTest, keepNodes: true });
    const importedBy = new Map<string, string>();
    for (const imp of facts.imports) for (const n of imp.names) importedBy.set(n, imp.spec);
    const inRange = (s: SymbolFact) => (x: { line: number }) => x.line >= s.lines[0] && x.line <= s.lines[1];

    const callsOf = (s: SymbolFact): CallSite[] => {
      const out: CallSite[] = [];
      const seen = new Set<string>();
      for (const c of s.calls) {
        if (out.length >= MAX_CALLS) break;
        let site: CallSite | null = null;
        const local = !c.object || c.object === 'this' || c.object === 'self' || c.object === 'cls';
        if (local) {
          const owner = s.parentId;
          const target =
            facts.symbols.find((t) => t.callable && t.parentId === owner && (t.name === c.name || t.name.endsWith(`.${c.name}`)) && t.id !== s.id) ??
            facts.symbols.find((t) => t.callable && (t.name === c.name || t.name.endsWith(`.${c.name}`)) && t.id !== s.id);
          if (target) site = { line: c.line, symbolId: target.id };
        }
        if (!site) {
          const spec = (c.object && importedBy.get(c.object)) ?? (local ? importedBy.get(c.name) : undefined);
          if (spec !== undefined) {
            const path = input.imports?.[spec]?.[0];
            const name = c.object && !local ? `${c.object}.${c.name}` : c.name;
            site = { line: c.line, external: { name, ...(path ? { path } : { path: spec }), ...(path && input.idOfPath ? { fileId: input.idOfPath(path) } : {}) } };
          }
        }
        if (!site) continue;
        const key = `${site.line}:${site.symbolId ?? site.external?.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(site);
      }
      return out;
    };

    detail.symbols = facts.symbols.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      lines: s.lines,
      ...(s.parentId ? { parentId: s.parentId } : {}),
      complexity: s.complexity,
      maxNesting: s.maxNesting,
      exported: s.exported,
      lintIssues: lf.issues.filter((x) => x.kind === 'lint').filter(inRange(s)).length,
      todos: lf.issues.filter((x) => x.kind === 'todo').filter(inRange(s)).length,
      ...(s.callable && s.node ? { cfg: buildCfg(s.node, family, s.name) } : {}),
      calls: callsOf(s),
    }));
  } finally {
    tree.delete();
  }
  return detail;
}
