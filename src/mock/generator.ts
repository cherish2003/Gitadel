import {
  SCHEMA_VERSION,
  type CityModel,
  type Contributor,
  type DebtBreakdown,
  type Delta,
  type Edge,
  type FileChange,
  type FileMetrics,
  type FileRole,
  type FileState,
  type HistoryCommit,
  type Keyframe,
  type PullRequest,
  type TreeNode,
} from '../contract';
import { Rng, hashString } from '../shared/random';
import { makeSymbols } from './symbols';
import { ADJECTIVES, ANIMALS, NOUNS, PR_VERBS } from './words';

export type MockPreset = 'small' | 'medium' | 'large';

export interface MockOptions {
  preset?: MockPreset;
  seed?: number;
  /** Override the preset's approximate file count. */
  files?: number;
  /** Emit commit history (keyframes + deltas). Default true. */
  history?: boolean;
  /** Emit per-file functions/classes (contract 1.1). Default true. */
  symbols?: boolean;
  /** Reference "now" so output is fully deterministic. */
  now?: string;
}

interface PresetConfig {
  name: string;
  files: number;
  contributors: number;
  years: number;
  commitsPerYear: number;
  keyframes: number;
  pullRequests: number;
}

export const PRESETS: Record<MockPreset, PresetConfig> = {
  small: { name: 'pixel-garden', files: 500, contributors: 9, years: 1.5, commitsPerYear: 700, keyframes: 6, pullRequests: 6 },
  medium: { name: 'acme-platform', files: 10_000, contributors: 70, years: 4, commitsPerYear: 1500, keyframes: 6, pullRequests: 30 },
  large: { name: 'megacorp-monorepo', files: 60_000, contributors: 380, years: 8, commitsPerYear: 2200, keyframes: 3, pullRequests: 90 },
};

const DAY = 86_400_000;

type UnitKind =
  | 'ts-app'
  | 'ts-lib'
  | 'go-svc'
  | 'py-svc'
  | 'java-svc'
  | 'rust-crate'
  | 'docs'
  | 'infra'
  | 'tools'
  | 'vendor'
  | 'proto'
  | 'ci'
  | 'e2e'
  | 'root';

interface Unit {
  root: string;
  kind: UnitKind;
  weight: number;
  budget: number;
  testCulture: number;
  messiness: number;
  staleness: number;
  dupCulture: number;
  hot: number;
  start: number;
  owners: number[];
  core: boolean;
  legacy: boolean;
  files: number[];
}

interface GenFile {
  path: string;
  dir: string;
  role: FileRole;
  language: string;
  unit: number;
  ghost: boolean;
  vendored: boolean;
  generated: boolean;
  testOf: number;
  godFile: boolean;
  loc: number;
  complexity: number;
  coverage: number | null;
  breakdown: DebtBreakdown;
  debt: number;
  authors: { c: number; share: number }[];
  /** Commit indices of events, ascending; last one is "delete" for ghosts. */
  events: number[];
  states: { loc: number; complexity: number; debt: number; coverage: number | null }[];
  churn30: number;
  churn90: number;
}

const pascal = (s: string) => s.replace(/(^|[-_ ])(\w)/g, (_, __, c: string) => c.toUpperCase());
const camel = (s: string) => {
  const p = pascal(s);
  return p.charAt(0).toLowerCase() + p.slice(1);
};
const snake = (s: string) => s.replace(/-/g, '_');
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sat = (v: number) => clamp(v, 0, 1);

/** Generates a realistic, fully self-consistent CityModel for a fictional repository. */
export function generateMockCity(opts: MockOptions = {}): CityModel {
  const preset = PRESETS[opts.preset ?? 'small'];
  const seed = opts.seed ?? 42;
  const rng = new Rng(seed);
  const targetFiles = Math.max(40, Math.round(opts.files ?? preset.files));
  const now = Date.parse(opts.now ?? '2026-11-01T12:00:00Z');
  const projectStart = now - preset.years * 365 * DAY;
  const span = now - projectStart;

  // ---------------------------------------------------------------- contributors
  const contributorCount = Math.max(3, Math.round(preset.contributors * Math.sqrt(targetFiles / preset.files)));
  const contributors: Contributor[] = [];
  const usedLogins = new Set<string>();
  const joinFrac: number[] = [];
  for (let i = 0; i < contributorCount; i++) {
    let login = `${rng.pick(ADJECTIVES)}-${rng.pick(ANIMALS)}`;
    while (usedLogins.has(login)) login = `${rng.pick(ADJECTIVES)}-${rng.pick(ANIMALS)}${rng.int(2, 99)}`;
    usedLogins.add(login);
    const c: Contributor = { id: `c${i}`, login, name: pascal(login.replace('-', ' ')) };
    if (rng.chance(0.4)) c.color = `#${Math.floor(rng.range(0x202020, 0xefefef)).toString(16).padStart(6, '0')}`;
    contributors.push(c);
    joinFrac.push(i === 0 ? 0 : rng.range(0, 0.85) * Math.sqrt(i / contributorCount));
  }

  // ---------------------------------------------------------------- units
  const units: Unit[] = [];
  const usedRoots = new Set<string>();
  const addUnit = (root: string, kind: UnitKind, weight: number, flags: Partial<Unit> = {}) => {
    if (usedRoots.has(root)) return;
    usedRoots.add(root);
    const hotUnit = rng.chance(0.15);
    const legacy = flags.legacy ?? false;
    const core = flags.core ?? false;
    units.push({
      root,
      kind,
      weight,
      budget: 0,
      testCulture: clamp(rng.around(core ? 0.7 : 0.5, 0.22) - (hotUnit ? 0.25 : 0) - (legacy ? 0.35 : 0), 0, 0.95),
      messiness: clamp(rng.around(0.32, 0.16) + (hotUnit ? 0.3 : 0) + (legacy ? 0.35 : 0), 0.02, 1),
      staleness: legacy ? rng.range(0.75, 1) : rng.around(0.28, 0.2),
      dupCulture: rng.around(legacy ? 0.55 : 0.22, 0.15),
      hot: hotUnit ? rng.range(0.7, 1) : legacy ? 0.05 : rng.around(0.3, 0.18),
      start: legacy ? rng.range(0, 0.04) : core ? rng.range(0, 0.1) : rng.range(0.02, 0.8),
      owners: [],
      core,
      legacy,
      files: [],
      ...flags,
    });
  };
  const usedNames = new Set<string>();
  const pkgName = (suffixes: readonly string[]) => {
    for (let tries = 0; tries < 50; tries++) {
      const n = rng.pick(NOUNS);
      const name = rng.chance(0.45) ? `${n}-${rng.pick(suffixes)}` : n;
      if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
      }
    }
    const fallback = `${rng.pick(NOUNS)}-${usedNames.size}`;
    usedNames.add(fallback);
    return fallback;
  };

  const shapeScale = targetFiles / preset.files;
  if (opts.preset === undefined || opts.preset === 'small') {
    addUnit('', 'ts-app', 8, { core: true, start: 0 });
    addUnit('server', 'py-svc', 1.6);
    addUnit('e2e', 'e2e', 0.5);
    addUnit('docs', 'docs', 0.5);
    addUnit('scripts', 'tools', 0.3);
    addUnit('.github', 'ci', 0.15);
  } else {
    const big = opts.preset === 'large';
    const n = (base: number) => Math.max(1, Math.round(base * Math.sqrt(shapeScale)));
    addUnit('', 'root', 0.1, { core: true, start: 0 });
    const coreLibs = ['core', 'utils', 'ui', 'logger', 'config', 'types', 'api-client', 'shared'];
    for (const c of coreLibs.slice(0, big ? 8 : 5)) {
      usedNames.add(c);
      addUnit(`packages/${c}`, 'ts-lib', 1.4, { core: true });
    }
    for (let i = 0; i < n(big ? 132 : 11); i++) addUnit(`packages/${pkgName(['ui', 'core', 'sdk', 'client', 'utils', 'react', 'store', 'schema'])}`, 'ts-lib', 1);
    for (let i = 0; i < n(big ? 18 : 4); i++) addUnit(`apps/${pkgName(['web', 'admin', 'portal', 'mobile', 'console'])}`, 'ts-app', 2.2);
    const svcKinds: UnitKind[] = ['go-svc', 'py-svc', 'java-svc', 'go-svc'];
    for (let i = 0; i < n(big ? 45 : 7); i++) addUnit(`services/${pkgName(['service', 'worker', 'api', 'svc'])}`, rng.pick(svcKinds), 1.8);
    for (let i = 0; i < n(big ? 10 : 1); i++) addUnit(`crates/${pkgName(['rs', 'engine', 'core'])}`, 'rust-crate', 1.1);
    for (let i = 0; i < n(big ? 3 : 1); i++) addUnit(`legacy/${pkgName(['v1', 'old', 'classic'])}`, rng.pick(['java-svc', 'ts-app', 'py-svc'] as UnitKind[]), 1.6, { legacy: true });
    for (let i = 0; i < n(big ? 12 : 2); i++) addUnit(`${big ? 'third_party' : 'vendor'}/${rng.pick(ANIMALS)}-${rng.pick(['js', 'lib', 'kit'])}${i}`, 'vendor', 0.8);
    addUnit('gen', 'proto', big ? 3 : 1);
    addUnit('docs', 'docs', big ? 2.5 : 1);
    addUnit('infra', 'infra', big ? 2 : 0.8);
    addUnit('tools', 'tools', big ? 1.5 : 0.6);
    addUnit('.github', 'ci', 0.1);
  }

  // owners: top contributors own more units (Zipf)
  for (const u of units) {
    const primary = rng.zipf(contributorCount, 1.05);
    u.owners = [primary];
    const extra = rng.chance(0.35) ? 0 : rng.int(1, 3);
    for (let i = 0; i < extra; i++) {
      const c = rng.zipf(contributorCount, 0.9);
      if (!u.owners.includes(c)) u.owners.push(c);
    }
  }

  // budgets
  const sigma = opts.preset === 'medium' || opts.preset === 'large' ? 0.5 : 0.2;
  const weights = units.map((u) => u.weight * rng.logNormal(1, u.kind === 'ci' || u.kind === 'root' ? 0.1 : sigma));
  const wSum = weights.reduce((a, b) => a + b, 0);
  units.forEach((u, i) => {
    u.budget = Math.max(4, Math.round((weights[i] / wSum) * targetFiles));
  });

  // ---------------------------------------------------------------- files
  const files: GenFile[] = [];
  const dirFiles = new Map<string, number[]>();
  const usedPaths = new Set<string>();

  const addFile = (
    unitIdx: number,
    path: string,
    role: FileRole,
    language: string,
    extra: Partial<Pick<GenFile, 'vendored' | 'generated' | 'testOf' | 'ghost'>> = {},
  ): number => {
    if (usedPaths.has(path)) return -1;
    usedPaths.add(path);
    const slash = path.lastIndexOf('/');
    const dir = slash < 0 ? '' : path.slice(0, slash);
    const idx = files.length;
    files.push({
      path,
      dir,
      role,
      language,
      unit: unitIdx,
      ghost: extra.ghost ?? false,
      vendored: extra.vendored ?? false,
      generated: extra.generated ?? false,
      testOf: extra.testOf ?? -1,
      godFile: false,
      loc: 0,
      complexity: 0,
      coverage: null,
      breakdown: { complexity: 0, duplication: 0, todos: 0, lint: 0, outdatedDeps: 0, missingTests: 0, smells: 0 },
      debt: 0,
      authors: [],
      events: [],
      states: [],
      churn30: 0,
      churn90: 0,
    });
    units[unitIdx].files.push(idx);
    if (!files[idx].ghost) {
      let list = dirFiles.get(dir);
      if (!list) dirFiles.set(dir, (list = []));
      list.push(idx);
    }
    return idx;
  };

  const join = (...parts: string[]) => parts.filter((p) => p !== '').join('/');

  interface Style {
    language: string;
    fileName: (folder: string) => string;
    testPath: (srcPath: string, unitRoot: string) => string;
  }
  const tsStyle: Style = {
    language: 'TypeScript',
    fileName: (folder) => {
      const n = rng.pick(NOUNS);
      if (/components|pages|views|layouts|widgets|screens/.test(folder))
        return `${pascal(n)}${rng.pick(['', 'List', 'Card', 'View', 'Panel', 'Form', 'Item', 'Modal', 'Header'])}.tsx`;
      if (/hooks/.test(folder)) return `use${pascal(n)}.ts`;
      if (/styles/.test(folder)) return `${camel(n)}.module.${rng.chance(0.5) ? 'css' : 'scss'}`;
      if (/store|state/.test(folder)) return `${camel(n)}Slice.ts`;
      if (/services|api/.test(folder)) return `${camel(n)}${rng.pick(['Service', 'Api', 'Client'])}.ts`;
      if (/types/.test(folder)) return `${camel(n)}.types.ts`;
      return `${camel(n)}${rng.pick(['', '', 'Utils', 'Helper', 'Manager', 'Parser', 'Store', 'Mapper', 'Factory'])}.ts`;
    },
    testPath: (p) => p.replace(/\.(tsx?)$/, '.test.$1'),
  };
  const goStyle: Style = {
    language: 'Go',
    fileName: () => `${snake(rng.pick(NOUNS))}${rng.pick(['', '', '_handler', '_store', '_service', '_repo', '_client'])}.go`,
    testPath: (p) => p.replace(/\.go$/, '_test.go'),
  };
  const pyStyle: Style = {
    language: 'Python',
    fileName: () => `${snake(rng.pick(NOUNS))}${rng.pick(['', '', '_service', '_models', '_views', '_utils', '_repository'])}.py`,
    testPath: (p, root) => {
      const rel = root ? p.slice(root.length + 1) : p;
      const parts = rel.split('/');
      const name = parts.pop()!;
      parts.shift();
      return join(root, 'tests', ...parts, `test_${name}`);
    },
  };
  const javaStyle: Style = {
    language: 'Java',
    fileName: () => `${pascal(rng.pick(NOUNS))}${rng.pick(['Service', 'Controller', 'Repository', 'Mapper', 'Dto', 'Config', 'Util', 'Factory'])}.java`,
    testPath: (p) => p.replace('/src/main/java/', '/src/test/java/').replace(/\.java$/, 'Test.java'),
  };
  const rustStyle: Style = {
    language: 'Rust',
    fileName: () => `${snake(rng.pick(NOUNS))}.rs`,
    testPath: (p, root) => join(root, 'tests', p.split('/').pop()!),
  };

  const makeTree = (unitIdx: number, base: string, budget: number, depth: number, style: Style, firstLevel?: string[]) => {
    const u = units[unitIdx];
    const leafCap = rng.int(7, 22);
    let direct = budget;
    if (budget > leafCap && depth < 4) {
      direct = Math.round(budget * rng.range(0.08, 0.28));
      const remaining = budget - direct;
      const k = clamp(Math.round(Math.sqrt(remaining) / 2.1), 2, 11);
      const ws = Array.from({ length: k }, () => rng.logNormal(1, 0.7));
      const total = ws.reduce((a, b) => a + b, 0);
      const usedFolders = new Set<string>();
      for (let i = 0; i < k; i++) {
        let folder = firstLevel && i < firstLevel.length ? firstLevel[i] : rng.pick(NOUNS) + (rng.chance(0.15) ? 's' : '');
        if (style === javaStyle || style === goStyle || style === pyStyle || style === rustStyle) folder = snake(folder).replace(/s$/, '');
        if (usedFolders.has(folder)) continue;
        usedFolders.add(folder);
        makeTree(unitIdx, join(base, folder), Math.max(1, Math.round((ws[i] / total) * remaining)), depth + 1, style);
      }
    }
    for (let i = 0; i < direct; i++) {
      let name = style.fileName(base);
      let tries = 0;
      while (usedPaths.has(join(base, name)) && tries++ < 6) name = style.fileName(base);
      const path = join(base, name);
      const ghost = rng.chance(u.legacy ? 0.12 : 0.04);
      const src = addFile(unitIdx, path, 'source', /\.s?css$/.test(name) ? (name.endsWith('scss') ? 'SCSS' : 'CSS') : style.language, { ghost });
      if (src < 0) continue;
      if (!/\.s?css$/.test(name) && rng.chance(u.testCulture)) {
        addFile(unitIdx, style.testPath(path, u.root), 'test', style.language, { testOf: src, ghost });
      }
    }
  };

  const sourceBudget = (u: Unit, fixed: number) => Math.max(1, Math.round((u.budget - fixed) / (1 + u.testCulture * 0.9)));

  units.forEach((u, ui) => {
    const r = u.root;
    const leaf = r.split('/').pop() || PRESETS[opts.preset ?? 'small'].name;
    switch (u.kind) {
      case 'root': {
        addFile(ui, 'package.json', 'manifest', 'JSON');
        addFile(ui, 'README.md', 'docs', 'Markdown');
        addFile(ui, 'LICENSE', 'docs', 'Text');
        addFile(ui, 'CONTRIBUTING.md', 'docs', 'Markdown');
        addFile(ui, '.gitignore', 'config', 'Text');
        addFile(ui, '.editorconfig', 'config', 'Text');
        addFile(ui, 'tsconfig.base.json', 'config', 'JSON');
        addFile(ui, 'turbo.json', 'build', 'JSON');
        addFile(ui, 'Makefile', 'build', 'Makefile');
        addFile(ui, 'docker-compose.yml', 'build', 'YAML');
        addFile(ui, 'pnpm-workspace.yaml', 'manifest', 'YAML');
        break;
      }
      case 'ts-app': {
        addFile(ui, join(r, 'package.json'), 'manifest', 'JSON');
        addFile(ui, join(r, 'tsconfig.json'), 'config', 'JSON');
        addFile(ui, join(r, 'vite.config.ts'), 'config', 'TypeScript');
        addFile(ui, join(r, '.eslintrc.json'), 'config', 'JSON');
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        addFile(ui, join(r, 'index.html'), 'source', 'HTML');
        addFile(ui, join(r, 'src/main.tsx'), 'entry', 'TypeScript');
        addFile(ui, join(r, 'src/App.tsx'), 'source', 'TypeScript');
        if (r === '') {
          addFile(ui, 'LICENSE', 'docs', 'Text');
          addFile(ui, '.gitignore', 'config', 'Text');
        }
        const assets = Math.max(2, Math.round(u.budget * 0.05));
        for (let i = 0; i < assets; i++) {
          const ext = rng.pick(['svg', 'png', 'png', 'jpg', 'woff2', 'ico']);
          addFile(ui, join(r, 'public', `${rng.pick(NOUNS)}${ext === 'woff2' ? '-font' : ''}.${ext}`), 'asset', ext === 'svg' ? 'SVG' : 'Binary');
        }
        makeTree(ui, join(r, 'src'), sourceBudget(u, 10 + assets), 0, tsStyle, [
          'components', 'pages', 'hooks', 'services', 'store', 'utils', 'styles', 'features', 'api', 'types',
        ]);
        break;
      }
      case 'ts-lib': {
        addFile(ui, join(r, 'package.json'), 'manifest', 'JSON');
        addFile(ui, join(r, 'tsconfig.json'), 'config', 'JSON');
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        addFile(ui, join(r, 'src/index.ts'), 'entry', 'TypeScript');
        if (rng.chance(0.4)) addFile(ui, join(r, 'CHANGELOG.md'), 'docs', 'Markdown');
        makeTree(ui, join(r, 'src'), sourceBudget(u, 5), 1, tsStyle);
        break;
      }
      case 'go-svc': {
        addFile(ui, join(r, 'go.mod'), 'manifest', 'Go Module');
        addFile(ui, join(r, 'go.sum'), 'manifest', 'Text');
        addFile(ui, join(r, 'Dockerfile'), 'build', 'Dockerfile');
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        addFile(ui, join(r, `cmd/${leaf}/main.go`), 'entry', 'Go');
        addFile(ui, join(r, 'config/config.yaml'), 'config', 'YAML');
        makeTree(ui, join(r, 'internal'), sourceBudget(u, 6), 1, goStyle);
        break;
      }
      case 'py-svc': {
        const pkg = snake(leaf);
        addFile(ui, join(r, 'pyproject.toml'), 'manifest', 'TOML');
        addFile(ui, join(r, 'Dockerfile'), 'build', 'Dockerfile');
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        addFile(ui, join(r, pkg, '__init__.py'), 'source', 'Python');
        addFile(ui, join(r, pkg, 'main.py'), 'entry', 'Python');
        addFile(ui, join(r, 'config/settings.yaml'), 'config', 'YAML');
        makeTree(ui, join(r, pkg), sourceBudget(u, 6), 1, pyStyle);
        break;
      }
      case 'java-svc': {
        const base = join(r, 'src/main/java/com/acme', snake(leaf).replace(/_/g, ''));
        addFile(ui, join(r, 'pom.xml'), 'manifest', 'XML');
        addFile(ui, join(r, 'Dockerfile'), 'build', 'Dockerfile');
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        addFile(ui, join(base, 'Application.java'), 'entry', 'Java');
        addFile(ui, join(r, 'src/main/resources/application.yml'), 'config', 'YAML');
        makeTree(ui, base, sourceBudget(u, 5), 1, javaStyle);
        break;
      }
      case 'rust-crate': {
        addFile(ui, join(r, 'Cargo.toml'), 'manifest', 'TOML');
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        addFile(ui, join(r, 'src/lib.rs'), 'entry', 'Rust');
        makeTree(ui, join(r, 'src'), sourceBudget(u, 3), 1, rustStyle);
        break;
      }
      case 'docs': {
        addFile(ui, join(r, 'README.md'), 'docs', 'Markdown');
        const count = Math.max(3, u.budget - 1);
        for (let i = 0; i < count; i++) {
          const section = rng.chance(0.7) ? rng.pick(['guides', 'api', 'architecture', 'adr', 'tutorials', 'runbooks']) : '';
          if (rng.chance(0.12)) addFile(ui, join(r, section, 'img', `${rng.pick(NOUNS)}-diagram.png`), 'asset', 'Binary');
          else addFile(ui, join(r, section, `${rng.pick(NOUNS)}-${rng.pick(NOUNS)}.md`), 'docs', 'Markdown');
        }
        break;
      }
      case 'infra': {
        const count = Math.max(3, u.budget);
        for (let i = 0; i < count; i++) {
          const env = rng.pick(['prod', 'staging', 'dev', 'modules']);
          if (rng.chance(0.55)) addFile(ui, join(r, 'terraform', env, `${rng.pick(NOUNS)}.tf`), 'config', 'HCL');
          else addFile(ui, join(r, 'k8s', env, `${rng.pick(NOUNS)}-${rng.pick(['deployment', 'service', 'ingress', 'configmap'])}.yaml`), 'config', 'YAML');
        }
        break;
      }
      case 'tools': {
        const count = Math.max(3, u.budget);
        for (let i = 0; i < count; i++) {
          const kind = rng.next();
          if (kind < 0.4) addFile(ui, join(r, `${rng.pick(NOUNS)}-${rng.pick(['release', 'deploy', 'lint', 'build', 'sync'])}.sh`), 'build', 'Shell');
          else if (kind < 0.75) addFile(ui, join(r, `${camel(rng.pick(NOUNS))}.ts`), 'source', 'TypeScript');
          else addFile(ui, join(r, `${snake(rng.pick(NOUNS))}.py`), 'source', 'Python');
        }
        break;
      }
      case 'vendor': {
        const count = Math.max(4, u.budget);
        for (let i = 0; i < count; i++) {
          const sub = rng.chance(0.6) ? rng.pick(['lib', 'src', 'dist', 'core']) : '';
          addFile(ui, join(r, sub, `${camel(rng.pick(NOUNS))}${i}.js`), 'vendored', 'JavaScript', { vendored: true });
        }
        addFile(ui, join(r, 'LICENSE'), 'vendored', 'Text', { vendored: true });
        break;
      }
      case 'proto': {
        const count = Math.max(4, u.budget);
        for (let i = 0; i < count; i++) {
          const svc = snake(rng.pick(NOUNS));
          const lang = rng.pick(['go', 'py', 'ts']);
          const name = lang === 'go' ? `${svc}.pb.go` : lang === 'py' ? `${svc}_pb2.py` : `${svc}.pb.ts`;
          addFile(ui, join(r, lang, svc, name), 'generated', lang === 'go' ? 'Go' : lang === 'py' ? 'Python' : 'TypeScript', { generated: true });
        }
        break;
      }
      case 'ci': {
        for (const wf of ['ci', 'release', 'codeql', 'deploy', 'nightly'].slice(0, rng.int(2, 5))) addFile(ui, join(r, 'workflows', `${wf}.yml`), 'build', 'YAML');
        addFile(ui, join(r, 'CODEOWNERS'), 'config', 'Text');
        addFile(ui, join(r, 'dependabot.yml'), 'config', 'YAML');
        addFile(ui, join(r, 'pull_request_template.md'), 'docs', 'Markdown');
        break;
      }
      case 'e2e': {
        addFile(ui, join(r, 'playwright.config.ts'), 'config', 'TypeScript');
        const count = Math.max(3, u.budget - 1);
        for (let i = 0; i < count; i++) addFile(ui, join(r, `${rng.pick(NOUNS)}.spec.ts`), 'test', 'TypeScript');
        break;
      }
    }
  });

  // ---------------------------------------------------------------- metrics
  for (const f of files) {
    const u = units[f.unit];
    const messy = u.messiness;
    let loc: number;
    switch (f.role) {
      case 'source':
        loc = rng.logNormal(f.language === 'Go' ? 140 : f.language === 'Java' ? 170 : f.language === 'Python' ? 115 : f.language.endsWith('CSS') ? 60 : 85, 0.85);
        break;
      case 'entry':
        loc = rng.logNormal(90, 0.7);
        break;
      case 'test':
        loc = rng.logNormal(95, 0.7);
        break;
      case 'config':
        loc = rng.logNormal(28, 0.6);
        break;
      case 'manifest':
        loc = rng.logNormal(45, 0.5);
        break;
      case 'build':
        loc = rng.logNormal(55, 0.6);
        break;
      case 'docs':
        loc = rng.logNormal(80, 0.8);
        break;
      case 'asset':
        loc = f.language === 'SVG' ? rng.logNormal(25, 0.6) : 0;
        break;
      case 'vendored':
        loc = rng.logNormal(320, 0.9);
        break;
      case 'generated':
        loc = rng.logNormal(700, 0.8);
        break;
    }
    if ((f.role === 'source' || f.role === 'entry') && rng.chance(0.012 + messy * 0.02)) {
      f.godFile = true;
      loc *= rng.range(5, 12);
    }
    f.loc = Math.max(f.role === 'asset' && f.language === 'Binary' ? 0 : 1, Math.round(loc));
    const codeLike = f.role === 'source' || f.role === 'entry' || f.role === 'test' || f.role === 'vendored' || f.role === 'generated';
    const density =
      f.role === 'test' ? rng.range(0.02, 0.06) : codeLike && !f.language.endsWith('CSS') && f.language !== 'HTML' ? rng.range(0.05, 0.1 + messy * 0.22) : 0;
    f.complexity = Math.round(f.loc * density * (f.godFile ? 1.6 : 1) * 10) / 10;

    // coverage
    const isSrc = f.role === 'source' || f.role === 'entry';
    if (isSrc && !f.language.endsWith('CSS') && f.language !== 'HTML') {
      // tested files get proper coverage; other files only incidental coverage
      if (u.testCulture < 0.06 && rng.chance(0.7)) f.coverage = null;
      else f.coverage = Math.round(rng.around(0.12 + u.testCulture * 0.25, 0.1) * 1000) / 1000;
    }

    // authors
    const primary = u.owners[0];
    const shares: { c: number; share: number }[] = [{ c: primary, share: rng.range(0.4, 0.95) }];
    for (const o of u.owners.slice(1)) if (rng.chance(0.55)) shares.push({ c: o, share: rng.range(0.05, 0.4) });
    if (rng.chance(0.25)) {
      const drive = rng.zipf(contributorCount, 0.8);
      if (!shares.some((s) => s.c === drive)) shares.push({ c: drive, share: rng.range(0.02, 0.15) });
    }
    const tot = shares.reduce((a, s) => a + s.share, 0);
    f.authors = shares.map((s) => ({ c: s.c, share: Math.round((s.share / tot) * 1000) / 1000 }));
  }
  // tested source files: give their source higher coverage
  for (const f of files) {
    if (f.role === 'test' && f.testOf >= 0) {
      const src = files[f.testOf];
      if (src.coverage !== null || src.role === 'source') {
        src.coverage = Math.round(rng.around(0.55 + units[src.unit].testCulture * 0.35, 0.14) * 1000) / 1000;
      }
    }
  }

  // ---------------------------------------------------------------- commits
  const commitCount = Math.max(30, Math.round(preset.years * preset.commitsPerYear * Math.sqrt(shapeScale)));
  const commitTimes = new Float64Array(commitCount);
  for (let i = 0; i < commitCount; i++) commitTimes[i] = projectStart + span * Math.pow(rng.next(), 0.75);
  commitTimes.sort();
  commitTimes[commitCount - 1] = Math.max(commitTimes[commitCount - 2] ?? 0, now - rng.range(0.1, 1) * DAY);
  const commitAuthor = new Int32Array(commitCount);
  const authorCommits: number[][] = Array.from({ length: contributorCount }, () => []);
  for (let i = 0; i < commitCount; i++) {
    const frac = (commitTimes[i] - projectStart) / span;
    let a = rng.zipf(contributorCount, 1.0);
    for (let t = 0; t < 8 && joinFrac[a] > frac; t++) a = rng.zipf(contributorCount, 1.0);
    if (joinFrac[a] > frac) a = 0;
    commitAuthor[i] = a;
    authorCommits[a].push(i);
  }
  const nearestCommit = (time: number, author: number): number => {
    const list = authorCommits[author];
    const search = (lo: number, hi: number, get: (i: number) => number) => {
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (commitTimes[get(mid)] < time) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    if (list.length > 0) {
      const i = search(0, list.length, (k) => list[k]);
      const cands = [list[Math.max(0, i - 1)], list[Math.min(list.length - 1, i)]];
      const best = Math.abs(commitTimes[cands[0]] - time) <= Math.abs(commitTimes[cands[1]] - time) ? cands[0] : cands[1];
      if (Math.abs(commitTimes[best] - time) < 30 * DAY) return best;
    }
    const i = search(0, commitCount, (k) => k);
    return Math.min(commitCount - 1, i);
  };

  // ---------------------------------------------------------------- events + debt
  for (const f of files) {
    const u = units[f.unit];
    const unitStart = projectStart + span * u.start;
    const createdAt = unitStart + (now - 3 * DAY - unitStart) * Math.pow(rng.next(), 1.35);
    const hotFile = rng.chance(u.hot * 0.45);
    const ageFrac = (now - createdAt) / span;
    const churniness = (f.role === 'source' || f.role === 'entry' ? 1 : f.role === 'test' ? 0.7 : 0.35) * (0.4 + u.hot);
    let k = Math.max(1, Math.round(rng.logNormal(1.5 + 9 * ageFrac * churniness, 0.6)));
    if (f.vendored || f.generated) k = Math.max(1, Math.min(k, 3));
    k = Math.min(k, 160);
    let lastAt: number;
    if (hotFile) lastAt = now - rng.range(0.2, 26) * DAY;
    else if (u.legacy) lastAt = createdAt + (now - createdAt) * rng.range(0.05, 0.5);
    else lastAt = createdAt + (now - createdAt) * Math.pow(rng.next(), 0.45);
    lastAt = Math.max(lastAt, createdAt);
    const deleteAt = f.ghost ? lastAt + (now - lastAt) * rng.range(0.1, 0.95) : 0;

    const times: number[] = [createdAt];
    for (let i = 1; i < k - 1; i++) times.push(createdAt + (lastAt - createdAt) * rng.next());
    if (k > 1) times.push(lastAt);
    const commits = new Set<number>();
    for (const t of times) {
      const a = rng.weighted(f.authors.map((s) => s.c), f.authors.map((s) => s.share));
      commits.add(nearestCommit(t, a));
    }
    const sorted = [...commits].sort((a, b) => a - b);
    if (f.ghost) {
      let del = nearestCommit(deleteAt, commitAuthor[sorted[sorted.length - 1]]);
      if (del <= sorted[sorted.length - 1]) del = Math.min(commitCount - 1, sorted[sorted.length - 1] + 1);
      if (del <= sorted[sorted.length - 1]) f.ghost = false;
      else sorted.push(del);
    }
    f.events = sorted;

    // debt breakdown at HEAD (or at deletion time for ghosts)
    const isSrc = f.role === 'source' || f.role === 'entry';
    const isTest = f.role === 'test';
    const messy = u.messiness;
    const bd = f.breakdown;
    const staleYears = (now - lastAt) / (365 * DAY);
    if (isSrc || isTest) {
      bd.complexity = Math.round(100 * sat(0.6 * sat(f.complexity / 140) + 0.4 * sat((f.complexity / Math.max(1, f.loc) - 0.06) / 0.2)));
      bd.duplication = Math.round(100 * sat(u.dupCulture * Math.pow(rng.next(), 1.6) * 1.8 + (rng.chance(0.06) ? 0.45 : 0)));
      bd.todos = Math.round(Math.min(100, 16 * Math.round(rng.logNormal(Math.max(0.05, (f.loc / 380) * (0.4 + messy)), 0.8))));
      bd.lint = Math.round(100 * sat(messy * rng.range(0.2, 1.1) * (1 + staleYears * 0.15)));
      bd.outdatedDeps = isSrc ? Math.round(100 * sat(u.staleness * rng.range(0.5, 1.0))) : 0;
      bd.missingTests = isSrc ? (f.coverage === null ? Math.round(100 * rng.range(0.65, 1)) : Math.round(100 * (1 - f.coverage))) : 0;
      bd.smells = Math.round(100 * sat(f.godFile ? rng.range(0.7, 1) : sat(f.loc / 900) * 0.6 + messy * 0.35 * rng.next()));
    } else if (f.role === 'manifest' || f.role === 'config' || f.role === 'build') {
      bd.outdatedDeps = Math.round(100 * sat(u.staleness * rng.range(f.role === 'manifest' ? 0.8 : 0.3, 1.1)));
      bd.lint = Math.round(100 * sat(messy * rng.range(0, 0.8)));
      bd.todos = Math.round(100 * sat(messy * rng.range(0, 0.5)));
    } else if (f.role === 'docs') {
      bd.outdatedDeps = Math.round(100 * sat(staleYears / 3 + u.staleness * 0.3));
      bd.todos = Math.round(100 * sat(messy * rng.range(0, 0.6)));
    } else if (f.vendored || f.generated) {
      bd.outdatedDeps = Math.round(100 * sat(u.staleness + 0.3));
      bd.complexity = Math.round(100 * sat(f.complexity / 400));
    }
    let score: number;
    if (isSrc) {
      score = 0.22 * bd.complexity + 0.1 * bd.duplication + 0.08 * bd.todos + 0.1 * bd.lint + 0.12 * bd.outdatedDeps + 0.16 * bd.missingTests + 0.22 * bd.smells;
      score = score * 1.6 - 4;
    } else if (isTest) {
      score = (0.35 * bd.complexity + 0.25 * bd.duplication + 0.15 * bd.todos + 0.15 * bd.lint + 0.1 * bd.smells) * 1.8;
    } else {
      score = 0.5 * bd.outdatedDeps + 0.3 * bd.lint + 0.2 * bd.todos + 0.3 * bd.complexity;
      score *= 1.3;
    }
    if (u.legacy) score += 12;
    f.debt = Math.round(clamp(score * rng.logNormal(1, 0.22) + rng.normal(0, 5), 0, 100));

    // per-event states (last event before deletion carries the final metrics)
    const live = f.ghost ? f.events.length - 1 : f.events.length;
    const loc0 = f.loc * rng.range(0.15, 0.75);
    const debt0 = f.debt * rng.range(0.25, 0.9);
    const refactorAt = live > 4 && rng.chance(0.2 + messy * 0.2) ? rng.int(1, live - 2) : -1;
    let prevLoc = 0;
    for (let i = 0; i < live; i++) {
      const p = live === 1 ? 1 : i / (live - 1);
      let l = i === live - 1 ? f.loc : Math.max(f.loc === 0 ? 0 : 1, Math.round(loc0 + (f.loc - loc0) * Math.pow(p, 0.8) + rng.normal(0, f.loc * 0.04)));
      if (f.loc === 0) l = 0;
      let d = i === live - 1 ? f.debt : clamp(debt0 + (f.debt - debt0) * p + rng.normal(0, 4), 0, 100);
      if (refactorAt >= 0 && i >= refactorAt && i < live - 1) d *= 0.7;
      const cx = f.loc > 0 ? f.complexity * Math.pow(l / f.loc, 1.1) : 0;
      const cov = f.coverage === null ? null : i === live - 1 ? f.coverage : clamp(f.coverage * (0.55 + 0.45 * p), 0, 1);
      f.states.push({
        loc: l,
        complexity: Math.round(cx * 10) / 10,
        debt: Math.round(d),
        coverage: cov === null ? null : Math.round(cov * 1000) / 1000,
      });
      const changed = i === 0 ? l : Math.abs(l - prevLoc) + Math.round(l * rng.range(0.02, 0.18));
      const t = commitTimes[f.events[i]];
      if (!f.ghost) {
        if (t >= now - 30 * DAY) f.churn30 += changed;
        if (t >= now - 90 * DAY) f.churn90 += changed;
      }
      prevLoc = l;
    }
  }

  // ---------------------------------------------------------------- tree nodes
  const live = files.filter((f) => !f.ghost);
  const nodes: TreeNode[] = [{ id: 'd0', parentId: null, path: '', name: '', kind: 'dir' }];
  const dirIds = new Map<string, string>([['', 'd0']]);
  const ensureDir = (dir: string): string => {
    const existing = dirIds.get(dir);
    if (existing) return existing;
    const slash = dir.lastIndexOf('/');
    const parent = ensureDir(slash < 0 ? '' : dir.slice(0, slash));
    const id = `d${dirIds.size}`;
    dirIds.set(dir, id);
    nodes.push({ id, parentId: parent, path: dir, name: dir.slice(slash + 1), kind: 'dir' });
    return id;
  };
  const fileId = (i: number) => (files[i].ghost ? `g${i}` : `f${i}`);
  files.forEach((f, i) => {
    if (f.ghost) return;
    nodes.push({ id: fileId(i), parentId: ensureDir(f.dir), path: f.path, name: f.path.slice(f.path.lastIndexOf('/') + 1), kind: 'file' });
  });

  const iso = (t: number) => new Date(Math.round(t)).toISOString();
  const metrics: FileMetrics[] = [];
  files.forEach((f, i) => {
    if (f.ghost) return;
    const m: FileMetrics = {
      id: fileId(i),
      loc: f.loc,
      complexity: f.complexity,
      language: f.language,
      createdAt: iso(commitTimes[f.events[0]]),
      lastModifiedAt: iso(commitTimes[f.events[f.events.length - 1]]),
      commitCount: f.events.length,
      churn30: f.churn30,
      churn90: f.churn90,
      authors: f.authors.map((a) => ({ contributorId: `c${a.c}`, share: a.share })),
      coverage: f.coverage,
      debt: { score: f.debt, breakdown: { ...f.breakdown } },
    };
    // roles are omitted ~25% of the time to exercise the engine's path classifier
    if (rng.chance(0.75) || f.role === 'vendored' || f.role === 'generated') m.role = f.role;
    if (f.vendored) m.vendored = true;
    if (f.generated) m.generated = true;
    if (opts.symbols !== false && !f.vendored && !f.generated) {
      // separate per-file stream so adding symbols never changes the rest of the city
      const symbols = makeSymbols(
        {
          path: f.path,
          language: f.language,
          role: f.role,
          loc: f.loc,
          complexity: f.complexity,
          coverage: f.coverage,
          breakdown: f.breakdown,
          createdAt: commitTimes[f.events[0]],
          modifiedAt: commitTimes[f.events[f.events.length - 1]],
          hot: f.churn30 > 0,
        },
        new Rng((hashString(f.path) ^ Math.imul(seed, 2654435761)) >>> 0),
      );
      if (symbols.length) m.symbols = symbols;
    }
    metrics.push(m);
  });

  // ---------------------------------------------------------------- edges
  const edges: Edge[] = [];
  const edgeKeys = new Set<number>();
  const N = files.length;
  const addEdge = (from: number, to: number, kind: Edge['kind'], weight: number) => {
    if (from === to || from < 0 || to < 0 || files[from].ghost || files[to].ghost) return;
    const key = from * N + to;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from: fileId(from), to: fileId(to), kind, weight });
  };
  const codeUnits: number[] = [];
  const unitSources: number[][] = units.map(() => []);
  const unitPopular: number[][] = units.map(() => []);
  units.forEach((u, ui) => {
    const srcs = u.files.filter((i) => !files[i].ghost && (files[i].role === 'source' || files[i].role === 'entry') && !files[i].language.endsWith('CSS') && files[i].language !== 'HTML');
    unitSources[ui] = srcs;
    const entries = srcs.filter((i) => files[i].role === 'entry');
    unitPopular[ui] = [...entries, ...rng.shuffle(srcs.filter((i) => files[i].role !== 'entry'))];
    if (srcs.length > 0 && u.kind !== 'tools') codeUnits.push(ui);
  });
  for (const ui of codeUnits) {
    const u = units[ui];
    const srcs = unitSources[ui];
    const popular = unitPopular[ui];
    for (const s of srcs) {
      const k = Math.min(srcs.length - 1, Math.round(rng.logNormal(1.8 + u.messiness * 2, 0.6)));
      const siblings = dirFiles.get(files[s].dir) ?? [];
      for (let j = 0; j < k; j++) {
        const r = rng.next();
        let t: number;
        if (r < 0.45 && siblings.length > 1) t = rng.pick(siblings);
        else if (r < 0.82) t = popular[rng.zipf(popular.length, 1.2)];
        else t = rng.pick(srcs);
        if (files[t].role === 'test' || files[t].role === 'asset' || files[t].role === 'docs') continue;
        addEdge(s, t, 'import', rng.int(1, 3));
      }
    }
  }
  // cross-unit dependencies, preferentially on core units and vendored libraries
  const vendorUnits = units.map((u, i) => (u.kind === 'vendor' ? i : -1)).filter((i) => i >= 0);
  const genUnit = units.findIndex((u) => u.kind === 'proto');
  for (const ui of codeUnits) {
    const targets = codeUnits.filter((v) => v !== ui);
    if (targets.length === 0) continue;
    const m = rng.int(1, Math.min(5, targets.length));
    const chosen = new Set<number>();
    for (let i = 0; i < m; i++) chosen.add(rng.weighted(targets, targets.map((v) => (units[v].core ? 9 : 1) * (units[v].legacy ? 0.6 : 1))));
    if (vendorUnits.length && rng.chance(0.35)) chosen.add(rng.pick(vendorUnits));
    for (const v of chosen) {
      const srcs = unitSources[ui];
      const tgtFiles = units[v].kind === 'vendor' ? units[v].files.filter((i) => !files[i].ghost) : unitPopular[v];
      if (tgtFiles.length === 0) continue;
      const count = Math.max(1, Math.ceil(srcs.length * rng.range(0.03, 0.14)));
      for (let i = 0; i < count; i++) addEdge(rng.pick(srcs), tgtFiles[rng.zipf(tgtFiles.length, 1.3)], 'import', rng.int(1, 3));
    }
    if (genUnit >= 0 && /svc/.test(units[ui].kind) && units[genUnit].files.length) {
      for (let i = 0; i < 3; i++) addEdge(rng.pick(unitSources[ui]), rng.pick(units[genUnit].files), 'import', 1);
    }
  }
  // service-to-service runtime calls
  const services = units.map((u, i) => (/svc/.test(u.kind) ? i : -1)).filter((i) => i >= 0 && unitPopular[i].length);
  for (const a of services) {
    for (let i = 0; i < rng.int(0, 3); i++) {
      const b = rng.pick(services);
      if (b !== a) addEdge(unitPopular[a][0], unitPopular[b][0], 'runtime', 2);
    }
  }
  // tests cover their subject (and sometimes a shared helper)
  files.forEach((f, i) => {
    if (f.role !== 'test' || f.ghost) return;
    if (f.testOf >= 0) addEdge(i, f.testOf, 'test', 1);
    const pop = unitPopular[f.unit];
    if (pop.length && rng.chance(0.4)) addEdge(i, pop[rng.zipf(pop.length, 1.4)], 'test', 1);
  });

  // ---------------------------------------------------------------- history
  const commits: HistoryCommit[] = [];
  for (let i = 0; i < commitCount; i++) {
    commits.push({
      sha: (Math.floor(rng.next() * 0xffffffff).toString(16).padStart(8, '0') + Math.floor(rng.next() * 0xffffffff).toString(16).padStart(8, '0')).slice(0, 12),
      time: iso(commitTimes[i]),
      authorId: `c${commitAuthor[i]}`,
      message: `${rng.pick(PR_VERBS)} ${rng.pick(NOUNS)}`,
    });
  }

  let history: CityModel['history'];
  if (opts.history !== false) {
    // bucket events by commit
    const byCommit: number[][] = Array.from({ length: commitCount }, () => []);
    files.forEach((f, i) => f.events.forEach((_, e) => byCommit[f.events[e]].push(i * 1024 + e)));
    const kfSet = new Set<number>();
    for (let j = 1; j <= preset.keyframes; j++) kfSet.add(Math.min(commitCount - 1, Math.round((j * commitCount) / (preset.keyframes + 1))));
    kfSet.add(commitCount - 1);
    const deltas: Delta[] = [];
    const keyframes: Keyframe[] = [];
    const alive = new Map<number, FileState>();
    for (let c = 0; c < commitCount; c++) {
      const changes: FileChange[] = [];
      for (const code of byCommit[c]) {
        const i = Math.floor(code / 1024);
        const e = code % 1024;
        const f = files[i];
        const id = fileId(i);
        if (f.ghost && e === f.events.length - 1) {
          changes.push({ id, op: 'delete' });
          alive.delete(i);
          continue;
        }
        const s = f.states[e];
        const change: FileChange = { id, op: e === 0 ? 'add' : 'modify', loc: s.loc, complexity: s.complexity, debt: s.debt, coverage: s.coverage };
        if (e === 0 && f.ghost) change.path = f.path;
        changes.push(change);
        const st: FileState = { id, loc: s.loc, complexity: s.complexity, debt: s.debt, coverage: s.coverage, commitCount: e + 1 };
        if (f.ghost) st.path = f.path;
        alive.set(i, st);
      }
      if (changes.length) deltas.push({ commitIndex: c, changes });
      if (kfSet.has(c)) {
        const snapshot = [...alive.keys()].sort((a, b) => a - b).map((i) => ({ ...alive.get(i)! }));
        keyframes.push({ commitIndex: c, files: snapshot });
      }
    }
    history = { commits, keyframes, deltas };
  }

  // ---------------------------------------------------------------- activity
  const pullRequests: PullRequest[] = [];
  const prUnits = codeUnits.filter((ui) => unitSources[ui].length > 0);
  const prCount = Math.max(2, Math.round(preset.pullRequests * Math.sqrt(shapeScale)));
  for (let p = 0; p < prCount && prUnits.length; p++) {
    const ui = rng.weighted(prUnits, prUnits.map((i) => 0.3 + units[i].hot));
    const u = units[ui];
    const pool = u.files.filter((i) => !files[i].ghost && (files[i].role === 'source' || files[i].role === 'test' || files[i].role === 'entry'));
    const count = Math.min(pool.length, rng.int(1, 18));
    const picked = new Set<number>();
    for (let i = 0; i < count; i++) picked.add(rng.pick(pool));
    const author = rng.chance(0.7) ? rng.pick(u.owners) : rng.zipf(contributorCount, 1);
    pullRequests.push({
      number: 1000 + p * 7 + rng.int(0, 6),
      title: `${rng.pick(PR_VERBS)} ${rng.pick(NOUNS)} in ${u.root || preset.name}`,
      authorId: `c${author}`,
      state: rng.chance(0.2) ? 'draft' : 'open',
      fileIds: [...picked].map(fileId),
    });
  }

  // ---------------------------------------------------------------- repo
  const languages: Record<string, number> = {};
  for (const f of live) if (!['Binary', 'Text'].includes(f.language)) languages[f.language] = (languages[f.language] ?? 0) + f.loc * 34;
  const name = opts.files && opts.files !== preset.files ? `${preset.name}-${targetFiles}` : preset.name;

  return {
    schemaVersion: SCHEMA_VERSION,
    repo: {
      owner: 'acme',
      name,
      url: `https://github.com/acme/${name}`,
      defaultBranch: 'main',
      headSha: commits[commits.length - 1].sha,
      generatedAt: iso(now),
      languages,
      synthetic: true,
    },
    contributors,
    nodes,
    files: metrics,
    edges,
    history,
    activity: { pullRequests },
  };
}
