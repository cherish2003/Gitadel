import { z } from 'zod';

/** Independent of the Gitadel application and CityModel versions. */
export const WORLD_VERSION = '1.0' as const;
const id = z.string().min(1);
const line = z.number().int().positive();
export const SourceReferenceSchema = z.object({
  path: z.string().refine(p => !p.startsWith('/') && !p.split('/').some(part => part === '..' || part === '.')),
  lines: z.tuple([line, line]).refine(([start, end]) => start <= end).optional(),
});
export const EvidenceSchema = z.object({
  status: z.enum(['observed', 'inferred']),
  basis: z.enum(['inventory', 'syntax', 'static-resolution', 'test-name']),
  source: SourceReferenceSchema,
});
export const WorldEntitySchema = z.object({
  id, name: z.string(), kind: z.enum(['repository', 'directory', 'file', 'class', 'function', 'method', 'constructor', 'test', 'suite', 'api', 'service', 'database', 'infrastructure']),
  evidence: EvidenceSchema,
});
export const WorldRelationshipSchema = z.object({
  from: id, to: id, kind: z.enum(['contains', 'imports', 'candidate-test']),
  evidence: EvidenceSchema,
});
export const WorldEventSchema = z.object({
  type: z.literal('snapshot.created'), at: z.iso.datetime(), revision: id.nullable(),
});
export const WorldSnapshotSchema = z.object({
  schemaVersion: z.literal(WORLD_VERSION), repository: z.object({ owner: id, name: id }),
  revision: id.nullable(), generatedAt: z.iso.datetime(),
  entities: z.array(WorldEntitySchema), relationships: z.array(WorldRelationshipSchema),
  diagnostics: z.array(z.object({ fileId: id, reason: z.enum(['symbols-unavailable', 'syntax-errors', 'symbols-truncated', 'unresolved-import']), detail: z.string().optional(), line: line.optional() })),
  events: z.array(WorldEventSchema),
});
export type WorldSnapshot = z.infer<typeof WorldSnapshotSchema>;
export type WorldRelationship = z.infer<typeof WorldRelationshipSchema>;
export type WorldEntity = z.infer<typeof WorldEntitySchema>;
export type WorldEvent = z.infer<typeof WorldEventSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type SourceReference = z.infer<typeof SourceReferenceSchema>;

/** Validate structure, identity, graph closure, hierarchy and revision consistency at import boundaries. */
export function parseWorld(input: unknown): WorldSnapshot {
  const world = WorldSnapshotSchema.parse(input);
  const ids = new Map(world.entities.map(e => [e.id, e]));
  if (ids.size !== world.entities.length) throw new Error('Duplicate world entity ID');
  const roots = world.entities.filter(e => e.kind === 'repository');
  if (roots.length !== 1 || roots[0].evidence.source.path !== '') throw new Error('Expected one repository root');
  for (const entity of world.entities) {
    if (entity.kind !== 'repository' && !entity.evidence.source.path) throw new Error('Missing source path');
    if (['class', 'function', 'method', 'constructor', 'suite', 'test'].includes(entity.kind) && !entity.evidence.source.lines)
      throw new Error('Missing symbol source range');
  }
  const parent = new Map<string, string>();
  for (const r of world.relationships) {
    if (!ids.has(r.from) || !ids.has(r.to)) throw new Error('Unknown relationship endpoint');
    if (r.kind === 'contains') {
      if (parent.has(r.to) || r.to === roots[0].id) throw new Error('Invalid containment parent');
      parent.set(r.to, r.from);
    } else if (ids.get(r.from)?.kind !== 'file' || ids.get(r.to)?.kind !== 'file') throw new Error('Expected file relationship');
    const source = ids.get(r.kind === 'contains' ? r.to : r.from)!;
    if (r.evidence.source.path !== source.evidence.source.path) throw new Error('Mismatched relationship citation');
    if (r.kind === 'candidate-test' && (r.evidence.status !== 'inferred' || r.evidence.basis !== 'test-name'))
      throw new Error('Invalid test candidate evidence');
    if (r.kind === 'imports' && (r.evidence.status !== 'inferred' || r.evidence.basis !== 'static-resolution' || !r.evidence.source.lines))
      throw new Error('Invalid static resolution evidence');
  }
  const rooted = new Set([roots[0].id]);
  for (const entity of world.entities) {
    const path = new Set<string>();
    let cursor = entity.id;
    while (!rooted.has(cursor)) {
      if (path.has(cursor) || !parent.has(cursor)) throw new Error('Disconnected or cyclic containment');
      path.add(cursor);
      cursor = parent.get(cursor)!;
    }
    for (const member of path) rooted.add(member);
  }
  if (world.diagnostics.some(d => ids.get(d.fileId)?.kind !== 'file')) throw new Error('Unknown diagnostic file');
  if (world.events.some(e => e.revision !== world.revision || e.at !== world.generatedAt)) throw new Error('Mismatched snapshot event');
  return world;
}
