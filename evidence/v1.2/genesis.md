# Genesis baseline · 2026-12-01T13:27Z · Understand / Plan

The v1.1 workspace included the local tactical coding implementation, documentation and two test suites. The preceding tactical session used `gpt-6-astra` with recorded high effort. It reported 98 passing tests and a production win/loss browser playthrough. The Genesis baseline independently passed all 98 tests, lint and the production build using Node.js 24. [Release notes](../../docs/releases/v1.2.md) record the feature inventory, architecture, existing technical debt and distinction between the package version and roadmap milestone. The evidence folder preserves the canonical ledger.

## Session · genesis-20261201T132720Z

| Metadata | Recorded value |
| --- | --- |
| UTC start / review completion | 2026-12-01 13:27:20 / 13:33 UTC |
| Target / milestone / stages | Gitadel v1.2 Genesis, Software World Engine. Understand, Plan, Build, Test, Review, Document. |
| Agent / model / reasoning setting | Codex Desktop · `gpt-6.2-astra` · high, from the turn context at 13:27:20.853Z |
| Runtime / environment | Codex CLI 0.171.0-alpha.13.2, local macOS workspace, Node.js 24, workspace-write with restricted network. Localhost and Chrome access used for browser checks. |
| Workspace / initial branch / commit | Gitadel Desktop workspace · main · `079b80e72f0ff6fd14c1b245750e4063f5cb21c0` |
| Ending commit / status | No commit created. Milestone implemented and locally verified, awaiting owner release review. |

**Objective and inputs.** Follow the supplied v1.2 plan. Inspected agent instructions, domain and feature skills, architecture audit, server and city contracts, analyzer extraction/build/ingestion paths, schema export, tests and the existing evidence ledger. The baseline included pending v1.1 changes. Assumed those changes form part of the working foundation.

| Files | Change and rationale |
| --- | --- |
| `src/contract/world.ts`, `src/contract/index.ts`, `contract/world-snapshot.schema.json`, `scripts/export-schema.ts` | Introduced and exported independent versioned world, entity, relationship, source, evidence and event contracts. Added runtime graph validation. Preserved existing schema versions. |
| `src/analyzer/build.ts`, `src/world/build.ts`, `src/world/city.ts` | Materialized entities from parser and inventory evidence, then projected nodes and dependency roads. Keeping evidence before aggregation avoids guessing its provenance from legacy city edges. Reused the parser pass and separate city metrics. |
| `scripts/export-world.ts`, package manifest and lock | Added local commit-addressed export and updated the workspace package to 1.2.0. Avoided adding a server endpoint or second parser. |
| `tests/world.test.ts` | Added contract rejection, parser integration, stability, missing-data and legacy projection checks. |
| README, ROADMAP, CHANGELOG, `docs/contract.md`, `docs/releases/v1.2.md`, this ledger | Added operating instructions, milestone status, compatibility and acceptance evidence. No files deleted. |

| Commands and tools | Observed result |
| --- | --- |
| Baseline `npm test`, `npm run lint`, `npm run build` | Exit 0, 98 tests passed. Build emitted existing Tree-sitter dependency warnings. |
| `npm run schema`, `npm run typecheck` | Exit 0. Four schemas exported. Only WorldSnapshot schema is new. |
| `npm run --silent world -- .` | Exit 0. Read committed HEAD and validated 1,888 entities and 2,373 relationships. 140 unresolved import occurrences and 38 unavailable symbol inventories were retained. |
| `npm test`, `npm run lint`, `npm run build` | Final exit 0, 102 tests across 15 files. Initial new fixture assertions looked up the bare method name. Corrected the lookup to the analyzer's qualified `Shop.price` and reran verification. |
| Production launcher and targeted `npm run e2e` in software Chrome | Exit 0, four scenarios passed in 54.2 s including browser ingestion, legacy input, offline boot and large city. Other browser scenarios were outside this targeted regression run. |
| Synthetic 60k-file world construction and projection, `git diff --check` | 60,202 entities and projected nodes. Construction 95 ms, projection 109 ms in a single local run. Whitespace check passed. |

**Review outcome.** All six Genesis criteria are supported by the release acceptance table. File and qualified symbol identity is scoped to the repository. Static target resolution and inferred test subjects retain explicit uncertainty. The CLI reads bounded raw Git objects and does not execute repository code. The browser and server still transfer their existing city payloads. Only the API/CLI exports the semantic snapshot for programmatic use (the API here is the shared TypeScript analyzer). Later discovery, history comparison and semantic UI remain planned. Recommended next action is owner review of a local snapshot and the documented identity and compatibility trade-offs.

**Local checkpoint review.** On owner instruction, compared the complete master roadmap with the supplied attachment. All sections through v4.2 and the release workflow are present. The current milestone line records the Genesis review status. The original tactical coding checkpoint was `bedaeda` before the evidence reorganization; the Genesis checkpoint is the commit introducing `ROADMAP.md` (resolve with `git log --diff-filter=A -- ROADMAP.md`).
