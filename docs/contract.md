# CityModel contract (v1.3)

The backend (GitHub ingestion and analysis) produces one **CityModel** JSON document per repository snapshot, and
the UI engine renders it. When the user walks into a building, the engine asks for one more document for that file:
the line-level **FileDetail**. Optionally, the backend also serves a **PuzzleSet**: training puzzles mined from the
repository's history (see below and [vision.md](vision.md)).

This repository contains a producer: the analyzer in [`src/analyzer`](../src/analyzer), run by the
[analysis server](server.md) or in the browser. It uses `f:<path>` file ids, `d:<path>` directory ids, `root` for
the root, and qualified names (`Cart.total`) as symbol ids. Other backends may use any ids.

- **Source of truth:** [`src/contract/schema.ts`](../src/contract/schema.ts) and
  [`src/contract/puzzle.ts`](../src/contract/puzzle.ts) (zod).
- **Generated JSON Schemas:** [`contract/city-model.schema.json`](../contract/city-model.schema.json),
  [`contract/file-detail.schema.json`](../contract/file-detail.schema.json) and
  [`contract/puzzle-set.schema.json`](../contract/puzzle-set.schema.json). Regenerate them with `npm run schema`.
- **Example document:** [`public/fixtures/small.json`](../public/fixtures/small.json) (a v1.0 document without
  symbols; still accepted). Generate more with `npm run mock -- --preset medium`.

The backend sends **raw metrics only**. Building types, levels, conditions, exposure, layout and colours are all
derived by the engine, so they can change without a backend release.

**1.x versions are additive:** every older 1.x document stays valid. 1.1 added `files[].symbols`,
`repo.detailUrl`, `repo.synthetic` and the FileDetail document; 1.2 added `repo.puzzlesUrl` and the PuzzleSet
document; 1.3 adds `files[].lineCount`.

## Top level

| Field | Required | Notes |
|---|---|---|
| `schemaVersion` | ✓ | `"1.x"`. The engine rejects other majors. |
| `repo` | ✓ | `owner`, `name`, `url?`, `defaultBranch` (default `main`), `headSha?`, `generatedAt` (ISO), `languages` (bytes per language, from `GET /repos/{o}/{r}/languages`), `detailUrl?` (FileDetail URL template, see below), `puzzlesUrl?` (PuzzleSet URL, see below), `synthetic?` (true for mock data) |
| `contributors` | ✓ | `{ id, login, name?, avatarUrl?, color? (#rrggbb) }` |
| `nodes` | ✓ | The flat tree: `{ id, parentId, path, name, kind: 'dir' \| 'file' }`. Paths are repo-relative POSIX; the root dir has path `""`. |
| `files` | ✓ | One metrics row per file node (see below) |
| `edges` | – | `{ from, to, kind: 'import' \| 'test' \| 'runtime', weight }`. `from` depends on `to`; for tests, `from` is the test and `to` the code under test. |
| `history` | – | Enables timeline replay (see below) |
| `activity` | – | `pullRequests: { number, title, authorId, url?, state: 'open' \| 'draft', fileIds[] }` |

## File metrics

| Field | Notes |
|---|---|
| `id` | Must match a `nodes` entry with `kind: 'file'` |
| `loc`, `complexity` | Lines of code; cyclomatic or cognitive complexity summed over the file |
| `lineCount?` | v1.3. Total lines including blanks and comments. Symbol line numbers refer to it; defaults to `loc` (mock data has no blank lines). |
| `language` | Linguist name, e.g. `TypeScript` |
| `role?` | `entry · source · test · config · docs · asset · build · manifest · vendored · generated`. Classified from the path when omitted. |
| `vendored?`, `generated?` | Excluded from debt visuals |
| `createdAt`, `lastModifiedAt` | ISO dates |
| `commitCount`, `churn30`, `churn90` | Churn is lines added + deleted in the last 30 or 90 days |
| `authors` | `{ contributorId, share 0..1 }`, used for owner banners and bus factor |
| `coverage?` | 0..1, or `null` / absent when unknown |
| `debt` | `{ score 0..100, breakdown: { complexity, duplication, todos, lint, outdatedDeps, missingTests, smells } }`. Each breakdown value is a 0..100 severity. |
| `symbols?` | v1.1. Functions, methods, classes and tests of the file (see below). Drawn as the building's facade. |

## Symbols (v1.1)

One entry per function-like unit, from a parser such as tree-sitter:

| Field | Notes |
|---|---|
| `id` | Unique within the file; FileDetail refers to it |
| `name`, `kind` | `kind`: `function · method · constructor · class · test · suite` |
| `lines` | `[start, end]`, 1-based, inclusive |
| `parentId?` | Enclosing symbol (method → class). Symbols that contain no other symbol are the *leaves* drawn as facade bands; functions, methods, constructors and tests are the floors of the interior. |
| `complexity`, `maxNesting` | Cyclomatic complexity and deepest nesting of this symbol |
| `exported` | Part of the module's public surface |
| `coverage?` | 0..1 line coverage of the symbol |
| `lintIssues`, `todos` | Counts inside the symbol |
| `lastModifiedAt?` | ISO date of the last change (git blame) |
| `unused?` | No known callers |

## FileDetail (line level, fetched on demand)

When a building is entered, the app requests `repo.detailUrl` with `{id}` and `{path}` substituted (URL-encoded),
for example `"detailUrl": "https://backend.example/acme/repo/files/{id}/detail.json"`. The response:

| Field | Notes |
|---|---|
| `schemaVersion`, `fileId` | `fileId` must match the requested file |
| `lineCount` | Every per-line array below is fitted to this length (padded or truncated, with a warning) |
| `source?` | One string per line. Optional: a backend may withhold source text. |
| `coverage?` | Hit count per line; `null` = not executable (blank, comment, brace) |
| `blameAgeDays?`, `blameAuthor?` | Per line, from git blame (`blameAuthor` holds contributor ids) |
| `issues` | `{ line, kind: lint · todo · warning · error, message, rule? }` |
| `symbols` | The file's symbols again (name and kind optional), plus `cfg?` and `calls` |
| `symbols[].cfg` | Control-flow graph: `nodes: { id, kind, lines, label?, hits?, dead? }` with kind `entry · exit · block · branch · switch · loop · try · catch · finally · return · throw · await · call`; `edges: { from, to, kind, hits? }` with kind `next · true · false · case · loop · back · exception · return` |
| `symbols[].calls` | `{ line, symbolId? }` for calls inside the file, `{ line, external: { name, path?, fileId? } }` for the rest |

`validateFileDetail()` repairs what it can (fits arrays, drops issues past the end, duplicate CFG nodes, dangling
edges and calls) and reports warnings. Detail sources, in order:

1. `repo.detailUrl`: the analysis server (or any backend).
2. Cities analyzed in the browser: the analysis worker builds it from the downloaded source.
3. `repo.synthetic` (mock cities): the app synthesizes source, coverage and control flow in the browser.
4. None of these: the interior is built from the CityModel symbols alone (one floor per function, no control flow
   or source). For v1.0 models without symbols, the whole file is one floor.

## PuzzleSet (training puzzles, v1.2)

`repo.puzzlesUrl` points at a document `{ schemaVersion, puzzles: Puzzle[] }`. Every puzzle carries its answer, so
the engine grades the player itself. How the puzzles play is described in [vision.md](vision.md#2-train-first-version-built).

Common fields: `id` (stable, used in links such as `?puzzle=<id>`), `kind` (`bug-hunt` or `blast-radius`),
`title`, `difficulty` (`easy · medium · hard`), `rating?` (Elo scale; derived from the difficulty when absent),
`lesson` (shown after the reveal) and `origin: { kind: history · graph · synthetic, sha?, url? }`.

**Bug Hunt** (`bugHunt`), mined from a bug-fix commit:

| Field | Notes |
|---|---|
| `fileId`, `symbolId`, `nodeId?` | The answer: the file, function and control-flow node the fix changed (with no `nodeId`, the innermost room containing `line` is the answer) |
| `line`, `pattern?` | First line the fix changed; the bug pattern (`flipped-condition · off-by-one · skipped-item · wrong-operator · missing-await · wrong-return`) |
| `report` | `{ title, body, error?, stack: { fileId?, path, symbol?, line? }[], failingTest?: { name, fileId?, path?, line? } }`. Innermost stack frame first. Give fewer clues for harder puzzles (medium: no line; hard: no stack). |
| `failingTrace` | Lines of the answer file that the failing test executed (coverage of the failing run) |
| `fix` | `{ line, before, after }[]`: buggy and fixed text, revealed at the end |
| `detail?` | The answer file's FileDetail at the parent of the fix. When absent, the app loads the current detail and swaps in `fix[].before`. |

**Blast Radius** (`blastRadius`), mined from a pull request:

| Field | Notes |
|---|---|
| `fileId` | The epicenter: the file that changes |
| `question` | `edit` (which files must be edited) or `tests` (which tests must run) |
| `change` | What changes, in plain words |
| `answer` | File ids in the blast radius, excluding the epicenter (for example the files the pull request changed) |
| `probes` | How many dependency probes the player may spend |

`validatePuzzleSet()` drops broken puzzles one by one with a warning: schema errors, duplicate ids, answers that
point at files the city does not have. Unknown stack-frame files are unlinked rather than dropped. Without a
`puzzlesUrl` (or when it fails), the app generates puzzles itself: Blast Radius from the dependency graph for any
city, and Bug Hunts for mock cities.

## History

```jsonc
"history": {
  "commits":   [{ "sha": "a1b2c3", "time": "2024-02-01T10:00:00Z", "authorId": "c1", "message": "Add cart" }],
  "deltas":    [{ "commitIndex": 0, "changes": [{ "id": "f1", "op": "add", "loc": 40, "complexity": 3, "debt": 12, "coverage": null }] }],
  "keyframes": [{ "commitIndex": 500, "files": [{ "id": "f1", "loc": 120, "complexity": 9, "debt": 30, "commitCount": 7 }] }]
}
```

- **`commits`** are chronological. The engine sorts them if needed and warns.
- **`deltas`** list per-commit changes. `add` and `modify` carry the new values; omitted values carry forward.
  `delete` needs only the id.
- **`keyframes`** are optional authoritative snapshots: the full state of every file alive right after that commit.
  The engine replays deltas and turns any mismatch with a keyframe into a correction event. A backend can therefore
  send only deltas, only keyframes, or both.
- **Deleted files** are not in `nodes`. Give their `path` on the `add` change (or in a keyframe entry) so the engine
  can reserve a plot and show a tombstone.

## Validation behaviour

`validateCityModel()` in [`src/contract/validate.ts`](../src/contract/validate.ts) runs in the worker before rendering.

- **Fatal (the city is not built):** schema violations, an unsupported `schemaVersion`, duplicate ids, no renderable
  files.
- **Warnings (the record is dropped, the rest still renders):**
  - metrics for unknown nodes
  - edges or authors that reference unknown ids
  - symbols with duplicate ids, unknown parents or line ranges outside the file (fixed in place)
  - keyframes or deltas past the last commit
  - commits out of order

  The HUD lists these warnings under *contract warnings*.

## Loading a model

| How | Where |
|---|---|
| URL | `http://localhost:5173/?model=https://backend.example/acme/repo/city.json` (CORS must allow the app origin) |
| File | Drag & drop a `.json` onto the map, or use Settings → *open local file* |
| Mock | `?preset=small\|medium\|large&seed=7` |

## Software world snapshot 1.0

Genesis adds `world` to the shared `analyzeRepository` return value. Node and browser ingestion continue to consume its `model` property. Product version 1.2.0, WorldSnapshot schema 1.0, and CityModel schema 1.3 have independent versions. Validate serialized snapshots with `parseWorld(unknown)`. The [JSON Schema](../contract/world-snapshot.schema.json) describes wire fields. The runtime validator also checks relationship endpoints, identity uniqueness, rooted containment, evidence citations, line ordering and event revision consistency.

A snapshot identifies the repository by owner/name and the revision by commit ID when supplied. A null revision means the input has no known commit. All evidence paths are repository relative. The root uses the empty path. Symbol citations use inclusive one-based line numbers. IDs are local to one repository: inventory paths identify files and directories, and a file ID paired with the analyzer's qualified local symbol ID identifies a declaration. Moving a declaration between files, renaming it, or reordering duplicate declarations can change its ID.

| Fact | Evidence and interpretation |
| --- | --- |
| Inventory and containment | Observed from the input tree or parsed declaration nesting. |
| Imports | Syntax supplies a source line. The target is inferred by the static resolver. Multiple occurrences may connect the same endpoints. |
| Candidate test subject | Inferred from naming or package conventions. An observed test declaration records syntax only. Neither establishes executed coverage. |
| Missing evidence | Diagnostics flag unavailable symbols, partial parses, truncated summaries, and unresolved imports (including external dependencies). |
| Events | A generated snapshot carries a typed creation event at its generation time and revision. |
| Extension entities | The contract admits API, service, database and infrastructure kinds. Future producers must supply evidence. |

The city adapter projects repository/directory/file containment into legacy nodes. It groups import and candidate-test links into weighted roads with the existing test-role rule. History, metrics, contributors, and activity still come from the analyzer. The city worker continues to receive its existing transfer payload. Semantic snapshots contain metadata and citations. Source text is read from the referenced revision separately.
