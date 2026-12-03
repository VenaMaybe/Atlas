# Main-map galaxy integration

Map View now uses the sparse multiscale backend, including intrinsic pages,
crowded shared-world fields, explicit operator attachments, three field channels,
projected-size LOD and unresolved signal accumulation. Its current contract is
[BACKEND.md](../../libraries/galaxy/BACKEND.md); the researched architecture is
[ARCHITECTURE.md](../../libraries/galaxy/ARCHITECTURE.md). Try it through the main
map's **Galaxy Tools Test** editor. The old eight-group limit and fixed R8 overview
volumes no longer apply to Map View. The lab retains its reference rendering modes.

Current checks: `node --test tests/*.test.js libraries/blender-workspace/tests/*.test.js`,
`node tests/galaxyBackend.browser.mjs`, `node tests/mapGalaxy.browser.mjs`, and
`node tests/mapWorkspace.browser.mjs`, plus the strict JS/JSDoc configurations.
Run GPU scripts sequentially. Current raw acceptance data is in
[sparse-backend.json](benchmarks/sparse-backend.json) and
[main-map-sparse-integration.json](benchmarks/main-map-sparse-integration.json).
Read [the measurement notes](benchmarks/SPARSE_BACKEND.md) before interpreting timings.

## Historical Phase 2 contracts and measurements

The section below records the previous integration and its measurements. It is
retained as history; the current contract linked above supersedes renderer/capacity
claims below. Project ownership, ordinary map interactions and framing semantics persist.

Template integration is implemented. These contracts supersede the earlier single-galaxy
adapter proposal. The galaxy editing window remains future work.

- **Ownership:** project version 4 adds `CelestialGroup.type = galaxy` and a validated
  `galaxy` definition: definition version, physical field-unit length in ly, XYZ rotation
  in radians, canonical field recipe. Component IDs are scoped by group ID. Versions 1-3
  migrate without galaxy content. Project JSON is authoritative; ordinary clean YAML
  preserves matched definitions without displaying their internals. Reclassification
  explicitly removes density; undo restores it. New Galaxy YAML entries receive the template.
- **Composition:** the canonical world query is `clamp(sum(sampleField(recipe,
  inverseGalaxyTransform(worldPoint))))`. Each recipe retains its existing component,
  noise and ordered Add/Carve semantics, including its final clamp. Sculpt edits remain
  scoped to their owning recipe; this phase exposes no sculpt tool. Group iteration order
  is stable by ID; overlap is evaluated before optical integration and contours.
- **Coordinates:** anchor positions come from the existing coordinate resolver. A field
  unit has an explicit physical length, independent of grid spacing. Rotation affects
  density only; hierarchy and authored-star coordinate anchoring keep their existing rules.
  GPU rays use a camera-focus-relative frame of 50,000 ly; subtraction happens in CPU
  doubles before conversion to float32. Orthographic rays inspect the complete column;
  perspective rays inspect forward from the camera, including inside-volume cameras.
- **Caches:** bounded intrinsic density caches cover each recipe's support, never the
  empty space between distant galaxies. Identical recipes share a cache. Their values
  are sampled together by a single world ray integrator; they are not galaxy images.
  There is no composited world voxel cache to leave stale voxels when a center moves.
  Transform changes invalidate per-camera pigment images and reuse intrinsic caches.
  Recipe changes rebuild only affected resources through the existing layered/fenced
  GPU scheduler. One cache generation is requested at a time across the map.
- **Capacity:** Phase 2 supports up to eight galaxy groups per project, validated before
  mutation. Each retains the lab's 16-component/1,024-segment/5,000-stamp limit, rather
  than sharing a 16-component global budget. Eight sampled-density slots fit WebGL2's
  minimum fragment texture budget. No accepted contributors are silently discarded.
  Full sparse streaming and additional capacity are future work.
- **Passes:** existing atlas background, combined pigment, then existing map geometry,
  labels and tools. GPU resources belong to `mapRendering`'s one context. Pigment images
  are per camera and revisioned separately from density. No paper background from the
  lab, independent renderer, workspace, history, demo landmarks or generated images.
- **Workflow:** Galaxy joins Add and the existing place/Move/select/delete/undo commands.
  A deliberate Frame selection action fits physical extents without changing ordinary
  focus or Space/reset. No galaxy editing window or material redesign is added.

## Use it

Choose Galaxy in Add, place by palette drop or right-hold/scroll/release, then press F
or click Frame selection. Framing changes visible cameras only; the editing origin and
grid scale remain unchanged. Space resets the invoked view to its default angle and
remembered framing span around its remembered frame center. Shift-Space returns that view to
the active editing origin at the default scale, preserving rotation. Ctrl-Space only maximizes/restores
a window. Camera reset spans are layout preferences, not galaxy/project data. Select its center and use Move (M) as for existing objects.
All cameras see the same density. Save with Ctrl/Cmd-S; open project JSON from Map View
with Ctrl/Cmd-O. Layout preferences remain separate from world saves. Ordinary clean
YAML edits preserve matched recipes; explicit reclassification removes the definition.
Galaxy entries without positions remain unplaced and contribute no density.

## Implementation boundaries

`libraries/galaxy/` holds the canonical field, curves, GPU resources/baker and shared
pigment formula. The lab's original module paths re-export these implementations.
`scripts/galaxyField.js` resolves units, anchors, conservative transformed support and
canonical CPU world queries. `scripts/galaxyLayer.js` manages shared resources and
center previews; `worldVolume.js` integrates the common field in one ray pass.
The legacy interface also uses the layer when loading a galaxy-bearing project.

Intrinsic caches remain 128 x 48 x 128 R8 voxels: 0.75 MiB per distinct recipe.
Identical recipes share one cache even at different centers, scales or rotations.
The scheduler requests one generation at a time. One in-flight back texture can add
another 0.75 MiB; acceleration data, framebuffers and driver allocations are additional.
Per-camera pigment is capped at 300,000 pixels with 112 samples per occupied ray interval,
including during center dragging. Ordinary scene overlays retain their existing full
resolution and depth behavior. Clip-plane fitting does not invalidate pigment rays.

The current map adapter uses overview density caches only. It does not connect the lab's
local refinement, component editing, section or sculpt tools. Very small profiles can
be unresolved; semantic fading recedes below 18 kly and reaches zero at 400 ly. The
procedural recipe remains authoritative, not the fixed cache. Contours retain their
view-dependent projected-peak interpretation and existing visual artifacts.
Eight overlapping sources and multiple ray intervals can be expensive. Float32 sampling,
limited ray steps and double-precision anchor subtraction do not solve arbitrary physical
scale transitions. No general world streaming, depth-aware cloud occlusion, independent
galaxy styles or global cross-recipe sculpt order is introduced. Galaxy rotation affects
density; existing authored-star membership/coordinate rules remain unchanged.

## Checks and measurement

Run from map2:

```text
node --test tests/*.test.js libraries/blender-workspace/tests/*.test.js
node tests/mapGalaxy.browser.mjs
node tests/mapWorkspace.browser.mjs
node tests/mapRendering.browser.mjs
node tests/moveTool.browser.mjs
node tests/theme.browser.mjs
node tests/galaxyStudy.browser.mjs
node tests/galaxyConstruction.browser.mjs
```

Run GPU/browser checks sequentially. The strict map and lab JS/JSDoc configurations
also apply. The main-map acceptance run writes
[raw measurements](benchmarks/main-map-phase2.json): actual GPU density probes against
independent CPU reconstruction of the filtered R8 caches, plus a real center drag.
It covers distinct seeds/transforms, overlap/order, distant supports, pointer previews,
undo/cancel, real project download/open, ordinary YAML typing, four cameras, splitting,
maximization, one context, GPU resource disposal and restoration with numerical probes.

Timing is local evidence on the recorded device. GPU queries cover pigment integration,
not the full frame; CPU submission is not GPU completion or display latency. Input is
deliberately paced, and readback diagnostics run outside the drag loop. Cold shader
compilation and scheduled cache latency remain visible costs. The report does not claim
maximum-throughput FPS, universal responsiveness or exhaustive browser coverage.

### Recorded main-map run

Intel UHD 620, ANGLE / Direct3D 11, headless Chrome, WebGL2. A real 24-step
center drag updated two distinct recipes in four cameras. Each camera retained
297,882 pigment pixels and 112 samples per occupied interval throughout the drag.
No density generation was requested by movement.

| Camera | Pigment GPU median / p95 / worst (ms) | CPU submission median / p95 / worst (ms) |
| --- | ---: | ---: |
| Top | 9.93 / 10.13 / 10.36 | 0.20 / 0.40 / 0.50 |
| Front | 6.00 / 6.41 / 6.83 | 0.20 / 0.50 / 0.80 |
| Right | 6.60 / 7.16 / 8.62 | 0.20 / 0.50 / 0.90 |
| Perspective | 8.27 / 9.61 / 11.07 | 0.20 / 0.40 / 0.40 |

There were 24 Top submissions. The observed interval between them was
54.20 / 63.00 / 65.60 ms (median / p95 / worst), with deliberately paced CDP input.
Time from a recorded preview update to the next Top draw submission was
1.65 / 3.20 / 3.40 ms across 24 matched updates. This is scheduling/submission
latency, not GPU completion or display presentation; events without a following draw
are excluded. The four camera GPU costs are separate, sequential work, not one frame's
cost or an equal-quality comparison against the former direct preview.

The first shared template cache took 4004.3 ms wall time to publish,
including asynchronous scheduling and possible cold compilation; its measured bake
GPU arithmetic was 10.45 ms. These are different costs. The initial
cache and final post-context-restoration caches are recorded separately in the raw report.
Two distinct front density payloads total 1.50 MiB; four pigment images total
4.55 MiB. Temporary back textures, acceleration data, driver allocations and canvas
copies are additional.

Maximum absolute GPU world-query error against independent filtered R8 reconstruction
was 0.001063, below the 0.007 acceptance tolerance.
All 166 unit tests and both strict JS/JSDoc configurations pass. Browser regressions
pass for the shared renderer, workspace, Move, themes, side rulers, marker visibility,
galaxy study and curve construction. The lab diagnostic test explicitly polls cold
shader preparation separately from each CDP command's deadline.
