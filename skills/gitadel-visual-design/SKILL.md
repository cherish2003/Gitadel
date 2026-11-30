---
name: gitadel-visual-design
description: Choose and implement a city visual for a repository signal, risk, relationship, or learning outcome. Use when a Gitadel feature asks what should be shown or how it should look.
---

# Gitadel visual design

Read `docs/vision.md` and `docs/visual-language.md` for the product goal and current visual vocabulary.

1. State the developer question the visual should answer and the evidence available in `CityModel` or `FileDetail`. Distinguish measured, inferred, and missing data; do not imply a fact the analyzer cannot support.
2. Compare a few representations for legibility at city and close zoom, collision with existing cues, accessibility beyond colour, and cost at 60,000 files. Choose one primary cue and a clear unknown state.
3. Specify what high, low, unknown, and selected states look like. Explain why the cue helps the developer decide or learn.
4. Implement semantic mapping in `src/engine/mapping/visual.ts` or `lenses.ts` first. Change `src/engine/data/prepare.ts` or `src/engine/render/` only if new prepared data or geometry is needed. Put controls and explanatory copy in `src/ui/`.
5. Update `docs/visual-language.md`, add a meaningful mapping or layout check, and inspect the result in a browser. Measure large-city cost when the visual adds per-file or per-edge work.

For a design-only request, return a concrete recommendation, data requirements, and affected files. For implementation, carry the choice through code and verification.
