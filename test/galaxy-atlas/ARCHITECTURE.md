# Current implementation

Phase 2 is implemented. Read [adaptive hybrid rendering](PHASE2.md) for the current cache
lifecycle, automatic backend policy, localized cache, measurements and Phase 3 recommendation.
The report below records the Phase 1 baseline and its original decisions.

# Phase 1: procedural density foundation

The experiment now has a canonical spatial recipe and two replaceable density backends.
Direct procedural evaluation removes the fixed texture's resolution ceiling. It is **not
automatically faster**: this iteration supports a hybrid direction, with direct evaluation
for detail/editing and disposable previews for inexpensive overview navigation.

See [the measured results](benchmarks/README.md), [raw benchmark JSON](benchmarks/phase1.json)
and [hands-on instructions](README.md). This remains isolated from map2 world/project data.

## Audit of the previous experiment

- `density.js` already described a galaxy parametrically. The saved seed, shape settings
  and brush stamps were already a recipe; the baked texture was never the only saved data.
- Baking sampled that formula on 128 × 48 × 128 cells and rounded values to 8-bit density.
  Fine spatial variation and density precision were lost before rendering. Trilinear
  interpolation reconstructed a smooth approximation, without recovering that information.
- The actual R8 texture was **786,432 bytes (0.75 MiB)**, not 3 MiB. The supplied discussion's
  3 MiB figure applies to a hypothetical 32-bit channel. Its broader scaling concern holds.
- Rays integrated density for pigment and separately retained the maximum for contours.
  The latter causes plateau/filled-contour artifacts; this phase does not redesign that material.
- Painting saved ordered spherical stamps but applied them to a quantized array. Undo
  rebuilt that array. The original 5,000-stamp cap silently ignored additional stamps.
- `study.js` constructed and owned a Three.js volume. That unnecessarily coupled model
  changes, cache generation and GPU lifetime.
- Coordinates were already local: a scene unit is 1,000 ly, a field unit is 50,000 ly.
  There was no need to move the application into a universal GPU coordinate system.
- Workspace, cameras, navigation, picking, labels and on-demand rendering were worth retaining.

## Canonical definition and composition

`field.js` defines plain data, CPU evaluation and validation. It imports no renderer.
`sampleField(field, position, footprint)` answers density queries at arbitrary local positions.
The default template decomposes into Bulge, Disk and Arms. Ring and elliptical templates
remain available. Independent component controls change their visibility and strength;
transforms and individual parameters can also be authored in JSON or through `study.component`.

| Component | Parameters | Contribution before the shared envelope |
| --- | --- | --- |
| Gaussian | Three positive standard deviations | Density × ellipsoidal Gaussian |
| Disk | Radial exponential scale, vertical Gaussian sigma | Density × radial/vertical falloff |
| Spiral | Arm count, winding, width, vertical sigma | Density around logarithmic spiral ridges |
| Ring | Radius, radial width, vertical sigma | Density around an annular ridge |
| Edit kernel | Center, radius, signed amount | Compact spherical smooth falloff |

Each component has translation, XYZ Euler rotation in radians and positive scale.
The transform is T × R × S; evaluation applies its inverse. Parameters and positions
use normalized galaxy-local units. Negative component strength is a subtractive contribution.

For compatibility, primitive contributions have the original soft radial envelope from
radius 0.78 to 0.98. Gaussian vertical tails end at approximately five sigmas; disks/arms
also allow for warp. A conservative union of transformed supports and brush bounds, plus
a margin, determines rendering/cache bounds. Thick components and painting can expand
the bounds; they no longer meet a fixed ±12 kly vertical slab.

Textured contributions receive the shared seeded mottling and optional multiscale detail.
Untextured contributions remain smooth. These groups are added and clamped to [0,1].
Brush kernels then apply **in authoring order**, clamping after each one. Add then Carve
can differ from Carve then Add. Both backends use those same semantics.

With extra detail disabled, component evaluation matches the old unbaked formula at tested
positions to within 1e-12. Reconstructing an old saved study need not reproduce every pixel:
the cache now uses fitted bounds/filtering, and intermediate brush values are continuous
rather than rounded to bytes after every stamp.

Template sliders update the parameters they control. Component transforms, strength,
unaffected parameter overrides, extra components and painting survive. Changing shape can
replace the previous template's named primitives. No full hierarchy or curve UI is introduced.

## Replaceable rendering paths

`fieldShader.js` is the GLSL counterpart of `field.js`. Parameters are uniforms; brush
parameters and acceleration references are small 2D textures. Direct evaluation requires
no full-galaxy 3D density texture.

`fieldResources.js` owns rebuildable resources. The sampled backend lazily evaluates the
same field into the existing 128 × 48 × 128 R8 grid. It filters frequencies that the cache
cannot resolve. A model revision invalidates/disposes that cache; presentation changes do
not. No voxel samples are serialized.

`volume.js` has one common ray integrator and pigment interpretation. Switching backends
changes its density lookup. Both paths share cutaways, projection handling, material,
semantic fading and quality. A per-window header override permits side-by-side comparison.

A lower-resolution pigment target is composited over the full-resolution coordinate grid.
Paper grain is applied at output resolution; DOM landmarks and labels remain sharp.
Navigation can temporarily lower resolution and sampling, followed by a settled redraw.
The existing one-renderer/multiple-canvas workspace and idle redraw policy remain intact.

## Deterministic detail and filtering

Six optional, seeded value-noise frequencies run from 32 to 1,024 cycles per field unit:
roughly 1,560 to 49 ly nominal lattice spacing. This is a **finite-band demonstration**,
not unlimited detail or a physical model of galactic clouds. Fine detail remains in the
same galaxy-local coordinates across cameras, pan and zoom.

Each frequency smoothly fades between `frequency × footprint = 0.2` and `0.5`.
The GPU footprint includes both ray-position pixel derivatives and integration step length.
The CPU evaluator accepts an explicit footprint; zero requests the full definition.
Filtered noise returns toward its mean rather than randomly regenerating a coarser field.

Pixels shrinking alone cannot reveal detail if rays still skip over it. The integrator
therefore allocates the selected sample budget around the camera's orbit target, retaining
coarser integration before and after it. The two outer intervals each use a quarter budget,
with a minimum of 16 samples. At quality 112, there can be up to 168 total samples per ray;
at 176, up to 264. All occupied intervals still contribute pigment.

The section-density diagnostic evaluates the field directly where a ray meets the section
plane and bypasses semantic fading. Use Top or an oblique view; an exactly parallel side
camera cannot see a zero-thickness section. Normal integrated volume rendering remains
available from all angles. Semantic zoom is otherwise a separate presentation control.

These filters are practical heuristics, not exact band-limited reconstruction. Thin shapes,
nonlinear density clamping, contours and sampling-interval transitions can still alias.
Noise is not an astronomical substitute for authored regional structure. Future detail
should be organized by components and phenomena rather than adding endless generic octaves.

## Painting and persistence

A 16 × 8 × 16 macrocell grid indexes bounded brush kernels. Cells refer to ordered brush
lists; identical lists share storage. It stores references, not sampled density, and is
discardable. CPU cache generation also uses these lists. There are no truncated per-cell
lists, so all accepted edits contribute in the correct order.

This prototype explicitly supports 16 components and 5,000 brush marks. Imports exceeding
them fail validation before changing the scene. Reaching the painting cap produces a status
message and preserves existing work. These are experiment limits, not silent data loss.
Extreme brush overlap can still be expensive; a uniform index is not a general solution.

Study format version 2 saves the field, appearance and template-control metadata. Version 1
files migrate their recipe and every brush stamp, initially choosing the sampled backend
and no extra detail. The existing browser storage key is retained for migration. Undo still
removes a whole session stroke; as before, undo history itself is not saved across reload.

Brushes currently belong to the galaxy frame, not to individual components. A moved component
does not carry a nearby painted kernel with it. Component-relative attachment/deformation
belongs to a later sculpting phase.

## Correctness, precision and practical outcome

GPU probes render density into a 24-bit packed readback, without material/color conversion.
The acceptance tolerance is 0.001 absolute density. The recorded default probe's maximum
CPU/GPU difference was 0.0000199; transformed components, filtered detail and indexed ordered
brushes also passed. JavaScript double precision and GPU float arithmetic are not assumed identical.

The 300 ly browser inspection changes the number of detail frequencies from one to six.
Its RGB RMS difference was 0.564 for integrated pigment and 6.430 for section density,
on a 0–255 channel scale. Thus extra frequencies survive actual rendering below a preview
voxel's size, although their appearance is substantially subtler after volume integration.
Screenshots are emitted by the browser test, alongside all existing interaction checks.

The CPU keeps local parameters as doubles and sends normalized local values to GLSL. This
avoids enormous universe coordinates, but does not solve galaxy-to-planet precision. Near
normalized magnitude one, float32 spacing corresponds to about 0.006 ly. Region/system
frames and camera-relative evaluation will be needed well before astronomical-unit detail.
The main world's existing hierarchy and units were not changed.

On the tested Intel UHD 620, sampled rendering is cheaper after baking; direct rendering
avoids a 1–2 second CPU bake during edits but has substantially higher GPU cost. Four-view
and inside/deep cases remain costly. See the measured report rather than inferring a
universal frame rate. CPU submission timings alone badly understate GPU work.

## Research evaluated and next step

- [PBRT's noise and fBm filtering](https://pbr-book.org/3ed-2018/Texture/Noise) supports
  suppressing unresolved frequencies and gradually blending the last octave. Our volume
  also accounts for integration-step spacing; its noise is value noise, not PBRT's Perlin implementation.
- [GPU Gems' volume-rendering chapter](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques)
  supports separating density reconstruction, integration and transfer/material interpretation.
- [Neyret's galaxy research topic](https://evasion.inrialpes.fr/Membres/Fabrice.Neyret/Etudiants/sujetThese2023.html)
  motivates procedural detail organized by large-scale morphology. It is a research proposal,
  not a benchmark proving this browser implementation's performance. The two exact student-topic
  URLs in the supplied discussion could not be fetched during this audit.
- [Don't Splat your Gaussians](https://arcanous98.github.io/projectPages/gaussianVolumes.html)
  demonstrates compact volumetric primitives and analytical transmission. It is promising
  for smooth bulges/halos. Arbitrary noise, ordered clamping/carving and peak contours prevent
  replacing this whole integrator with a simple sum of analytical Gaussian projections.
- Sparse octrees, WebGPU and a universal node graph would add complexity without addressing
  the demonstrated CPU cache stalls or noise-evaluation cost directly. They are deferred.

Recommended sequence: retain the component recipe as authoritative; move preview baking
off the UI thread or onto the GPU; profile/specialize the direct shader and component culling;
then add editable arm curves and region-specific detail. Introduce localized caches only
where measured cost justifies them. Automatic hybrid backend selection can follow once
cache rebuilding and transitions are smooth; this phase deliberately exposes the choice.
