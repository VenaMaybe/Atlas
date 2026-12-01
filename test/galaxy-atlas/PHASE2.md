# Phase 2: adaptive hybrid rendering

This is the Phase 2 baseline. [Phase 3](PHASE3.md) adds construction tools and revises the
interactive policy in response to measured navigation/editing stalls.

The component field remains authoritative. Interactive rendering now uses GPU-generated,
disposable density caches. The previous synchronous CPU bake is available only through
the explicitly labelled **CPU reference** diagnostic. No astronomical entities, main-map
schema, image assets, dependencies or build system changed.

## Audit and changes

Phase 1 exposed two separate costs: roughly 1–2 seconds of JavaScript voxel evaluation
when editing the sampled field, and expensive repeated procedural evaluation in every
viewport. Its single shader also carried both backends and a section branch through a
large ray-marching program. CPU submission time alone concealed most of the GPU cost.

| Responsibility | Phase 2 implementation |
| --- | --- |
| Spatial recipe and CPU queries | `field.js`, unchanged semantics and ordered brush clamping |
| GPU evaluation | `fieldShader.js`; skip noise when support, texture contribution or filtering makes it unnecessary |
| Uniforms, brush index, explicit CPU reference | `fieldResources.js` |
| GPU baking and cache lifecycle | `gpuCache.js` |
| Cache identity and neighborhood hysteresis | `cachePolicy.js` |
| Integration and cartographic interpretation | `volume.js`; four shader variants share source |
| Camera demand, active view, redraw throttling, copies | `viewports.js` |
| Numerical verification | `densityProbe.js`, unit tests and Chrome acceptance test |

The sampled shaders contain no procedural evaluator. The section shaders contain no
integration loop. All four variants use the same pigment/contour interpretation. Direct
evaluation still uses finite components and a uniform brush index; it is not a general
spatial acceleration hierarchy.

## GPU generation

Three.js 0.187 provides [WebGL3DRenderTarget](https://threejs.org/docs/pages/WebGL3DRenderTarget.html).
Its installed `WebGLRenderer.setRenderTarget(target, layer)` uses WebGL2's
[framebufferTextureLayer](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/framebufferTextureLayer).
Each layer renders the shared field function into a linear R8 3D texture. Generation uses
voxel centers and the maximum voxel spacing as its filtering footprint, matching the CPU
reference. It retains the recipe's component transforms, brush index and clamp order.
Cache bounds are separate from the current recipe's brush-index bounds.

Eight Z layers are submitted per animation-frame batch. A nonblocking GPU fence must
complete before another batch is submitted. This deliberately leaves time for input and
viewport work; there is no density readback in the ordinary path. Framebuffer completeness
is checked. The bake restores the previous render target, layer, mip level, viewport,
scissor, scissor enable and auto-clear state. One persistent bake program avoids recompiling
it for every edit; `compileAsync` uses parallel shader compilation where available.

The successful R8 path on the tested device made a Worker fallback unnecessary for this
iteration. A failed bake stops retrying until the identity/revision changes, exposes the
failure, and falls back to direct rendering without invoking synchronous CPU baking.
Context loss discards GPU-only contents; restoration invalidates them and requests a fresh
complete bake. These behaviors have unit coverage and real-browser context-loss coverage.

## Cache lifecycle and bounds

Each slot is `invalidated`, `queued`, `generating`, `ready` or `failed`. A ready front is
valid only for its exact recipe revision, bounds, dimensions and filtering/format contract.
Staleness is reported independently of generation state. There are two slots: an overview
and one local neighborhood, with at most one generation job across them.

Density changes cancel obsolete generation and invalidate both identities. Viewport demand
then queues only the caches actually needed. A 60 ms quiet period coalesces edits. New
requests replace queued work; obsolete jobs cannot publish. A back texture is published
atomically only after every layer and its final GPU fence complete. The old front remains
available as an explicitly stale preview until replacement. No partially written volume
is sampled. Target disposal releases replaced and cancelled resources.

The overview is 128 × 48 × 128 R8: 0.75 MiB of texel payload. The local cache is 96³ R8:
0.84375 MiB. Both complete fronts total 1.59375 MiB; adding the largest single back texture
gives a maximum 2.4375 MiB density payload. These are estimates, excluding driver padding,
programs, brush/index textures, pigment targets and canvas/compositor memory. A job owns
its field uniforms and brush textures until it completes or is cancelled.

## Automatic policy and interaction

New studies default to **Auto / Hybrid**. Existing saved backend choices are retained.
Each window can override Auto with GPU overview, direct field or CPU reference.

- Overview cameras use the shared cache. Camera movement, pigment, paper, contours, cut
  height and whole-galaxy display tilt do not change density or invalidate the cache.
- During a density edit, the active view receives current direct feedback. Other views
  can show the explicitly stale complete overview while its replacement builds.
- Draft feedback uses at most 48 focus samples and quarter-dimension pigment. Grid,
  labels, rulers and controls remain at full resolution. Other views update at most about
  once per 120 ms during density edits. A 180 ms quiet period requests settled quality.
- In Auto, a regional view enters refinement below 16 kly and leaves above 22 kly.
  One active neighborhood uses power-of-two dimensions and quantized centers, retaining
  its bounds while the target remains in a generous interior region. Small pans do not
  continually regenerate it. Other distant regional views can use direct evaluation.
- Inside the neighborhood, a smooth boundary weight replaces overview density with local
  density. Outside it, the overview still contributes to the same ray integral. The
  densities form a partition, rather than integrating the two volumes independently.
- Section inspection uses the cheap direct section shader in Auto and requests no cache.
  Explicit GPU overview remains available for comparisons.
- Publishing a cache redraws interested views; settled quality is restored automatically.
  Generation and viewport animation frames stop when idle. Hidden/disposed views release
  timers, callbacks and controls.

There is no octree, streaming system or collection of regional volumes. Refinement is a
single bounded experiment, not arbitrary-scale detail. Its footprint is fixed per cache,
whereas direct evaluation filters per ray sample. Consequently their reconstructed values
and contour placement can differ. Neighborhood hysteresis and spatial feathering prevent
hard cube seams, but quality changes and contour shifts can still be visible when switching
between direct previews and settled caches. This is a remaining material/LOD limitation,
not a claim of mathematically exact or temporally seamless reconstruction.

## Artifact isolation

Three different effects must not be conflated:

1. Packed direct probes agree with CPU density to about 0.000020 absolute error. R8 cache
   voxel centers agree to within 0.0021, covering half an R8 quantization step plus float
   error. Tests cover both cache sizes, transformed components and ordered add/carve edits.
2. Peak-density contours amplify small changes and saturated plateaus. They are a nonlinear
   interpretation of the maximum along a ray, not physical clipping or extracted 3D
   isosurfaces. Tonal bands deliberately quantize opacity. R8 can make these effects more
   apparent even when its density values are correct. The artistic interpretation is retained.
3. Finite ray intervals, fitted volume bounds and changing filter footprints can produce
   sampling/LOD artifacts. Use section inspection, zero contour intensity, zero granulation
   and fixed full-resolution pigment to separate density from material and navigation quality.
   Phase 1's conservative transformed support bounds remain in use; there is still a finite
   cache domain, not an infinite texture.

## Measurements and checks

[Phase 2 results](benchmarks/PHASE2.md) explain raw rendering, completed-edit and real
application timings. The device was Intel UHD 620 / ANGLE D3D11 in headless Chrome, with
GPU timer queries supported. Results are not cross-device frame-rate promises.

The same 480 × 320 cases, half-dimension pigment and 112-sample focus budget are retained.
Additional 1200 × 800 cases cover larger windows. A separate reference run measures CPU
baking/upload. GPU queries measure rendering and bake batches separately; completed wall
time uses explicit synchronization/readback only in diagnostics. The application test
exercises DOM component input, real pointer painting, undo, concurrent navigation, mixed
scales, local pans, save/load, splitting/disposal, idle behavior and context restoration.

Both project JSDoc configurations pass with zero diagnostics. Unit coverage includes cache
identity, coalescing, cancellation, atomic publication, bounded allocation, failures,
ownership, context recovery and neighborhood hysteresis. Existing field and application
regression checks are retained. Reproduction commands are in [README.md](README.md).

## Ready for Phase 3?

Yes: this is sufficient to begin the galaxy construction editor. The demonstrated UI-thread
cache stall is removed from ordinary operation; a shared overview and one local refinement
provide a bounded starting point. The next useful work is editable arm curves, variable
cross sections, branching and vertical displacement, represented in the authoritative
recipe and exercised by the same revision/cache system.

Do not turn this into an indefinite renderer optimization project. Retain these benchmarks
while building a small creative tool, and let its actual editing patterns guide further work.
Outstanding limits include shader cold-start cost, a conservative roughly 0.3-second bake
schedule despite only a few milliseconds of GPU arithmetic, expensive uncached direct
views, generic finite-band noise, visible contour/LOD changes, heavy overlapping brushes,
float32 precision and the absence of arbitrary-scale regional content. Full hierarchical
streaming, gas/dust channels, analytical integration and main-world integration remain later work.
