import { generateSource, type Design, type Report } from './rules';
interface Product { id: string; tenant: string; price: number }
interface Service { read(tenant: string, id: string): number | null; update(tenant: string, id: string, price: number): void; operations(): number }
/** Executes only our generated finite template; callers cannot supply source or repository input. */
export function verify(design: Design, round: number): Report {
  if (!Number.isInteger(round) || round < 0 || round > 2) throw new Error('Invalid round');
  const create = new Function(`${generateSource(design)}; return createService;`)() as (products: Product[]) => Service;
  const products = () => Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, tenant: 'A', price: i + 10 }));
  const service = create(products());
  const correct = Array.from({ length: 20 }, () => service.read('A', 'p19')).every((price) => price === 29);
  const operations = service.operations();
  const checks = [
    { name: 'Correct catalog answers', passed: correct, detail: correct ? 'All 20 reads returned 29.' : 'At least one read returned the wrong price.' },
    { name: 'Traffic budget', passed: operations <= 60, detail: `${operations} catalog operations / limit 60 (includes index construction; not wall-clock latency).` },
  ];
  if (round >= 1) {
    const sale = create(products());
    sale.read('A', 'p19'); sale.update('A', 'p19', 7);
    const actual = sale.read('A', 'p19');
    checks.push({ name: 'Fresh prices after writes', passed: actual === 7, detail: `Expected 7 after the update; received ${actual}.` });
  }
  if (round >= 2) {
    const tenants = create([{ tenant: 'A', id: 'shared', price: 11 }, { tenant: 'B', id: 'shared', price: 99 }]);
    const a = tenants.read('A', 'shared'); const b = tenants.read('B', 'shared');
    tenants.update('B', 'shared', 88);
    const afterA = tenants.read('A', 'shared'); const afterB = tenants.read('B', 'shared');
    checks.push({ name: 'Tenant isolation', passed: a === 11 && b === 99 && afterA === 11 && afterB === 88, detail: `Before write: A=${a}, B=${b}; after B’s update: A=${afterA}, B=${afterB}. Required: 11/99 → 11/88.` });
  }
  return { checks, operations, passed: checks.every((check) => check.passed) };
}
