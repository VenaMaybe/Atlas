# Shared galaxy density library

Map View now uses the scalable backend described in [BACKEND.md](BACKEND.md), with
the design/research in [ARCHITECTURE.md](ARCHITECTURE.md). Start there for current
host APIs, recipe v2, sparse/world caching, LOD, multichannel operators, distant
signal, temporary test controls and measured limits.

During a window resize, `retainedProjection.js` maps the previous density image
through the current camera lens instead of stretching it to fill the viewport.
The same correction applies to retained debug overlays. Newly exposed rays stay
transparent until the queued render completes. This adds no ray integrations or
readbacks and keeps the existing GPU scheduling budget. The correction requires
an unchanged camera pose and projection type; it does not reconstruct parallax
from camera movement. Frozen-camera thumbnails retain their own projection.

Map View and the galaxy lab share these JS/JSDoc modules, without a build step.
The original lab module paths remain compatibility re-exports, including their type exports.

The following describes the earlier lab/reference GPU path. Its eight-sampler
capacity and fixed overview volumes no longer describe Map View's backend.

- `definition.js`: validated persistent group payload and template; current capacity is
  independent of the old eight-slot reference integrator.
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
Historical map viewing used overview caches. Current map viewing uses the sparse
backend; the lab's historical Direct/Auto/CPU Reference modes remain available there.

`probeDensity` is an explicit synchronous numerical diagnostic; it is never used by map
input or rendering. Opt-in traces distinguish CPU submission from asynchronous GPU timing.
Read [the integration contract](../../test/galaxy-atlas/INTEGRATION.md) for limits and checks.
