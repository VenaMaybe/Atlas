# Galaxy dimensions and support

Implemented December 5, 2026, as a renderer/authoring correctness follow-up to P05.
P06 remains the next planned phase.

The old evaluator cropped most analytic shapes at local radius 0.98, faded them
from 0.78, and used horizontal bounds of -1 to +1. Consequently, changing a disk's
radial scale or a ring's radius could move its editing guide beyond all rendered
density. Legacy Gaussians had the same radial crop. Those fixed-size envelopes
are removed from the canonical CPU/worker evaluator and the shared procedural GLSL.

## Dimension semantics

| Shape | Authored controls | Finite support |
| --- | --- | --- |
| Disk | Exponential radial scale length and vertical Gaussian thickness | Radial falloff fades over four to five scale lengths; outer bound is five scale lengths. |
| Ring | Central radius, radial Gaussian width, vertical thickness | Central radius plus five widths and the existing bounded radial perturbation. Radial Gaussian tails fade over four to five widths. |
| Gaussian, bar, void | Independent X/Y/Z Gaussian sigmas | Five sigmas along each local axis; no unit-circle crop, including older `envelope: legacy` data. |
| Spiral | Arm count, winding, width, thickness, **Outer radius** | The optional component-level `radius` is the outer edge. Existing recipes without it use 1. The outer 20% fades smoothly. Winding uses radius-normalized coordinates; width and thickness retain their authored local lengths. |
| Density curve | Point positions, widths and thicknesses | Existing five-sigma segment support follows all point dimensions. Nonzero short chords are retained regardless of absolute length. |
| Paint / field operation | Position and influence radius | Authored influence sphere, transformed by its attachment and containing field groups. |

The remaining five-sigma/five-scale-length rules truncate negligible or fading
analytic tails. They multiply authored dimensions and impose no maximum object
radius. The existing vertical/radial irregularity offsets remain part of the
profile and are included conservatively in support bounds.

Disk density uses `exp(-q) * (0.65 + 0.175*q)`, where `q = radius / radialScale`.
This matches the original disk's interior profile at its default scale of 0.5,
while scaling the complete profile coherently when radial scale changes.

Editing guides show characteristic dimensions: a disk's circle is one falloff
length, a Gaussian guide shows one sigma, and a ring guide shows its central
radius. These are not outer crop boundaries. A spiral now also shows its outer
circle and an X-axis **Outer radius** spatial handle. The same setting is exposed
in the Galaxy editor and the component YAML:

```yaml
radius: 20
```

This is a field on an existing spiral component, alongside `parameters`, not a
standalone document. It participates in shared preview/cancel, undo/redo, YAML
sync, duplication and project save/open. The interaction gallery includes the
radius handle; the construction lab uses the same evaluator and dimension rules.

## Limits and compatibility

- Removed arbitrary dimension/position/scale ceilings from recipe validation,
  spatial handle metadata, curve profile controls and construction forms.
- Removed the 0.24 minimum analytic support height. Bounds use actual profile
  dimensions and the existing warp reach.
- Field bounds use per-axis relative reconstruction padding and include displaced
  shapes without unnecessarily extending their box back to the origin.
- Positive lengths retain a 1e-12 local-unit numerical floor; all values must be
  finite. Negative/zero lengths, invalid transforms and invalid densities still
  fail validation. Strength, channel, resource-count and quality-budget policies
  are unchanged.
- No extra voxel textures or browser assets were introduced. Larger shapes share
  the existing rendering budgets; available detail still depends on those budgets.

Older shapes may visibly expand where the previous crop hid their density. This
is intentional. The deprecated Gaussian `envelope` strings remain accepted and
preserved on import, but no longer restore the old clipping behavior; the Envelope
selector has been removed. The historical fixed-box `densityAt`/`buildDensity`
diagnostic reference is retained for comparison and is not used for editable
component rendering.

## Verification

- `galaxyDimensions.test.js`: large disks, rings, legacy Gaussians and spirals;
  small profiles/chords; transformed and grouped support; worker bricks beyond
  the old radius; finite validation; spiral radius serialization.
- `galaxyAuthoring.test.js` and `.browser.mjs`: dimensions/radius above 10 through
  controllers, real forms, live YAML, spatial handle metadata, undo/redo and reopen.
- `galaxyDimensions.browser.mjs` (also `--firefox`): real GLSL/CPU comparison for
  all four analytic shapes at scales 0.001, 1 and 100, including rotation and
  displacement. Maximum observed density error is about 0.0000031.
- Full unit suite and strict application/interaction/construction-lab JS checks.
- Interaction gallery gestures/history and sparse worker/GPU phenomena checks pass.
  The latter now polls its long GPU suite and allows two minutes per settle for
  cold shader compilation; normalized/calibrated/masked channels, mixed-world
  accumulation, distant summaries and project history/reopen all pass.

Existing contour reconstruction and sparse cache behavior are covered separately
by the [renderer investigation](renderer-investigation.md).
