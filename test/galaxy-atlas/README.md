# Galaxy atlas construction lab

Open <http://localhost:8000/test/galaxy-atlas/> using the usual map2 server, or choose
**Galaxy lab** in a main map window. No extra dependencies or build step.

All four cameras observe one shared spatial recipe. The wash represents stellar density;
the six named points are illustrative systems. This experiment does not change main project data.

The [Phase 3 report](PHASE3.md) explains construction, interactive rendering, numerical
checks, measurements and limits. Phase [1](ARCHITECTURE.md) and [2](PHASE2.md) remain the baseline.

The [Phase 3.5 review](PHASE3_5.md) compares the actual original bounded renderer, reviews
the construction workflow, and separates measured results from remaining usability questions.
Try the [isolated multiscale diagnostic](?diagnostic=multiscale): fixed zoom targets and a
section toggle expose authored structures from 4,000 to 10 ly without replacing your saved study.
The [map2 integration plan](INTEGRATION.md) describes the proposed data, units and renderer
boundaries; main-map integration has not begun.

## Build a galaxy

1. **Use Auto in all views** clears old per-window backend overrides. Balanced and Integrated
   Graphics cap pigment cost; Full Settled Resolution allows more expensive stationary images.
2. Choose **Empty (clear components)**, then **Clear components**. Existing paint is retained;
   Clear painting removes it separately. Add a bulge, disk, bar or another component.
3. Choose Top as the construction plane and **Draw curve**. Click points in Top. Enter
   finishes; Escape cancels. Drag points in Top, Front and Right to shape the volume in 3D.
4. Select a point and edit its width, thickness, strength and coordinates. Dimensions are
   Gaussian sigmas in component-local light-years. Shift-drag moves the whole component.
5. Insert/delete points or **Branch from point**. Curves contribute real volumetric density.
   Undo/Redo handles whole drags. Perspective permits inspection/selection, without guessing depth.
6. Templates append ordinary editable components; spiral conversion is explicit and approximate.
   Disable Editing overlays to inspect the atlas. Save study retains version 3 control points,
   transforms, profiles and brushes; versions 1 and 2 still load.

See [PHASE3.md](PHASE3.md) for precise composition, capacity and editing semantics.

Editing/moving previews now use a 96,000-pixel budget in Balanced, with a 48,000-pixel
adaptive floor, replacing the original 6,000-pixel budget. The existing Pigment resolution
still limits the target; Integrated graphics uses 60% of these budgets. Samples/detail can
still reduce under load. This improves the moving image at a GPU cost: the recorded simple
curve drag used about 15 ms GPU at 48,000 pixels versus 2.6 ms at 6,000. Dense curves may
drag more slowly. [Real pointer test results](benchmarks/edit-preview.json) cover dragging
and painting; the images are captured before releasing the pointer.

## Try automatic rendering

1. Choose **Auto / Hybrid** under Density backend (new studies default to it; saved choices
   are retained). Overview cameras share a GPU cache. Drag a component strength or paint:
   the active view previews the current edit, then all views settle onto the updated cache.
   **Rendering diagnostics** shows the actual per-view path, samples, cache state/revision,
   estimated memory, bake GPU time where supported and CPU submission/copy times.
2. Turn off **Fade wash at local scale** to inspect detail while zooming. Set **Pigment
   resolution** to Full, **Paper granulation** to zero and **Contour intensity** to zero
   when comparing density rather than material artifacts.
3. Zoom into an arm in the active view. Auto refines one stable local neighborhood below
   16 kly and retains overview context outside it. Small pans reuse it. Direct evaluation
   can reveal six deterministic frequencies, down to approximately 49 ly nominal spacing.
   **Procedural detail** and **Detail frequencies** control this demonstration.
4. **Inspect section density (no fade)** shows density on the section plane instead of
   integrating a whole column. Use Top or an oblique camera. Fine variation is easier to
   inspect here. Disable it to return to the full volume and edge-on views.
5. Toggle or select components in the construction list, or adjust their strengths.
   The selected inspector exposes dimensions and a collapsible component transform.
6. Template controls still generate spiral, ring and elliptical structures. Width, winding,
   thickness, seed and irregularity remain available. **Galaxy tilt** rotates the entire
   recipe and its painting, independently of the coordinate grid.

Each window's final header dropdown can override the study backend. **GPU overview cache**
forces the 128 × 48 × 128 preview; **Direct procedural field** bypasses it. **CPU reference**
is an explicitly blocking diagnostic, retained for numerical/performance comparison. Ordinary
Auto/GPU rendering never performs that CPU bake. Half-resolution pigment and reduced draft
quality leave grid and labels sharp; completed cache publication restores settled rendering.

## Navigation, painting and saves

- Left drag orbits perspective/free cameras; left or middle drag pans named orthographic
  views. Wheel zooms; orthographic zoom follows the pointer. Space resets the current camera.
- Double-click a named system, or activate its marker with the keyboard, to explore a region.
- Ctrl-Space maximizes. Resize borders or drag workspace corners to split/join windows.
  All cameras share the definition and edits, while their framing/backend overrides are independent.
- Enable **Cut away above section** and adjust Section height to inspect the interior.
  The section is galaxy-local and follows its tilt.
- Choose Add pigment or Carve void and drag in a Top orthographic view. Stamps are bounded
  3D kernels centered at the section height. Undo stroke removes the complete last drag.
- Painting can extend rendering bounds. The explicit experiment limits are 16 components
  and 5,000 brush marks; reaching a limit reports it rather than discarding existing data.
- Save study downloads readable version 3 JSON: components, seed, detail settings, brush
  marks, template metadata and appearance. Version 1 studies migrate on opening.
- Layout and study survive reload under the existing isolated storage key,
  `starmap.galaxy-material-study.v1`. Study JSON remains separate from map2 project JSON.
- **Benchmark** compares Auto, GPU cache and direct paths in a separate renderer. **Save report** downloads raw
  CPU/GPU timings, device information and memory figures. Let it finish before running another.

## Files

| File | Purpose |
| --- | --- |
| `field.js` | Canonical components, transforms, composition, deterministic detail, kernels and CPU queries. |
| `fieldShader.js` | Corresponding GPU density functions; one source shared by renderer and numerical probes. |
| `fieldResources.js` | Field uniforms, curve/brush indices and explicit CPU reference cache. |
| `curve.js`, `curveResources.js` | Canonical spline approximation, profiles, frames and GPU segment index. |
| `construction.js`, `constructionPanel.js` | Component factories/templates, selection, operations and inspector. |
| `curveOverlay.js` | Sharp shared selection and direct manipulation in orthographic planes. |
| `performance.js` | Bounded traces, nonblocking GPU completion and adaptive preview budget. |
| `multiscale.js` | Deterministic diagnostic recipe, physical feature labels and framing presets. |
| `gpuCache.js` | Layered GPU baking, bounded revision-aware scheduling and atomic publication. |
| `cachePolicy.js` | Cache identity, stable local bounds and per-view hysteresis. |
| `density.js` | Original evaluator, noise and voxel-brush helpers retained for regression comparison. |
| `volume.js` | Shared integration/material code, specialized shaders and hybrid selection. |
| `appearance.js` | Presentation defaults and JSDoc type, independent of GPU objects. |
| `study.js` | Shared model, component edits, stroke undo and notifications; owns no renderer. |
| `studyData.js` | Versioned study validation and migration. |
| `viewports.js` | Cameras, header controls, labels, painting and one shared renderer. |
| `panel.js` | Structure, component, material and comparison controls. |
| `densityProbe.js` | Actual GPU density readback for CPU/GPU numerical comparison. |
| `benchmark.js` | Reproducible camera/edit/stress cases and timing/memory measurements. |
| `main.js` | Workspace assembly, file actions, benchmark action and local persistence. |

## Limits and later work

This proves a procedural foundation, not infinite detail. Filtering, finite ray budgets,
float precision and GPU cost remain limits. The current detail is generic finite-band noise;
astronomical feature channels and component-relative sculpting come later. Density curves are editable now.

Contours still describe projected peak density, with the previous plateau artifacts.
Tonal bands quantize opacity. No isosurfaces, realistic lighting, decorative star population,
advanced sculpting tools or new world-store schema were introduced.

## Checks

From map2:

```text
node --test tests/galaxy*.test.js
node tests/galaxyStudy.browser.mjs
node tests/galaxyConsolidation.browser.mjs
node tests/galaxyPreview.browser.mjs
node tests/galaxyConstruction.browser.mjs
node tests/galaxyInteraction.browser.mjs --primitives
node tests/galaxyInteraction.browser.mjs --curves
```

Chrome is required for the browser checks (`CHROME_BIN` can override its location).
They exercise actual pixels, direct/cached CPU/GPU agreement, sub-voxel detail, Auto,
window overrides, cameras, painting/undo, concurrent edits/navigation, cutaways, persistence,
local bounds, resource cleanup, idle behavior and WebGL context recovery.
Screenshots go into the printed temporary folder. Run GPU scripts sequentially for useful
measurements. Phase 3 traces and benchmark JSON go into `benchmarks/phase3-*.json`.
Strict JavaScript/JSDoc checking uses the local `jsconfig.json`.
