# Stage 1 · Architecture audit

## Source and baseline

The baseline is an unpacked v0.3.0 project snapshot with 109 TypeScript and TSX files under `src/`, an npm lockfile, a prebuilt `dist/`, and no Git history in the folder. Gitadel started in an empty workspace. The audit read the snapshot in place.

| Snapshot file | SHA-256 |
| --- | --- |
| `package.json` | `bb8b2a0c886160128ccb735fb7ad2f308f70aa5f9a1a05b71bd1f23324d7573b` |
| `package-lock.json` | `6bbc49c86e64fa683df927d32697e74c87f48d494f66a90d83dc8ff8607441b3` |
| `src/main.tsx` | `a5813606ae8e8113f9b6e861101141279df25a7d8d76d4d65517d19cf69af92b` |
| `src/analyzer/build.ts` | `02f6d28c977ec07c9e0d431e43a36fba7e639385101db2402ef341aaf434f229` |
| `src/engine/CityEngine.ts` | `78d67bb72f3c4a9ae6293a08ecf3755b3bde3d3ede81dae922a39606a0bb159f` |

`node --check scripts/serve.mjs` passed on Node v26.7.0. All four local references in `dist/index.html` resolved to files in the existing build. The snapshot had no installed `node_modules` at audit time. A clean dependency install, rebuild, browser run, and test baseline remain for the import and verification stages.

## Architecture and entry points

| Surface | Observed implementation |
| --- | --- |
| Browser entry | `index.html` loads `src/main.tsx`, which mounts React `App`. Vite bundles the app, module workers, Tree-sitter WASM, and font assets. Zustand in `src/app/store.ts` holds UI, source, rendering, and game state. |
| Ingestion | `src/app/actions.ts` accepts a mock, local model JSON, a model URL, or a GitHub repository. `src/ingest/client.ts` starts an API job and reads server-sent events when the API is available. The `src/ingest/ingest.worker.ts` fallback fetches a bounded snapshot through GitHub APIs and raw files. |
| Analysis | `src/analyzer/build.ts` accepts a `RepoSnapshot` and returns a `CityModel`, file index, and stats. `web-tree-sitter` and `@vscode/tree-sitter-wasm` handle JavaScript, TypeScript, TSX, Python, Go, and Java. Files outside that grammar set receive line metrics. `resolve.ts` builds internal import links, `history.ts` derives activity, and `detail.ts` produces on-demand code, symbols, and control-flow detail. |
| Contract | `src/contract/` uses Zod for `CityModel` v1.3, `FileDetail`, validation, and the training-specific `PuzzleSet`. `contract/` contains exported JSON Schemas. File IDs are repository-path based. The analyzer emits edges from importers or tests to their dependencies or subjects. |
| City preparation | `src/engine/worker/city.worker.ts` validates the model, runs `prepareCity`, and transfers typed arrays to the main thread. `engine/layout/` packs districts and routes roads. `engine/data/` builds tables, timeline indices, and per-file values. |
| Presentation | `src/ui/CityView.tsx` hosts the Three.js `CityEngine` and forwards its events to Zustand. The engine coordinates camera, picking, instancing, state textures, links, timeline playback, and game effects. `src/ui/` contains the repository panel, inspector, city controls, building interiors, and game screens. |
| Server entry | `server/main.ts` starts the Hono API and forks analysis workers. `server/api.ts` and `server/worker.ts` can also run separately. A `node:sqlite` queue backs jobs, progress, and results. The pipeline uses Git and GitHub metadata, calls the shared analyzer, and stores models and file detail. Docker Compose launches the API and worker separately. |
| Release and tests | `npm run build` runs TypeScript and Vite. `scripts/serve.mjs` serves a prebuilt `dist/` with Node alone. Vitest covers analyzer, contracts, engine, layout, server, and games. Playwright exercises the WebGL city, model import, browser GitHub analysis with stubbed requests, and game flows. |

## Architecture boundaries

The analyzer and ingestion modules use shared file classification. Analysis returns a validated graph with repository file IDs. The city worker converts that graph to scene data, while UI actions coordinate the worker, renderer, and mode changes. Training and simulation rules live separately from controls and rendering.

Graph results depend on parse support, the repository snapshot, and resolvable static imports. A test edge can indicate an imported module or an inferred test subject. Coverage is separate evidence.
