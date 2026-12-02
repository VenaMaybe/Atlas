# Phase 3.5 — consolidation and usability review

Keep the procedural recipe and GPU volume caches. Use cached density for ordinary viewing.
Do not replace the renderer or start advanced sculpting. The expensive direct evaluator is
a useful query/section/reference tool, but its full ray marcher should remain a diagnostic
choice. The current Auto path already follows most of this policy. Its coarse current-edit
preview and several confusing tool controls remain the main usability debts.

The [map2 integration proposal](INTEGRATION.md) is based on the current world store, project
validator, coordinate resolver, history and render loop. It is planning only; the main map
and its project schema are unchanged.

Following this review, the editing resolution was increased at the user's request. The
[current README](README.md) records the new 96,000/48,000-pixel budgets and measured drag
cost. The review and original rendering comparison below retain their original measurements.

## Evidence and what the prototype comparison means

The historical checkpoint is `6a21903`, before the procedural/cache work. The reproducible
browser comparison loads its actual `volume.js` and `density.js` from Git objects, without
checking out or modifying the working tree. It uses the same original 128 × 48 × 128 R8
texture for both renderers, identical bounds/cameras, full pigment resolution, 112 ray
positions, disabled contours/grain and no Auto reduction. The current focus interval is
expanded over the whole volume for the matched control. This isolates integration/compositing
overhead; it is not a comparison between an old full image and a new 6,000-pixel draft.

See [raw comparison](benchmarks/phase3_5-bounded-comparison.json). It includes seven measured
frames after warm-ups, median/p95/worst GPU, CPU submission and completed wall times, image
RMS difference, original CPU bake/small-stamp costs and current GPU generation costs.

On Intel UHD 620 / ANGLE D3D11, GPU medians in milliseconds:

| Matched case | Original, before run | Current, before fix | Original, after run | Current, after fix |
| --- | ---: | ---: | ---: | ---: |
| 480 × 320 Top | 4.21 | 10.77 | 4.20 | 5.29 |
| 480 × 320 oblique | 4.77 | 11.90 | 4.70 | 6.33 |
| 1200 × 800 Top | 23.68 | 50.46 | 22.18 | 29.73 |
| 1200 × 800 oblique | 15.86 | 39.69 | 24.49 | 32.37 |

The [before artifact](benchmarks/phase3_5-bounded-before.json) preserves the initial matched
run. The focused fix uses one uniform ray interval for overview-only sampled density and
omits irrelevant per-step procedural footprint arithmetic there. Direct evaluation and
local-plus-overview keep their focus sampling. This is the original bounded-volume strategy
inside the existing sampled shader, not a new backend. At these matched camera targets the
before/after ray positions are identical. RGB image RMS from the original stays 0.15–0.20
on an 8-bit scale in both runs. This supports a real shader-cost reduction rather than a
draft-quality explanation. At deep overview-only zoom the uniform interval intentionally
stays coarse until local refinement is ready; it no longer oversamples the camera focus.

The current sampled path is still roughly 26–35% slower than the original within the final
run. Its separate pigment/composite pass and generalized cache lookup remain; their individual
costs were not isolated. Cross-run device clocks vary, especially in the large oblique row,
so compare each renderer with the original in the same run, not just the before/after columns.
Seven samples make p95 the largest sample; they do not characterize rare frame stalls.

The same run measured an original full CPU bake median of 494.5 ms (three samples) and a
small in-place stamp median of 0.4 ms (seven samples). Those CPU-only figures exclude upload
and rendering. Current overview generations used 7.1–8.7 ms GPU arithmetic but took
352–515 ms elapsed through scheduling/compilation/fences (three samples). These are different
operations, not equal-quality speed claims. They explain why a cheap final frame and a
noticeable wait after editing can coexist. More modest scheduler overhead and immediate
brush feedback deserve targeted tests; the measured generation arithmetic is not the whole delay.

The original cannot author arbitrary curves. Giving it new curve semantics would require
an adapter and would cease to be the unchanged prototype. Existing Phase 3 full-definition
curve results remain relevant: direct evaluation grows with overlapping segments, while
cached viewport sampling stays inexpensive. This review does not rerun every historical
benchmark or claim that a primitive comparison proves equal curve-editing performance.

## Assessment of complexity

**Supported by implementation and existing measurements:**

- The original already saved a parametric recipe, not just a voxel array. That is not a new
  benefit of Phase 1. The newer model adds independently editable/transformed components,
  arbitrary curves, fitted bounds, explicit ordered edits and independently testable queries.
- Auto renders the complete overview during navigation; an unavailable local cache does
  not ordinarily force full direct rendering. One current local neighborhood is blended
  with the overview. The cache scheduler already coalesces revisions and rejects obsolete
  work. These are useful properties to retain.
- Active edits still use a reduced direct preview while replacement volumes are generated.
  Other pigment views retain explicitly stale images. Section inspection uses direct point
  evaluation. Explicit Direct and CPU Reference remain expensive opt-in comparisons.
- Cache generation and rendering are different costs. A fast sampled frame does not mean
  the changed cache is ready immediately. The current layered scheduler spreads work over
  frames, so arithmetic GPU time is much smaller than completed edit latency.
- The old brush modifies a small voxel region in place. The current recipe-based brush
  invalidates the cache and uses a coarse preview before rebaking. That explains a plausible
  loss of immediacy even when the final sampled frame is cheap. This is not evidence that
  the continuous model must be discarded.

**Conclusion:** the model/cache separation is justified; asking the direct integrator to
carry editing feedback is the weakest fit. The UI also exposes too much diagnostic machinery
as if it were everyday artistic choice. Retain the correctness-tested internals, avoid
adding more backends, and evaluate improvements against one editing workflow at a time.

Possible simplifications, not implemented here: keep Auto as the ordinary path; move backend
and low-level quality controls into an advanced area; state "draft / updating / ready" in
ordinary language; test an inexpensive temporary edit-volume update for the existing brush
before extending that idea to curve deformation. A duplicate full renderer or a new cache
hierarchy would be premature. Do not promise a sharper moving image merely by raising the
direct pixel cap; the dense-curve measurements already show why that can stall.

## Why zooming does not reveal a new astronomical world

| Limit | What it actually means |
| --- | --- |
| Mathematical recipe | CPU/GPU can query between overview voxels, but the recipe contains only authored components and finite noise. More samples do not invent features. |
| Overview cache | 128 × 48 × 128 samples over fitted bounds; a larger galaxy or distant brush enlarges cells. Fine concentration/void information can be absent. |
| Local cache | 96³ cells over one power-of-two neighborhood, retained with hysteresis. It is finite, active-view-specific and refreshed only when settled. |
| Fine noise | Six frequencies, nominal lattice spacing about 1,560–49 ly, with decreasing amplitudes. They are modulation, not resolved clusters, dust lanes or star systems. |
| Filtering | Cache voxel spacing and direct pixel/ray footprints suppress unresolvable noise. Canonical thin components are still point-sampled; narrow features may be missed or aliased rather than correctly averaged. |
| Integration | Accumulating a broad column can overwhelm a thin cavity or knot. A local cache does not automatically restrict the integration path to a thin slice. |
| Semantic fading | Default wash fades below 18 kly and disappears below 400 ly. It can deliberately hide the very detail being inspected. |
| Missing content | No physical regional-generation system or local astronomical populations exist yet. More zoom often shows a smooth part of the same authored field. |

The procedural architecture removes a fixed *authoring* lattice; it is not infinite rendering
resolution. In particular, the local cache is not a multiresolution astronomical generator.

## Reproducible multiscale study

Open <http://localhost:8000/test/galaxy-atlas/?diagnostic=multiscale>, or use **Open multiscale
diagnostic** in the ordinary lab. Its controls appear first in the panel. It always starts
from the deterministic `multiscale.js` fixture and does not read/write the ordinary saved
study key. Download with Save study if you want to keep edits; reopening the diagnostic URL
restarts the fixture. These are normal version-3 editable components.

| Feature | Physical profile | Position X / Y / Z, kly |
| --- | --- | --- |
| Broad arm | Width σ 4,000 ly; thickness σ 1,250 ly | Curves across the study |
| Concentration | σ 400 / 200 / 400 ly | 17.5 / 0 / 7.5 |
| Filament | Width σ 40 ly; thickness σ 30 ly | 17.5 / 0 / 7.95 |
| Subtractive cavity | σ 75 ly | 17.8 / 0 / 7.2 |
| Compact knot | σ 10 ly, implemented by a scaled Gaussian | 17.3 / 0 / 7.3 |

1. Compare Overview (120 kly), Region (8 kly), Local (800 ly), then Fine (80 ly). Buttons
   frame all windows with explicit targets and spans while preserving their viewing direction.
   Top is initially active; a settled active regional view owns the local cache.
2. Inspect Top and compare integrated pigment with **Section density at Y = 0**. Front/Right
   see that section edge-on and therefore do not display a face-on density image.
3. In a window header, choose **GPU cache** to force overview-only sampling, then **Auto**
   to permit local refinement. After framing, allow the cache to settle. Diagnostics exposes
   the actual path and stale/updating state; the section under Auto evaluates directly.
4. Semantic fading, contours, grain and random modulation start disabled. Enable each
   separately to see how presentation can hide or imitate small structure. No extra content
   is generated by changing the noise-frequency count while its strength remains zero.

[Raw probes](benchmarks/phase3_5-multiscale.json) record canonical/direct/cache values at
feature centers and each cache's physical cell spacing. Arbitrary-center cache probes use
trilinear R8 reconstruction, not exact voxel-center equivalence. A recovered feature should
not be judged by pixel enlargement alone. The browser test captures each scale and section
to its printed temporary directory; those screenshots are diagnostic output, not image assets.

Measured maximum overview spacing is 871 ly. The fixed regional/local/fine neighborhoods
have cells of about 260, 32.6 and 2.03 ly respectively. The knot's canonical center density
is 1.0; reconstructed cache density at that center changes from 0.223 in the overview to
0.490, 0.661 and 1.000 across those local resolutions. The cavity center is canonically zero:
overview gives 0.225, the regional cache 0.335, and the 800-ly neighborhood resolves zero.
The fine neighborhood no longer contains the cavity/concentration centers; their local
probe values are marked out of bounds, not treated as valid samples. Overview context is
used outside that neighborhood in the actual renderer. This is a concrete finite-resolution
benefit, alongside clear evidence that a coarse cache can miss or distort a feature.

## Construction workflow review, in priority order

This ordering is an implementation audit plus automated gesture exercise. The user's own
manual review is still needed for comfort, discoverability and which gestures feel natural.

| Priority | Workflow issue | Next small iteration |
| --- | --- | --- |
| 1 | Drawing requires choosing a mode, matching a named plane and repeatedly visiting the inspector; draft density changes abruptly. | Refine **draw and reshape one arm** first: clearer finish/cancel feedback, one obvious selection/edit mode, and judge a sharper preview against measured drag latency. |
| 2 | Point width/thickness/strength are numeric fields below the component list; users must scroll away from the curve. | Try one in-view width handle on the selected point, with its value nearby, keeping numeric entry. Do not add proportional editing simultaneously. |
| 3 | Depth is implicit; selected points can overlap in side views. Whole-component movement requires Shift-dragging a point or finding an origin symbol. | Trial a selected-point depth indicator and explicit movement hint before a full 3D manipulator. |
| 4 | Legacy generator and appendable templates coexist. Generator sliders can recreate deleted original components and do not edit UUID-based appended templates. | The generator is now labeled explicitly. Later decide whether it should become a selected parametric component tool; do not silently change old recipes. |
| 5 | Interaction and brush mode selectors refer to the same state; the brush selector used to go blank in Edit curves. | Fixed state display now. A later tool pass should consolidate to one mode control while keeping brush radius near Add/Carve. |
| 6 | Duplicate overlaps exactly; Branch adds an arbitrary short offset. A component can be hidden, but there is no selection isolation. | Refine placement after duplication/branching with user testing; defer radial duplication and isolation until that workflow is chosen. |
| 7 | Undo is component/point based; "Undo stroke" can target old paint rather than the latest general operation. Tool and workspace shortcuts coexist. | Keep visible transaction feedback and test mixed actions. Prefer the general Undo for mixed construction work. |
| 8 | Finish/Cancel are always available; overlaid handles can crowd a finished galaxy. | Keep the existing overlay toggle; scope action availability and selection cues in the next curve-tool pass. |

Freehand drawing, radial duplication, proportional editing and advanced sculpting are
possible later tools, not implemented by this review. The first joint tool review should
start from Empty, add a bulge/disk, and draw/reshape one arm in Top then Front. Judge that
single workflow before commissioning another feature collection.

## Focused changes and verification

- Added the deterministic multiscale fixture, isolated URL, physical labels, fixed framing
  shortcuts and section access. No new rendering backend, cache hierarchy or project format.
- Kept the brush selector synchronized with curve modes and clarified the old generator.
- Simplified overview-only cached integration after the matched prototype comparison;
  direct and local-refinement sampling remain intact. No quality-budget increase was used.
- Reset completed rendering diagnostics so a section no longer keeps the old shader-preparation
  reason after compilation finishes.
- The saturated-density probe exposed a float32 packing overflow at exactly density 1.
  Clamping the rounded integer before RGB packing fixes the diagnostic readback; it does
  not change the actual density field or pigment shader.
- Main-map runtime, YAML schema, existing study format, painting semantics and undo model
  remain unchanged. The generic workspace library has no changes.

Run from map2, with GPU tests sequentially:

```text
node --test tests/*.test.js libraries/blender-workspace/tests/*.test.js
node tests/galaxyConsolidation.browser.mjs
node tests/galaxyConstruction.browser.mjs
node tests/galaxyStudy.browser.mjs
```

The original-comparison test requires Git history containing `6a21903`. Type checking uses
the existing map and lab JavaScript/JSDoc configurations. Raw results are local observations
on the recorded device, not universal performance guarantees. A normal browser session and
the user's own scene are still needed to judge the feel of drawing and the preview transition.

Verification completed: 137 unit tests pass; both JavaScript/JSDoc configurations have zero
diagnostics; the existing construction and rendering browser suites pass; the new diagnostic
and original-renderer comparison pass. Historical Phase 3 measurement files are retained.
Use `node tests/galaxyConsolidation.browser.mjs --study-only` to repeat just the diagnostic
and mode/status checks without repeating the matched rendering benchmark.
