# Procedural reference rendering

Added December 5, 2026 as a renderer comparison option. P06 remains the next
planned development phase; this does not introduce physical light transport.

## Use

Open **Render Settings → Quality preset → Procedural reference**. This selects
direct evaluation, 512 ray samples per occupied interval and 60,000 shared image
pixels. Pause camera movement while the reference finishes. Statistics show the
active job's progress, queued views and the last completed worker render time.

The separate **Advanced → Density evaluation** selector changes between **Cached volume** and
**Procedural reference** while keeping the current sample count and image budget.
Selecting Integrated graphics, Balanced or High / native resolution also returns
to Cached volume with that preset's quality settings.

In Advanced, **Ray samples** controls depth sampling and **Shared pixel budget**
controls image resolution. Increase samples for thin structures and image pixels
for sharper output; each increases work. Density block budget, LOD controls and
GPU frames in flight are disabled in reference mode because they do not affect
the direct calculation. Cached-volume diagnostics in Render Debug, including
frozen LOD cameras, do not describe procedural reference images.

Materials, pigment, contour strength, grain, tonal quantization and channel-preview
selection remain the same. The renderer and quality settings use the existing
live session preferences, including reload and shared-window synchronization;
they do not rewrite the galaxy recipe, history or project geometry.

## Method and scope

The investigation's clean diagnostic bypassed voxel interpolation and evaluated
the procedural density formula directly with dense ray sampling. This option
provides the same kind of cache-free projection, implemented through a background
**CPU worker** and the canonical `compileRecipeSampler`. The earlier experimental
shader is not installed as a second, incomplete definition of galaxy geometry.
Consequently curves, field groups/transforms, local operators/masks, ordered
paint and normalized/calibrated channel bindings all participate.

For each image pixel, the worker derives the same camera ray as the production
renderer, intersects and merges source support intervals, evaluates the density
directly, and integrates stellar/emission/dust preview channels. Legacy stellar
contributions clamp at spatial locations before integration; additive source
strengths and calibrated preview conversion retain their established meanings.
Exposure changes the integrated channels, not the contour density levels.

Contours still depict the projected **maximum stellar density**, using bounded
golden-section searches around sampled local peaks. There is no density voxel
grid, trilinear/cubic interpolation, sparse LOD transition or distant-summary
approximation in this path. The resulting float image uses the same watercolor
composite shader as Cached volume, including retained-image lens correction.

This is a slow comparison renderer, not a guarantee of exact continuous maxima.
Dense sampling can still miss a sufficiently thin feature; finite image pixels
still limit contour sharpness, and authored texture/irregularity remain visible.
The reference evaluates the full procedural frequency definition (footprint zero)
rather than filtering it at the current cached voxel footprint. These differences
can make its fine detail differ from a resolved cached render.

## Scheduling and resources

One module worker is created on demand and shared across views. Work yields in
small chunks for cancellation; each view retains its last complete reference
image until its replacement finishes. Camera, source, geometry or integration
changes supersede obsolete jobs. Job identity checks prevent an old result from
publishing over a newer request. Idle camera jitter uses the production camera
change key so it does not continuously restart rendering. Views share a queue;
removing a view or leaving reference mode cancels its work and releases its images.

No density evaluation runs synchronously on the main UI thread. Each reference
pixel needs a 16-byte CPU float record and a float GPU texture. Existing cached
resources can remain resident for switching back; no additional density volume,
downloaded assets or disk cache is created. The sparse shader is compiled lazily
on its first draw, so a session restored directly into reference mode does not
need to wait for that shader to prepare.

## Source and verification

- `libraries/galaxy/reference.js`: pure projection and canonical direct sampling.
- `referenceWorker.js`: cancellable chunked execution and progress messages.
- `referenceImages.js`: worker ownership, view queue, float images and disposal.
- `backend.js`: renderer dispatch and the shared material composite.
- `scripts/renderPresets.js` / `renderSettingsEditor.js`: mode/preset, controls,
  progress and accurate worker timing labels.
- `galaxyReference.test.js`: analytic Gaussian integration/peak convergence,
  shifted perspective and orthographic rays (including interior views), mixed
  channel preview semantics and grouped/masked/painted canonical evaluation.
- `galaxyReference.browser.mjs` (also `--firefox`): actual worker and material
  rendering in two main-map views, cancellation/stale-job rejection, material
  image reuse, scene history isolation, preferences on reload, and cached return.

The full unit suite passes 377 tests. Strict application, galaxy and construction
lab JS/JSDoc checks pass. The main-map browser check passes in installed Chrome
and Firefox, including actual loaded density on return to Cached volume (image
`current` and density `ready` are separate states). Cold shader compilation on
that return is allowed a longer diagnostic timeout. Browser fixtures use small
image budgets rather than downloading assets or retaining large rendered evidence;
disposable browser profiles are removed.
