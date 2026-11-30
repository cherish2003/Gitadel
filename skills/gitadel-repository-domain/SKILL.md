---
name: gitadel-repository-domain
description: Extend Gitadel repository analysis, ingestion, graph semantics, metrics, or CityModel and FileDetail contracts. Use when source data or its meaning changes.
---

# Gitadel repository domain

Read `docs/contract.md` and `docs/server.md`. `src/contract/schema.ts` defines the model; `src/analyzer/build.ts` produces it from a `RepoSnapshot`; `src/ingest/` and `server/` supply snapshots.

- Define the developer question and whether the required fact is measured, inferred, or unavailable. Label heuristic test links as candidates; keep coverage separate.
- Preserve repository-relative file IDs and importer-to-dependency edge direction. Keep core analysis independent of React, Three.js, GitHub HTTP, and server storage.
- For a new field, update the Zod contract, validation, producer, browser and server consumers, deterministic fixture, and relevant tests. Make old-model handling explicit.
- Regenerate `contract/*.schema.json` with `npm run schema` when contracts change. Compare generated files and document semantics in `docs/contract.md`.
- Verify both ingestion paths where they use the new fact. Cover missing text, unsupported grammar, generated files, unresolved imports, and truncated history where relevant.

For a data proposal, identify the input source, confidence, output field or edge, compatibility plan, and a proving fixture.
