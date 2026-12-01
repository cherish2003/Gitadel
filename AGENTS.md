# Gitadel agent instructions

Gitadel maps software repositories to an interactive city for architecture exploration and engineering training. The [Codex Evidence Pack](evidence/README.md) records lifecycle milestones and verification results.

## Repository boundaries

- Record significant implementation decisions and preserve applicable dependency notices.
- Use one TypeScript project. Keep contracts and file classification independent of the analyzer and renderer. The analyzer accepts repository snapshots. Git, GitHub, and worker adapters supply those snapshots.
- Keep analysis and review rules independent of React, Three.js, the network, and GPU data. Use stable file IDs at the analysis boundary and translate them to building indices in the city adapter. Keep training and game rules separate from their UI and rendering controllers.
- Keep React state and input handling in the app. The Three.js engine owns the scene lifecycle, picking, and visual effects. Preserve worker cancellation, progress delivery, and disposal when changing their integration.
- Document limits of static analysis. Label inferred test links as candidates and surface unresolved files and edges. Use deterministic local fixtures for tests and demos.

## Project skills

Read the matching repository skill before planning or implementing a feature. These skills live in `skills/` so they travel with the project:

| Work | Skill |
| --- | --- |
| Choose a visual cue and implement its mapping | [gitadel-visual-design](skills/gitadel-visual-design/SKILL.md) |
| Change layout, workers, WebGL rendering, or performance | [gitadel-render-engine](skills/gitadel-render-engine/SKILL.md) |
| Change repository analysis, ingestion, or data contracts | [gitadel-repository-domain](skills/gitadel-repository-domain/SKILL.md) |
| Change training, Defend, Siege, or Raid rules | [gitadel-simulation-design](skills/gitadel-simulation-design/SKILL.md) |
| Deliver a feature across multiple layers | [gitadel-feature-slice](skills/gitadel-feature-slice/SKILL.md) |

Use the focused skill for the main risk and the feature-slice skill when the work crosses layer boundaries. Skills guide the work; they do not grant permission to publish or expand the user's requested scope.

## Build and verification

Use Node.js 24 or 26 and npm. Git is required for the analysis server and its integration tests. Install Chromium with `npx playwright install chromium` for browser checks.

| Command | Purpose |
| --- | --- |
| `npm ci` | Install dependencies from the committed lockfile. |
| `npm run dev` | Start the local Vite development server. |
| `npm run lint` | Check source with ESLint. |
| `npm run typecheck` | Check the TypeScript project. |
| `npm test` | Run Vitest unit and integration tests. |
| `npm run e2e` | Exercise the city and interactive workflows in Playwright Chromium. |
| `npm run build` | Build production assets and workers. |
| `npm start -- --no-open` | Serve the built release over HTTP. |
| `npm run server` | Start the analysis API and worker processes. |
| `npm run release` | Build and archive a runnable static release with a SHA-256 checksum. |

Cover changes at their normal entry points. For a release, verify the production build in a browser and exercise the offline demo. Use strict TypeScript, explicit types at module boundaries, and the existing ESLint rules. Keep generated assets, local credentials, and test output out of source commits.

## Codex evidence

- Before work, read the evidence index and the target milestone records. Every agent records its own work in `evidence/v<version>/<session-or-task>.md`. Register it in `evidence/README.md`. Keep the root evidence pack as a submission pointer.
- Before committing, stage the record and index alongside the work, check links and compare claims against observed output. Record UTC time, objective, stage, actual model and reasoning setting (unknown if unavailable), files, checks, results, failures, recovery and remaining limits. Append corrections with provenance. Keep secrets and private prompts out.
- Update the relevant lifecycle stage in [evidence/README.md](evidence/README.md) after implementation or verification work. Include affected files, observed results, and meaningful recovery steps.
- Record the model and tools actually used. Label preferred models and effort levels as recommendations; do not present them as session telemetry.
- Use the challenge stages in order — Understand, Plan, Build, Test, Review, Document, Ship, and Automate — and record completed work accurately.
- Keep lifecycle commits scoped to completed work and observed verification. Preserve accurate provenance when adapting existing code.
