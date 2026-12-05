# Awakening · implementation

2026-12-05 UTC. Codex gpt-6.2-astra, reasoning setting unavailable. Build, Test, Review, Document.

Run `npm run workshop -- . HEAD` with Docker running. The local runner pins the Git commit, creates a detached no-checkout worktree, reads four fixed shipping-workshop blobs and sends them over stdin to the digest-pinned official Node container. The JSON receipt includes revision, durations, structured install/build/test/coverage/benchmark output and exit status. TypeScript is stripped and syntax checked. The fixture needs no downloaded dependencies.

A disposable repository passed offline npm installation, compilation, tests, coverage and the 100k-call benchmark. tools/workshop/check_runtime.py checked unprivileged UID, no external network interface, read-only root, absence of the Docker socket, memory limit, failing tests, timeout and original checkout/worktree preservation. Containers have no host mounts, limited CPU/PIDs, bounded tmpfs and an execution timeout. Colima had to be started and the image pulled first. After an abrupt host crash inspect labeled gitadel.workshop containers and git worktree list for stale resources. Curated local runner only.
