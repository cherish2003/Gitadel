# Recorded model settings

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

## Recommendations by stage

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
