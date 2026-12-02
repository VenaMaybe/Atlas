# Current measurements

The [Phase 3.5 review](../PHASE3_5.md) adds an identical-texture comparison against the
actual original Git checkpoint and a fixed multiscale study. Raw results are
`phase3_5-bounded-comparison.json` and `phase3_5-multiscale.json`. The comparison disables
draft reductions and uses equal output resolution, ray positions, material and density data.

Read [Phase 3 construction and interaction results](../PHASE3.md). The `phase3-*.json`
artifacts include sustained before/after navigation, primitive/curve microbenchmarks and
real control-point editing. Earlier application reports are mutable acceptance-test output;
the Phase 1/2 rendering reports and their written measurement summaries remain the baseline.

See [Phase 2 results](PHASE2.md), [raw Phase 2 rendering data](phase2.json) and
[application interaction data](phase2-interactions.json). The original Phase 1 results below
are retained as the comparison baseline.

# Phase 1 measurements

One local headless Chrome run on Intel UHD Graphics 620 through ANGLE / Direct3D 11.
The [raw report](phase1.json) includes the exact definition, device information, medians,
p95s, first-draw costs and memory data. This is an architectural experiment on one device,
not a cross-device performance guarantee.

Each viewport is 480 × 320; pigment renders at half dimensions (240 × 160), with a 112-sample
focus budget and up to two 28-sample outer intervals. Seven measured frames follow two
warm-up draws. Navigation and parameter cases change the camera/model on each frame.
Interactive quality reduction is disabled so both backends receive equal settings.

GPU measurements use `EXT_disjoint_timer_query_webgl2`, rejecting unavailable/disjoint
results. CPU submission time is reported separately. Completed wall time forces a
synchronous one-pixel readback: `gl.finish` alone did not yield reliable completion timing
on this browser/driver. Wall time includes synchronization/readback overhead. Neither CPU
submission nor wall time should be mislabeled GPU time.

| Case | Sampled GPU ms | Direct GPU ms | Sampled completed wall ms | Direct completed wall ms |
| --- | ---: | ---: | ---: | ---: |
| Face-on | 1.83 | 18.83 | 3.30 | 20.30 |
| Edge-on | 1.08 | 7.18 | 2.40 | 9.70 |
| Oblique | 2.55 | 22.58 | 3.90 | 24.00 |
| Inside | 4.02 | 49.17 | 5.40 | 50.70 |
| Deep arm | 5.14 | 65.21 | 7.20 | 67.00 |
| Section detail | 10.52 | 81.18 | 12.30 | 84.50 |
| Continuous navigation | 4.60 | 36.04 | 10.00 | 38.20 |
| Parameter edit | 4.41 | 23.01 | 2146.10 | 26.30 |
| 100 brush marks | 2.01 | 23.70 | 3.60 | 25.50 |
| 1,000 brush marks | 2.05 | 29.60 | 4.10 | 31.30 |
| Four views, batched | 8.05 | 36.50 | 10.00 | 38.80 |

These are medians. The four-view row renders four viewports of the stated size sequentially;
it is not the per-view cost. Completed parameter-edit latency including parameter upload
was 2147.2 ms sampled versus 27.3 ms direct. CPU submission alone was typically 0.2–0.8 ms,
but rose to 2139 ms during sampled edits because the CPU cache was rebuilt.

The common renderer's initialization/first completed draw took 52.5 ms in this run, with
the driver's shader cache available. This is not a fresh-driver shader-compilation benchmark.
Sampled cold draws additionally included roughly 1–2.5 seconds of CPU cache generation.
The sampled reference is the existing voxel-lookup technique applied to the new canonical
definition, fitted bounds and shared integrator; it is not an unchanged timing baseline
from commit 6a21903.

## Memory: calculated resource sizes

- The optional R8 density cache is exactly 786,432 bytes on CPU, with the same nominal
  texel payload on GPU. Driver padding/allocation overhead is not included.
- Direct evaluation has no full-galaxy 3D density payload. With no painting, its brush
  index/parameter textures occupy 32,800 bytes. Component uniform arrays are 1,536 bytes.
- With 100 marks, index/parameter textures occupy 39,728 bytes; with 1,000, 101,264 bytes.
  Identical cell lists are shared. Both backends retain this comparison infrastructure.
- These figures are calculated from allocated typed-array sizes, not GPU memory-profiler
  measurements. They omit shader binaries, driver objects, canvas copies, common framebuffers,
  JavaScript object overhead and temporary arrays. A 240 × 160 RGBA8 pigment target alone
  adds 153,600 bytes, independently of the density backend.

## Interpretation

The direct path demonstrates texture-independent density and avoids CPU bakes during edits.
Its GPU cost is materially higher. The sampled path is a useful fast overview once its cache
exists; synchronous CPU regeneration is a poor interactive editing policy.

Deep and inside views remain expensive, and the section diagnostic did not become cheap
on this driver. Profile shader branching/register pressure and consider specialization;
do not assume that fewer conceptual samples guarantee a proportional speedup.

The field contains finer variation than the cache can resolve. In the separate browser
image check, enabling frequencies 2–6 within a 300 ly view changed RGB RMS by 0.564 for
integrated pigment and 6.430 for section density (0–255 channels). Fine variation is
subtle after integrating a long column. Filtering is heuristic and some contour/sampling
artifacts remain; these measurements do not prove artifact-free continuous navigation.

The next useful optimization is asynchronous/GPU preview generation plus profiling of
direct field evaluation and spatial culling. Keep the recipe authoritative. A hybrid
policy is supported by these results, but automatic switching is intentionally deferred.

## Reproduce

Use the page's Benchmark / Save report buttons for your own device, or run:

```text
node tests/galaxyStudy.browser.mjs --benchmark
```

DOM labels, canvas copies and input-event dispatch are excluded from the microbenchmark;
the browser acceptance checks cover them separately. Short runs can be influenced by
driver scheduling, clocks, temperature and background work. Consult the raw p95s as well
as medians before making a product performance target.
