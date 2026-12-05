# Gitadel

Explore a repository as an interactive city. Files are buildings, folders are districts, and imports connect the structures. Lenses surface churn, complexity, coverage when available, and ownership. The timeline reconstructs how the repository evolved.

**v1.0 is the runnable MVP.** The city, repository analysis, training modes, and change-impact checklist are available. More features are planned, and publication and hosted CI verification are still pending.

## Cartographer · v1.3

Choose **Cartographer → Explore Gitadel source sample** for an offline guided starting point. [Navigation guide](docs/releases/v1.3.md).

## Genesis · v1.2 local preview

Export the committed HEAD of a local Git repository as a source-linked software world. Run this from Gitadel after installing dependencies:

```sh
npm run --silent world -- /path/to/repository > /tmp/world.json
```

The snapshot includes revision, entities, relationships, citations, and analysis diagnostics. Existing city views use the same file hierarchy and dependency facts. See the [contract](docs/contract.md#software-world-snapshot-10) and [Genesis verification](docs/releases/v1.2.md).

## Tactical coding · v1.1 preview

Choose **♜ tactical coding** in the city toolbar or open `/?preset=small&tactics`. Spend effort on engineering moves, let Gitadel generate the practice service, and face three events with executed checks and a move history. Read the [match rules and limits](docs/tactical-coding.md).

## Run locally

Install Node.js 24 or 26, then run:

```sh
npm ci
npm run dev
```

Open the Vite URL to explore a built-in demo. Use **Open repo** to analyze a GitHub repository or drop a compatible CityModel JSON file onto the city. Run `npm run server` in a second terminal for Git-backed analysis with a deeper history window. The analysis path reads source and Git history.

## Build and verify

```sh
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run e2e
npm run release
```

`npm run release` writes `release/gitadel-1.0.0.tar.gz` and its SHA-256 checksum. Extract the archive and run `node scripts/serve.mjs --no-open` from the extracted directory. The bundled city and training run offline. `docker compose up --build` starts the full app, analysis API, and worker on `http://127.0.0.1:8787`.

For a machine with software WebGL, set `PW_SOFTWARE_GL=1` for Playwright. Set `PW_ENFORCE_PERF=1` when measuring the large-city frame-rate target on a GPU. The functional large-city test runs with either setting.

## Explore and practice

- Search for a file with **Ctrl+K** or **⌘K**. Select its building to inspect the file and open its function-level view.
- Expand **Change impact** in the file inspector to see downstream files, candidate tests, and how each one connects to the selected file. Download a Markdown checklist for review.
- Change the lens to see a different signal. Use the timeline to replay snapshots of the city.
- Try **Training** for Bug Hunt and Blast Radius, **Defend** for test-writing exercises, or **Siege** and **Raid** for release planning and weak test links.

Static import resolution, parse support, test links, and history depend on the input. Gitadel reports inferred test relationships and actual coverage separately.

## Project details

- [Agent workflow and project skills](AGENTS.md)
- [Model and data contract](docs/contract.md)
- [Analysis API and configuration](docs/server.md)
- [Visual language](docs/visual-language.md)
- [Siege and Raid mechanics](docs/siege.md)
- [Codex Evidence Pack](CODEX_EVIDENCE_PACK.md)
