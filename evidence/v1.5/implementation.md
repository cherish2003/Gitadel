# Citadel · implementation

2026-12-05 UTC. Codex gpt-6.2-astra, reasoning setting unavailable. Build, Test, Review, Document.

Run `npm run citadel -- <repo> <base> <head> review.html [coverage.info] [allowed-boundaries]`. Pass allowed top-level crossings as a quoted comma-separated list such as `app>lib,lib>shared`. The expandable report combines semantic changes with static import cycles, policy crossings, hotspots, co-change history, candidate test links and potentially affected importers. Optional LCOV line records are attributed to repository-relative paths.

Verified a local commit range with an import cycle, a forbidden boundary, an unchanged importer of changed code, and two measured LCOV lines (one hit). Missing LCOV is shown as unknown. User-supplied LCOV provenance must be verified separately; inferred dependencies never imply executed coverage. Typecheck and lint passed.
