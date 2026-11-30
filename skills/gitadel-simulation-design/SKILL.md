---
name: gitadel-simulation-design
description: Design and implement Gitadel training puzzles, Defend exercises, Siege or Raid rules, scoring, and explanations. Use when a learning or game mechanic changes.
---

# Gitadel simulation design

Make each mechanic teach one engineering judgment. Read `docs/vision.md` and `docs/siege.md` for the learning goal and existing rules.

- Define the player's choice, evidence visible before it, consequence, and explanation after it. Use repository signals only where the model supports them; label generated puzzles and simulated outcomes.
- Keep deterministic rules and scoring in `src/game/`, `src/defend/`, `src/siege/`, or `src/interior/`. Put session orchestration in `src/app/` and controls or animations in `src/ui/` and `src/engine/render/`.
- Preserve seed-based reproducibility, bounded simulation work, and a fair answer independent of hidden UI state. Test the decision boundary and explanation of a new rule.
- Check a playable browser path. Verify that loading another city or leaving a mode cleans up the session and effects. Update the relevant gameplay guide.

For a concept-only request, present a playable loop, the engineering lesson, data requirements, and likely implementation seams. Implement when the feature is requested.
