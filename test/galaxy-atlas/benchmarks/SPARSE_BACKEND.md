# Sparse main-map backend acceptance

Checkpoint before this backend: `064cba0`. See
[the implementation contract](../../../libraries/galaxy/BACKEND.md) and
[the researched architecture](../../../libraries/galaxy/ARCHITECTURE.md).

Run from map2, with GPU scripts sequential:

```text
node --test tests/*.test.js libraries/blender-workspace/tests/*.test.js
node tests/galaxyBackend.browser.mjs
node tests/mapGalaxy.browser.mjs
node tests/mapWorkspace.browser.mjs
```

The strict main-map, galaxy-library and workspace-library JS/JSDoc configurations
also apply. Chrome is required; `CHROME_BIN` overrides its location. Browser tests
create isolated temporary profiles and a temporary HTTP server, and print screenshot
paths. They do not modify ordinary browser storage or need a build step.

## Actual main-map workload

[Raw scale/field acceptance](sparse-backend.json) records Intel UHD Graphics 620,
ANGLE / Direct3D 11, headless Chrome, WebGL2, with GPU timer support. It uses the
real four Map View windows, existing overlays and canvas copies. Default shared
pigment budget is 1,200,000 pixels, 64 samples per occupied interval, 1.5 requested
pigment-pixel voxel error and maximum refinement depth 12. Each measured window
had 297,882 pigment pixels; ordinary map overlays retain full display resolution.

Each case waits for current images and cache work, then performs a real five-step
middle-button pan with 20 ms pacing and a short observation interval. Camera motion
may request newly visible detail. The raw snapshots are taken after that motion;
some therefore show pending refinement or stale other-window images. Subsequent
acceptance waits for current images before the next case. Shared-world generation
is asynchronous rather than a synchronous input-handler density bake.

| Placed galaxies | Measured draws / GPU samples | Pigment GPU median / worst ms | CPU submission median ms | Resident pages at snapshot |
| --- | ---: | ---: | ---: | ---: |
| 1 | 16 / 15 | 12.98 / 23.59 | 3.75 | 220 |
| 8 | 15 / 15 | 13.50 / 17.90 | 2.60 | 381 |
| 128 | 5 / 5 | 17.11 / 17.33 | 2.50 | 449 |
| 1,024 | 6 / 5 | 23.22 / 28.69 | 8.35 | 389 |

These are individual viewport integrations across the recorded views, not the
combined four-view frame time or an FPS claim. CPU submissions include planning,
uploads and draw calls. GPU queries exclude ordinary geometry, DOM, compositor,
copy/display costs and producer CPU work. Fence completion includes queue/polling
delay and is not scanout. Small sample counts do not establish rare-tail latency.
Device clocks and other application work are not controlled like a laboratory
microbenchmark. No equal-quality speed ratio against the older renderer is claimed.

The scale rows deliberately use identical intrinsic recipes so both instancing and
world composition can be inspected. A separate acceptance scene loads **1,024 distinct
seeds** and waits for all four current images, checking bounded residency; its final
cache had 189 resident pages in this run. That is not a benchmark of simultaneously
editing 1,024 unique complex curves. The canonical project still contains all recipes.

GPU atlas plus metadata payload is **48,824,320 bytes (46.56 MiB)** for every count.
There are at most 512 resident RGBA32F bricks. Four pigment targets here add
19,064,448 bytes (18.18 MiB). CPU atlas staging, resident CPU pages, worker recipe
copies, source/tile tables, project data, canvas copies and driver allocations are
additional; this is not a total-process-memory measurement. Visible contributor
tables and project data still scale with content.

## Numerical and interaction acceptance

- The actual GPU page indirection/world query matches independent CPU trilinear
  reconstruction of current resident float pages within 0.003 absolute density.
  Shared-world and intrinsic paths are both exercised. This measures reconstruction,
  not equality between a coarse filtered cache and full canonical point density.
- Pure tests separately verify canonical legacy equivalence; nested owner transforms;
  curve-following paint; bounded old/new support; independent channels; stable seeded
  frequencies; producer samples; world clamp/composition; and the exact canonical
  curve maximum under CPU BVH acceleration.
- The actual GPU's pre-material unresolved stellar signal changes by a factor of
  **2.000107** between 512 and 1,024 separated distant galaxies in a fixed orthographic
  camera. A 100 ly subpixel translation retains **0.99999945** of the prior integral.
  These checks use linear float readbacks, not apparent screenshot brightness.
- A mixed scene adds eight resolved near galaxies without losing distant emission:
  the retained emission ratio is **1.00000000084**. This guards against accidentally
  hiding small sources inside coarse shared-world volumes. Symbols are tested
  separately and do not provide that signal.
- Temporary Galaxy Tools Test controls apply nested curves/operators through real
  project validation, reject malformed owner references atomically, undo/redo through
  the existing world history and preserve recipe v2 through ordinary project JSON.
- An inside-volume perspective camera produces finite positive field signal.
  An orthographic camera includes density support behind its camera plane.
- Cache unit checks cover bounded planning that reaches idle, copy-on-write aliasing,
  local revision invalidation, rejection of stale worker completions and worker disposal.

[Main-map workflow acceptance](main-map-sparse-integration.json) retains the real
Add/drop placement, F framing, Space/Shift-Space/Ctrl-Space, pointer center movement,
cancel/undo, distinct transforms and seeds, overlap/order, distant coordinates,
project download/open, YAML renaming, themes, split/maximize, context restoration,
render-state restoration and final resource disposal checks. It sets maximum LOD
to zero deliberately so workflow assertions about transforms not rebaking are
independent of camera-driven refinement. The default-LOD scale test above is separate.
Synchronous numerical readbacks happen outside its timed drag.

The workspace browser suite separately preserves ordinary camera navigation,
placement of other object types, shared YAML, and group navigation. The new backend
adds no final galaxy authoring UX or new workspace manager.

## What this establishes, and what it does not

The implementation is attached to the main map and handles thousands of authoritative
recipes with bounded density residency and a shared world-field path. Pixel count,
ray budget, material and contour interpretation stay the same during movement and
after release. A changed root may temporarily retain a labeled stale complete image;
current coarse pages and finer pages follow asynchronously.

Cold production, complex overlapping curves/operators, mixed cells, shader startup,
finite step counts and cache/contour transitions remain costs. Fine features can be
unresolved at the available LOD, and coarse far quadrature can miss narrow features.
Unresolved nonlinear overlaps are approximations. There is no mathematical infinite
resolution, automatic visibility for arbitrarily faint signals, strict guaranteed
pixel error under every budget, or universal interactive frame rate. Read the
implementation contract's limits before treating this as an unlimited universe renderer.
