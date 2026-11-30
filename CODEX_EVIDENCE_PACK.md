# Codex Evidence Pack

Gitadel · GeeksforGeeks × OpenAI Build with Codex

Completed lifecycle work and verified outcomes.

## Lifecycle evidence

| Stage | Completed work | Commands and tools | Codex capability | Model used | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 · Understand | Inspected the existing application modules, dependencies, entry points, tests, and packaging. | Shell file reads, `git ls-files`, source searches | Repository exploration and architecture audit | `gpt-6.1-sol` | Architecture and module boundaries recorded in `docs/source-audit.md`. |
| 2 · Plan | Defined boundaries for contracts, analysis, ingestion, renderer, UI, and review logic; organized five verifiable delivery commits. | Source inspection, dependency tracing, documentation editing | System design and staged implementation | `gpt-6.1-sol` | Conventions and verification commands recorded in `AGENTS.md`. |
| 3 · Build | Built the TypeScript/Vite scaffold, then integrated contracts, parser, ingestion, server, renderer, and UI modules adapted from the owner's existing project. Integrated the earlier Codex change-impact feature. | `npm run lint`, `npm run build` in isolated scaffold and implementation snapshots | Multi-file integration and production build | GPT-6 family (earlier implementation); `gpt-6.1-sol` (integration) | Both snapshots linted and built on Node.js 24. The implementation build emitted warnings from the Tree-sitter dependency. |
| 4 · Test | Added Vitest and Playwright coverage for graph traversal, review checklist download, city rendering, building interiors, and browser repository ingestion. | `npm test`, `npm run typecheck`, `npm run lint`, full Playwright Chromium suite | Test execution and browser automation | `gpt-6.1-sol` | 91 tests in 12 files, 24 browser scenarios, typecheck, and lint passed after the identifier rename. |
| 5 · Review | Inspected change-impact traversal and UI wiring for graph edge cases; renamed internal project identifiers across source, tests, docs, schemas, and browser hooks. | `sed`, `rg`, source review, `npm run schema`, tracked-file and archive scans | Cross-module review, scoped refactor, generated-contract validation | `gpt-6.1-sol` | Regenerated three schemas; no old identifiers remain in current tracked text, built assets, or the runnable archive. |
| 6 · Document | Added local setup, architecture, contract, server, gameplay, and visual guides; corrected a stale file-role link and checked all local Markdown targets. | Markdown editing, Python link check | Technical documentation and cross-file validation | `gpt-6.1-sol` | 41 local links across nine Markdown files resolved. |

## MVP and remaining stages

Gitadel v1.0 is a runnable MVP. Feature development continues; the archive is a checkpoint, not the final project submission.

| Stage | Status | Work verified so far | Remaining work |
| :--- | :--- | :--- | :--- |
| 7 · Ship | In progress | Built the v1.0 archive, verified its checksum, and ran the extracted app in local Chrome: 486 structures, 101 sampled colours, zero page errors. | Finish the intended feature scope and publish the required public repository when authorized. |
| 8 · Automate | In progress | Added GitHub Actions and Docker configuration; parsed both YAML files and checked launcher and packager syntax. | Observe hosted CI after publication. Docker Compose could not run locally because the plugin is unavailable. |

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

| Stage | Completed work | Codex capability and tools | Model used | Verification |
| :--- | :--- | :--- | :--- | :--- |
| 2 · Plan; 6 · Document | Created five project skills for visual mapping, rendering, repository data, simulations, and cross-layer feature delivery. Linked them from `AGENTS.md` so future feature work can start at the right boundary. | Source exploration, design synthesis, multi-file editing, Ruby YAML parsing, local link check | GPT-6 family; exact serving variant not exposed in this session | Five skill frontmatters parsed; names and descriptions checked; all `AGENTS.md` skill links resolved; `git diff --check` passed. The bundled validator could not run because Python YAML is unavailable. |
