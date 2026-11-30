---
name: gitadel-render-engine
description: Implement or optimize Gitadel layout, workers, picking, camera, effects, WebGL rendering, or resource cleanup. Use for scene behavior and performance changes.
---

# Gitadel render engine

Keep the pipeline explicit: validated `CityModel` → `src/engine/worker/city.worker.ts` → `src/engine/data/prepare.ts` and `layout/` → `CityData` → `src/engine/CityEngine.ts` and `render/` → `src/ui/CityView.tsx`.

- Derive semantic values in mapping and data modules before changing shaders or geometry. Preserve file IDs at the contract boundary and building indices inside the engine.
- Keep React state and input outside the engine. Use its events and public methods for UI integration; preserve worker cancellation, progress, and disposal.
- Before adding repeated meshes or materials, inspect existing instancing and GPU state textures. Account for picking, timeline and lens updates, quality settings, and resource cleanup.
- Check the small fixture first, then the large fixture if draw calls, memory, layout cost, or frame time could change. Compare measured results with `e2e/city.spec.ts`; do not claim a gain without a measurement.
- Use `tests/layout.test.ts`, `tests/engine.test.ts`, and relevant browser scenarios. Run typecheck, build, and a browser render check for GPU-facing changes. Verify city rebuilding releases resources.

For a proposed effect, identify its source data, compute location, user meaning, and expected rendering cost before implementing it.
