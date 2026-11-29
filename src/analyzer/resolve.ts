import type { ImportFact } from './extract';
import type { Family } from './languages';

const JS_EXT = ['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.json'];
const MAX_FANOUT = 12;

export function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

/** POSIX join + normalisation of `.` / `..` (never escapes the repository root). */
export function joinPath(...parts: string[]): string {
  const out: string[] = [];
  for (const part of parts.join('/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/** JSON with comments and trailing commas (tsconfig style). */
export function parseLooseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    try {
      const stripped = text
        .replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, s: string | undefined) => s ?? '')
        .replace(/,(\s*[}\]])/g, '$1');
      return JSON.parse(stripped);
    } catch {
      return undefined;
    }
  }
}

interface PathAlias {
  prefix: string;
  suffix: string;
  targets: string[];
}

/**
 * Resolves import specifiers to repository paths. Built once per repository from the file list and a few
 * configuration files; Java packages are registered after parsing.
 */
export class ImportResolver {
  private readonly paths: Set<string>;
  private readonly byDir = new Map<string, string[]>();
  private readonly packages: { name: string; dir: string; entries: string[] }[] = [];
  private readonly aliases: PathAlias[] = [];
  private baseUrl: string | null = null;
  private readonly pyModules = new Map<string, string>();
  private readonly goModules: { module: string; dir: string }[] = [];
  private readonly javaClasses = new Map<string, string>();
  private readonly javaPackages = new Map<string, string[]>();

  constructor(paths: readonly string[], read: (path: string) => string | undefined) {
    this.paths = new Set(paths);
    for (const p of paths) {
      const d = dirname(p);
      let list = this.byDir.get(d);
      if (!list) this.byDir.set(d, (list = []));
      list.push(p);
    }
    for (const p of paths) {
      const name = p.slice(p.lastIndexOf('/') + 1);
      if (name === 'package.json' && !/(^|\/)node_modules\//.test(p)) this.addPackage(p, read(p));
      else if (name === 'go.mod') this.addGoModule(p, read(p));
    }
    for (const cfg of ['tsconfig.json', 'tsconfig.base.json', 'jsconfig.json']) {
      if (this.paths.has(cfg)) this.addTsconfig(read(cfg));
    }
    this.indexPython();
  }

  // ---------------------------------------------------------------- configuration

  private addPackage(path: string, text: string | undefined) {
    const json = text ? (parseLooseJson(text) as Record<string, unknown> | undefined) : undefined;
    const name = typeof json?.name === 'string' ? json.name : null;
    if (!name) return;
    const entries: string[] = [];
    for (const key of ['source', 'module', 'main', 'types', 'typings']) if (typeof json?.[key] === 'string') entries.push(json[key] as string);
    const exp = json?.exports;
    const dot = typeof exp === 'string' ? exp : exp && typeof exp === 'object' ? (exp as Record<string, unknown>)['.'] : undefined;
    const pick = (v: unknown): void => {
      if (typeof v === 'string') entries.push(v);
      else if (v && typeof v === 'object') for (const k of ['source', 'import', 'default', 'require', 'types']) pick((v as Record<string, unknown>)[k]);
    };
    pick(dot);
    this.packages.push({ name, dir: dirname(path), entries });
  }

  private addGoModule(path: string, text: string | undefined) {
    const m = text?.match(/^\s*module\s+(\S+)/m);
    if (m) this.goModules.push({ module: m[1], dir: dirname(path) });
    this.goModules.sort((a, b) => b.module.length - a.module.length);
  }

  private addTsconfig(text: string | undefined) {
    const json = text ? (parseLooseJson(text) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined) : undefined;
    const co = json?.compilerOptions;
    if (!co) return;
    if (typeof co.baseUrl === 'string') this.baseUrl = joinPath(co.baseUrl);
    const base = this.baseUrl ?? '';
    for (const [pattern, targets] of Object.entries(co.paths ?? {})) {
      if (!Array.isArray(targets)) continue;
      const star = pattern.indexOf('*');
      this.aliases.push({
        prefix: star < 0 ? pattern : pattern.slice(0, star),
        suffix: star < 0 ? '' : pattern.slice(star + 1),
        targets: targets.filter((t) => typeof t === 'string').map((t) => joinPath(base, t)),
      });
    }
  }

  private indexPython() {
    const isPkg = (d: string) => this.paths.has(d ? `${d}/__init__.py` : '__init__.py');
    for (const p of this.paths) {
      if (!p.endsWith('.py') && !p.endsWith('.pyi')) continue;
      const stem = p.replace(/\.pyi?$/, '');
      const parts = stem.split('/');
      const isInit = parts[parts.length - 1] === '__init__';
      if (isInit) parts.pop();
      // canonical name: from the first ancestor that is not a package
      let root = parts.length - 1;
      while (root > 0 && isPkg(parts.slice(0, root).join('/'))) root--;
      const canonical = parts.slice(root).join('.');
      const full = parts.join('.');
      for (const name of [canonical, full]) if (name && !this.pyModules.has(name)) this.pyModules.set(name, p);
    }
  }

  /** Registers a parsed Java file's package (class = file name). */
  addJavaFile(path: string, pkg: string | undefined) {
    const cls = path.slice(path.lastIndexOf('/') + 1).replace(/\.java$/, '');
    const fq = pkg ? `${pkg}.${cls}` : cls;
    this.javaClasses.set(fq, path);
    if (pkg) {
      let list = this.javaPackages.get(pkg);
      if (!list) this.javaPackages.set(pkg, (list = []));
      list.push(path);
    }
  }

  javaClass(fq: string): string | undefined {
    return this.javaClasses.get(fq);
  }

  // ---------------------------------------------------------------- resolution

  private tryJs(base: string): string | null {
    if (!base) return null;
    if (this.paths.has(base)) return base;
    const swapped = base.replace(/\.(m|c)?jsx?$/, '');
    const stems = swapped !== base ? [swapped, base] : [base];
    for (const stem of stems) {
      for (const ext of JS_EXT) if (this.paths.has(stem + ext)) return stem + ext;
    }
    for (const ext of JS_EXT) if (this.paths.has(`${base}/index${ext}`)) return `${base}/index${ext}`;
    return null;
  }

  private resolveJs(from: string, spec: string): string[] {
    if (spec.startsWith('.')) {
      const hit = this.tryJs(joinPath(dirname(from), spec));
      return hit ? [hit] : [];
    }
    for (const a of this.aliases) {
      if (!spec.startsWith(a.prefix) || !spec.endsWith(a.suffix) || spec.length < a.prefix.length + a.suffix.length) continue;
      const mid = spec.slice(a.prefix.length, spec.length - a.suffix.length);
      for (const t of a.targets) {
        const hit = this.tryJs(t.replace('*', mid));
        if (hit) return [hit];
      }
    }
    // workspace packages: longest name first
    let best: (typeof this.packages)[number] | null = null;
    for (const p of this.packages) if ((spec === p.name || spec.startsWith(`${p.name}/`)) && (!best || p.name.length > best.name.length)) best = p;
    if (best) {
      const sub = spec.slice(best.name.length + 1);
      const candidates = sub
        ? [joinPath(best.dir, sub), joinPath(best.dir, 'src', sub)]
        : [
            ...best.entries.flatMap((e) => [joinPath(best.dir, e), joinPath(best.dir, e.replace(/^\.?\/?(dist|lib|build|out)\//, 'src/'))]),
            joinPath(best.dir, 'src/index'),
            joinPath(best.dir, 'index'),
          ];
      for (const c of candidates) {
        const hit = this.tryJs(c.replace(/\.d\.ts$/, ''));
        if (hit) return [hit];
      }
    }
    if (this.baseUrl !== null) {
      const hit = this.tryJs(joinPath(this.baseUrl, spec));
      if (hit) return [hit];
    }
    if (spec.startsWith('@/') || spec.startsWith('~/')) {
      const hit = this.tryJs(joinPath('src', spec.slice(2)));
      if (hit) return [hit];
    }
    return [];
  }

  private pyFile(base: string): string | null {
    for (const c of [`${base}.py`, `${base}.pyi`, `${base}/__init__.py`]) if (this.paths.has(c)) return c;
    return null;
  }

  private resolvePython(from: string, imp: ImportFact): string[] {
    const spec = imp.spec;
    const out: string[] = [];
    if (spec.startsWith('.')) {
      const dots = spec.match(/^\.+/)![0].length;
      let base = dirname(from);
      for (let i = 1; i < dots; i++) base = dirname(base);
      const rest = spec.slice(dots).replace(/\./g, '/');
      const mod = rest ? joinPath(base, rest) : base;
      for (const m of imp.members ?? []) {
        const hit = this.pyFile(joinPath(mod, m));
        if (hit) out.push(hit);
      }
      if (!out.length) {
        const hit = this.pyFile(mod);
        if (hit) out.push(hit);
      }
      return out;
    }
    for (const m of imp.members ?? []) {
      const hit = this.pyModules.get(`${spec}.${m}`);
      if (hit) out.push(hit);
    }
    if (!out.length) {
      // `import a.b.c` binds `a` but loads a.b.c; fall back to the longest existing prefix
      const parts = spec.split('.');
      for (let k = parts.length; k > 0; k--) {
        const hit = this.pyModules.get(parts.slice(0, k).join('.'));
        if (hit) {
          out.push(hit);
          break;
        }
      }
    }
    return out;
  }

  private resolveGo(spec: string): string[] {
    for (const m of this.goModules) {
      if (spec !== m.module && !spec.startsWith(`${m.module}/`)) continue;
      const dir = joinPath(m.dir, spec.slice(m.module.length + 1));
      return (this.byDir.get(dir) ?? []).filter((p) => p.endsWith('.go') && !p.endsWith('_test.go')).slice(0, MAX_FANOUT);
    }
    return [];
  }

  private resolveJava(imp: ImportFact): string[] {
    if (imp.wildcard) {
      const direct = this.javaPackages.get(imp.spec);
      if (direct) return direct.slice(0, MAX_FANOUT);
    }
    const parts = imp.spec.split('.');
    for (let k = parts.length; k > 1; k--) {
      const hit = this.javaClasses.get(parts.slice(0, k).join('.'));
      if (hit) return [hit];
    }
    return [];
  }

  /** Repository paths an import refers to (empty for external packages). */
  resolve(from: string, family: Family, imp: ImportFact): string[] {
    const hits = family === 'js' ? this.resolveJs(from, imp.spec) : family === 'python' ? this.resolvePython(from, imp) : family === 'go' ? this.resolveGo(imp.spec) : this.resolveJava(imp);
    return hits.filter((p) => p !== from);
  }

  /** Files in the same directory (Go packages, Java packages without imports). */
  siblings(path: string): string[] {
    return this.byDir.get(dirname(path)) ?? [];
  }

  has(path: string): boolean {
    return this.paths.has(path);
  }
}

/**
 * Code a test file most likely exercises, from naming conventions: foo.test.ts → foo.ts, foo_test.go → foo.go,
 * test_foo.py → foo.py, FooTest.java → Foo.java.
 */
export function testSubjects(testPath: string, resolver: ImportResolver, javaPkg?: string): string[] {
  const name = testPath.slice(testPath.lastIndexOf('/') + 1);
  const dir = dirname(testPath);
  let m: RegExpMatchArray | null;
  if ((m = name.match(/^(.+)\.(test|spec)\.([cm]?[jt]sx?)$/))) {
    const stem = m[1];
    const dirs = [dir, dirname(dir), joinPath(dirname(dir), 'src')];
    for (const d of dirs) {
      for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) {
        const p = joinPath(d, stem + ext);
        if (resolver.has(p)) return [p];
      }
    }
    return [];
  }
  if ((m = name.match(/^(.+)_test\.go$/))) {
    const p = joinPath(dir, `${m[1]}.go`);
    return resolver.has(p) ? [p] : [];
  }
  if ((m = name.match(/^test_(.+)\.py$/)) || (m = name.match(/^(.+)_test\.py$/))) {
    const stem = m[1];
    for (const d of [dir, dirname(dir)]) {
      const p = joinPath(d, `${stem}.py`);
      if (resolver.has(p)) return [p];
    }
    return [];
  }
  if ((m = name.match(/^(.+?)(Tests?|IT)\.java$/)) || (m = name.match(/^Test(.+)\.java$/))) {
    const fq = javaPkg ? `${javaPkg}.${m[1]}` : m[1];
    const hit = resolver.javaClass(fq);
    return hit ? [hit] : [];
  }
  return [];
}
