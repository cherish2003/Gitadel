/* Writes the JSON Schemas for the backend team: npm run schema */
import { mkdirSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { WORLD_VERSION, WorldSnapshotSchema, CityModelSchema, FileDetailSchema, PuzzleSetSchema, SCHEMA_VERSION } from '../src/contract';

const docs = [
  { file: 'world-snapshot.schema.json', schema: WorldSnapshotSchema, title: 'WorldSnapshot', description: 'Revision-scoped software entities, relationships and evidence.' },
  {
    file: 'city-model.schema.json',
    schema: CityModelSchema,
    title: 'CityModel',
    description: 'Input contract for the Gitadel visualization engine. Produced by repository analysis.',
  },
  {
    file: 'file-detail.schema.json',
    schema: FileDetailSchema,
    title: 'FileDetail',
    description: 'Line-level detail of one file (source, per-line coverage, blame, issues, control flow), fetched from repo.detailUrl when a building is entered.',
  },
  {
    file: 'puzzle-set.schema.json',
    schema: PuzzleSetSchema,
    title: 'PuzzleSet',
    description: 'Training puzzles mined from the repository history (Bug Hunt from bug fixes, Blast Radius from pull requests), served at repo.puzzlesUrl.',
  },
];

mkdirSync('contract', { recursive: true });
for (const d of docs) {
  const schema = z.toJSONSchema(d.schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  const version = d.schema === WorldSnapshotSchema ? WORLD_VERSION : SCHEMA_VERSION;
  const out = `contract/${d.file}`;
  writeFileSync(out, `${JSON.stringify({ $id: `urn:gitadel:schema:${d.file.replace('.schema.json', '')}:${version}`, title: d.title, description: d.description, ...schema }, null, 2)}\n`);
  console.log(`wrote ${out} (schemaVersion ${version})`);
}
