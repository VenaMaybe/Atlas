# Editable multiscale galaxy backend

Checkpoint before this work: `064cba0`. This library is attached to Map View, not a
second world or lab application. Existing equations and old project data remain valid.
The implemented API, resource policy and explicit limitations are in [BACKEND.md](BACKEND.md).

## Requirements and decisions

1. Recipes remain authoritative even when a distant object is represented by a tiny
   filtered footprint. Projected images are disposable camera caches, never saved galaxies.
2. Bricks have fixed sample dimensions but variable physical extent. LOD follows projected
   voxel error in perspective and orthographic cameras, not a distance-only cutoff.
3. Groups own transforms. Ordered operators attach to a group, component, or normalized
   curve frame. Group painting remains fixed in that group; curve painting can deform.
4. Density, emission and extinction are separate channels. Seeded noise is specified in
   local physical coordinates and frequency bands. Filtering removes unresolved bands;
   changing cameras does not reseed or move structure. Operators may affect density or
   warp sampling coordinates; future materials can interpret channels independently.
5. All cameras request a shared, bounded working set. Resident data is a cache, not the
   project's size limit. Old and new edit support and ancestor summaries are invalidated.
6. Far contributions retain integrated density/emission through normalized footprints.
   Optional galaxy symbols are a separate overlay and cannot replace that contribution.
7. Editing uses the same channel interpretation and contour material as settled rendering.
   Prefer current coarse data to stale fine data, then refine. No separate direct draft
   shader, edit-only contour disable, or edit-only pixel collapse.
8. Wash fading is optional presentation, disabled by default for the new backend.

## Pipeline

Validated recipe + local transforms -> indexed world contributors -> per-camera footprint
requests -> bounded asynchronous producers -> intrinsic multiresolution pages and moments
-> spatially restricted world-density integration + unresolved channel accumulation
-> one material interpretation -> existing full-resolution map overlays.

Crowded views compose actual shared world-field pages in stable spatial cells.
Individual intrinsic pages remain useful for small scenes and transform reuse;
neither path treats a galaxy as a separate world. Distant outliers do not stretch
nearby cells into a universe-sized volume. Merely adding sparse per-galaxy textures
would still leave expensive per-ray contributor loops.

Group ownership is organizational. Resolved overlapping contributions are summed and
clamped at each spatial sample before material interpretation. Unresolved moments are
an explicitly filtered approximation, not an assertion of exact nonlinear overlap.
Density integrals and emission are accumulated before exposure/pigment; opacity pictures
are never alpha-stacked as a replacement for field composition.

The canonical CPU evaluator remains queryable at arbitrary local coordinates. Samples
are filtered by the physical footprint. Arbitrary authored paint carries information
which must be stored; procedural detail alone cannot reconstruct it. Curve attachment
uses normalized arc length and transported transverse coordinates. Editing curve topology
may change this parameterization; persistent surface-feature bindings are future tooling.

## Rendering and scheduling contract

One host WebGL2 renderer owns all resources. Data textures index arbitrary contributors;
there is no per-project eight-sampler limit. Tile contributor lists retain every accepted
reference. Sparse GPU pages use bounded residency and LRU replacement with protected
in-use pages. Producers run outside input handlers; canceled generations cannot publish.
Physical transforms do not regenerate intrinsic data. View images are revisioned separately.
Restore caller framebuffer, viewport, scissor and clear state after every pass. Context
loss discards GPU data and rebuilds from recipes; disposing a view releases its images,
and disposing the backend releases workers, textures and fences.

Pixel budgets are shared across visible windows. Refinement priority follows visible error
and the active view. A ten-pixel object never requests a whole-galaxy high-resolution volume.
Subpixel footprint filtering preserves integrated signal rather than increasing a minimum
opaque icon size. Camera-inside and orthographic columns are first-class ray cases.

## Evidence guiding this design

- [GigaVoxels / INRIA](https://gigavoxels.inrialpes.fr/): procedural producer callbacks,
  sparse multiresolution bricks and bounded GPU residency.
- [GigaVoxels paper](https://www-sop.inria.fr/reves/Basilic/2009/CNLE09/CNLE09.pdf):
  view-guided production and filtering. This implementation does not copy its CUDA code.
- [EWA Volume Splatting](https://www.cs.umd.edu/~zwicker/publications/EWAVolumeSplatting-VIS01.pdf):
  elliptical reconstruction footprints combined with low-pass filtering.
- [GPU Gems volume rendering](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques):
  separate field channels and transfer functions; sampling-dependent opacity correction.

Research motivates the architecture; performance and numerical claims must come from
the map2 acceptance runs, not from those papers' hardware or examples. No implementation
can represent infinitely small detail in finite memory or exactly integrate unbounded
transparent overlap in constant time. Limits must report unresolved error and queue state.

## Acceptance coverage and further checks

Test deterministic operators, attachment and deformation, legacy equivalence, world units,
LOD seams and interpolation, negative/inside rays, overlap and group ordering, subpixel
energy under translation and distance, bounded memory at 1/8/128/1024 galaxies, camera
and material invalidation, live transforms without rebakes, edit cancellation, persistence,
context recovery and disposal. Measure CPU, GPU and observed completion separately.
Temporary controls live in a `Galaxy Tools Test` editor; final authoring UX is out of scope.
