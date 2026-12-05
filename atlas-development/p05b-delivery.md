# P05b delivery — persisted phenomena and sparse GPU fields

Completed December 4, 2026. P05a and P05b are complete; **P05c is next**.
Independent gas and dust now survive project validation, worker generation, sparse
storage and GPU sampling without manufacturing stellar occupancy. The Galaxy
editor, scene-child/Add integration and interactive authoring remain P05c.

## Recipe and authoring contract

Galaxy recipe **version 3** adds `channels`, using the version 1 model from
[P05a](p05a-delivery.md). Existing v1/v2 definitions retain their compatibility
semantics and version; loading does not rewrite their equations or generators.
Project version remains 5 because this is a separately versioned galaxy payload.
Unknown recipe versions, missing bindings and conflicting legacy emissivity fail
validation before the project changes. Channel bindings on a v1/v2 recipe fail
explicitly rather than being silently discarded.

Each existing transformed shape can bind independent stellar, emission and dust
weights. Every component has one binding, scoped to its owning galaxy. Optional
`populationId` and hex `color` record authored source metadata; they are preserved
through JSON, store/history and scene-outline synchronization. They do not infer
physical facts or allocate RGB voxels. Their interpretation belongs to a material
that explicitly requests color/population data in P06.

A binding can be written as:

```yaml
componentId: gas
weights: {stellar: 0, emission: 1, dust: 0}
populationId: ionized-gas
color: '#76b6d4'
```

`channels` still requires `version: 1`, `mode`, the complete `bindings` array and,
in calibrated mode, explicit three-channel `calibration`. See P05a for units.
These are recipe fields, not object-presentation or material fields. Until P05c,
the existing **Render Debug → Read selected recipe / Apply recipe JSON** path
can edit the complete selected galaxy definition; Save/Open and Undo/Redo use
the normal project commands. A dedicated galaxy YAML target arrives with P05c.

Local `mask` operators are now supported in v3. They use the existing owner and
`group`/`component`/`curve` frames. Within radius, a mask multiplies its chosen
channel by `1 - amount * kernel`, where `kernel` is the existing smooth radial
kernel and `amount` is 0–1. It runs in authored order alongside add/carve/noise.
It creates no material outside its support and does not subtract another channel.
Group masks apply after child composition; component/curve masks follow their
owner transforms and attachment coordinates. Existing warp semantics remain
owner-wide spatial warps. New geometric generators were not introduced.

## Storage, composition and preview

`channelModel.js` holds renderer-independent validation/requirements.
`channels.js` retains the immutable CPU oracle. `operators.js` evaluates persisted
models; the direct canonical query observes ordinary binding replacements,
while immutable worker generations compile bindings once outside voxel loops.

Pages remain **RGBA32F**: raw stellar/emission/dust coefficients in RGB, with the
existing duplicate stellar lane in A. No new sampler, texture or renderer is
needed for the three scalar fields. Calibrated data is stored in its declared
physical units. New-mode stellar sums are nonnegative and additive above 1;
legacy stellar occupancy retains its original clamps.

World-cache cells split by semantic mode and, for calibrated sources, common
calibration. This prevents incompatible units or preview normalizations from
being baked into one page. Separate calibrated cohorts still add in physical
coefficient probes. Raw per-channel moments remain available; their shared
position/covariance envelope uses relative source-strength weights, so changing
units does not move that preview envelope.

The current map wash is an explicit **source-strength preview** for new modes.
Normalized sources use their additive strengths. Calibrated sources divide by
their authored calibration for this artistic preview, with zero calibration
contributing zero signal. GPU metadata uses log coefficients so small calibration
does not create an infinite reciprocal. Legacy occupancy is clamped separately,
then new source-strength contributions are added. Physical coefficients are never
added directly to legacy proxies. The view displays “Galaxy source-strength
preview” with an explanatory tooltip; statistics report the interpretation.

Dust is visible in this preview through the existing wash, not as physically
ordered extinction. There is no new physical radiance, dust attenuation, spectrum,
RGB transport or calibrated column material here. Those remain P06. Preview
integration keeps the current artistic integration-frame convention; raw probes
retain P05a units. This makes newly saved fields visible without claiming that
the current compatibility wash is a calibrated renderer.

Distant summaries retain raw scalar mass and apply the same explicit preview
conversion when projected. Their common Gaussian footprint is an approximation,
not a replacement for channel-specific morphology, peak reconstruction or ordered
transport. The acceptance check confirms nonzero gas/dust signal at unresolved
distance; it does not claim radiance accuracy.

## Keys, invalidation and numerical failures

Numeric recipe keys include the channel model version, mode, weights and
calibration. Population/color-only edits reuse scalar pages. The host uses this
same key policy for intrinsic pages, worker generations and shared-world keys.

Weight edits invalidate the affected component's old/new support and attached
operations. Mode/calibration changes invalidate the whole recipe. Geometry,
group, curve and operator changes retain their existing conservative ownership
rules; changed components also include spatial warp support. Mask movement and
reordering invalidate affected old/new operator support.

Both revise and copy-on-write invalidation include the half-voxel interpolation
border around neighboring pages. Unaffected pages keep their data and GPU slot;
changed pages and ancestors regenerate from the complete definition. Existing
epoch ownership rejects obsolete worker results.

Values beyond float32 range produce a visible generation error instead of
publishing infinities or clamping authored coefficients. A failed page waits for
a new recipe generation rather than resubmitting every frame. Corrected recipes
recover. Float32 still has finite precision and dynamic range: tiny tails can
underflow and large coefficient ratios can lose detail. Project definitions and
the float64 CPU oracle retain the authored values; this stage does not introduce
a wider-range storage backend.

## Diagnostics and acceptance

`backend.probeChannels` / `galaxyScene.probeChannels` query actual GPU indirection
and return each point's `legacy`, `normalized` and `calibrated` RGB channel values
separately. `referenceChannels` independently interpolates the same resident CPU
pages. `sampleWorldChannels` is the host's canonical query with an explicit mode.
Legacy scalar density diagnostics reject mixed/new semantics and direct callers
to these unit-preserving APIs. Synchronous readback remains diagnostic-only.

**342 unit tests pass**, including legacy frozen probes and 12 new P05b cases.
New checks cover persistence, history/JSON/outline round trips, independent fields,
calibration, metadata, local masks/frames, additive world composition, old/new
support, interpolation borders, clean-page reuse, mutable canonical queries,
overflow reporting and generation recovery.

`node tests/galaxyPhenomena.browser.mjs` exercises real module workers, float32
uploads, atlas indirection, GPU filtering/integration, world-cache cohorts,
transformed masks, distant summaries, metadata reuse and the actual application's
edit/undo/redo/save/open commands. On Intel UHD 620 / Windows Chrome 158:

| Probe | Observed maximum scaled error | Acceptance |
| --- | ---: | ---: |
| Single normalized/calibrated source, CPU page interpolation vs GPU, at voxel centers | 0 | 0.02% |
| Transformed/masked source at voxel centers | 3.4e-15 | 0.02% |
| Canonical filtered field vs GPU, at voxel centers | 4.3e-8 | 0.02% |
| Off-grid mixed shared-world sources | 0.1403% | 0.5% |

For page/GPU comparisons, errors are scaled per semantic channel by the greater
of the point value or 1% of that channel's sampled peak. This avoids dividing by
vanishing tails without applying an absolute tolerance in incompatible units.
Off-grid hardware trilinear weights have implementation-dependent precision.
Center comparisons avoid interpolation approximation. These tolerances are for
the recorded fixture, not a universal bound on arbitrary coarse-page morphology.

The legacy resize, P04 label and shared live-YAML browser regressions pass. Strict
TypeScript 5.9.3 checks pass for the galaxy and application/fixture graphs.

## Bounded storage and CPU measurement

Reproduce with `node test/atlas-baseline/phenomena-measure.mjs`. One two-shape
fixture, three warmup passes and seven interleaved timed samples per mode on an
Intel Core i7-8650U / Windows / Node v26.13.1 produced:

| Mode | Median page evaluation | Observed range | Page payload | Numeric recipe key |
| --- | ---: | ---: | ---: | ---: |
| Legacy | 6.471 ms | 6.157–8.755 ms | 93,312 B | 522 B |
| Normalized | 14.190 ms | 9.551–19.527 ms | 93,312 B | 701 B |
| Calibrated | 11.841 ms | 9.956–18.513 ms | 93,312 B | 754 B |

Each page contains 5,832 padded samples; moments contain 112 numeric payload
bytes, excluding JS object overhead. These small timings include JIT/runtime
variation and do not imply calibrated evaluation is intrinsically faster. The
more general owner/channel evaluator costs more than the legacy no-operator fast
path; worker scheduling remains asynchronous and bounded.

The browser's 48-slot budget rounded to a 64-page physical texture plus node table
used **7,020,544 bytes**, the same format/allocation as legacy. Shared CPU/GPU
copies and integrated view images remain additional costs. No raw image archive,
dependency or permanent browser profile was added; temporary compiler/browser
caches were removed.

Next is P05c: expose reference-backed shapes under the galaxy in the shared scene,
with Add ownership, hierarchy, live YAML/forms, selection and interaction-library
controllers. This delivery does not claim P05's full authoring acceptance yet.
