# Inside-galaxy navigation and density debugger

**Historical settings sweep:** see [the camera-aware LOD review](LOD_REVIEW.md) for
the current implementation, corrected debugger behaviour and fresh measurements.

Measured in the real main-map application, headless Chrome at 1500 x 1000,
Intel UHD Graphics 620 / ANGLE D3D11. One default galaxy at the origin. The
perspective camera starts **inside**, at [12000, 300, 0] ly, looking at [0, 300, 0].
Real CDP left-button events drive an orbit; each case restores the same camera/layout.
The other three orthographic windows remain visible except the explicit single-view case.
Debug rendering is OFF throughout the performance measurements.

`node tests/galaxyInside.browser.mjs` records the settings sweep in
[inside-navigation-after.json](inside-navigation-after.json). Shader/root preparation
is awaited, followed by two seconds of cache warm-up. Input requests are issued at
approximately 60 Hz independently of protocol completion, for 3.5 seconds per case.
Caches persist across cases and can still stream; these are not isolated cold-cache
comparisons. The raw file separates GPU timer queries, CPU submission, observed fence
completion, rAF, cache changes and window copies. Input automation can coalesce/delay
pointer events. No synchronous density readback is used in the measured interval.

| Case | New active-view images / second | GPU median / p95 ms | Active-image interval median / p95 ms |
| --- | ---: | ---: | ---: |
| default | 8.2 | 58.66 / 70.18 | 123.4 / 150.9 |
| moderate | 16.9 | 14.57 / 15.85 | 59.1 / 84.2 |
| small | 23.5 | 6.38 / 6.56 | 39.9 / 51.0 |
| tiny | 24.7 | 3.78 / 4.13 | 37.7 / 51.4 |
| small queue 2 | 39.0 | 6.29 / 6.56 | 22.3 / 42.3 |
| single-view 80k | 24.0 | 12.62 / 12.82 | 36.7 / 53.8 |
| root-only diagnostic | 20.7 | 12.00 / 12.52 | 46.7 / 77.3 |

Settings (shared pixel budgets are divided among visible Map Views):

| Case | Pixels | Ray samples | LOD error | Max level | GPU frames in flight |
| --- | ---: | ---: | ---: | ---: | ---: |
| default | 1,200,000 | 64 | 1.5 | 12 | 1 |
| moderate | 400,000 | 32 | 3 | 8 | 1 |
| small | 160,000 | 32 | 4 | 6 | 1 |
| tiny | 80,000 | 32 | 4 | 6 | 1 |
| small queue 2 | 160,000 | 32 | 4 | 6 | 2 |
| single-view 80k | 80,000 | 32 | 4 | 6 | 1 |
| root-only diagnostic | 400,000 | 32 | 3 | 0 | 1 |

The single-view case has the whole pixel budget in its one enlarged viewport; it is
not a same-resolution speed comparison against four windows. Root-only is deliberately
coarse and is a diagnostic, not a recommended final appearance.

## Longer inside movement

`node tests/galaxyInside.browser.mjs --focused` starts a fresh browser and repeats
small queue 2 for eight seconds. [Original raw data](inside-navigation-pre-lod-fix.json).

- 334 distinct camera-image submissions in 8.057 seconds:
  **41.5 updates/second** observed.
- GPU median/p95/worst: 5.41 / 6.01 / 6.71 ms.
- Active-image interval median/p95/worst: 21.0 / 42.0 / 108.9 ms.
- 430 pages published and 36 evictions during movement.

This exceeds 30 updates/second on average in this workload, **not a guaranteed
30-fps minimum**: p95 intervals exceed 33.3 ms and there are longer pauses. These are
submitted distinct camera images, with asynchronous GPU completion records, not display
scanout measurements. rAF frequency alone would overstate useful galaxy updates.
The small setting gives only about 40,000 pigment pixels per window: this is an explicit
quality tradeoff, not full-resolution rendering made free. It remains the same material
and budget while moving and after release. Full-resolution ordinary objects/grids/labels
are separate. Complex galaxies, other camera positions, many overlaps and other devices
need their own measurements.

## Changes tested

Camera changes now outrank background refinement. The occupied screen region uses one
scissored integration draw, with zero-work empty tiles, instead of one draw per tile row.
The optional two-frame GPU queue lets inexpensive frames overlap driver completion latency;
one is still the default to bound queued latency. Maximum LOD now bounds shader traversal
as well as new page requests, including when finer pages remain cached.

The exploratory [before trace](inside-navigation-before.json) used slower protocol-paced
input and did not restore the same initial camera between cases. It supports diagnosis,
not an equal-input before/after speedup claim. The current sweep and focused trace are the
basis of the settings recommendation. Opt-in trace capacity is 2,048 records so the full
eight-second movement is retained rather than computing throughput from a truncated tail.

## Debugger verification

`node tests/galaxyDebug.browser.mjs` exercises the actual main-map dropdown, projected
brick bounds, clipped solid patch faces, cell slices, sampled GPU LOD colours, and Minecraft
mode with stored-density threshold/display cap. It verifies that switching diagnostics
preserves project data, adds no density baking, disposes overlays, and leaves numerical
GPU density lookup unchanged. The shader LOD cap and bounded two-frame queue are checked.
`node --test tests/galaxyDebug.test.js` checks exact cell dimensions, homogeneous clipping,
inside-camera faces, border exclusion, stored-value thresholds and settings validation.

See [the backend guide](../../../libraries/galaxy/BACKEND.md#density-debugger) for controls
and the distinction between 4,096-voxel cache bricks and individual density voxels.
