# P00 reference recording

Recorded December 3, 2026 on an Intel Core i7-8650U / Intel UHD Graphics 620, Windows, headless Chrome 158, WebGL2/ANGLE Direct3D11. This is a single-device observational baseline, not a cross-hardware performance promise. The numeric and visual records are intentionally small; raw samples are gzip-compressed and screenshots are WebP.

The normal editor still uses its existing appearance. These pictures are regression references, not the desired final atlas styling.

## Workload and provenance

Fixture `atlas-p00a-v1`: 281 objects, two galaxies, four visible viewports, one shared renderer. Working profile: **120,000 shared volume pixels, 32 steps, 128 density blocks, max LOD 4, 3-pixel error threshold, one in-flight volume frame**. DPR 1 uses a 1500×1000 CSS viewport; an additional unselected light interior uses 1000×760 at DPR 2. Each screenshot includes top, front, right and perspective views.

[baseline.json](baseline.json) records the fixture hash, Git HEAD (`af88099`), runtime source hashes from the dirty working tree, complete settings, hardware, cold/cache state and each screenshot's quality state. Source hashes distinguish the newer interaction/group-picking edits from the preceding commit. [samples.json.gz](samples.json.gz) contains the three named path runs and their real projected label inputs.

Use [summary.json](summary.json) for the reprocessed scripted-camera latency summaries. The postprocessor normalizes insignificant projection-coefficient roundoff while preserving the backend's rounded world-pose precision. The original controller-pan keys were captured before the control handler; its latency is invalid. The original recording remains intact for provenance. **[motion.json](motion.json) and [motion-samples.json.gz](motion-samples.json.gz) supersede that controller timing**, add valid continuous motion, and report explicit heap properties. Their instrumentation hashes and independent fresh-profile state are recorded separately. Small subsequent changes to nullability annotations/comments do not change the numerical method.

All times use the same page `performance.now()` clock. Input latency means a scripted camera update or trusted CDP pointer event to a matching-camera canvas copy. Fresh-volume latency also requires a matching volume submission before the copy; unmatched inputs remain counted. GPU time uses timer queries when available. Fence completion is a polling/completion proxy. None measures physical display scanout, and requestAnimationFrame frequency is not reported as volume throughput.

## Observed performance

| Measurement | Median | p95 | Scope |
| --- | ---: | ---: | --- |
| Approach input to fresh-volume copy | 40.8 ms | 66.6 ms | 60/61 scripted inputs matched |
| Inside turn input to fresh-volume copy | 34.5 ms | 72.6 ms | 40/41 scripted inputs matched |
| Label-density path input to fresh-volume copy | 37.6 ms | 45.4 ms | 50/51 scripted inputs matched |
| Trusted middle-button pan to fresh-volume copy | 42.2 ms | 47.5 ms | 16/16 events matched through `libraries/interaction` |
| Trusted pan to GPU fence completion proxy | 87.5 ms | 94.3 ms | Includes polling delay; not display latency |
| Celestial preparation per view, continuous run | 3.9 ms | 6.2 ms | Current combined projection/symbol sizing/label preparation |
| Render call CPU, continuous run | 4.9 ms | 8.8 ms | Per view, including render/copy work; not whole-frame CPU |
| Volume submission CPU, continuous run | 1.3 ms | 2.8 ms | Submission overhead only |
| Volume GPU, continuous run | 11.4 ms | 13.0 ms | Individual measured volume submissions |

The three named paths were driven at approximately five pose updates per second to observe latency; their approximately five distinct volume poses/second do **not** test maximum throughput. The separate eight-second continuous inside turn, plus drain time, submitted 87 distinct active-view volume poses and matched 87 fresh-volume copies: approximately **9.7 updates/second over 8.99 seconds**, with a p95 submission interval of 128.5 ms. It received 173 scripted updates; 86 were superseded without a matching fresh-volume image. Foreground canvas copies can therefore feel more responsive than the galaxy image. This instrumented, single run includes normal scheduling variability and is not a maximum-performance guarantee.

The plan's proposed 30 distinct active-view images/second target is **not met** by this four-view baseline. Retain it as an optimization target for the working profile, not as a claim or a limit on authored features. Per-domain preparation invalidation, label work, active-view scheduling and GPU pacing are evidence-driven optimization candidates for the later stages. Separate higher-quality progressive compositions from interactive budgets.

The first observation was at navigation +2.81 s, before volume preparation. All four views had usable volume output by +5.80 s. Density work was still queued/in flight then: this is cold first usable output, not full convergence. The warm supplemental run finished with 34 resident pages, zero queued/in-flight producer jobs, and about 2.01 s accumulated producer CPU time. Reported allocations were 20.22 MiB for the atlas/node data and 1.82 MiB for pigment images; reported JS used heap was about 53.7 MiB. These exclude worker heaps, browser process overhead, driver allocations, some copies and total GPU residency. They must not be added up and called total application memory.

Screenshot states were current for their recorded revisions, but still had unmet LOD requests under the explicit cap. They are bounded-quality snapshots, not proof of fully converged detail or future physical transport. Light/dark views, density variation, side/overhead/oblique/interior coverage, selection and two DPR/viewport sizes are retained.

## Visual references from the current renderer

![Dark exterior baseline](dark-exterior-dpr1.webp)

![Light interior baseline](light-interior-dpr1.webp)

Additional snapshots: [dark interior](dark-interior-dpr1.webp), [dark dense](dark-dense-dpr1.webp), [light exterior](light-exterior-dpr1.webp), [light dense](light-dense-dpr1.webp), and [light interior, DPR 2, unselected](light-interior-dpr2-unselected.webp). The dark/light and DPR-2 images were visually inspected.

## Label and numeric experiments

[experiments.json](experiments.json) and [the decision record](../../p00-decisions.md) describe the bounded comparisons. Across 153 projected frames:

| Prototype | Mean visible labels | Anchor switches | Median CPU/frame |
| --- | ---: | ---: | ---: |
| One right anchor | 6.76 | 0 | 0.30 ms |
| Eight anchors | 19.31 | 307 | 0.55 ms |
| Retained eight anchors, flat collisions | 19.19 | 161 | 0.47 ms |
| Same retained policy, MapLibre grid adapter | 19.19 | 161 | 2.20 ms |

All four produced zero accepted label-label overlaps. The grid and independent retained solver produced identical placements on every frame. This small, single-pass Node comparison includes JIT/scheduling variability and does not establish a scaling crossover or production typography cost. The single-right prototype uses the same priority ordering as the other methods; its output is not the current editor engine's label count. Retaining valid anchors approximately halved anchor switches with a small density tradeoff.

The transport oracle preserved homogeneous radiance across subdivisions and coordinate-unit changes to floating-point tolerance. Foreground versus background dust gave radiance 0.1353 versus 1.0 despite equal column totals. Half-float probes underflowed `1e-8` and overflowed `1e6`; an eight-lane half-float layout's equal byte cost does not establish adequate range/precision. The direction probe handled seven pole/seam/axis/corner cases; nearest cubemap texel error reached about 0.317° at 256 and 0.158° at 512 pixels per face. These are numeric design probes, not a GPU implementation or a complete projection acceptance suite.

## Repeat or inspect

From `map2`, run expensive browser recordings separately from other tests/type checking:

```sh
node test/atlas-baseline/measure.mjs atlas-development/baselines/my-new-run
node test/atlas-baseline/run-experiments.mjs atlas-development/baselines/my-new-run
```

The full recorder refuses an existing output directory. It includes continuous motion and corrected event timing. To repeat only the compact supplemental motion check in an existing result folder, use `node test/atlas-baseline/measure-motion.mjs <folder>`; this replaces only that folder's supplemental motion files. `summarize.mjs <folder>` reprocesses raw samples into a separate `summary.json`. Research experiments run offline from the pinned grid adapter. `fetch-maplibre.mjs` is an explicit network refresh tool, not a normal test prerequisite.

Chrome profiles are disposable and automatically removed after each run. A crash can prevent cleanup; remove only the corresponding `atlas-measure-*` directory under the OS temporary directory after its Chrome process has stopped. Keep the small reports and compressed evidence; do not save browser profiles or duplicate raw traces in the repository.
