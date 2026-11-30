# Codex Evidence Pack

Gitadel · GeeksforGeeks × OpenAI Build with Codex

Completed lifecycle work and verified outcomes.

## Lifecycle evidence

| Stage | Completed work | Commands and tools | Codex capability | Model used · reasoning effort | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 · Understand | Inspected the existing application modules, dependencies, entry points, tests, and packaging. | Shell file reads, `git ls-files`, source searches | Repository exploration and architecture audit | `gpt-6.1-sol` · xhigh | Architecture and module boundaries recorded in `docs/source-audit.md`. |
| 2 · Plan | Defined boundaries for contracts, analysis, ingestion, renderer, UI, and review logic; organized five verifiable delivery commits. | Source inspection, dependency tracing, documentation editing | System design and staged implementation | `gpt-6.1-sol` · xhigh | Conventions and verification commands recorded in `AGENTS.md`. |
| 3 · Build | Built the TypeScript/Vite scaffold, then integrated contracts, parser, ingestion, server, renderer, and UI modules adapted from the owner's existing project. Integrated the earlier Codex change-impact feature. | `npm run lint`, `npm run build` in isolated scaffold and implementation snapshots | Multi-file integration and production build | `gpt-6.2-sol` · high (earlier implementation); `gpt-6.1-sol` · xhigh (integration) | Both snapshots linted and built on Node.js 24. The implementation build emitted warnings from the Tree-sitter dependency. |
| 4 · Test | Added Vitest and Playwright coverage for graph traversal, review checklist download, city rendering, building interiors, and browser repository ingestion. | `npm test`, `npm run typecheck`, `npm run lint`, full Playwright Chromium suite | Test execution and browser automation | `gpt-6.1-sol` · xhigh (baseline); `gpt-6-sol` · low (post-rename verification) | 91 tests in 12 files, 24 browser scenarios, typecheck, and lint passed after the identifier rename. |
| 5 · Review | Inspected change-impact traversal and UI wiring for graph edge cases; renamed internal project identifiers across source, tests, docs, schemas, and browser hooks. | `sed`, `rg`, source review, `npm run schema`, tracked-file and archive scans | Cross-module review, scoped refactor, generated-contract validation | `gpt-6.1-sol` · xhigh (review); `gpt-6-sol` · low (identifier refactor) | Regenerated three schemas; no old identifiers remain in current tracked text, built assets, or the runnable archive. |
| 6 · Document | Added local setup, architecture, contract, server, gameplay, and visual guides; corrected a stale file-role link and checked all local Markdown targets. | Markdown editing, Python link check | Technical documentation and cross-file validation | `gpt-6.1-sol` · xhigh (baseline); `gpt-6-sol` · low (documentation follow-up) | 41 local links across nine Markdown files resolved. |

## MVP and remaining stages

Gitadel v1.0 is a runnable MVP. Feature development continues; the archive is a checkpoint, not the final project submission.

| Stage | Status | Work verified so far | Remaining work |
| :--- | :--- | :--- | :--- |
| 7 · Ship | In progress | Built the v1.0 archive, verified its checksum, and ran the extracted app in local Chrome: 486 structures, 101 sampled colours, zero page errors. | Finish the intended feature scope and publish the required public repository when authorized. |
| 8 · Automate | In progress | Added GitHub Actions and Docker configuration; parsed both YAML files and checked launcher and packager syntax. | Observe hosted CI after publication. Docker Compose could not run locally because the plugin is unavailable. |

## Recorded model settings

Model identifiers and reasoning effort below were checked against this chat’s local Codex session log on 1 December 2026. The source is the `model` and `effort` fields of each `turn_context` record in `rollout-2026-11-29T18-09-57-01a22751-b9f0-7190-aa24-6a104916863d.jsonl`. These are recorded session settings, not measurements of compute spent. `xhigh` is preserved exactly as recorded. Earlier statements that these settings were unavailable are superseded by this check.

| Work | Session record timestamp (UTC) | Recorded model | Recorded reasoning effort |
| :--- | :--- | :--- | :--- |
| Initial audit and incremental implementation | 2026-11-29 12:39:59; 14:22:32 | `gpt-6.2-sol` | high |
| Earlier evidence rewrite | 2026-11-29 14:51:53 | `gpt-6.1-terra` | medium |
| Lifecycle integration and verification | 2026-11-29 15:16:09; 15:17:44 | `gpt-6.1-sol` | xhigh |
| Evidence/model-fit revision | 2026-11-29 15:22:15 | `gpt-6-sol` | xhigh |
| v1.0 checkpoint and history/document edits | 2026-11-29 15:41:45; 16:15:43; 16:20:11 | `gpt-6-sol` | high |
| Documentation review and identifier cleanup | 2026-11-29 16:26:08 through 16:34:12 | `gpt-6-sol` | low |
| Project skill creation | 2026-11-30 17:25:16 | `gpt-6-sol` | low |
| Inner-code visual design | 2026-11-30 18:26:50 | `gpt-6.2-sol` | low |
| Bug Hunt implementation and checks | 2026-11-30 18:27:26 | `gpt-6.2-sol` | high |
| Repair-puzzle design and v1.1 implementation | 2026-11-30 18:34:10; 18:44:20; 18:46:02 | `gpt-6-astra` | medium |
| This model/effort evidence correction | 2026-11-30 18:53:50 | `gpt-6-astra` | medium |

## Model fit by stage

Preferred model and effort for future work, chosen by task complexity. Actual models used are recorded in the lifecycle table above.

| Stage | Preferred model and effort | Reason |
| :--- | :--- | :--- |
| 1 · Understand | `gpt-6.2-sol` · medium | Trace dependencies across the browser, analysis server, and renderer. |
| 2 · Plan | `gpt-6.2-astra` · high | Resolve module ownership and the order of integration. |
| 3 · Build | `gpt-6.2-astra` · high | Integrate parser, worker, UI, and renderer contracts. |
| 4 · Test | `gpt-6.2-sol` · medium | Run suites and diagnose failures at clear boundaries. |
| 5 · Review | `gpt-6.2-astra` · high | Inspect graph behavior, edge cases, and cross-layer risks. |
| 6 · Document | `gpt-6.2-sol` · low | Write and check setup instructions against working commands. |
| 7 · Ship | `gpt-6.2-sol` · medium | Verify the public build and published setup instructions. |
| 8 · Automate | `gpt-6.2-sol` · medium | Diagnose hosted CI and container runs. |

## Version status

The runnable MVP archive is `release/gitadel-1.0.0.tar.gz`. SHA-256: `579b5d32f43e2f9e41695a566a8dc01f2f1d1e777b1ace9ba4c6237816dbf4c9`. The extracted app rendered 486 structures with 101 sampled colours and zero page errors. Development continues beyond v1.0.

The project remains local at the owner's request. No GitHub repository or deployment has been published. Inspect the five lifecycle commits with `git log --oneline --reverse`.

## Development after the MVP

| Stage | Completed work | Codex capability and tools | Model used · reasoning effort | Verification |
| :--- | :--- | :--- | :--- | :--- |
| 2 · Plan; 6 · Document | Created five project skills for visual mapping, rendering, repository data, simulations, and cross-layer feature delivery. Linked them from `AGENTS.md` so future feature work can start at the right boundary. | Source exploration, design synthesis, multi-file editing, Ruby YAML parsing, local link check | `gpt-6-sol` · low | Five skill frontmatters parsed; names and descriptions checked; all `AGENTS.md` skill links resolved; `git diff --check` passed. The bundled validator could not run because Python YAML is unavailable. |
| 3 · Build, 4 · Test, 6 · Document | Applied the visual design and feature slice skills to Bug Hunt. Added source-order clue navigation and a stack-frame symptom marker in `src/interior/`, `src/ui/interior/`, and `src/styles/hud.css`. Updated the browser scenario and the vision and visual language guides. | Source and puzzle-contract inspection, multi-file editing, `npm run lint`, `npm test`, `npm run build`, targeted Playwright scenarios in Chrome | `gpt-6.2-sol` · high | Lint and production build passed, along with 91 Vitest checks and three browser scenarios covering the building interior, Bug Hunt, and Defend. The default sandbox blocked Vite's loopback bind. The local browser run passed with loopback access. |
| 2 · Plan; 3 · Build; 4 · Test; 5 · Review; 6 · Document | Implemented an experimental v1.1 repair puzzle (subsequently removed at the owner’s request; see removal entry below): editable decision gates and return blocks beside generated code, selected-input routes, independent boundary checks, victory, reset, and modal dismissal. Added `src/defend/repair.ts`, `src/ui/repair/`, `tests/repair.test.ts`, `e2e/repair.spec.ts`, and `docs/repair-puzzle.md`; connected the toolbar and `?repair` route in `src/ui/App.tsx`; updated README and design guides. Marked package manifests `1.1.0-dev.0`; the v1.0 archive is unchanged. | Local source/skill inspection, multi-file editing, exhaustive finite-choice verification, `npm test`, `npm run lint`, `npm run build`, Playwright Chrome on development and production servers, screenshot inspection, `git diff --check` | `gpt-6-astra` · medium | 94 tests passed. All 108 boards checked against generated code across 24 inputs each; exactly one winning board. Lint and TypeScript/production build passed. Browser playthrough passed on development (24.3 s) and production (21.7 s), including invalidation, reset, Escape, reopen, and narrow-screen overflow. Fixed explicit control labels after the first browser run could not resolve an exact label. Local loopback required elevated access. Existing Tree-sitter bundling warnings remain. No publication, tag, release archive, or commit created for this development feature. |
| 5 · Review; 6 · Document | Corrected model identifiers and reasoning effort in this evidence pack using local session metadata; added timestamped source records and retained future model preferences as recommendations. | Read-only JSONL metadata inspection, scoped Markdown editing, table validation, `git diff --check` | `gpt-6-astra` · medium | Recorded model/effort pairs checked against session records; Markdown table widths and whitespace passed. Application code unchanged. |
| 2 · Plan; 3 · Build; 4 · Test; 6 · Document | Removed the experimental shipping repair puzzle at the owner’s request: deleted its rule module, UI, dedicated tests, and guide; removed toolbar and URL integration and promotional documentation. Reverted its package version bump to `1.0.0`. Updated `docs/vision.md` to specify tactical decisions that produce code, consequential moves, and strategic objectives as future work. Preserved existing gameplay and Bug Hunt improvements. | Scoped file removal and edits, reference search, `npm test`, `npm run build`, `npm run lint`, `git diff --check` | `gpt-6-astra` · high (session record: 2026-11-30 18:57:21 UTC) | 91 tests in 12 files passed; production build and lint passed. No remaining repair-puzzle imports, routes, or guide links in source, tests, README, or docs. Existing Tree-sitter build warnings remain. Historical prototype results above describe the removed experiment, not current functionality. No replacement tactical mode, commit, or publication claimed. |
