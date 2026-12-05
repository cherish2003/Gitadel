# Timekeeper · implementation

2026-12-05 UTC. Codex gpt-6.2-astra, reasoning setting unavailable. Build, Test, Review, Document.

Run `npm run timekeeper -- <repo> <base> <head> report.html` and open the standalone report. Pass local pull-request refs or a merge base and head to review a PR. Expand the history, entity, relationship, complexity and co-change sections. The shared analyzer reads pinned Git blobs. Exact-content renames retain file identity in comparison; edited renames remain uncertain. Replay lists commit IDs and source paths. Co-change excludes commits touching over 50 files.

Verified a temporary four-commit repository with a renamed file, a function edited on the same line, a complexity change and repeated co-edits. The rendered report contained the expected rename, declaration change, complexity delta and historical coupling. Gitadel does not fetch PR refs automatically.
