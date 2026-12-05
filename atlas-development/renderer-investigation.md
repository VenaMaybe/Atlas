# Galaxy renderer investigation - December 4, 2026

Status: **the reproduced tilted-camera ripple is fixed** by bracketed peak searches, cubic contour reconstruction and sparse-neighbor transitions. See the final repair below. Earlier investigation stages are retained as evidence, including the unsuccessful three-sample approximation.
The user's live project, history, material and rendering preferences were not changed.

## Reproduction

Read the saved map2 localhost scene and its renderer/camera settings from Firefox's
local application storage in read-only mode. Replayed a separate copy in installed
Chrome using a disposable profile and the real main-map renderer. Compared the
saved top orthographic and perspective cameras with the same project and density
cache. No browser/renderer exceptions or worker errors were reported. This does
not establish Firefox-specific GPU parity; the reproduced artifacts also occur in
Chrome, so they are not exclusively a Firefox issue.

The saved settings include a **120,000-pixel total field-image budget, 32 ray
samples per merged support interval, 512 density slots, and 3px LOD error**.
Material contour strength is about 0.0922, grain 0.25 and quantization 0.
In the two enlarged reproduction viewports the actual field images were only
231 ? 258 pixels per view, magnified into roughly 742 ? 827 display areas.
Actual image dimensions depend on window layout and device pixel ratio.

Compared settled renders at 32, 256 and 1,024 ray steps, with contours/grain
independently disabled. These high step counts were diagnostic experiments,
not new defaults or a recommended solution. The saved scene and renderer settings
remain unchanged. Temporary project copies, screenshots and browser profiles
were removed after inspection; no user scene is retained as a repository fixture.

## Confirmed findings

| Finding | Evidence | Consequence |
| --- | --- | --- |
| Fractional spiral arms create a polar seam | The scene has arm count **2.55454545**. The wrapped-angle equation in `sampleComponent` multiplies an angle by arm count before wrapping. Opposite sides of the angle's branch cut only agree for whole arm counts. | Abruptly cut arms and detached fragments can be present in the evaluated field before GPU rendering. |
| Contours amplify sampling/reconstruction artifacts | Disabling contours and grain removes most fine stacked/wavy lines. Raising steps from 32 to 256 changes/reduces some line artifacts; 1,024 steps still leaves others. | Increasing ray samples alone is not a complete fix. Grain and tonal-band quantization are not the cause of the organized line pattern. |
| The contour signal is a sampled maximum | The sparse shader stores `peak=max(peak, channels.r)` along each ray. `watercolorAlphaBody` draws periodic lines at `peak*10`, rather than at integrated column-density levels. | Lines depend on a sampled maximum and can emphasize changes in ray sampling and resident LOD. They are not necessarily contours of the visible wash. |
| The field image is substantially magnified | The pixel budget is shared across views; the reproduction renders each view at 231 ? 258 before enlargement. | Blur, visible interpolation and unstable fine contour patterns are expected at this budget. More ray steps do not add screen-space pixels. |
| Cached detail can stop short of the requested LOD | After queues drained, top-view max error was about **6.94px**, perspective about **19.15px**, versus the 3px target. Hundreds of selected regions remained above target. | A render can be displayable/current while still using substantially coarser detail. This is not a worker crash or perpetual job failure. |
| Much of the vertical extent is authored | Spiral width is 0.1 and thickness is **0.44506** field units: thickness is about 4.45 times width. A field unit is 50,000 ly, so the vertical Gaussian scale is about 22,253 ly. | A thick spiral produces tall ribbon-like volumes from the side. That part should not be silently flattened by a renderer fix. |

### Numerical seam check

For the scene's spiral component, sample points only `2e-7` field units apart
across its local negative-X polar seam, at local radius 0.753. The two values
are approximately **1.24e-17** and **0.74908046**. This is a field discontinuity,
not a screen-resolution effect.

Repeating the same radius scan with arm count 3 reduces the worst measured seam
jump from 0.74908 to about 0.0000544 (including samples very close to the center).
The test changed a copy only. The prior minimum-one fix did not prevent fractional
counts; that authoring constraint remains incomplete.

## Motion and streaming

`backend.js` progressively publishes resident bricks and keeps a previous complete
field image while a new render is pending. `retainedProjection.js` corrects lens
changes only when the camera world transform is unchanged. Camera motion returns
an identity image transform: the old 2D field image is displayed without a correct
3D reprojection until the new view gets its GPU turn. This explains a possible
screen-sticking/lagging component during orbit; it does not explain idle artifacts.
The exact motion latency still needs a timed Firefox/Chrome camera-path test.

`planner.js` budgets the pages traversed/requested for each view; existing ancestors
consume this budget too. In this reproduction each view had a 192-page planning
allowance. The idle cache held about 314?315 distinct pages out of 512 slots,
with no pending jobs or evictions. Therefore merely increasing worker throughput
would not repair the remaining error: the plan has already stopped requesting
more pages. Budget policy, not just upload timing, needs review.

## Repair sequence

1. **Seam-free fractional arm counts (implemented).** Smoothly blend neighboring
   integer-arm profiles. Retain decimal values in the project and keep integer
   profiles unchanged; do not round away the user's artistic control.
2. **Contour correctness.** Define the atlas contour source explicitly, preferably
   a stable projected scalar for wash contours; preserve sampled-peak contours
   only as an intentional alternative if useful. Antialias at the field-image
   resolution and test interaction with enlargement and LOD boundaries. Preserve
   the user's contour-strength/art-direction requirements rather than hiding the
   problem by disabling contours or changing pigment defaults.
3. **Ray integration and reconstruction.** Relate integration spacing to resident
   voxel size and occupied intervals; test convergence, thin-feature preservation
   and camera-motion stability against a high-sample reference. Avoid blindly
   multiplying every hardware tier's ray count. Review parent/child transitions
   and differing sample footprints for density/peak discontinuities.
4. **LOD planning and truthful readiness.** Separate displayable coarse coverage
   from target-detail convergence in diagnostics. Review ancestor budget accounting
   and shared-view priorities; improve refinement without creating eviction churn.
5. **Motion scheduling and retained images.** Measure camera-to-field latency in
   both browsers. Prioritize moving views and choose an explicit preview policy;
   a previous flat image cannot correctly represent arbitrary 3D camera motion.
6. **Quality presets.** Coordinate field-image pixel resolution, resident detail,
   integration and contour filtering. Keep low-memory options, but avoid presenting
   all four independent knobs as if any one alone solves the artifacts.

Validation should include top/front/oblique/interior views, stationary and moving
cameras, split windows, thin and thick spirals, contour on/off, and actual hardware
quality tiers. No phase beyond P05 was implemented during this investigation.

## Source locations

- [Spiral and vertical density equations](../libraries/galaxy/field.js)
- [Sparse ray integration and peak sampling](../libraries/galaxy/sparseShader.js)
- [Watercolor contour mapping](../libraries/galaxy/material.js)
- [Field-image budgets, scheduling and cached images](../libraries/galaxy/backend.js)
- [LOD planning](../libraries/galaxy/planner.js)
- [Retained-image transform](../libraries/galaxy/retainedProjection.js)


## Follow-up: fractional arms and tilted-camera contours

The user's new above/below-camera images identify numerical ripples at the far
edges. The earlier statement about tall authored geometry does not explain those
ripples. Tall geometry exposes the issue; it is not a sufficient diagnosis.

### Changes implemented

- `libraries/galaxy/spiral.js` gives fractional counts a periodic interpretation:
  2.5 blends coherent two- and three-arm density patterns. The blend weight is
  smoothstep of the fractional part. Integer profiles are unchanged; the angle
  branch cut no longer creates a density jump. CPU, worker, lab GLSL and visual
  guides use the new interpretation. No recipe values are rounded or rewritten.
- The sparse sampler blends neighboring resident density levels as its desired
  detail changes with distance, rather than replacing one abruptly. A controlled
  real-GPU test with constant parent/child values reproduces the original 0.5
  discontinuity; the corrected transition's maximum adjacent sample difference
  is about 0.00475, matching the continuous reference to 1.1e-7.
- The ray marcher reconstructs local density peaks between three existing samples
  using a parabola. It does not take extra density samples or change integrated
  stellar/emission/dust columns. Compatibility occupancy peaks remain bounded by
  one; additive strengths keep their range. In a resolved Gaussian GPU test the
  worst sample-phase peak error drops from about 0.1506 to 0.0732 at the same
  sample count. This is an approximation, not an exact peak guarantee.

### How contours currently work

For each screen pixel the ray marcher records its integrated fields and its
highest stellar density. The composite shader sets `bands = peak * 10` and draws
ink near integer band values, with derivative-based line smoothing. Contours are
therefore contours of a **camera-projected maximum-density image**. They are not
world-space curves attached to an isosurface, and need not remain vertical or
otherwise fixed as the camera tilts. Discrete peak sampling and changing density
reconstruction add the unwanted water-like waves on top of that valid projection
change. More ray steps alone cannot fix all of these sources of instability.

### Limit of the first repair attempt (superseded below)

Before/after comparisons from positive and negative Y camera angles still show
residual contour ripples after the above improvements. In particular, smoothing
only the distance-LOD switch was insufficient in the reproduced tall spiral.
Sparse parent/child residency boundaries, field-image magnification and discrete
ray maxima remain relevant. Do not describe this follow-up as a complete fix for
the supplied images or flatten the user's geometry to conceal it.

The next contour work should compare a properly filtered projected peak field,
contours derived from integrated column density, and explicitly world-space
isosurface contours. They represent different artistic meanings. Native field
resolution, reconstruction filtering and line extraction must be coordinated;
turning up contour antialiasing after magnifying an undersampled image is not
an adequate solution. Camera-path stability needs its own visual acceptance case.

Validation at this stage: `tests/galaxySpiral.test.js`, the former three-sample peak unit tests,
`tests/galaxyLodBlend.browser.mjs`, `tests/galaxySampling.browser.mjs`, and
`tests/galaxyPhenomena.browser.mjs`. The full unit suite passes (364 tests).
Temporary comparison shader/backend copies and screenshots were removed.

## Final repair: separate quadrature from contour reconstruction

### Cause isolated

A clean tall spiral with irregularity and texture modulation disabled reproduced
the repeated edge waves. A diagnostic shader then bypassed the sparse cache and
evaluated the procedural formula directly. At 32 quadrature samples, the waves
remained; a dense reference removed them. Thus ray-maximum undersampling was one
cause, independent of voxel residency or authored noise.

Refining only the strongest sampled peak was also insufficient: as the camera
moved, competing arm peaks exchanged which one won the coarse sampling. Each
relevant bracketed local maximum needs refinement before selecting the winner.

The cached render retained finer repetitive waves even after ray refinement.
Trilinear interpolation reconstructs a piecewise-linear voxel lattice; taking
its maximum emphasizes that lattice. Missing fine neighbors added separate sharp
fallback boundaries. More uniform ray samples cannot remove these spatial errors.

### Implemented behavior

- Uniform ray samples still integrate the same stellar, emission and dust columns.
  Each detected local maximum above the material's contour cutoff brackets a
  bounded ten-evaluation golden-section search. Interval endpoints and plateaus
  have fallback handling. Competing peaks are refined separately.
- Contour searches sample a positive cubic B-spline reconstruction using eight
  hardware trilinear texture fetches. This smooths voxel-scale extrema without
  negative-density ringing. Ordinary quadrature and raw diagnostic probes retain
  their trilinear reconstruction and existing channel units.
- Bricks keep **16 cubed interior samples**, with two border samples per face:
  **20 cubed stored samples**. The entire cubic kernel stays inside the selected
  atlas slot, including at page faces. Interior mass/moments exclude both border
  layers. Dirty-region invalidation includes their 1.5-voxel reach. Voxel debugging
  uses the shared interior indexing function.
- Uploaded page metadata records missing same-level face neighbors. Contour
  reconstruction blends toward resident ancestors over two voxels at those
  faces, instead of jumping directly to a different reconstruction. Distance-LOD
  blending remains in use. Masks follow uploads, invalidation and replacement.
- When contours are disabled, searches are skipped. Enabling contours invalidates
  the field image once so it cannot reuse a maximum produced without refinement.
  Other ink-only changes continue to reuse the field image. No new persisted
  material setting, scene mutation, arm rounding or contour-strength reduction
  is required.

The earlier parabolic approximation and its superseded tests were removed.
Contour strength 1 still uses the established 0.85 ink coefficient. These remain
projected density contours; integrated-column and world-surface interpretations
are still P06 work.

### Acceptance and practical limits

Replayed a fresh read-only copy of the user's saved galaxy at 32 steps, with its
authored offsets, fractional arms, thickness and irregularity intact. Compared
old and corrected contour reconstruction at positive-Y, negative-Y and near-side
camera angles using the same resident pages. The repeated fine edge-wave pattern
is absent in the corrected renders. Broader density contours and authored noise
remain. No renderer exceptions or context loss occurred in this comparison.

The GPU Gaussian test has an exact ray-maximum reference. Across perspective and
orthographic cameras above and below the volume, peak RMS error decreases from
about **0.0142-0.0153** to **0.0000030-0.0000033**, at the same 32 quadrature steps.
All three integrated channels are bit-identical before/after refinement. This
test and the cubic brick-face test pass in installed **Chrome and Firefox**.
Quadratic reconstruction agrees with its known B-spline filter bias within
0.000024, including finite hardware interpolation precision. A separate sparse
neighbor test agrees with the continuous fallback reference within 0.00000017.

The wider halo increases storage by about **37% per slot**; at 512 slots, the
allocated float atlas plus node metadata rises from about **48.8 MB to 66.6 MB**.
This is runtime memory, not downloaded data or disk assets. Refinement adds GPU
work only where contour-bearing peaks occur. The larger shader can take longer
to compile with a cold driver cache; browser acceptance allows 24 seconds for
initial preparation/settling rather than the previous six. Existing pixel/page budgets remain
available. Low field-image resolution still limits sharpness; very thin features
can still be missed by an insufficient base sampling rate. Missing detail and
retained-image motion latency remain separate quality/planning concerns from the
reproduced fine ripple. This repair does not complete P06 or claim exact continuous
volume maxima for every possible field.

Regression coverage: `galaxyContours.browser.mjs` (also `--firefox`),
`galaxyLodBlend.browser.mjs`, `galaxyReconstruction.test.js`, the full unit suite,
channel/phenomena GPU parity, and strict application/galaxy JS checks.
Temporary scene copies, shader experiments, screenshots and browser profiles
are removed after inspection; only small reusable regression sources remain.

## Follow-up: shapes larger than their old unit-sized envelope

The reported wide disk exposed a separate canonical-field limitation: analytic
profiles were still cropped at radius 0.98, independent of editable dimensions.
This is now removed for editable shapes. CPU/worker density, procedural GLSL,
source bounds, authoring validation and spatial handles agree on parameter-derived
support; spirals have an explicit outer-radius setting. Older shapes may expand
where their density was previously cropped. See [dimension/support semantics and
verification](size-support.md). This is separate from the contour sampling repair.

## Procedural reference option

The direct-density comparison is now available in **Render Settings**, through
the **Procedural reference** quality preset or **Galaxy renderer** selector.
It evaluates the complete canonical authored recipe in a background CPU worker,
bypassing density voxel reconstruction while retaining the existing material.
See [usage, implementation and limits](procedural-reference.md). This is a slow
reference projection, not a claim of mathematically perfect contours or P06 completion.
