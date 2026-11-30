---
name: gitadel-feature-slice
description: Deliver a Gitadel feature crossing at least two of contracts, analysis, city data, rendering, and UI. Use for end-to-end features, not a localized edit.
---

# Gitadel feature slice

Start from the developer task the feature improves. Use the focused project skill for the part that carries the main risk.

1. Write a short feature contract: user action, evidence, expected city or UI response, unsupported-data behavior, and success check. Compare it with `docs/vision.md` before expanding scope.
2. Trace only the needed layers: `src/contract/` → `src/analyzer/` and ingestion → `src/engine/data/` and mapping → `src/engine/render/` → `src/app/` and `src/ui/`.
3. Implement a small working slice with a deterministic fixture. Keep pure rules outside React and Three.js. Add a rule-boundary test and a browser scenario when interaction is central.
4. Verify the production build and ordinary user path. Run the large fixture if cost scales with files, edges, symbols, or draw calls. Update the relevant guide and evidence pack with observed results.

For phased work, end each phase with working behavior, a check, and the next dependency. Do not record future phases as complete. Do not publish without the owner's instruction.
