import { WORLD_VERSION, type Evidence, type WorldEntity, type WorldRelationship, type WorldSnapshot } from '../contract/world';
import type { SymbolSummary } from '../contract/schema';

interface WorldFile { path: string; id: string; symbols?: readonly Pick<SymbolSummary,'id'|'name'|'kind'|'lines'|'parentId'>[] }
const symbolId = (file: string, symbol: string) => 's:' + JSON.stringify([file, symbol]);

export function buildWorld(repo: { owner: string; name: string; headSha?: string; generatedAt: string }, files: Iterable<WorldFile>,
  links: WorldRelationship[], diagnostics: WorldSnapshot['diagnostics']): WorldSnapshot {
  const entities: WorldEntity[] = [];
  const relationships: WorldRelationship[] = [];
  function add(id: string, name: string, kind: WorldEntity['kind'], evidence: Evidence, parent?: string) {
    entities.push({ id, name, kind, evidence });
    if (parent) relationships.push({ from: parent, to: id, kind: 'contains', evidence });
  }
  const inventory = (path: string): Evidence => ({ status: 'observed', basis: 'inventory', source: { path } });
  add('root', repo.name, 'repository', inventory(''));
  const dirs = new Set<string>();
  for (const file of files) {
    const parts = file.path.split('/');
    const filename = parts.pop()!;
    let parent = 'root';
    let path = '';
    for (const part of parts) {
      path = path ? path + '/' + part : part;
      const id = 'd:' + path;
      if (!dirs.has(id)) { dirs.add(id); add(id, part, 'directory', inventory(path), parent); }
      parent = id;
    }
    add(file.id, filename, 'file', inventory(file.path), parent);
    for (const s of file.symbols ?? []) {
      add(symbolId(file.id, s.id), s.name, s.kind, { status: 'observed', basis: 'syntax', source: { path: file.path, lines: s.lines } },
        s.parentId ? symbolId(file.id, s.parentId) : file.id);
    }
  }
  const revision = repo.headSha ?? null;
  return { schemaVersion: WORLD_VERSION, repository: { owner: repo.owner, name: repo.name }, revision, generatedAt: repo.generatedAt,
    entities, relationships: relationships.concat(links), diagnostics, events: [{ type: 'snapshot.created', at: repo.generatedAt, revision }] };
}
