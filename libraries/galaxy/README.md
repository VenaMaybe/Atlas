# Shared galaxy density library

Map View and the galaxy lab share these JS/JSDoc modules, without a build step.
The original lab module paths remain compatibility re-exports, including their type exports.

- `definition.js`: validated persistent group payload, template and explicit eight-group cap.
- `field.js`, `density.js`, `curve.js`: renderer-free canonical components, curves and ordered brushes.
- `fieldShader.js`, `fieldResources.js`, `curveResources.js`: GPU evaluator, uniforms and acceleration.
- `gpuCache.js`, `cachePolicy.js`: bounded, asynchronous layered GPU density generation.
- `worldVolume.js`: samples contribution textures together at each spatial ray position,
  then interprets the combined density once. Disjoint support intervals skip empty space.
- `material.js`: the same cartographic pigment and grain formulas for the lab and map.
- `renderState.js`: restores the caller framebuffer/layer/mip, viewport, scissor and clear state.

The host supplies one WebGL2 renderer. The library creates no workspace, application state,
undo stack, catalog landmarks or renderer. Density recipes are authoritative; textures and
camera pigment images are disposable. The host owns physical coordinate conversion and
anchors (`scripts/galaxyField.js`), world/history notifications and reference lifetimes
(`scripts/galaxyLayer.js`). Center transforms reuse intrinsic density rather than rebaking.

The canonical world density is the clamped sum of canonical per-recipe densities. Each
recipe retains its own component composition, seed, modulation and ordered brush clamp.
Sculpting across recipes is not a global ordered brush operation; no sculpt UI is added here.
Current map viewing uses overview caches, not direct procedural ray marching or local
refinement. The full recipe remains available for CPU queries and future detail tools.

`probeDensity` is an explicit synchronous numerical diagnostic; it is never used by map
input or rendering. Opt-in traces distinguish CPU submission from asynchronous GPU timing.
Read [the integration contract](../../test/galaxy-atlas/INTEGRATION.md) for limits and checks.
