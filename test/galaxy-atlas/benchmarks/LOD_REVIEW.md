# Camera-aware LOD and debugger review

The reported problems included genuine implementation errors, rather than only
camera clipping or a misunderstanding of voxel storage.

## Restored debugger

The original opaque instanced-cube debugger has been restored at the user's request.
The surface-mesh and GPU first-hit replacements were rejected and removed. Freeze
LOD cameras and the density/image budget controls are retained. The later outline-only change was also reverted. The voxel display cap and its
extra coarsening have now been removed; filled cube storage grows to the complete
selected partition. The old cube-limit descriptions below are historical. Historical
cube navigation measurements remain historical; no new performance claim is made
for the restoration.

## Historical corrections

- Perspective requests previously used the projected bounding rectangle as voxel
  error. Any brick crossing the eye plane got the same viewport-sized rectangle.
  Requests now prioritize projected physical voxel size divided by closest camera
  distance. Orthographic requests depend on zoom/viewport size, not eye distance.
- The old GPU test compared normalized root dimensions to a normalized footprint;
  the galaxy's anisotropic axes were inconsistent. CPU and GPU now use matching
  physical screen-axis projection coefficients, including source rotation/scale.
  A dimension along the viewing direction does not unnecessarily force finer LOD.
- Shared residency remains the bounded union of all visible camera plans. Repeated
  instances count unique page demands, and repeated demands retain their highest
  priority. A camera does not force its fine display level into other views.
- Minecraft mode previously drew the finest uploaded page everywhere, regardless
  of which view needed it. It now selects a camera-specific conservative brick
  partition. Coarse fallback covers missing children; fine and coarse regions do
  not overlap. Fallback voxel boxes are clipped to partition boundaries when needed.
- The cube cap previously removed whole trailing parts of the scene. The debugger
  first coarsens the complete partition to fit and reports that extra debug error.
  Only when root-level coverage itself exceeds the cap is the display limit used.
  The normal atlas LOD controls are unchanged by debug-only coarsening.
- The original cube pass rerasterized full-resolution geometry on every foreground
  repaint and was outside the backend GPU fence/timer. It now caches a native-size
  depth-backed image under the same bounded GPU queue. GPU measurements include
  cube rendering. Unchanged geometry and unrelated page publications reuse buffers.
- Prefix sums share region density counts between cameras. Only selected voxel
  index ranges are visited; source matrices are computed once per source and
  matrix/colour buffers are written directly. No per-cell matrix/colour allocation
  or whole-brick scan is repeated for each fallback subregion.

This remains a diagnostic renderer. Opaque cubes occlude each other, the positive
stellar-density threshold defines a hard surface, and the 4% inset exposes cell
edges. Those are not galaxy-material boundaries. The legend distinguishes the
normal camera target from additional debugger budget coarsening. The conservative
brick partition can be finer across part of a brick than the ray marcher's
per-sample choice; Sampled LOD colours remains the actual GPU sample diagnostic.

## Real inside-galaxy motion

Fresh headless Chrome, Intel UHD Graphics 620 / ANGLE D3D11, 1500 x 1000 window,
four visible Map Views, one template galaxy, perspective eye at [12000,300,0] ly.
Real CDP left-button orbit requests are issued near 60 Hz. Shaders/root data are
awaited and cache warm-up lasts two seconds; streaming continues during movement.
Settings: shared pixel budget 160,000, 32 ray samples, error 4, max level 6,
two GPU frames in flight. Debug images are native-resolution, unlike the reduced
atlas pigment target. Measurements are separate sequential browser runs.

| Mode | Distinct camera images | Duration s | Updates/s | GPU median / p95 ms | Image interval median / p95 / worst ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Atlas | 294 | 8.066 | 36.4 | 10.95 / 12.64 | 26.7 / 32.8 / 63.2 |
| Minecraft debugger | 205 | 8.147 | 25.2 | 16.51 / 23.62 | 37.4 / 65.9 / 91.1 |

[Atlas raw data](inside-navigation-focused.json),
[debug raw data and per-view geometry statistics](inside-navigation-debug.json).
These are observed camera-image submissions with asynchronous GPU completion data,
not display scanout or a universal minimum frame rate. Ordinary objects, grids,
canvas copies and browser scheduling add costs outside the GPU integration query.
The debugger remains heavier than the atlas and still has slow frames; it is not
claimed to be a free 60-fps visualization. Older sweep results in INSIDE_NAVIGATION.md
precede this LOD correction and are historical, not current equal-quality comparisons.

## Verification

- 193 unit tests pass. New cases cover near/far physical error, orbit-target
  independence, orthographic distance invariance, anisotropic screen-axis units,
  view-specific selection from a shared cache, single coverage with missing
  intermediate/sibling pages, budget coarsening and geometry reuse.
- Two opposed perspective cameras retain separate nearby refinements in a shared
  bounded cache and then settle without repeated evictions. Duplicate instance
  requests consume one page demand, and the strongest priority is retained.
- Real Chrome debugger acceptance passes all modes, thresholds, budgets, disposal,
  no extra baking, shader LOD cap and unchanged numerical GPU density reconstruction.
- Main-map browser acceptance passes placement, framing, movement, cancellation,
  undo, overlap, scene composition, save/load, YAML, themes, splits/maximize,
  context restoration and resource disposal.
- Both strict JavaScript/JSDoc configurations report zero diagnostics.

Run from map2: `node tests/galaxyInside.browser.mjs --focused` and
`node tests/galaxyInside.browser.mjs --debug` sequentially. Debug geometry details
are in `stats().pigment.views[].voxelDebug`; budget coarsening is explicit.
