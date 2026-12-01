import { afterAll, beforeAll, expect, it } from 'vitest';
import { analyzeRepository, ParserPool, type RepoSnapshot } from '../src/analyzer';
import { parseWorld, validateCityModel } from '../src/contract';
import { cityEdges, cityNodes } from '../src/world/city';

const files = [
  ['src/shop.ts', 'export class Shop {\n price() { return 12; }\n}\nexport function total() { return 12; }'],
  ['src/shop.test.ts', "import { total } from './shop';\nimport 'external';\nit('works', () => total());"],
  ['assets/opaque.xyz', undefined],
] as const;
const snapshot: RepoSnapshot = { owner: 'acme', name: 'shop', defaultBranch: 'main', generatedAt: '2026-01-01T00:00:00Z', headSha: 'rev1',
  files: files.map(([path, text]) => ({ path, text, size: text?.length ?? 10 })) };
let pool: ParserPool;
beforeAll(async () => { pool = await ParserPool.create({ grammar: id => 'node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-' + id + '.wasm' }); });
afterAll(() => pool.dispose());

it('maps parsed symbols and citations to independently versioned, serializable world and city contracts', async () => {
  const { world, model } = await analyzeRepository(snapshot, { parsers: pool });
  expect(parseWorld(JSON.parse(JSON.stringify(world)))).toEqual(world);
  expect(world.entities.map(e => e.kind)).toEqual(expect.arrayContaining(['repository','directory','file','class','method','function','test']));
  const price = world.entities.find(e => e.name === 'Shop.price')!;
  expect(price.evidence.source).toEqual({ path: 'src/shop.ts', lines: [2,2] });
  const owner = world.entities.find(e => e.name === 'Shop')!;
  expect(world.relationships).toContainEqual(expect.objectContaining({ from: owner.id, to: price.id, kind: 'contains', evidence: expect.objectContaining({ status: 'observed' }) }));
  const between = world.relationships.filter(r => r.from === 'f:src/shop.test.ts' && r.to === 'f:src/shop.ts');
  expect(between.map(r => r.kind)).toEqual(['imports', 'candidate-test']);
  expect(between[0].evidence.source.lines).toEqual([1,1]);
  expect(between[1].evidence.status).toBe('inferred');
  expect(world.diagnostics).toContainEqual({ fileId: 'f:src/shop.test.ts', reason: 'unresolved-import', detail: 'external', line: 2 });
  expect(world.diagnostics).toContainEqual({ fileId: 'f:assets/opaque.xyz', reason: 'symbols-unavailable' });
  expect(cityEdges(world.relationships, new Set(['f:src/shop.test.ts']))).toEqual([{ from: 'f:src/shop.test.ts', to: 'f:src/shop.ts', kind: 'test', weight: 2 }]);
  expect(model.nodes).toEqual(cityNodes(world));
  expect(validateCityModel(model).errors).toEqual([]);
  expect(world.events[0].revision).toBe('rev1');
});
it('retains scoped identities across line shifts and different snapshot order', async () => {
  const { world } = await analyzeRepository(snapshot, { parsers: pool });
  const next = await analyzeRepository({ ...snapshot, headSha: undefined, files: [...snapshot.files].reverse().map(f => ({ ...f, text: f.text && '\n' + f.text })) }, { parsers: pool });
  expect(next.world.entities.map(e => e.id)).toEqual(world.entities.map(e => e.id));
  expect(next.world.entities.find(e => e.name === 'Shop.price')?.evidence.source.lines).toEqual([3,3]);
  expect(next.world.revision).toBeNull();
});
it('rejects unsupported versions, duplicate identities, dangling edges, cycles and reversed line ranges', async () => {
  const { world } = await analyzeRepository(snapshot, { parsers: null });
  expect(() => parseWorld({ ...world, schemaVersion: '2.0' })).toThrow();
  expect(() => parseWorld({ ...world, entities: [...world.entities, world.entities[0]] })).toThrow(/Duplicate/);
  const [first, ...rest] = world.relationships;
  for (const from of ['missing', first.to]) expect(() => parseWorld({ ...world, relationships: [{ ...first, from }, ...rest] })).toThrow();
  expect(() => parseWorld({ ...world, relationships: [{ ...first, evidence: { ...first.evidence, source: { path: 'src', lines: [4,1] } } }, ...rest] })).toThrow();
});

it('reports incomplete parsing and prevents imported candidates from being relabeled as observations', async () => {
  const { world } = await analyzeRepository(snapshot, { parsers: pool, maxSymbolsPerFile: 1 });
  expect(world.diagnostics).toContainEqual({ fileId: 'f:src/shop.ts', reason: 'symbols-truncated' });
  expect(parseWorld(world).revision).toBe('rev1');
  const link = world.relationships.find(r => r.kind === 'candidate-test')!;
  const invalid = { ...link, evidence: { ...link.evidence, status: 'observed' } };
  expect(() => parseWorld({ ...world, relationships: [...world.relationships, invalid] })).toThrow(/candidate evidence/);
});
