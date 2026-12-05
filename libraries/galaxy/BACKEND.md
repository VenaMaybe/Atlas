# Map View backend

The pre-change checkpoint is `064cba0`. The main map now uses `backend.js`.
The galaxy lab retains its historical GPU evaluator and benchmark modes; those
modules are compatibility/reference paths, not the new main-map render loop.

Recipe v3 support is documented in [P05b delivery](../../atlas-development/p05b-delivery.md):
independent scalar channels, calibrated units, source metadata and local masks
persist through the actual project/worker/sparse GPU path. Pages remain RGBA32F.
The current wash gives new modes an explicit source-strength preview; physical
radiance/attenuation remain P06. `probeChannels` / `referenceChannels` report raw
fields separately by semantic mode. The older density-only probes accept legacy
scenes. Existing v1/v2 compatibility is preserved; no template is converted on load.

## Try it in map2

Run the normal server and open the main map. Change any window's editor dropdown
to **Galaxy Tools Test**. It provides test fixtures, a shared rendering budget,
LOD controls, exposure, optional ellipse symbols, optional semantic fading,
statistics, and validated JSON editing for a selected galaxy. These use the real
project store and undo stack. They are temporary backend controls, not the final
galaxy authoring interface. Large fixtures are deliberate project edits: Undo removes them.

1. Append 128 or 1,024 galaxies and Frame selected. Set distinct seeds to the same
   count to exercise distinct recipes rather than only identical instances.
2. Compare Top, Front, Right and perspective, then maximize and split windows.
3. Select and move a center with the existing Move tool. A small scene reuses
   intrinsic pages; crowded scenes invalidate affected shared world pages.
4. Read a selected recipe, edit it, and Apply. Invalid JSON/owners fail before the
   project changes. Save/Open uses ordinary project JSON; no second save format.

## Density debugger

Voxel Slice, Local Patch and their slice-position control have been retired from
the test panel. Internal IDs 3/4 are retained for diagnostic compatibility.

In **Galaxy Tools Test**, toggle **Density debug layers** independently. Clearing all
layers restores the atlas wash; boxes, voxel layers and rays can overlap it.
Debug settings are session rendering controls, not changes to saved galaxies.

- **Sampled LOD colours**: the real ray marcher reports the uploaded LOD selected
  at the strongest stellar-density sample along each ray. A ray can use several
  levels; this is one representative sample, not a claim that the whole ray uses
  one LOD. Black means no positive stellar sample. Distant moment summaries are hidden.
- **Resident block boxes**: up to 192 uploaded cache bricks, nearest the view target
  first, with colour keyed to level. Parents and children may overlap. A brick is
  a container of **16 x 16 x 16 = 4,096 voxels**, not one giant voxel. The 20-cubed
  physical payload includes a one-cell filtering border, excluded from debug cells.
- **Occupied density voxels (Minecraft)**: filled opaque instanced cubes, coloured
  by stored level and shaded by density, with a small inset and edge ink. Missing
  children retain coarse fallback coverage. Freeze-camera inspection is retained.

The full Minecraft layer has no voxel display limit. Instance
storage grows to fit all qualifying cells in the selected partition. No 30,000-cell
cap, truncation, or debug-only LOD coarsening is applied. Density threshold, available
cached data and the normal LOD selection settings still determine which cells exist
in the diagram. Geometry is reused while the selected data/partition is unchanged.
Large selections require more memory and geometry work. The diagram remains the
block-based diagnostic selection, not the atlas shader's per-ray-sample choice.

Run `node tests/galaxyDebug.browser.mjs` for real Chrome mode/control/shader checks,
and `node --test tests/galaxyDebug.test.js` for extraction/projection checks.

## Reuse from another host

Import `createGalaxyBackend` from `backend.js`. The host supplies its existing
Three.js WebGL renderer and an invalidation callback. It retains ownership of its
workspace, scene, input, history, units, and transforms.

```js
const backend = createGalaxyBackend(renderer, invalidate);
backend.setSources(sources, physicalIntegrationUnit);
// Sources: {id,key,recipe,position:[x,y,z],rotation:[rx,ry,rz],scale,bounds}.
// key identifies intrinsic recipe content; position/rotation/scale are separate.
backend.beginFrame(visibleViews.length);
backend.draw(view, visibleSpanInLightYears);
// view: {camera, controls:{target: THREE.Vector3}, element: HTMLElement}.
// Draw over the host's background, then draw the host's ordinary scene overlays.
backend.removeView(view); // when a camera window closes
backend.dispose();       // when the host session ends
```

Each view uses its camera and the renderer's current drawing-buffer dimensions.
`configure()` validates a partial settings update atomically; `stats()` reports
queues, residency, publication, revisions, paths and budgets. `probeDensity`,
`referenceDensity`, `fieldImageSummary` and opt-in traces are explicit diagnostics.
The readback methods synchronize the GPU and must not run in ordinary input/rendering.

## Persistent recipe v2

The existing field/curve data remains authoritative. Version 2 adds `groups`,
`operators` and `emissivity`. Project version 4 remains unchanged. Old definitions
and old ordered brushes retain their original semantics.

A group has an ID, parent ID, center, XYZ Euler rotation and positive XYZ scale.
A component can carry `groupId`; absent means the galaxy root. Groups in this
recipe organize density operations; ordinary map stars still use their existing
celestial membership and coordinate spaces.

An operator records its ID, owner, `frame` (`group`, `component`, `curve`),
`channel` (`stellar`, `emission`, `dust`), `kind` (`add`, `carve`, `noise`, `warp`),
position, radius, amount, seed, frequency, octave count, roughness and reference length.
Units are the owner's local units. A group operation follows group transforms;
component paint follows its component. Curve coordinates are normalized arc length
times `referenceLength`, transported across, transported up. This supports
deformation-following paint without baking it into voxels. A root-group void
remains fixed while an individual arm deforms. Curve topology changes and closed
frame seams may move this parameterization; feature-stable topology editing is
future authoring work.

The three channels are sampled independently. Stellar density clamps after group
composition and ordered sculpting; emission/extinction remain nonnegative additive
channels. Components within a group compose before group operators; nested groups
then contribute to their parent. Legacy root brush stamps run last. Spatial warp
changes sampling coordinates in the owner; seed/detail coordinates are local and
do not depend on voxel addresses, camera state or job completion order.

## Pipeline and resource policy

| Stage | Implementation |
| --- | --- |
| Validate/save authoritative data | `definition.js`, `operators.js`, existing project store |
| Resolve physical map transforms | host adapter `scripts/galaxyField.js` |
| Cull/query world contributors | `spatial.js` BVH |
| Select physical detail from screen error | `planner.js` |
| Produce current density outside input handlers | `producer.js`, two module workers |
| Compose crowded shared world fields | `worldCache.js` |
| Revision ownership, dirty regions, LRU, copy-on-write | `pageCache.js`, `invalidation.js` |
| Sparse GPU pages and subvolume uploads | `atlas.js`, `sourceUniform.js` |
| Integrate occupied intervals and channels | `sparseShader.js` |
| Unresolved filtered signal, material, scheduling | `backend.js` |

Bricks have 16 interior samples per axis and one interpolation border on each side.
Their physical extent varies dyadically with LOD. The canonical full field remains
queryable independently. The planner keeps coarse parents while requesting finer
visible data and protects a bounded union of camera requests. It prioritizes larger
projected error, rather than refining the first corner to maximum depth. A small
faraway object only requests its small projected representation.

LOD error uses the physical voxel edges projected onto the camera's screen axes,
including source rotation, unequal X/Y/Z dimensions and physical scale. Perspective
planning divides by the closest distance from the camera to the brick; lookup uses
distance to the actual ray sample. Camera-crossing boxes therefore do not all get
an identical viewport-sized error. Orthographic LOD depends on zoom and viewport
size, not distance to the orbit target or eye. CPU request priorities and the GPU's
per-source projection coefficient use matching units. Each visible camera contributes
its own plan to the shared residency union; hiding a window releases that plan,
while its saved camera returns normally when shown again.

From eight resolved contributors, stable spatial cells provide shared world-field
producers. Each producer queries contributing recipes through a BVH and composes
channels at each sample. It does not scan every project galaxy at every GPU ray step.
Different cells still compose in the spatial integrator. A cell with unresolved
members falls back to its individual contributors so a crowded near view cannot
erase the collective light of a distant population. Mixed cells can cost more;
view-specific partial-cell recomposition is a further optimization. Distant outliers occupy
different cells rather than enlarging every nearby cache. Cell boundaries are cache
organization, not new worlds or ownership boundaries.

Small scenes use intrinsic pages: translations/rotations/scales need no density
regeneration. Shared-world movement invalidates the union of old/new support and
its ancestors. Local curve/paint changes similarly invalidate conservative support;
intersecting pages are reevaluated from the complete recipe, respecting subtraction
and ordered clamps. Unaffected pages survive. Editing one shared instance forks
metadata and aliases clean slots; it cannot alter the other instance. Domain growth
or incompatible changes can require a full root rebuild.

Defaults: 512 resident RGBA32F bricks, 65,536 metadata entries, two producers,
1,200,000 total pigment pixels across visible views, 64 ray samples per occupied
interval, 1.5 requested pigment-pixel voxel error and maximum depth 12. A shared
close-up page is filtered by each camera's own footprint rather than always
choosing the finest resident page. The 512 slots plus
metadata occupy 48,824,320 GPU payload bytes (46.56 MiB). CPU staging/resident copies,
worker messages, per-view RGBA32F images, source/tile tables, compositor and driver
allocations are additional. Tables scale with visible contributors. Residency is
bounded; total project/recipe storage is not claimed constant.

The pixel budget, samples, contours and material do not change on edit start/release.
Dirty roots retain an explicitly stale complete previous view until current coarse
data is available. Fine detail follows asynchronously. **GPU frames in flight**
defaults to one; selecting two permits a second integration while the driver reports
completion of the first. This can improve throughput for inexpensive frames, at
the cost of additional queued latency; it cannot make an expensive shader cheap.
Nonblocking fences coalesce updates. Camera changes outrank background refinement;
otherwise fair scheduling serves every window. Occupied screen tiles are integrated
with one bounded draw instead of a separate draw per tile row. Idle cameras reuse
their images. Context restoration reuploads resident CPU
pages, recompiles materials and retains project data.

Refinement follows screen error, available cache capacity, optional depth cap
and representable coordinate precision. Explicit numerical
probes request the deepest uploaded data independently of screen-error selection.

Unresolved galaxies use an elliptical Gaussian footprint derived from integrated
channel mass and covariance, with a normalized pixel filter. Their signals add
before material mapping. Orthographic signal has no depth attenuation; perspective
projection includes geometric dilution. Exposure can reveal collectively faint
contributions. Optional small symbols follow the aspect and orientation of projected bounds and are a separate
overlay. Semantic fading is disabled by default and never drives LOD.

## Accuracy and explicit limits

- This is finite-memory multiscale sampling, not mathematically infinite stored
  resolution. Operators currently allow 24 deterministic noise bands; legacy detail
  retains six. Zoom filters the same field, rather than inventing new seeds.
- The requested pixel error is a target. Residency/request/depth caps can prevent
  reaching it. A coarse parent remains visible; oversized contributor overflow uses
  moments and is counted as `degraded`. Current diagnostics do not certify a strict
  numerical screen-error bound for every voxel or contour.
- Moments are coarse quadrature estimates, not exact integrals. Very narrow features
  can be missed by that quadrature. Moment overlap does not reproduce exact nonlinear
  clamping of unresolved coincident sources. Directional/radiative-transfer material
  design, automatic exposure and feature-aware far summaries remain further work.
- Float32 accumulation avoids the much higher underflow floor of half-float distant
  contributions. Finite floating-point range, display quantization and exposure still
  apply. There is no distance cutoff, but no guarantee of visible contrast for
  arbitrarily weak individual signals.
- Perspective-inside and full orthographic columns are supported. Extreme simultaneous
  depth ranges can still lose float32 precision. CPU focus subtraction and normalized
  root coordinates improve precision; they do not provide unlimited astronomical range.
- World sampling is filtered and finite; thin features, hierarchy transitions and
  contours can shift during refinement. Transported curve frames retain their prior
  closed-loop/tight-fold limitations. No new final material design is implied.
- The project validation cap is 100,000 galaxy groups, not a claim they can all be
  rendered or edited at maximum detail simultaneously. Existing per-recipe limits
  remain. Visible metadata exhaustion fails explicitly, rather than dropping sources.
- WebGL2, renderable float targets and float linear filtering are required. No new
  package dependency, build step, WebGPU requirement or license-restricted source
  implementation was added.

Research and design reasoning are in [ARCHITECTURE.md](ARCHITECTURE.md). Actual main-map
measurements and reproduction commands are in
[the acceptance report](../../test/galaxy-atlas/benchmarks/SPARSE_BACKEND.md).

## Density budget and live counters

Galaxy Tools Test now shows live resident blocks/capacity, interior voxel samples,
allocated GPU atlas plus lookup storage, generation queue/active jobs, evictions and
page-request allowance per visible view. These refresh every half second. Raw backend
JSON remains available under a disclosure. Samples include coarse fallback levels;
they do not mean that many unique finest-resolution cells. GPU storage excludes CPU
mirrors, worker data, viewport targets and driver overhead.

**Density block budget (1 to 2048)** controls global physical cache slots across all
cameras and galaxies. The default remains 512 blocks, each with 4,096 interior samples
and a 20-cubed bordered RGBA float payload. Atlas allocation rounds up to a cube of
blocks, so memory changes in steps. The planning allowance scales with this budget:
75 percent of slots, divided among visible views. Increasing the budget permits more
refinement; it does not force detail beyond the requested LOD pixel error.
Changing the budget releases the old cache/workers and GPU textures, then regenerates
current demand in replacement storage. Recipes/project data are unchanged. Larger
budgets require more memory and can increase generation and upload work. This control
does not eliminate the quality discontinuity when large shared-world roots replace
individual galaxy roots.

The former minimums of 64 blocks and 4,096 image pixels were policy choices, not
representation requirements. Both budgets now accept positive integers starting at
one. Each visible view still needs a minimum 1 x 1 image target. A one-block cache
can only retain coarse root data, and cannot guarantee coverage for several distinct
roots. Invalid input restores the last accepted value and reports the error.

The filled cube debugger has no separate display cap or debug-only coarsening.

## Inspecting a frozen LOD camera

Click **Freeze LOD cameras** in Galaxy Tools Test after positioning the Map Views.
Each existing view captures its own camera position, orientation, projection, target
and selection resolution. You can then orbit, pan and zoom the actual viewing
cameras without changing their LOD selection cameras. Minecraft mode keeps its
selected cubes in place and projects them from the moving observer. Normal material
also uses the frozen camera for density level selection, with rays and image coverage
coming from the moving observer. The debugger legend reports the frozen state.
Each captured camera also keeps a live density-only render, shown in a small inset.
Its position, rotation, target, projection, zoom, render dimensions and semantic-fade
scale remain captured. Density edits and settings still update it. The inset does
not include the host scene grid, labels or stars. Captured views consume additional
render-target memory and GPU work through the same bounded frame queue. They redraw
on changes, rather than continually rerendering an unchanged image.
Click **Unfreeze LOD cameras** to release the captured targets and resume live selection.

This freezes selection, not density production or authored content. Missing requested
pages can still arrive, and changing density/LOD/debug budgets can change the result.
Other windows retain their own selection demands and still share cache capacity.
A newly created Map View captures its initial camera when it first renders while
frozen; closing a view releases its snapshot and requests. Freeze is session debug
state, not project data or a navigation lock.

## Nearest voxels: true size with a draw budget

Density debugger mode 6, **Nearest voxels (true size, budgeted)**, uses the same
selected resident voxel partition and density threshold as Minecraft mode. It
never raises pixel error, merges cells or generates finer
samples. **Nearest voxel budget (1 to 250000)** limits drawn cell fragments per
view, default 30,000. The existing Minecraft mode remains uncapped.

A global best-first spatial search selects occupied cells by Euclidean distance
from the observer camera to the closest point of their clipped voxel boxes.
Rotation and physical source scale are included. Shared per-page density prefix
counts prune empty ranges; the search splits promising grid ranges and stops after
finding the requested number, rather than sorting all occupied cells. Ties are
stable. Prefix counts still require reading a new page once per density threshold.
The original solid-cube rendering, inset, colours and depth behaviour are retained.

When LOD cameras are frozen, both the LOD partition and nearest-first
priority use the captured camera. The legend distinguishes drawn/eligible
counts and explicitly reports omitted farther cells. These omissions are diagnostic
draw-budget gaps, not missing density or coarser voxels. Hidden occupied cells still
count if they are nearer: this is distance priority, not a visible-surface or
occlusion query. Missing fine density retains real coarse fallback data. The GPU
atlas remains unchanged by enabling this mode.

## Refinement and ray inspection

Maximum LOD subdivision depth is optional. Blank in the UI (`maxLevel: null`)
means unlimited, the default in all quality presets. A nonnegative integer caps
both requested subdivision and displayed shader/debug traversal, even if finer
pages are already resident. Zero uses roots only. Numerical density probes still
inspect the deepest cached data. Screen error, shared cache/request budgets and
normalized float midpoint precision continue to limit refinement when unlimited.

**Ray samples** accepts any positive integer up to the GPU signed-integer limit,
2,147,483,647. The shader integrates the requested count, without the former preset
whitelist or 176-step truncation. Higher counts mean more density lookups per ray.

**Render rays** draws a representative grid of actual image-pixel-center rays from
the rendering camera, or the captured camera while frozen. Perspective and
orthographic projection, zoom and view offsets are included. Blue segments lead
to support, orange segments show merged supported intervals, and dots mark actual
integration sample positions. Empty gaps are not filled with invented samples.
**Displayed debug rays** sets the diagram's ray count, not image ray count. Marker
stride bounds the diagram to roughly 20,000 points; reported stride identifies
omitted sample markers without changing rendering samples. Rays overlay cubes so
they can be inspected together. The diagram does not visualize every cache lookup.

`stats().frozenRenders` reports captured camera state, render counts and current
revision status. Pigment target bytes include captured targets and native-resolution
debug overlay targets; driver allocation and compositor overhead remain additional.

Checks: `node --test tests/galaxyRays.test.js tests/galaxyDebug.test.js tests/galaxyBackend.test.js`, plus
`node tests/galaxyDebug.browser.mjs`. The browser check exercises independent and
combined layers, changed content in frozen renders, resource cleanup, and actual
shader integration with 1, 7, 33, 177, 257 and 513 samples.


## Frozen-camera voxel visibility

The following controls affect both voxel layers, not atlas density or saved recipes:

- **Cull off-screen voxels (frozen camera)** rejects individual oriented cells
  outside that captured camera's screen cone before instance submission. Region
  rejection remains in place too. Near/far depth clipping is excluded, matching
  the atlas's unbounded support coverage; perspective cells entirely behind the
  captured eye are rejected. Default off preserves the previous diagram.
- **Render both face sides (frozen camera)** defaults on. Turning it off retains
  faces facing the captured eye (parallel view direction in orthographic), even
  when the inspection camera moves to the back. This is a shader visibility
  filter relative to the capture, not observer-based hardware backface culling.
- **Voxel opacity (0 to 1)** changes voxel-layer alpha, default 1. At lower opacity
  the instanced diagram uses ordinary alpha blending without per-voxel sorting;
  it is an inspection aid, not exact order-independent transparency.
- **First-hit whole voxels (frozen camera)** rasterizes the nearest occupied
  voxel ID per captured pixel, then scatters their union into a GPU selection
  mask. Main rendering keeps or rejects complete instances; it never compares
  individual surface fragments with the captured depth image. Selected cubes
  therefore retain intact faces when inspected from an angle. ID selection
  ignores displayed opacity. The optional captured backface filter still applies.
  This uses the current selected LOD; it does not choose a smaller hidden cell
  or refine density. Subpixel cells can be missed at the captured resolution.
  No CPU readback or synchronous GPU wait is needed.

Visibility toggles activate only while cameras are frozen. Opacity applies in
both frozen and live inspection. Unfreezing disables the filters and releases
ID and mask targets; preferences remain selected for the next capture. Nearest
voxel priority also uses the captured eye while frozen. Moving an observer does
not rebuild the captured cube selection or its ID/mask targets. New density,
thresholds, settings or a new capture can rebuild it. Full and budgeted layers
maintain their own ID/mask targets, each based on its submitted cells.

ID and mask passes add GPU work. Unselected instances are rejected as whole
cubes in the vertex shader; candidate instance buffers remain available for
reselection. Off-screen culling also reduces submitted instance count.
No ordinary readback or CPU/GPU synchronization is introduced. Debug stats expose
`culled`, effective `visibility` settings, `selectionBuilds` and `visibilityBytes`
per voxel layer. `drawn` reports submitted candidate instances, not a GPU readback
of the selected-instance count.

Run `node tests/galaxyDebug.browser.mjs --visibility` for the focused GPU visibility fixture.


## Render Settings window

Choose **Render Settings** from any window editor menu. It contains a quality
preset selector, collapsible **Statistics**, and a collapsed **Advanced** section.
Each Advanced control has a visible explanation. Statistics includes a Show FPS
toggle at the bottom, synchronized with the same toggle in Render Debug. Render
Debug retains the same quality controls. Changes are shared for the current map
session and do not modify authored project data. Manual changes produce Custom
unless they exactly match a preset. The Advanced and Statistics disclosure states are saved in
workspace layout state; quality settings currently reset with the map session.

| Preset | Density blocks | Image budget | Samples | LOD error | Depth | GPU queue |
| --- | ---: | --- | ---: | ---: | --- | ---: |
| Integrated graphics | 512 | 120,000 shared pixels | 32 | 3 | Unlimited | 1 |
| Balanced | 1,024 | 400,000 shared pixels | 64 | 1.5 | Unlimited | 1 |
| High / native | 2,048 | 100% native pixels per view | 112 | 1 | Unlimited | 1 |

The integrated pixel budget reflects the user's working 120k setting. Historical
inside-navigation measurements support conservative image/sample budgets but used
different depth limits and are not equal-quality measurements of these presets.
Balanced and High are estimates for faster hardware, not GPU detection or FPS
promises. No new broad benchmark sweep was performed.

The single image-budget value can use `pixels` or `percent` units. Absolute pixels
retain equal per-visible-view allocation and a 16M input ceiling. Percentage uses
the actual drawing buffer of each visible view, including the host's device pixel
ratio (currently capped at 2). 100% means native width and height; 25% of pixel
count means half width and half height. Unit switching converts the value using
current visible buffer area. There is no separate resolution-slider multiplier.

LOD pixel error is in galaxy image pixels, rather than CSS or native debug-overlay
pixels. It requests a projected voxel-footprint target and does not guarantee
stored cells meet it. Limited residency, request budgets, incomplete streaming,
precision, root-only fallback and frozen-camera selection can all leave larger
cells on the observer's screen. Statistics conservatively count resident regions
whose stored voxel metric exceeds the target; they do not claim a measured
per-fragment maximum error. The perspective metric is infinite when the camera
is inside the tested block. Debug rendering uses full native screen resolution.

Statistics show actual per-view image dimensions, last completed GPU draw time
when timer queries are supported, CPU draw submission, density residency/storage,
streaming queue and whether the selected resident regions meet the LOD target.
GPU queries and fences are polled without blocking. The timings describe galaxy
GPU draws, including enabled debug passes, not full application FPS or display
scanout. Unsupported timers remain unavailable. Deferred controls are recorded in
`renderPresets.js`: per-view allocation, movement/settled settings, target-FPS
adaptation and streaming work budgets.

Checks: `node --test tests/renderSettings.test.js` and
`node tests/galaxyDebug.browser.mjs --settings`. The browser acceptance exercises
real preset controls, both pixel units, native and quarter-pixel images, optional
root-only depth, two-window synchronization, invalid input, and project isolation.


## Map View display overlays

Render Debug includes **Show streaming galaxy density** (default on) and **Show
FPS** (default off). These are session display preferences outside density and
material settings. Hiding streaming notices does not alter preparation state,
cache generation, uploads or errors. Existing delay/hide timers are cancelled
when the notice is disabled. The notice also covers a current view waiting for
its updated galaxy render after density is ready.

FPS appears bottom-right with the streaming badge's typography and background.
Each view counts completed frame copies in a rolling one-second window, refreshed
at most four times per second from the existing map loop. It measures Map View
updates, including ordinary scene overlays and cached galaxy images, rather than
only galaxy image generations, GPU execution or display scanout. It does not
request extra frames and can show zero when a view is idle. Badges and samples
are released on disable, view removal and renderer disposal.
