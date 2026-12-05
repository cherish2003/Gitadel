# Changelog

## 1.2.0 · Genesis · pending release review

- Export a local Git revision as a validated software world with linked files, symbols, tests and dependencies.
- Inspect source citations, candidate relationships and unresolved analysis in the exported JSON.
- Existing browser and server city consumers keep the CityModel 1.x contract. Genesis introduces a separate WorldSnapshot 1.0 contract.

See [verification and compatibility details](docs/releases/v1.2.md).

## 1.3.0 · Cartographer
Explore entities, incoming and outgoing relationships, bookmarks and source citations. Server snapshots are loaded on demand. Saved cities without a semantic graph can still be opened.

## 1.4.0 · Timekeeper

Run `npm run timekeeper -- <repo> <base> <head> report.html` and open the standalone report. Pass local pull-request refs or a merge base and head to review a PR. Expand the history, entity, relationship, complexity and co-change sections. The shared analyzer reads pinned Git blobs. Exact-content renames retain file identity in comparison; edited renames remain uncertain. Replay lists commit IDs and source paths. Co-change excludes commits touching over 50 files.

## 1.5.0 · Citadel

Run `npm run citadel -- <repo> <base> <head> review.html [coverage.info] [allowed-boundaries]`. Pass allowed top-level crossings as a quoted comma-separated list such as `app>lib,lib>shared`. The expandable report combines semantic changes with static import cycles, policy crossings, hotspots, co-change history, candidate test links and potentially affected importers. Optional LCOV line records are attributed to repository-relative paths.

## 2.0.0 · Awakening

Run `npm run workshop -- . HEAD` with Docker running. The local runner pins the Git commit, creates a detached no-checkout worktree, reads four fixed shipping-workshop blobs and sends them over stdin to the digest-pinned official Node container. The JSON receipt includes revision, durations, structured install/build/test/coverage/benchmark output and exit status. TypeScript is stripped and syntax checked. The fixture needs no downloaded dependencies.

## 2.1.0 · Commander

Run `npm run move -- . repair /tmp/move.json` (or scout / fortify). Open the neighboring .html receipt for live stage history, diff and executed checks. Review the exact patch at the terminal and enter APPLY to change the scoped file. Any other response rejects. Use `npm run move -- . rollback /tmp/move.json` to reverse an applied patch. Start with a clean target. Each receipt filename is single-use.
