import { z } from 'zod';

/**
 * CityModel contract v1.3.
 *
 * The backend (GitHub ingestion + analysis) produces a CityModel JSON document and the UI engine renders it.
 * The backend only sends raw metrics; every visual (building type, level, debt condition, exposure, layout)
 * is derived by the engine. See docs/visual-language.md and docs/contract.md.
 *
 * 1.1 adds optional per-file `symbols` (building facades) and the separate FileDetail document (building
 * interiors: control flow, per-line coverage, blame and issues). 1.2 adds `repo.puzzlesUrl` and the PuzzleSet
 * document (training mode, see puzzle.ts). 1.3 adds the optional per-file `lineCount` (real source files have blank
 * and comment lines, so symbol line numbers can exceed `loc`). Older 1.x documents remain valid.
 */
export const SCHEMA_VERSION = '1.3';

const isoDate = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), { message: 'Expected an ISO-8601 date string' });

const unit = z.number().min(0).max(1);
const severity = z.number().min(0).max(100);

export const FILE_ROLES = [
  'entry',
  'source',
  'test',
  'config',
  'docs',
  'asset',
  'build',
  'manifest',
  'vendored',
  'generated',
] as const;
export const FileRoleSchema = z.enum(FILE_ROLES);

export const DEBT_KINDS = [
  'complexity',
  'duplication',
  'todos',
  'lint',
  'outdatedDeps',
  'missingTests',
  'smells',
] as const;

/** Each component is a 0-100 severity for that kind of debt. */
export const DebtBreakdownSchema = z.object({
  complexity: severity,
  duplication: severity,
  todos: severity,
  lint: severity,
  outdatedDeps: severity,
  missingTests: severity,
  smells: severity,
});

export const DebtSchema = z.object({
  /** Overall technical debt, 0 (pristine) to 100 (critical). */
  score: severity,
  breakdown: DebtBreakdownSchema,
});

export const RepoInfoSchema = z.object({
  owner: z.string().min(1),
  name: z.string().min(1),
  url: z.string().optional(),
  defaultBranch: z.string().default('main'),
  headSha: z.string().optional(),
  generatedAt: isoDate,
  /** Bytes per language, as returned by GET /repos/{owner}/{repo}/languages. */
  languages: z.record(z.string(), z.number().min(0)).default({}),
  /**
   * URL template for per-file line-level detail (a FileDetail document), fetched when a building is entered.
   * Placeholders: {id} (file id) and {path} (URL-encoded repo path), e.g. "https://api.example/files/{id}/detail".
   */
  detailUrl: z.string().optional(),
  /** URL of a PuzzleSet document (training puzzles mined from this repository's history). */
  puzzlesUrl: z.string().optional(),
  /** True when the model was produced by the mock generator: the engine may synthesize FileDetail documents. */
  synthetic: z.boolean().optional(),
});

export const ContributorSchema = z.object({
  id: z.string().min(1),
  login: z.string().min(1),
  name: z.string().optional(),
  avatarUrl: z.string().optional(),
  /** Optional banner colour (#rrggbb). The engine assigns one when absent. */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});

export const TreeNodeSchema = z.object({
  id: z.string().min(1),
  parentId: z.string().nullable(),
  /** Repository-relative POSIX path, e.g. "packages/ui/src/Button.tsx". The root dir has path "". */
  path: z.string(),
  name: z.string(),
  kind: z.enum(['dir', 'file']),
});

export const AuthorShareSchema = z.object({
  contributorId: z.string().min(1),
  /** Share of the file's surviving lines (or commits) attributed to this contributor, 0..1. */
  share: unit,
});

export const SYMBOL_KINDS = ['function', 'method', 'constructor', 'class', 'test', 'suite'] as const;
export const SymbolKindSchema = z.enum(SYMBOL_KINDS);

const lineRange = z.tuple([z.number().int().min(1), z.number().int().min(1)]);

/**
 * A function / method / class inside a file (from tree-sitter or a language server). Optional and lightweight:
 * it drives the building facades (one floor per function). Control flow and per-line data live in FileDetail.
 */
export const SymbolSummarySchema = z.object({
  /** Unique within the file; FileDetail.symbols refer to it. */
  id: z.string().min(1),
  name: z.string(),
  kind: SymbolKindSchema,
  /** 1-based inclusive line range. */
  lines: lineRange,
  /** Enclosing symbol (e.g. the class of a method, the suite of a test). */
  parentId: z.string().optional(),
  complexity: z.number().min(0).default(1),
  maxNesting: z.number().int().min(0).default(0),
  exported: z.boolean().default(false),
  /** Line coverage of the symbol 0..1, null/absent when unknown. */
  coverage: unit.nullable().optional(),
  lintIssues: z.number().int().min(0).default(0),
  todos: z.number().int().min(0).default(0),
  lastModifiedAt: isoDate.optional(),
  /** No callers anywhere in the repository (dead-code candidate). */
  unused: z.boolean().optional(),
});

export const FileMetricsSchema = z.object({
  /** Must match a TreeNode id with kind "file". */
  id: z.string().min(1),
  loc: z.number().int().min(0),
  /**
   * Optional (contract 1.3): total lines including blanks and comments. Symbol line ranges refer to it; defaults to
   * `loc` (mock data has no blank lines).
   */
  lineCount: z.number().int().min(0).optional(),
  /** Cyclomatic (or cognitive) complexity summed over the file. */
  complexity: z.number().min(0),
  language: z.string().default('Other'),
  /** Optional: the engine classifies the role from the path when omitted. */
  role: FileRoleSchema.optional(),
  vendored: z.boolean().optional(),
  generated: z.boolean().optional(),
  createdAt: isoDate,
  lastModifiedAt: isoDate,
  commitCount: z.number().int().min(0),
  /** Lines added + deleted in the last 30 / 90 days. */
  churn30: z.number().min(0).default(0),
  churn90: z.number().min(0).default(0),
  authors: z.array(AuthorShareSchema).default([]),
  /** Line coverage 0..1, or null/absent when unknown. */
  coverage: unit.nullable().optional(),
  debt: DebtSchema,
  /** Optional (contract 1.1): functions/classes in the file, any order. */
  symbols: z.array(SymbolSummarySchema).optional(),
});

export const EDGE_KINDS = ['import', 'test', 'runtime'] as const;
export const EdgeSchema = z.object({
  /** Dependent file id (the importer / the test). */
  from: z.string().min(1),
  /** Dependency file id (the imported module / the code under test). */
  to: z.string().min(1),
  kind: z.enum(EDGE_KINDS),
  weight: z.number().positive().default(1),
});

export const HistoryCommitSchema = z.object({
  sha: z.string().min(1),
  time: isoDate,
  authorId: z.string().min(1),
  message: z.string().optional(),
});

/** Full state of one file at a keyframe. */
export const FileStateSchema = z.object({
  id: z.string().min(1),
  /** Required when the file no longer exists at HEAD (not present in `nodes`). */
  path: z.string().optional(),
  loc: z.number().int().min(0),
  complexity: z.number().min(0),
  debt: severity,
  coverage: unit.nullable().optional(),
  commitCount: z.number().int().min(0).optional(),
});

export const KeyframeSchema = z.object({
  /** Index into history.commits. The keyframe describes the state right after that commit. */
  commitIndex: z.number().int().min(0),
  files: z.array(FileStateSchema),
});

export const FileChangeSchema = z.object({
  id: z.string().min(1),
  op: z.enum(['add', 'modify', 'delete']),
  /** Required for "add" when the file no longer exists at HEAD. */
  path: z.string().optional(),
  loc: z.number().int().min(0).optional(),
  complexity: z.number().min(0).optional(),
  debt: severity.optional(),
  coverage: unit.nullable().optional(),
});

export const DeltaSchema = z.object({
  commitIndex: z.number().int().min(0),
  changes: z.array(FileChangeSchema),
});

export const HistorySchema = z.object({
  /** Chronological (oldest first). */
  commits: z.array(HistoryCommitSchema),
  keyframes: z.array(KeyframeSchema).default([]),
  deltas: z.array(DeltaSchema).default([]),
});

export const PullRequestSchema = z.object({
  number: z.number().int(),
  title: z.string(),
  authorId: z.string().min(1),
  url: z.string().optional(),
  state: z.enum(['open', 'draft']).default('open'),
  fileIds: z.array(z.string()),
});

export const ActivitySchema = z.object({
  pullRequests: z.array(PullRequestSchema).default([]),
});

export const CityModelSchema = z.object({
  schemaVersion: z.string().regex(/^1\.\d+$/, 'Unsupported schemaVersion (engine supports 1.x)'),
  repo: RepoInfoSchema,
  contributors: z.array(ContributorSchema),
  nodes: z.array(TreeNodeSchema),
  files: z.array(FileMetricsSchema),
  edges: z.array(EdgeSchema).default([]),
  history: HistorySchema.optional(),
  activity: ActivitySchema.optional(),
});

// ------------------------------------------------------------------------------------------------ FileDetail (1.1)

export const CFG_NODE_KINDS = ['entry', 'exit', 'block', 'branch', 'switch', 'loop', 'try', 'catch', 'finally', 'return', 'throw', 'await', 'call'] as const;
export const CFG_EDGE_KINDS = ['next', 'true', 'false', 'case', 'loop', 'back', 'exception', 'return'] as const;

/** A basic block / control structure of a function (from tree-sitter or a compiler CFG). */
export const CfgNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(CFG_NODE_KINDS),
  /** 1-based inclusive line range; entry/exit usually point at the signature / closing line. */
  lines: lineRange,
  label: z.string().optional(),
  /** Executions recorded by the test run (absent when unknown). */
  hits: z.number().int().min(0).optional(),
  /** Statically unreachable. */
  dead: z.boolean().optional(),
});

export const CfgEdgeSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  kind: z.enum(CFG_EDGE_KINDS).default('next'),
  hits: z.number().int().min(0).optional(),
});

export const CallSiteSchema = z.object({
  line: z.number().int().min(1),
  /** Callee symbol id in the same file … */
  symbolId: z.string().optional(),
  /** … or an external callee. */
  external: z.object({ name: z.string(), path: z.string().optional(), fileId: z.string().optional() }).optional(),
});

export const SymbolDetailSchema = z.object({
  /** Matches SymbolSummary.id of the file. */
  id: z.string().min(1),
  cfg: z.object({ nodes: z.array(CfgNodeSchema), edges: z.array(CfgEdgeSchema).default([]) }).optional(),
  calls: z.array(CallSiteSchema).default([]),
});

export const LineIssueSchema = z.object({
  line: z.number().int().min(1),
  kind: z.enum(['lint', 'todo', 'warning', 'error']),
  message: z.string(),
  rule: z.string().optional(),
});

/**
 * Line-level detail of one file, fetched on demand (GET repo.detailUrl) when the user enters a building.
 * Per-line arrays are indexed by line - 1 and must have `lineCount` entries.
 */
export const FileDetailSchema = z.object({
  schemaVersion: z.string().regex(/^1\.\d+$/, 'Unsupported schemaVersion (engine supports 1.x)'),
  fileId: z.string().min(1),
  path: z.string().optional(),
  language: z.string().optional(),
  lineCount: z.number().int().min(0),
  /** Source text, one entry per line (optional: a backend may withhold source). */
  source: z.array(z.string()).optional(),
  /** Hit count per line; null = not executable (blank, comment, brace). */
  coverage: z.array(z.number().int().min(0).nullable()).optional(),
  /** Days since each line was last changed (git blame); null = unknown. */
  blameAgeDays: z.array(z.number().min(0).nullable()).optional(),
  /** Contributor id of each line's last change (git blame); null = unknown. */
  blameAuthor: z.array(z.string().nullable()).optional(),
  issues: z.array(LineIssueSchema).default([]),
  /** Symbols with control flow. When absent, the engine uses the CityModel symbols without control flow. */
  symbols: z.array(SymbolSummarySchema.partial({ name: true, kind: true }).extend(SymbolDetailSchema.shape)).default([]),
});

export type FileRole = z.infer<typeof FileRoleSchema>;
export type DebtKind = (typeof DEBT_KINDS)[number];
export type DebtBreakdown = z.infer<typeof DebtBreakdownSchema>;
export type Debt = z.infer<typeof DebtSchema>;
export type RepoInfo = z.infer<typeof RepoInfoSchema>;
export type Contributor = z.infer<typeof ContributorSchema>;
export type TreeNode = z.infer<typeof TreeNodeSchema>;
export type AuthorShare = z.infer<typeof AuthorShareSchema>;
export type FileMetrics = z.infer<typeof FileMetricsSchema>;
export type EdgeKind = (typeof EDGE_KINDS)[number];
export type Edge = z.infer<typeof EdgeSchema>;
export type HistoryCommit = z.infer<typeof HistoryCommitSchema>;
export type FileState = z.infer<typeof FileStateSchema>;
export type Keyframe = z.infer<typeof KeyframeSchema>;
export type FileChange = z.infer<typeof FileChangeSchema>;
export type Delta = z.infer<typeof DeltaSchema>;
export type History = z.infer<typeof HistorySchema>;
export type PullRequest = z.infer<typeof PullRequestSchema>;
export type Activity = z.infer<typeof ActivitySchema>;
export type CityModel = z.infer<typeof CityModelSchema>;
/** Shape accepted before defaults are applied (what a backend may send). */
export type CityModelInput = z.input<typeof CityModelSchema>;
export type SymbolKind = z.infer<typeof SymbolKindSchema>;
export type SymbolSummary = z.infer<typeof SymbolSummarySchema>;
export type CfgNodeKind = (typeof CFG_NODE_KINDS)[number];
export type CfgEdgeKind = (typeof CFG_EDGE_KINDS)[number];
export type CfgNode = z.infer<typeof CfgNodeSchema>;
export type CfgEdge = z.infer<typeof CfgEdgeSchema>;
export type CallSite = z.infer<typeof CallSiteSchema>;
export type LineIssue = z.infer<typeof LineIssueSchema>;
export type FileDetail = z.infer<typeof FileDetailSchema>;
export type FileDetailSymbol = FileDetail['symbols'][number];
export type FileDetailInput = z.input<typeof FileDetailSchema>;
