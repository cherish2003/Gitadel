import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeRepository, buildFileDetail, ParserPool, summarizeHistory, timelineOf, type AnalysisResult, type SnapshotFile } from '../src/analyzer';
import { lineKinds } from '../src/analyzer/metrics';
import { languageOf } from '../src/analyzer/languages';
import { validateCityModel, validateFileDetail, type CityModel } from '../src/contract';

let pool: ParserPool;
beforeAll(async () => {
  pool = await ParserPool.create({ grammar: (id) => `node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-${id}.wasm` });
});

const file = (path: string, text: string): SnapshotFile => ({ path, size: text.length, text });
const lines = (...l: string[]) => l.join('\n') + '\n';

async function analyze(files: SnapshotFile[]): Promise<AnalysisResult & { city: CityModel }> {
  const res = await analyzeRepository({ owner: 'acme', name: 'shop', defaultBranch: 'main', generatedAt: '2025-01-01T00:00:00Z', files }, { parsers: pool });
  const v = validateCityModel(res.model);
  expect(v.errors).toEqual([]);
  expect(v.warnings).toEqual([]);
  return { ...res, city: v.model! };
}

const symbolsOf = (city: CityModel, path: string) => city.files.find((f) => f.id === `f:${path}`)!.symbols ?? [];
const edge = (city: CityModel, from: string, to: string) => city.edges.find((e) => e.from === `f:${from}` && e.to === `f:${to}`);

const TS_FILES = [
  file('package.json', '{ "name": "shop", "main": "dist/index.js" }'),
  file('tsconfig.json', lines('{', '  // aliases used by the app', '  "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["src/lib/*"] }, },', '}')),
  file(
    'src/cart.ts',
    lines(
      "import { cents } from './lib/money';",
      "import { taxFor } from '@lib/tax';",
      '',
      'export interface Item { price: number; qty: number }',
      '',
      'export function total(items: Item[], coupon?: string): number {',
      '  let sum = 0;',
      '  for (const it of items) {',
      '    if (it.qty <= 0) continue;',
      '    sum += it.price * it.qty;',
      '  }',
      "  if (coupon === 'SAVE10' && sum > 50) {",
      '    sum = sum * 0.9;',
      "  } else if (coupon === 'HALF') {",
      '    sum = sum / 2;',
      '  }',
      '  return cents(sum + taxFor(sum));',
      '}',
      '',
      'export class Cart {',
      '  items: Item[] = [];',
      '  add(item: Item) {',
      '    this.items.push(item);',
      '  }',
      '  checkout(coupon?: string) {',
      '    try {',
      '      return total(this.items, coupon);',
      '    } catch (err) {',
      '      return -1;',
      '    } finally {',
      '      this.items = [];',
      '    }',
      '  }',
      '}',
      '',
      "export const describeCart = (c: Cart) => (c.items.length ? 'items' : 'empty');",
    ),
  ),
  file('src/lib/money.ts', 'export const cents = (n: number) => Math.round(n * 100) / 100;\n'),
  file('src/lib/tax.ts', lines('export function taxFor(n: number) {', '  return n > 100 ? n * 0.2 : n * 0.1;', '}')),
  file('src/lib/dead.ts', lines('export function early(x: number) {', '  if (x > 0) {', '    return 1;', '  }', '  return 2;', '  x++;', '}')),
  file(
    'src/cart.test.ts',
    lines(
      "import { describe, it, expect } from 'vitest';",
      "import { total } from './cart';",
      '',
      "describe('cart', () => {",
      "  it('sums items', () => {",
      '    expect(total([{ price: 2, qty: 3 }])).toBe(6.6);',
      '  });',
      "  it('skips empty carts', () => {",
      '    expect(total([])).toBe(0);',
      '  });',
      '});',
    ),
  ),
  file('README.md', '# shop\n\nTODO: write docs\n'),
];

describe('analyzer: line metrics', () => {
  it('does not mistake strings for comments', () => {
    const ts = languageOf('a.ts');
    const k = lineKinds(['const route = "/src/*path";', 'const x = 1; /* starts', 'still comment */ const y = 2;', '', '// note', 'const t = `a', '/* inside a template */', '`;'], ts);
    expect([...k]).toEqual([2, 2, 2, 0, 1, 2, 2, 2]);
    const py = languageOf('a.py');
    expect([...lineKinds(['x = "#not a comment"', '# comment', 'doc = """', "it's # all text", '"""'], py)]).toEqual([2, 1, 2, 2, 2]);
  });
});

describe('analyzer: TypeScript', () => {
  it('finds functions, classes, tests, complexity and import edges', async () => {
    const { city } = await analyze(TS_FILES);
    const cart = Object.fromEntries(symbolsOf(city, 'src/cart.ts').map((s) => [s.id, s]));
    expect(Object.keys(cart).sort()).toEqual(['Cart', 'Cart.add', 'Cart.checkout', 'describeCart', 'total']);
    expect(cart.total).toMatchObject({ kind: 'function', exported: true, complexity: 6, lines: [6, 18] });
    expect(cart['Cart.checkout']).toMatchObject({ kind: 'method', parentId: 'Cart', complexity: 2 });
    expect(cart.describeCart.complexity).toBe(2);
    expect(cart.Cart).toMatchObject({ kind: 'class', complexity: 3 });

    const tests = symbolsOf(city, 'src/cart.test.ts');
    expect(tests.map((s) => [s.kind, s.name])).toEqual([
      ['suite', 'cart'],
      ['test', 'sums items'],
      ['test', 'skips empty carts'],
    ]);
    expect(tests[1].parentId).toBe(tests[0].id);

    expect(edge(city, 'src/cart.ts', 'src/lib/money.ts')?.kind).toBe('import');
    expect(edge(city, 'src/cart.ts', 'src/lib/tax.ts')?.kind).toBe('import'); // tsconfig path alias
    expect(edge(city, 'src/cart.test.ts', 'src/cart.ts')?.kind).toBe('test');
    expect(city.edges).toHaveLength(3);

    const metrics = city.files.find((f) => f.id === 'f:src/cart.ts')!;
    expect(metrics.loc).toBe(32);
    expect(metrics.lineCount).toBe(36);
    expect(metrics.debt.breakdown.missingTests).toBe(0);
    expect(city.files.find((f) => f.id === 'f:README.md')!.debt.breakdown.todos).toBeGreaterThan(0);
  });

  it('builds control flow for FileDetail', async () => {
    const { index } = await analyze(TS_FILES);
    const entry = index.get('f:src/cart.ts')!;
    const text = TS_FILES.find((f) => f.path === 'src/cart.ts')!.text!;
    const d = buildFileDetail({ fileId: entry.id, path: entry.path, text, parsers: pool, imports: entry.imports, idOfPath: (p) => `f:${p}` });
    const v = validateFileDetail(d, { fileId: entry.id });
    expect(v.errors).toEqual([]);
    expect(v.warnings).toEqual([]);
    const total = v.detail!.symbols.find((s) => s.id === 'total')!;
    const kinds = total.cfg!.nodes.map((n) => `${n.kind}@${n.lines[0]}`);
    expect(kinds).toEqual(['entry@6', 'block@7', 'loop@8', 'branch@9', 'block@9', 'block@10', 'branch@12', 'block@13', 'branch@14', 'block@15', 'return@17', 'exit@18']);
    const edges = total.cfg!.edges.map((e) => `${e.from}>${e.to}:${e.kind}`);
    expect(edges).toContain('n4>n2:back'); // `continue` returns to the loop
    expect(edges).toContain('n2>n6:false'); // the loop exits to the coupon check
    expect(edges).toContain('n10>exit:return');
    // calls into other buildings
    expect(total.calls).toEqual([
      { line: 17, external: { name: 'cents', path: 'src/lib/money.ts', fileId: 'f:src/lib/money.ts' } },
      { line: 17, external: { name: 'taxFor', path: 'src/lib/tax.ts', fileId: 'f:src/lib/tax.ts' } },
    ]);
    const checkout = v.detail!.symbols.find((s) => s.id === 'Cart.checkout')!;
    expect(checkout.cfg!.nodes.map((n) => n.kind)).toEqual(['entry', 'try', 'catch', 'return', 'return', 'finally', 'block', 'exit']);
    expect(checkout.calls).toEqual([{ line: 27, symbolId: 'total' }]);

    const dead = buildFileDetail({ fileId: 'f:src/lib/dead.ts', path: 'src/lib/dead.ts', text: TS_FILES.find((f) => f.path === 'src/lib/dead.ts')!.text!, parsers: pool });
    const early = dead.symbols![0];
    expect(early.cfg!.nodes.find((n) => n.lines[0] === 6)).toMatchObject({ kind: 'block', dead: true });
  });
});

describe('analyzer: Python, Go and Java', () => {
  it('reads Python packages, relative imports and tests', async () => {
    const { city } = await analyze([
      file('pkg/__init__.py', ''),
      file('pkg/util.py', lines('def helper(x):', '    return x * 2')),
      file(
        'pkg/core.py',
        lines(
          'from .util import helper',
          '',
          '',
          'def grade(score):',
          '    if score >= 90:',
          '        return "A"',
          '    elif score >= 80:',
          '        return "B"',
          '    else:',
          '        for bonus in range(3):',
          '            if helper(bonus) > score:',
          '                break',
          '        return "C"',
          '',
          '',
          'class Report:',
          '    def __init__(self, rows):',
          '        self.rows = rows',
          '',
          '    def summary(self):',
          '        return [grade(r) for r in self.rows if r]',
        ),
      ),
      file('tests/test_core.py', lines('from pkg.core import grade', '', '', 'def test_grade_a():', '    assert grade(95) == "A"')),
    ]);
    const core = Object.fromEntries(symbolsOf(city, 'pkg/core.py').map((s) => [s.id, s]));
    expect(core.grade).toMatchObject({ kind: 'function', complexity: 5, exported: true });
    expect(core['Report.__init__']).toMatchObject({ kind: 'constructor', parentId: 'Report' });
    expect(core['Report.summary'].complexity).toBe(2);
    expect(symbolsOf(city, 'tests/test_core.py')[0]).toMatchObject({ kind: 'test', name: 'test_grade_a' });
    expect(edge(city, 'pkg/core.py', 'pkg/util.py')?.kind).toBe('import');
    expect(edge(city, 'tests/test_core.py', 'pkg/core.py')?.kind).toBe('test');
  });

  it('reads Go modules, methods and same-package tests', async () => {
    const { city } = await analyze([
      file('go.mod', 'module example.com/app\n\ngo 1.22\n'),
      file('main.go', lines('package main', '', 'import (', '\t"fmt"', '', '\t"example.com/app/store"', ')', '', 'func main() {', '\ts := store.New()', '\tfmt.Println(s.Get("a"))', '}')),
      file(
        'store/store.go',
        lines(
          'package store',
          '',
          'type Store struct {',
          '\tdata map[string]int',
          '}',
          '',
          'func New() *Store {',
          '\treturn &Store{data: map[string]int{}}',
          '}',
          '',
          'func (s *Store) Get(key string) int {',
          '\tif v, ok := s.data[key]; ok && v > 0 {',
          '\t\treturn v',
          '\t}',
          '\treturn 0',
          '}',
        ),
      ),
      file('store/store_test.go', lines('package store', '', 'import "testing"', '', 'func TestGet(t *testing.T) {', '\tif New().Get("x") != 0 {', '\t\tt.Fatal("expected zero")', '\t}', '}')),
    ]);
    const store = Object.fromEntries(symbolsOf(city, 'store/store.go').map((s) => [s.id, s]));
    expect(store['Store.Get']).toMatchObject({ kind: 'method', parentId: 'Store', complexity: 3, exported: true });
    expect(store.New.exported).toBe(true);
    expect(symbolsOf(city, 'store/store_test.go')[0]).toMatchObject({ kind: 'test', name: 'TestGet' });
    expect(edge(city, 'main.go', 'store/store.go')?.kind).toBe('import');
    expect(edge(city, 'store/store_test.go', 'store/store.go')?.kind).toBe('test');
  });

  it('reads Java packages, constructors and JUnit tests', async () => {
    const { city } = await analyze([
      file('src/main/java/com/acme/util/Money.java', lines('package com.acme.util;', '', 'public class Money {', '    public static long cents(double v) {', '        return Math.round(v * 100);', '    }', '}')),
      file(
        'src/main/java/com/acme/Cart.java',
        lines(
          'package com.acme;',
          '',
          'import com.acme.util.Money;',
          'import java.util.List;',
          '',
          'public class Cart {',
          '    private final List<Double> prices;',
          '',
          '    public Cart(List<Double> prices) {',
          '        this.prices = prices;',
          '    }',
          '',
          '    public long total() {',
          '        double sum = 0;',
          '        for (double p : prices) {',
          '            if (p < 0) {',
          '                throw new IllegalArgumentException("negative");',
          '            }',
          '            sum += p;',
          '        }',
          '        return Money.cents(sum);',
          '    }',
          '}',
        ),
      ),
      file('src/test/java/com/acme/CartTest.java', lines('package com.acme;', '', 'import org.junit.jupiter.api.Test;', '', 'class CartTest {', '    @Test', '    void sumsPrices() {', '        new Cart(java.util.List.of(1.0)).total();', '    }', '}')),
    ]);
    const cart = Object.fromEntries(symbolsOf(city, 'src/main/java/com/acme/Cart.java').map((s) => [s.id, s]));
    expect(cart['Cart.total']).toMatchObject({ kind: 'method', complexity: 3, exported: true });
    expect(cart['Cart.Cart'].kind).toBe('constructor');
    const tests = symbolsOf(city, 'src/test/java/com/acme/CartTest.java');
    expect(tests.map((s) => s.kind)).toEqual(['suite', 'test']);
    expect(edge(city, 'src/main/java/com/acme/Cart.java', 'src/main/java/com/acme/util/Money.java')?.kind).toBe('import');
    expect(edge(city, 'src/test/java/com/acme/CartTest.java', 'src/main/java/com/acme/Cart.java')?.kind).toBe('test');
  });
});

describe('analyzer: history', () => {
  const history = {
    truncated: true,
    commits: [
      { sha: 'c0', time: '2024-12-01T00:00:00Z', author: { name: 'Ada', email: '1+ada@users.noreply.github.com' }, files: [{ path: 'a.ts', added: 10, deleted: 0 }] },
      {
        sha: 'c1',
        time: '2024-12-20T00:00:00Z',
        author: { name: 'Bob', email: 'bob@example.com' },
        files: [
          { path: 'b.ts', added: 5, deleted: 0, status: 'A' as const },
          { path: 'a.ts', added: 3, deleted: 1 },
        ],
      },
      { sha: 'c2', time: '2024-12-10T00:00:00Z', author: { name: 'Ada', email: '1+ada@users.noreply.github.com' }, files: [{ path: 'b.ts', added: 0, deleted: 5, status: 'D' as const }] },
    ],
  };

  it('summarises ages, churn and authors', () => {
    const s = summarizeHistory(history, Date.parse('2025-01-01T00:00:00Z'));
    expect(s.contributors.map((c) => [c.id, c.login])).toEqual([
      ['u:ada', 'ada'],
      ['u:bob@example.com', 'Bob'],
    ]);
    const a = s.perFile.get('a.ts')!;
    expect(a.commitCount).toBe(2);
    expect(new Date(a.createdAt).toISOString()).toBe('2024-12-01T00:00:00.000Z'); // window start: older than the window
    expect(a.churn30).toBe(4); // the window's first commit is not churn
    expect(s.perFile.has('b.ts')).toBe(false);
  });

  it('replays line counts backwards from HEAD', () => {
    const s = summarizeHistory(history, Date.parse('2025-01-01T00:00:00Z'));
    const tl = timelineOf(history, s.authorIds, (p) => (p === 'a.ts' ? { id: 'f:a.ts', loc: 24, lines: 30, complexity: 6, debt: 10 } : undefined), (p) => `f:${p}`);
    expect(tl.commits.map((c) => c.time.slice(0, 10))).toEqual(['2024-12-01', '2024-12-20', '2024-12-20']); // clamped
    expect(tl.deltas).toEqual([
      {
        commitIndex: 0,
        changes: [
          { id: 'f:a.ts', op: 'add', loc: 14, complexity: 3.5, debt: 10 },
          { id: 'f:a.ts', op: 'modify', loc: 22, complexity: 5.5, debt: 10 },
        ],
      },
      {
        commitIndex: 1,
        changes: [
          { id: 'f:a.ts', op: 'modify', loc: 24, complexity: 6, debt: 10 },
          { id: 'f:b.ts', op: 'add', path: 'b.ts', loc: 4, complexity: 0.3, debt: 20 },
        ],
      },
      { commitIndex: 2, changes: [{ id: 'f:b.ts', op: 'delete', path: 'b.ts' }] },
    ]);
  });
});
