import type { WorldSnapshot, WorldRelationship } from '../contract/world';

export function navigationIndex(world: WorldSnapshot) {
  const entities = new Map(world.entities.map(e => [e.id, e]));
  const incoming = new Map<string, WorldRelationship[]>();
  const outgoing = new Map<string, WorldRelationship[]>();
  for (const edge of world.relationships) {
    for (const [index, key] of [[incoming, edge.to], [outgoing, edge.from]] as const) {
      const list = index.get(key);
      if (list) list.push(edge);
      else index.set(key, [edge]);
    }
  }
  return { entities, incoming, outgoing };
}
