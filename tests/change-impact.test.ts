import { describe, expect, it } from 'vitest';
import { formatChangeImpact, traceChangeImpact, type IncomingLink } from '../src/review/impact';

const scan = (links: Record<string, IncomingLink<string>[]>, limit?: number) =>
  traceChangeImpact<string>('changed.ts', (file) => links[file] ?? [], (file) => file, limit);

describe('change impact', () => {
  it('returns deterministic shortest paths through imports and breaks cycles', () => {
    const links: Record<string, IncomingLink<string>[]> = {
      'changed.ts': [{ from: 'b.ts', kind: 'import' }, { from: 'a.ts', kind: 'import' }],
      'a.ts': [{ from: 'changed.ts', kind: 'import' }, { from: 'consumer.ts', kind: 'import' }],
      'b.ts': [{ from: 'consumer.ts', kind: 'import' }],
    };
    expect(scan(links).dependents).toEqual([
      { file: 'a.ts', path: ['a.ts', 'changed.ts'] },
      { file: 'b.ts', path: ['b.ts', 'changed.ts'] },
      { file: 'consumer.ts', path: ['consumer.ts', 'a.ts', 'changed.ts'] },
    ]);
    links['changed.ts'].reverse();
    expect(scan(links).dependents[2].path).toEqual(['consumer.ts', 'a.ts', 'changed.ts']);
  });

  it('deduplicates candidate tests and keeps totals when the visible report is capped', () => {
    const impact = scan({
      'changed.ts': [{ from: 'caller.ts', kind: 'import' }, { from: 'direct.test.ts', kind: 'test' }],
      'caller.ts': [{ from: 'nested.ts', kind: 'import' }, { from: 'direct.test.ts', kind: 'test' }, { from: 'related.test.ts', kind: 'test' }],
      'direct.test.ts': [{ from: 'helper.ts', kind: 'import' }],
    }, 1);
    expect(impact).toMatchObject({
      dependentCount: 2,
      testCount: 2,
      dependents: [{ file: 'caller.ts', path: ['caller.ts', 'changed.ts'] }],
      tests: [{ file: 'direct.test.ts', path: ['direct.test.ts', 'changed.ts'] }],
    });
    expect(formatChangeImpact(impact)).toContain('- [ ] ` caller.ts ` → ` changed.ts `');
  });

  it('formats unusual file names as inert Markdown code spans', () => {
    const impact = scan({ 'changed.ts': [{ from: '<test>`\n.ts', kind: 'test' }] });
    expect(formatChangeImpact(impact)).toContain('`` <test>` .ts `` → ` changed.ts `');
  });
});
