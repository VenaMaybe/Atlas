# Phase 3 — Galaxy construction and interaction stability

This report records the original Phase 3 budgets and measurements. The editing preview
resolution was subsequently raised; see the [current README](README.md) and
[editing preview check](benchmarks/edit-preview.json). Historical timings below are retained.

The lab now supports authoring a galaxy from independent components and editable 3D
density curves. It retains the procedural field, GPU overview/local caches, cartographic
material, workspace library and separate study files. Main map2 project data is unchanged.

## Try the construction workflow

Open <http://localhost:8000/test/galaxy-atlas/> with the usual map2 server.

1. Under **Density renderer**, use **Use Auto in all views**. This clears saved per-window
   overrides as well as selecting Auto for the study. Balanced is the initial quality preset;
   Integrated Graphics is more conservative. Direct and CPU Reference are diagnostics.
2. In **Galaxy construction**, choose **Empty (clear components)** and **Clear components**.
   Brush edits are retained; use Clear painting separately for a completely blank field.
3. Choose Gaussian / bulge or Stellar disk and **Add**. Select its row to rename it, change
   strength/visibility, edit dimensions, or open **Component transform**. A bar is an
   elongated Gaussian. A subtractive concentration has negative component strength.
4. Choose the **Top · X/Z** construction plane and its depth, then **Draw curve**. Click
   points in Top. Enter or Finish commits; Escape or Cancel discards the unfinished curve.
5. Drag control points in Top, Front or Right. Top changes X/Z, Front X/Y, Right Z/Y;
   the remaining galaxy-frame coordinate is held constant. Selection is shared across views.
   Perspective shows the result and permits selection, but does not guess a drag depth.
6. Edit point width, thickness and strength in the inspector. Width/thickness are Gaussian
   sigma dimensions, in light-years in the component-local frame. Component scale multiplies
   them. Point positions are also component-local; component position is galaxy-local.
7. Insert/delete points, Continue drawing, close a curve, or **Branch from point**. Branches are independent
   curves. Shift-drag a point to move its whole component while retaining local points.
   Middle drag pans, including over handles; wheel navigation remains available over overlays.
8. Undo/Redo reverses a completed drag or component operation. Escape cancels an active drag.
   Hide **Editing overlays** to inspect the atlas. Existing painting and section tools remain.
9. Templates append editable components. Empty explicitly clears components; templates never
   discard brush edits. **Convert spiral to curves** explicitly replaces a selected analytical
   spiral with an approximation. Undo restores the original representation.
10. Save study writes version 3 JSON. Old version 1 and 2 studies remain loadable.

The existing template sliders remain available for the original generator components.
They are a shortcut, not the sole construction workflow. Procedural modulation can be
enabled independently per component; its noise coordinates remain galaxy-local in this phase.

## Diagnosing the reported lag

The initial sustained test used the real four-view application and wheel events, crossing
the refinement threshold, zooming deep, maximizing Top, increasing detail to six frequencies,
then zooming again. It requested full pigment resolution to expose large-window costs.
[Before](benchmarks/phase3-before.json) and [after](benchmarks/phase3-after.json) traces contain
CPU submissions, asynchronous GPU queries, observed fence completion, frame intervals,
backend choices and long tasks. They were captured locally on Intel UHD 620 / ANGLE D3D11.

The suspected fallback was confirmed: 62 of 125 measured baseline frames used direct
evaluation. Below the local threshold, a missing local cache triggered procedural ray
marching even while the camera moved. Inactive regional views could also take that path.
The baseline moving-frame GPU p95 was about 58 ms, with a roughly 91 ms worst sample.

There were additional costs:

- Fixed quarter-dimension draft targets still grew with viewport area.
- Full direct shader first use incurred substantial driver/compiler costs. The original
  trace includes a roughly nine-second startup long task; this was before the measured
  zoom sequence and must not be presented as an interaction-frame measurement.
- Multiple viewports and cache generation shared a GPU without a viewport in-flight limit.
- Large stationary full-resolution renders could still occupy the GPU for hundreds of
  milliseconds. A short pause followed by another gesture could encounter that work.
- Curve profiling subsequently exposed competition from inactive views and unnecessary
  repeated index uploads. Small GPU arithmetic numbers alone did not explain input latency.
- The 96-point overlay interleaved SVG insertion with viewport dimension reads for every
  projected vertex, repeatedly forcing browser layout. Reading dimensions once per overlay
  update and reusing component matrices removed the observed drag long tasks. Overlays still
  update synchronously; the fix does not defer control-point feedback behind GPU rendering.

The measurements support these causes on this machine. They are not a claim that all
reported lag on other browsers/hardware has the same cause.

## Interactive rendering policy

Auto now distinguishes navigation, current reduced previews, refinement and settled atlas
rendering. It uses a complete overview while navigating, even when local refinement is
missing. Local generation waits until navigation settles. An old density cache retains its
stale label; it is not silently presented as the current field.

During model manipulation, sharp SVG overlays update synchronously. The active viewport
gets a bounded current-density preview. Inactive pigment views retain an explicitly stale
complete image until editing quiets; their handles/centerlines still update. This avoids
competing background draws during a point drag. Every view receives a final update.

Draft pigment has a pixel budget, rather than just a percentage of a potentially huge
window. A simple EMA policy lowers quality after sustained expensive frames and recovers
slowly. It can reduce pixels, ray samples and procedural frequencies without changing the
recipe. Initial balanced budgets are 140,000 cached pixels or 6,000 direct pixels; three
backoff levels reduce them further. Current direct previews use a separate 32-step-bounded
shader, normally 24 or fewer samples, rather than three full integration intervals.

Auto's current curve preview uses two chords per control interval instead of six. This is
an explicitly approximate renderer resource: canonical CPU queries, numerical GPU probes,
explicit full direct/section evaluation and both cache bakers retain the full six-chord
definition. The finished atlas comes from those full caches. All authored profiles, points
and six selected noise frequencies remain intact. Diagnostics/trace record the preview
stride so approximate current feedback can be distinguished from settled field rendering.

At most one instrumented viewport frame is in flight. Dirty requests retain the newest
camera/model state while waiting for nonblocking GPU fences. Uniform/index uploads are
coalesced to actual draws; density revision invalidation/cancellation remains immediate.
Cache generation keeps its bounded layered/fenced scheduler and full recipe semantics.

Balanced Auto caps settled pigment at 300,000 pixels; Integrated Graphics uses 180,000.
**Full settled resolution** removes that stationary cap. The selected Pigment resolution
is a ceiling. These policies preserve full-resolution grids, names, rulers, handles and
UI; full density detail and material settings return when the image settles. Very expensive
full stationary targets remain an explicit quality/cost choice rather than an automatic
refinement surprise. Shader compilation is requested asynchronously where Three.js/driver
support it, and the view reports preparation rather than claiming an empty image is ready.

Cold driver compilation still produces startup pauses. This work does not promise a
universal frame rate, display scanout timing, or elimination of every possible GPU stall.

## Canonical density curves

`curve.js` is renderer-free. A curve stores open/closed state and control points containing
position, width, thickness and strength. Component identity, transform, enabled state,
strength and modulation follow the existing component model.

The canonical evaluator approximates a uniform Catmull–Rom spline with six chords per
control interval. This is a fixed documented numerical representation, not a mesh used
only for display. Profiles interpolate by smoothstep over each control-point interval,
then linearly between derived chord endpoints. This is parameter-based, not arc-length
profile interpolation. Changing control-point spacing therefore changes the profile's
spatial rate. CPU-derived segments also retain accumulated distance for future curve-relative
detail work; no directional astronomical material was introduced here.

A transported transverse axis and its perpendicular define an elliptical Gaussian section.
Transport avoids a global-up singularity on vertical curves. Clamped projection onto the
chord gives rounded end caps, using width as the axial sigma. Support ends at five sigmas.
Degenerate chords are skipped safely; their control points remain in the saved recipe.
Closed spatial loops are supported, but this is not a general roll/twist-controlled spline
modeler; holonomy and sharply folded profiles can still produce visible frame/joint effects.

Within one curve, segment kernels combine by **maximum**, preventing density inflation
solely from overlapping tessellation. Different components still add or subtract before
the field clamp. Ordered brush stamps then clamp individually, preserving Add/Carve order.
Intersecting branches can therefore become denser as independent components; they are not
a graph with special junction blending.

The GPU uses rebuildable segment textures and a conservative 16 × 8 × 16 macrocell index.
Lists contain every intersecting segment; there is no truncation. Per-segment bounds reject
extra candidates before full cross-section evaluation. The search is spatially restricted,
not an unrestricted scan of every segment for every ray sample. Dense overlap is still costly.
Derived textures and indices are excluded from saved JSON.

This deliberately uses a small deterministic evaluator rather than a general closest-point
solver. [Three.js documents the Catmull–Rom family](https://threejs.org/docs/pages/CatmullRomCurve3.html);
our pure implementation uses uniform interpolation, not its default centripetal setting.
GPU timing follows the [WebGL2 disjoint timer-query extension](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/).

Curve support bounds follow the curve and profile through the component transform. Curves
do not inherit the old radial envelope at radius 0.98. New Gaussian/bar concentrations may
also use explicit five-sigma support. Existing studies retain their original envelope and
field behavior; the legacy regression comparison still passes.

## Limits, transactions and persistence

This experiment supports 16 components, 24 points per curve, 1,024 full derived segments
across the study and 5,000 brush stamps. Validation rejects over-capacity or invalid imports
before changing the study; it never silently drops accepted points or stamps. Six segments
per interval means total capacity depends on the number of open/closed curves. These limits
fit the current WebGL2 texture/uniform representation and keep evaluation finite; they are
not a guarantee that every maximally overlapping configuration is responsive.

Each drag/draw/operation is a transaction. Intermediate states update the field/overlays,
while one completed operation enters undo history. Cancellation restores the previous
recipe. Undo/redo retains 32 session operations, not hundreds of pointer-event entries.
Selection, active point, editing mode and construction plane are editor state, separate
from astronomical data. Loading a study resets history; selection is retained only when
its component still exists.

Study version 3 extends the existing JSON with curve components and profile data. Versions
1 and 2 load through the existing validation/migration path; analytical spirals and all
brush stamps retain their behavior. Explicit spiral conversion samples centerlines and
profiles; it cannot exactly reproduce the analytical azimuthal falloff, envelope, warp and
noise. It is undoable and never runs automatically when loading an older study.

## Verification and measurements

Run from map2:

```text
node --test tests/*.test.js libraries/blender-workspace/tests/*.test.js
node tests/galaxyStudy.browser.mjs
node tests/galaxyConstruction.browser.mjs
node tests/galaxyInteraction.browser.mjs
node tests/galaxyInteraction.browser.mjs --primitives
node tests/galaxyInteraction.browser.mjs --curves
```

Run GPU measurement scripts sequentially. Chrome is required; CHROME_BIN can override its
path. The existing strict JavaScript/JSDoc configurations apply. Browser screenshots go to
the printed temporary profile directory. No build step, image assets or new dependencies
were added.

| Artifact | What it measures |
| --- | --- |
| `benchmarks/phase3-before.json` | Instrumented original policy, sustained real wheel sequence |
| `benchmarks/phase3-after.json` | Same navigation sequence under the new policy |
| `benchmarks/phase3-primitives.json` | Repeated relevant Phase 2 primitive cases |
| `benchmarks/phase3-curves.json` | One 3-point curve; four 8-point curves; four 24-point curves |
| `benchmarks/phase3-construction.json` | Real UI actions and a continuous simple point drag |
| `benchmarks/phase3-complex-editing.json` | Sustained real drags with 32 and 96 control points |
| `benchmarks/phase3-summary.json` | Derived moving-frame statistics from the interaction traces |

The small microbenchmarks use 480 × 320, half-dimension pigment and a 112-sample focus
budget; the navigation trace includes a maximized view. They use full curve definitions,
not the application's reduced current preview. Five measured frames per row are a small
sample: p95 is the worst sample, not a reliable estimate of rare tails. Completed wall
time explicitly synchronizes/readbacks only in the benchmark. Ordinary interaction uses
nonblocking queries/fences and never performs synchronous GPU density readback.

Sustained navigation in the real application (moving Top frames only), milliseconds:

| Measurement | Original policy: median / p95 / worst | New Auto: median / p95 / worst |
| --- | ---: | ---: |
| GPU rendering | 17.0 / 57.7 / 90.6 | 2.8 / 7.8 / 12.1 |
| CPU submission | 0.8 / 3.1 / 11.3 | 0.6 / 0.8 / 5.7 |
| Consecutive moving-frame interval | 50.3 / 68.3 / 73.1 | 50.0 / 50.3 / 56.1 |
| Fence completion observed | 30.1 / 149.2 / 165.3 | 15.8 / 16.1 / 32.3 |

The baseline had 59 direct frames among 112 moving-frame completions; the new policy had
one among 110. No long tasks were recorded during either measured navigation sequence.
The new trace records three local-cache publications, one overview replacement after the
detail edit, and no cancelled bake jobs. Local refinement occurs after gestures settle.
These traces include deliberate input pacing and browser automation overhead: frame
intervals are not maximum-throughput FPS. Intentional idle gaps are excluded. The policy
comparison intentionally trades temporary pigment fidelity for responsiveness; it is not
an equal-quality shader speed comparison. Fence observations include polling/queue delay
and do not measure display scanout.

Continuous real point drags with six authored noise frequencies, milliseconds:

| Workload | Moving frames | GPU: median / p95 / worst | Frame interval: median / p95 / worst | Observed completion p95 |
| --- | ---: | ---: | ---: | ---: |
| Simple curve | 46 | 3.6 / 3.8 / 4.2 | 33.8 / 50.5 / 51.3 | 14.0 |
| 4 curves / 32 points | 41 | 7.2 / 8.2 / 11.4 | 35.4 / 50.8 / 51.4 | 33.7 |
| 4 curves / 96 points | 41 | 11.9 / 15.1 / 17.9 | 48.5 / 52.2 / 68.1 | 48.6 |

No long tasks were recorded during these drag sequences. These are reduced current previews,
not full canonical evaluation at every movement. The exact field is checked afterward and
published through full caches. GPU bake work, pointer handling and browser layout still
share the device; 96-point editing remains slower than a simple curve. Caching viewport
dimensions removes repeated forced layout from overlay projection.
[Summary JSON](benchmarks/phase3-summary.json) records sample counts,
long tasks and numerical errors; raw traces retain individual events.

Selected full-definition microbenchmark medians, GPU ms:

| Workload | Face-on direct | Face-on cached | Four-view direct | Four-view cached |
| --- | ---: | ---: | ---: | ---: |
| 1 curve / 3 points / 12 segments | 13.80 | 1.36 | 35.54 | 4.70 |
| 4 curves / 32 points / 168 segments | 119.70 | 1.72 | 259.56 | 8.56 |
| 4 curves / 96 points / 552 segments | 323.85 | 1.70 | 736.71 | 3.29 |

The cache makes render cost largely independent of segment count after baking. Generation
does grow with complexity: recorded GPU bake totals were roughly 14–26 ms, 49–104 ms and
111–248 ms respectively. Completed Auto parameter-edit medians were about 362, 381 and
446 ms. The GPU does not run all bake work in one blocking input handler.

Timing differences between cached rows also reflect field coverage and device clocks;
they are not proof that adding curves makes rendering faster. Read raw median/p95/worst,
first-use and completion records rather than inferring a universal frame rate. Curve/index
resource sizes are reported separately from the bounded 3D density caches. Earlier reports
omit 64 bytes of envelope uniforms in their calculated component payload; current runtime
stats include them. Driver allocations and browser compositor memory are additional.

Numerical checks cover cross-section falloff, endpoints, joints, vertical/closed/duplicate
points, transformed profiles, independent/subtractive composition, brushes and full cache
voxels. Browser tests use actual pointer/key gestures for all three orthographic planes,
whole-component movement, cancellation, undo/redo and navigation over handles. Full GPU
density agrees with CPU within 0.001 absolute density; R8 voxel checks use 0.0021 tolerance.
Complex 96-point drag probes also pass. All 136 unit tests pass, both JavaScript/JSDoc
configurations report zero diagnostics, and both browser acceptance suites pass, including
context restoration, inspector undo synchronization and current-parameter spiral conversion.
Approximate current previews are deliberately not
claimed to equal the full canonical field.

## Diagnostics and remaining work

**Rendering diagnostics** shows actual path, fallback reason, stage, model/displayed
revisions, pixels/samples/frequency budget, CPU/copy costs and cache state. **Download
interaction trace** retains the latest 1,024 input/submission/completion/long-task/cache
events. Cache events distinguish invalidation, queuing, start, cancellation and publication.
Fence completion includes polling delay and preceding GPU work; it is not actual display
presentation. Copy duration is a CPU call measurement, not total compositor time. Unsupported
GPU timers remain null; adaptation then uses submission and substantial observed queue delay.

The tool is usable for initial construction, with measured limits. Large overlapping curve
sets still increase CPU indexing, overlay work and GPU bake cost. Cold shaders, very small
profiles relative to cache resolution, contour/LOD transitions, closed-frame twist and
float32 precision remain constraints. Full settled resolution and explicit Direct can be
expensive on integrated graphics. No arbitrary astronomical scale transition is solved.

Next work should follow actual authored galaxies: improve curve/profile manipulation and
selection convenience, then Phase 4's depth-aware sculpting/deformation. Curve-relative
brush attachment, gas/dust channels, directional material detail, full morphology libraries,
sparse streaming, multiple galaxies, main-world integration and WebGPU remain deferred.
