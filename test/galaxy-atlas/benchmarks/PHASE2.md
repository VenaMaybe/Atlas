# Phase 2 measurements

Device: Intel UHD Graphics 620, ANGLE / Direct3D 11, headless Chrome, WebGL2. GPU timer
queries were supported. [Raw rendering data](phase2.json) contains the exact Phase 1 recipe,
seven measured frames per row, warm-up/first-draw data, median/p95/worst, device and memory
information. [Application measurements](phase2-interactions.json) come from a separate
acceptance run and are replaced when that test runs again.

## Rendering

Small cases retain 480 × 320 output, half-dimension pigment and a 112-sample focus budget
(up to two 28-sample outer intervals). Interactive reduction is disabled in the microbenchmark.
Large cases use 1200 × 800 with the same settings. Four-view rows are sequential batches
of four viewports of the stated size, not per-view timings.

| Case | Direct GPU median ms | GPU overview median ms | Auto GPU median ms |
| --- | ---: | ---: | ---: |
| Small face-on | 14.98 | 3.75 | 3.06 |
| Small edge-on | 6.20 | 2.99 | 1.54 |
| Small oblique | 15.91 | 5.19 | 3.64 |
| Small inside | 40.75 | 7.94 | 5.01 |
| Small deep arm | 60.63 | 6.36 | 3.39 |
| Small section | 0.65 | 0.18 | 0.70 |
| Small navigation | 28.02 | 4.85 | 6.02 |
| Small 100 brushes | 18.72 | 3.13 | 3.10 |
| Small 1,000 brushes | 22.08 | 3.76 | 2.81 |
| Small four views | 33.01 | 7.34 | 4.40 |
| Large face-on | 50.72 | 5.74 | 4.56 |
| Large oblique | 44.74 | 5.56 | 6.22 |
| Large section | 3.57 | 0.91 | 3.64 |
| Large navigation | 104.09 | 12.64 | 8.03 |
| Large four views | 143.25 | 13.29 | 14.78 |

Auto used local + overview for the inside and deep-arm cases, direct for sections, overview
elsewhere. Local and overview have different filtering footprints; they are not identical
quality comparisons at deep scale. Auto and GPU overview use the same program at overview
scale. Their timing differences show run-to-run clock/driver variation, not an intrinsic
speed advantage. The cached path is not uniformly faster than Phase 1's already-baked CPU
texture; avoiding UI-thread regeneration is the primary improvement.

Selected GPU median / p95 / worst (ms):

| Case/backend | Median | p95 | Worst |
| --- | ---: | ---: | ---: |
| Small face-on Auto | 3.06 | 6.64 | 6.64 |
| Small deep-arm Auto | 3.39 | 4.60 | 4.60 |
| Small section direct | 0.65 | 0.66 | 0.66 |
| Small four views Auto | 4.40 | 6.24 | 6.24 |
| Large four views Auto | 14.78 | 15.42 | 15.42 |
| Large four views direct | 143.25 | 144.11 | 144.11 |

With seven samples, the reported p95 is the largest sample, not a strong estimate of tail
behavior. Phase 1's direct section median was 81.18 ms GPU; the dedicated section program
now takes 0.65 ms on the small case. Other direct gains are smaller: e.g. face-on 18.83 →
14.98 ms and oblique 22.58 → 15.91 ms. We did not infer a frame rate from CPU submission.

## Baking and completed edits

The GPU cache evaluates 786,432 voxels without CPU density loops or density readback.
Its typical recorded GPU arithmetic cost was roughly 3–10 ms, rising to about 13–16 ms
for 1,000 brushes. Generation wall time was typically 280–350 ms because the scheduler
spreads eight-layer batches and GPU fences across animation frames. This is intentionally
conservative; the interval also includes scheduling, initialization and possible compilation.

| Small parameter-edit path | Completed edit median ms | p95 / worst ms |
| --- | ---: | ---: |
| Synchronous CPU reference bake/upload + rendering | 1,447.0 | 1,593.9 |
| GPU overview bake/publication + rendering | 359.8 | 385.6 |
| Auto bake/publication + rendering | 384.4 | 397.3 |
| Direct rendering, no cache wait | 20.9 | 21.6 |

The CPU reference's median submission was 1,440.8 ms; Auto's final render submission was
about 0.3 ms, with asynchronous work accounted for in completed-edit latency. Phase 1's
CPU edit median was 2,147.2 ms in a different run. Prefer the same-run CPU reference when
comparing improvement; CPU/GPU power and driver state vary.

Completed rendering wall times include `gl.finish` and a synchronous one-pixel readback.
They are distinct from GPU-only timer results. Bake query totals exclude viewport rendering
between batches. CPU cache baking/upload is represented by CPU reference submission and
completed latency, not mislabeled GPU computation time. Main-view canvas copies, DOM,
input handling and application scheduling are outside these microbenchmark rows.

## Real application responsiveness

The acceptance test edits the actual component input 24 times at approximately 20 ms
intervals, samples the event loop at 10 ms, observes current density revision in the active
canvas, and waits for the final cache to be published and displayed in every overview.
It runs in the real four-view workspace with full-resolution grid/labels and canvas copies.
The raw interaction report includes median/p95/worst handler, observed preview and event
loop times, completed latency, cache counters, copy submissions and numerical errors.

The checked-in acceptance run measured:

| Application metric (ms) | Median | p95 | Worst |
| --- | ---: | ---: | ---: |
| Component input handler | 2.0 | 2.5 | 2.9 |
| Current preview observed, 24 samples | 21.5 | 30.4 | 30.9 |
| Event-loop polling gap | 11.7 | 25.4 | 43.7 |

Final cached display arrived 412.3 ms after the last edit. Twenty-four rapid edits coalesced
to one replacement bake. Previous acceptance runs had worst event-loop gaps around 38 ms,
rather than the CPU reference's multi-second cache stall.
These are local measurements, not universal responsiveness guarantees. The timer observes
draw submission/revision and includes up to one polling interval; it is not a display scanout
or GPU-completed preview measurement. Copy times are CPU calls, not total compositor cost.

The same browser test also verifies navigation while baking; real pointer painting and
whole-stroke undo; current revision after cancellation; overview/local mixed scales; retained
local bounds after a small pan; unchanged density cache after material changes; splitting,
layout/save reload, stopped idle rendering, GPU-only cache invalidation on context loss and
fresh generation after restoration. It does not claim exhaustive testing on all browsers/GPUs.

## Numerical and resource checks

- Direct GPU vs CPU maximum probe error: 0.0000199 absolute density.
- Overview and local R8 voxel errors: below 0.0021, including transformed components and
  ordered brush clamping. This measures voxel-center density, not whole-image equality.
- No ordinary CPU 3D density payload is allocated; the explicit reference still uses 0.75 MiB.
- GPU density front payloads: 0.75 + 0.84375 MiB; a single back keeps maximum density
  payload at 2.4375 MiB. Driver allocations and other rendering resources are additional.
- Framebuffer format/support is checked in the actual generation path. Unit tests cover
  failure/coalescing/ownership/disposal; browser tests exercise actual shaders and context recovery.

This is enough rendering infrastructure to begin a focused Phase 3 curve-construction tool.
Cold compilation, contour/LOD shifts, full-resolution uncached direct costs, dense overlapping
brushes and much smaller astronomical scales remain limits. Further optimization should be
driven by the editing tool's observed requirements.
