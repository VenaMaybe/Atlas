# Shared galaxy density library

Map View now uses the scalable backend described in [BACKEND.md](BACKEND.md), with
the design/research in [ARCHITECTURE.md](ARCHITECTURE.md). Start there for current
host APIs, recipe v2/v3, sparse/world caching, LOD, multichannel operators, distant
signal, temporary test controls and measured limits.

[P05a](../../atlas-development/p05a-delivery.md) defines channel semantics and the
CPU oracle. [P05b](../../atlas-development/p05b-delivery.md) connects recipe v3 to
project persistence, independent normalized/calibrated sources, local masks,
metadata, invalidation, worker pages and raw GPU probes. The current wash displays
new fields as an explicit source-strength preview; physical transport is P06.
Legacy recipes preserve their existing interpretation. Galaxy authoring UI is P05c.

Field equations are not restricted to galaxies. `DensityDefinition` and
`emptyDensityDefinition(fieldUnitLy)` describe an empty normalized field; historical
`GalaxyDefinition`/`templateGalaxy` APIs remain available. Map2 project version 7 stores
new shapes and operations as independent celestial objects. Each has its own position,
physical scale and optional ordinary group membership, rather than a wrapper field group.
`scripts/sceneDensity.js` compiles explicit shape/group/scene operation scopes into transient
nested `sceneSources`. The CPU reference and worker producer use the same nested sampler,
with original leaf seeds/clamps/calibration preserved. Numeric keys, support bounds and
invalidation include the nested source transforms and signs. Those expression nodes are
not persisted or exposed as extra Outliner groups. Ordinary hierarchy grouping alone
creates no expression node and does not change the field.

Old group-owned `density`/`galaxy` recipes remain readable and editable through the
compatibility adapter in `scripts/densityOwnership.js`. `resolveDensityFields` collects
both types into the same backend. `map.js` exposes `densityAuthoring` and `densityScene`;
`densityAuthoring.add` creates independent objects, while `addRecipePart` explicitly edits
legacy recipe children. The same interaction controllers serve both representations.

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

## Main-map authoring

The [Galaxy editor](../../atlas-development/p05c-delivery.md) exposes recipe-backed
children through shared map selection, Add ownership, live YAML/forms and
interaction-library handles. Pure recipe operations live in `authoring.js`; the
host owns physical coordinate conversion and history. Template profiles have
parameter-derived support; legacy paint ordering is retained.


Fractional spiral arm counts use a smooth blend between the neighboring whole-arm
patterns, rather than multiplying a polar angle by a fractional count. Whole
counts keep their original Gaussian arm profiles; decimals remain editable and
stored unchanged. `spiral.js` shares the CPU/GLSL definition.

The sparse renderer separates optical quadrature from contour peak searches.
Bracketed local maxima use a bounded search over cubic density reconstruction;
two border samples per face and neighbor-aware ancestor blending avoid voxel
lattice ripples and sharp sparse fallback boundaries. Searches are skipped when
contours are off. Bricks retain 16-cubed interiors in 20-cubed storage; memory
budgets still control residency. Contours depict the camera-projected peak field,
not world-space curves. See the cause, acceptance and quality limits in the
[renderer investigation](../../atlas-development/renderer-investigation.md#final-repair-separate-quadrature-from-contour-reconstruction).

Galaxy dimensions have no artistic upper caps. Disk/ring/Gaussian bounds follow
their profile parameters, and a spiral's optional `radius` sets its outer edge
(default 1 for older recipes). Positions, scales, curve widths, stamps and operation
radii accept finite values beyond the former form/validation limits. Numerical
positivity and resource-count checks remain. See [dimension/support semantics](../../atlas-development/size-support.md).

Render Settings also offers **Procedural reference**: cache-free direct projection
through the canonical CPU sampler in a cancellable background worker. The same
material composite displays the result; density LOD and voxel diagnostics apply
only to Cached volume. See [usage, scheduling and verification](../../atlas-development/procedural-reference.md).
