import type { Edge, TreeNode } from '../contract/schema';
import type { WorldRelationship, WorldSnapshot } from '../contract/world';

/** Legacy city test roads combine test imports and filename candidates; Genesis keeps their evidence separate. */
export function cityEdges(links: readonly WorldRelationship[], testFiles: ReadonlySet<string>): Edge[] {
  const edges = new Map<string, Edge>();
  for (const r of links) {
    if (r.kind === 'contains') continue;
    const key = JSON.stringify([r.from, r.to]);
    const edge = edges.get(key);
    const kind = r.kind === 'candidate-test' || testFiles.has(r.from) ? 'test' : 'import';
    if (edge) { edge.weight++; if (kind === 'test') edge.kind = kind; }
    else edges.set(key, { from: r.from, to: r.to, weight: 1, kind });
  }
  return [...edges.values()];
}
export function cityNodes(world: WorldSnapshot): TreeNode[] {
  const parents = new Map<string, string>();
  for (const r of world.relationships) if (r.kind === 'contains') parents.set(r.to, r.from);
  return world.entities.filter(e => ['repository', 'directory', 'file'].includes(e.kind)).map(e => ({
    id: e.id, name: e.name, path: e.evidence.source.path, parentId: parents.get(e.id) ?? null, kind: e.kind === 'file' ? 'file' : 'dir',
  }));
}
