# Tactical coding · v1.1 preview

Open **♜ tactical coding** from the city toolbar or visit `/?preset=small&tactics`.

## Hold the storefront

You control engineering strategy for a small product service. Select a move to preview its effect on the board and generated code. Commit the move to face the current event. Tests run the generated service in a disposable worker; the outcome explains correctness and catalog operation counts. Advance to the next event, adapt your strategy, and review earlier moves with their code snapshots.

- Three visible events: launch traffic, a price change, then tenant collisions.
- Six effort points, three trust points, one move per event.
- Cache (2), index (3), invalidation (1), isolation (1), or hold (0).
- Cache and index are alternative read strategies for this match. Invalidation requires a cache.
- A failed event costs one trust. Win by completing all three events with trust remaining and passing every final check. Recovery is allowed; losing earlier trust changes the achievement.
- Examples of winning plans: cache → invalidate → isolate, or index → isolate → hold. Move order matters: installing isolation before the cache can recover later but loses trust to the opening traffic.
- Replay starts a fresh match. Closing cancels active verification and discards the session.

This is an authored practice match, not an arbitrary repository editor. Moves use deterministic templates, with no model API or network dependency. The generated code is executable, and checks measure its answers and catalog operations (including index construction). Effort, trust, and events are game mechanics; operation counts are not latency or production capacity. Tests cover the declared fixtures rather than proving universal correctness. Achievements are local to the match and are not persisted.

## Boundaries

`src/game/tactics/rules.ts` owns moves, budgets, state transitions, source generation, and outcomes. `verify.ts` runs the generated function against independently specified expected answers; it accepts design flags rather than source text. `verify.worker.ts` isolates execution from the UI. `src/app/tactics-runner.ts` owns timeout, cancellation, and worker disposal. `src/ui/tactics/` owns the board, preview, feedback, and replay controls.

No existing city analysis or battle rules were replaced. The tactical board represents the practice service, not the loaded repository. Future work includes more varied matches, richer move interactions, repository-backed code changes, and persistent progression. These are not implemented by this preview.
