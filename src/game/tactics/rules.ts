/** A bounded, authored engineering match. Costs are game rules; checks execute generated code. */
export const moves = [
  { id: 'cache', title: 'Build a cache', cost: 2, zone: 'Cache', detail: 'Reuse query results. Fast for repeat reads, but writes can leave stale data.' },
  { id: 'index', title: 'Index the catalog', cost: 3, zone: 'Catalog', detail: 'Build a lookup table. Predictable reads and live object updates; costs more effort.' },
  { id: 'invalidate', title: 'Invalidate on writes', cost: 1, zone: 'Cache', detail: 'Clear cached results after a price update. Requires a cache.' },
  { id: 'isolate', title: 'Isolate tenants', cost: 1, zone: 'Gateway', detail: 'Scope lookups and cache keys to the requesting tenant.' },
  { id: 'hold', title: 'Hold resources', cost: 0, zone: 'Service', detail: 'Keep the implementation and test it against the next event.' },
] as const;
export type Move = typeof moves[number]['id'];
export interface Design { cache: boolean; index: boolean; invalidate: boolean; isolate: boolean }
export interface Check { name: string; passed: boolean; detail: string }
export interface Report { checks: Check[]; operations: number; passed: boolean; error?: string }
export interface Turn { round: number; move: Move; report: Report; source: string }
export interface Match { design: Design; budget: number; health: number; round: number; history: Turn[] }
export const events = [
  { title: 'The launch rush', brief: '20 customers ask for the last product in a 20-item catalog. Serve every request correctly in at most 60 catalog operations.', threat: 'Repeated scans overwhelm the catalog.', lesson: 'Caching reuses answers; an index makes lookups cheap. Both can handle this traffic.' },
  { title: 'The flash sale', brief: 'Read a product, change its price, then read it again. The new price must be visible immediately. The traffic check still applies.', threat: 'Yesterday’s answer is now wrong.', lesson: 'A cache needs a write policy. An index can point to live records instead of storing old answers.' },
  { title: 'A second storefront', brief: 'Two tenants now use the same product ID with different prices. Keep their data separate, honor writes, and sustain the traffic.', threat: 'A shared identifier can leak another tenant’s result.', lesson: 'Isolation must reach every lookup and every cache key, not just the entry point.' },
] as const;
export function newMatch(): Match { return { design: { cache: false, index: false, invalidate: false, isolate: false }, budget: 6, health: 3, round: 0, history: [] }; }
export function unavailable(s: Match, move: Move): string | null {
  const card = moves.find((m) => m.id === move)!;
  if (s.round >= events.length || s.health <= 0) return 'Match finished';
  if (card.cost > s.budget) return 'Not enough effort';
  if (move !== 'hold' && s.design[move]) return 'Already installed';
  if (move === 'invalidate' && !s.design.cache) return 'Build a cache first';
  if (move === 'cache' && s.design.index || move === 'index' && s.design.cache) return 'Choose one read strategy for this match';
  return null;
}
export function preview(s: Match, move: Move): Design {
  if (unavailable(s, move)) throw new Error(unavailable(s, move)!);
  return move === 'hold' ? { ...s.design } : { ...s.design, [move]: true };
}
export function resolve(s: Match, move: Move, report: Report): Match {
  const design = preview(s, move);
  return { design, budget: s.budget - moves.find((m) => m.id === move)!.cost, health: s.health - (report.passed ? 0 : 1), round: s.round + 1,
    history: [...s.history, { round: s.round, move, report, source: generateSource(design) }] };
}
export function outcome(s: Match): 'playing' | 'won' | 'lost' {
  if (s.health <= 0) return 'lost';
  if (s.round < events.length) return 'playing';
  return s.history.at(-1)?.report.passed ? 'won' : 'lost';
}
/** Only fixed templates and boolean design flags enter generated source. */
export function generateSource(d: Design): string {
  return `function createService(products) {
  let operations = 0;
  const key = (tenant, id) => ${d.isolate ? 'JSON.stringify([tenant, id])' : 'id'};
${d.cache ? '  const cache = new Map();\n' : ''}${d.index ? '  const index = new Map();\n  for (const product of products) {\n    operations++;\n    index.set(key(product.tenant, product.id), product);\n  }\n' : ''}  function read(tenant, id) {
${d.cache ? '    const k = key(tenant, id);\n    if (cache.has(k)) return cache.get(k);\n' : ''}${d.index ? '    operations++;\n    const product = index.get(key(tenant, id));' : `    const product = products.find((p) => {\n      operations++;\n      return p.id === id${d.isolate ? ' && p.tenant === tenant' : ''};\n    });`}
    const price = product?.price ?? null;
${d.cache ? '    cache.set(k, price);\n' : ''}    return price;
  }
  function update(tenant, id, price) {
    const product = products.find((p) => p.id === id && p.tenant === tenant);
    if (product) product.price = price;
${d.invalidate ? '    cache.clear();\n' : ''}  }
  return { read, update, operations: () => operations };
}`;
}
