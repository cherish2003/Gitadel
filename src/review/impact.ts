export interface IncomingLink<FileId> {
  from: FileId;
  kind: 'import' | 'test';
}

export interface ImpactPath<FileId> {
  file: FileId;
  path: string[];
}

export interface ChangeImpact<FileId> {
  changed: string;
  dependents: ImpactPath<FileId>[];
  tests: ImpactPath<FileId>[];
  dependentCount: number;
  testCount: number;
}

/** Traverse incoming imports once and retain one shortest explanation per file. */
export function traceChangeImpact<FileId extends string | number>(
  changed: FileId,
  incoming: (file: FileId) => Iterable<IncomingLink<FileId>>,
  filePath: (file: FileId) => string,
  limit = 8,
): ChangeImpact<FileId> {
  const queue = [changed];
  const previous = new Map<FileId, FileId>([[changed, changed]]);
  const testSubject = new Map<FileId, FileId>();

  for (let next = 0; next < queue.length; next++) {
    const dependency = queue[next];
    const links = [...incoming(dependency)].sort((a, b) => {
      const left = filePath(a.from);
      const right = filePath(b.from);
      return left < right ? -1 : left > right ? 1 : 0;
    });
    for (const { from, kind } of links) {
      if (kind === 'test') {
        if (from !== changed && !testSubject.has(from)) testSubject.set(from, dependency);
      } else if (!previous.has(from)) {
        previous.set(from, dependency);
        queue.push(from);
      }
    }
  }

  function route(file: FileId): string[] {
    const path = [filePath(file)];
    while (file !== changed) {
      file = previous.get(file)!;
      path.push(filePath(file));
    }
    return path;
  }

  const tests: ImpactPath<FileId>[] = [];
  for (const [file, subject] of testSubject) {
    if (tests.length >= limit) break;
    tests.push({ file, path: [filePath(file), ...route(subject)] });
  }

  return {
    changed: filePath(changed),
    dependents: queue.slice(1, limit + 1).map((file) => ({ file, path: route(file) })),
    tests,
    dependentCount: queue.length - 1,
    testCount: testSubject.size,
  };
}

export function formatChangeImpact(impact: ChangeImpact<string | number>): string {
  const label = (path: string) => {
    const value = path.replace(/[\r\n]/g, ' ');
    const run = value.match(/`+/g)?.reduce((longest, match) => Math.max(longest, match.length), 0) ?? 0;
    const fence = '`'.repeat(run + 1);
    return `${fence} ${value} ${fence}`;
  };
  const check = ({ path }: ImpactPath<string | number>) => `- [ ] ${path.map(label).join(' → ')}`;
  return [
    '# Gitadel change review',
    '',
    `Changed file ${label(impact.changed)}`,
    '',
    `## Dependents (${impact.dependents.length} of ${impact.dependentCount})`,
    ...impact.dependents.map(check),
    '',
    `## Candidate tests (${impact.tests.length} of ${impact.testCount})`,
    ...impact.tests.map(check),
    '',
    'Paths use static imports and inferred test links from the current repository model. Coverage requires a test run.',
    '',
  ].join('\n');
}
