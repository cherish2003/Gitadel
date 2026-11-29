# Gitadel agent instructions

Gitadel maps software repositories to an interactive city. The Codex evidence pack records completed work and verification.

## Repository boundaries

Keep contracts independent of parsing and rendering. Keep analysis logic independent of React and Three.js. Use stable file IDs when connecting graph data to the city. Keep training rules separate from UI controllers.

## Build and verification

Use Node.js 24 or 26 and npm. Run `npm ci`, `npm run lint`, `npm run typecheck`, and `npm run build` for the scaffold. Extend checks as the application modules and tests are added.

## Agent workflow

Use the eight challenge stages: Understand, Plan, Build, Test, Review, Document, Ship, and Automate. Record only completed work, actual tool commands, observed results, and the model used in `CODEX_EVIDENCE_PACK.md`. Label preferred model choices separately from model usage. Preserve applicable dependency notices and avoid committing credentials or generated output.
