# P00 technical decisions

December 3, 2026. Scope: bounded prototypes and decisions for P01/P04/P05. These experiments do not install a new atlas renderer or label system in the working editor. See [the development plan](plan.md), [fixture contract](../test/atlas-baseline/README.md), and [recorded baseline](baselines/2026-12-03-p00-final/baseline.json).

## Label adaptation — decision for P04

Use a small application-independent retained-candidate solver with a replaceable collision index. Inputs are already projected CSS-pixel anchors, accurate text/glyph bounds, symbol exclusion geometry, stable entity/label IDs, importance, allowed anchors, filters and previous placement. Outputs are placement rectangles and visibility/rejection reasons. The host owns 3D projection, physical depth/attenuation, viewport identity, manual pin constraints, source content and scene history. Controllers continue to come from `libraries/interaction`.

This is informed by an actual offline adapter experiment, not a dismissal of reuse. We pinned MapLibre at commit `5664da207beb111cc55be830206f2852e43c80ea`, audited source imports, erased TypeScript from its collision grid, and ran that grid behind the same candidate/retention policy as an independent flat rectangle scan. The full runtime dependency closure of this **grid adapter** is one module, with no runtime packages; its sole type import is erased. [The import audit and source hashes](../test/atlas-baseline/vendor/maplibre/audit.json) preserve provenance. [GridIndex upstream](https://github.com/maplibre/maplibre-gl-js/blob/5664da207beb111cc55be830206f2852e43c80ea/src/symbol/grid_index.ts) and its [license](../test/atlas-baseline/vendor/maplibre/LICENSE.txt) are retained with the research adapter.

The larger [Placement](https://github.com/maplibre/maplibre-gl-js/blob/5664da207beb111cc55be830206f2852e43c80ea/src/symbol/placement.ts) and [CollisionIndex](https://github.com/maplibre/maplibre-gl-js/blob/5664da207beb111cc55be830206f2852e43c80ea/src/symbol/collision_index.ts) modules directly reference tile extents, symbol buckets, projection/camera machinery and style/elevation utilities. The audit records their direct import boundaries; it does **not** pretend to vendor or quantify their full transitive renderer closure. Adapting those modules would require replacing those contracts. Keep them as design references; do not import the whole renderer into map2 for labels.

The [offline comparison](baselines/2026-12-03-p00-final/experiments.json) uses the same moving-camera frames exported by the main-map fixture. Methods are one right anchor, eight anchors, eight anchors with retained prior placement, and the same retained policy over MapLibre's grid. Importance order and marker obstacles are identical. Every candidate policy obeys viewport bounds and rejects overlaps. Prototype text bounds use measured 12px sans-serif names and conservative 24px marker exclusions; these are not measurements of the production engine's accepted label count.

Candidate choice is lexicographic: reject hard-hidden/out-of-bounds/colliding candidates; order labels by authored importance with stable ID ties; prefer the previous valid anchor; then try the declared anchor order. Report weighted visibility, accepted count, visibility transitions, anchor switches, overlap count and CPU cost independently. Do not combine them into an unexplained score. The retained policy trades a little placement density for fewer anchor changes. The grid and flat retained results must match exactly; adapter speed is measured, not assumed. This fixture is too small to establish the scaling crossover. Start P04 with the independent solver; keep the index interface so MapLibre or another grid can be adopted for larger workloads if measurements justify it.

P04 must add hard class/content filters, selected/high-importance handling, accurate resource metrics, per-view retained state, manual pins and explicit overflow/reveal policies. Selection must not implicitly override a hard-hidden class. Pins are authored constraints; temporal retention is transient. Force relaxation, local optimization, leader lines and curved text remain selectable later strategies, rather than prerequisites for the first useful solver. No prototype or vendor module is imported by the normal editor.

## Channels and ordered transport — decisions for P05/P06/P07

The [numeric experiment](../test/atlas-baseline/experiments.mjs) integrates piecewise-constant emission/absorption with an analytic segment update. Subdivision, vacuum emission and physical-unit conversions are checked. Swapping a dust-only segment and an emitting segment preserves total dust/emission columns but changes visible radiance. Therefore the current integrated density/emission/dust/peak image cannot supply depth-dependent extinction after the fact. This is an oracle for future implementations, not evidence that the current shader implements transport. The optical model follows [GPU Gems chapter 39](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques).

| Material/feature | Required data | Integration/cache consequence |
| --- | --- | --- |
| Legacy pigment | Existing stellar/emission/dust fields and peak convention | Retain legacy interpretation and transfer equations unchanged |
| Column wash | Selected scalar/channel along a ray | Integrate only requested fields; style transfer stays separate from raw pages |
| Peak bands | Maximum of selected field | Distinct projection reducer; cannot label it column density |
| Radiance bands | Accumulated emitted radiance | Requires a declared transport interpretation and coefficient calibration |
| Surface contours | Local implicit field and threshold | Surface/intersection evaluation, rather than contours of an integrated picture |
| Colored emission/extinction | Source fields plus derived `j.rgb` and `sigmaT.rgb` coefficients | Combine overlapping media at each world sample before front-to-back transport |
| Attenuated stars/objects | Transmittance from observer to each object's depth | Bounded depth-aware queries or a depth-resolved cache; a final all-distance opacity is insufficient |

Keep authored phenomena/recipes independent of materials. P05 extends existing `stellar`, `emission`, and `dust` definitions with named phenomena, transforms and explicit physical/calibrated or legacy semantics. Temperature/population/composition fields should be added for a material or authoring need, rather than making every brick an unlimited property bag. Device quality never removes those authored meanings.

Use a material requirements descriptor (semantic channel IDs, units/normalization and precision needs) to request a bounded field layout. Keep current RGBA32F as the compatibility/reference layout. Prototype richer coefficient layouts behind a new evaluator/material version; do not silently reinterpret legacy cached lanes. At 128 slots, a padded 18-voxel RGBA32F atlas payload is about 19.2 MiB; two RGBA16F textures hold eight lanes for the same payload, while two RGBA32F textures double it. These are storage calculations, excluding the node table, CPU copies and images. The half-float probe demonstrates underflow/overflow and relative error; equal byte cost does not establish adequate scientific or artistic fidelity. Float32 remains the numeric reference, and reduced precision requires declared per-channel ranges and error checks in P05.

Cache raw intrinsic fields by recipe/evaluator revision, transform assumptions, footprint/filter and channel layout. Derived coefficients additionally depend on material/calibration; integrated images additionally depend on observer, projection, viewport/quality and transport. Palette-only ink changes should reuse numeric fields; a change to extinction coefficients must rerun transport. Far summaries must report their approximation and cannot stand in for ordered media without an appropriate transport representation.

## Projection — decision for P09

Keep a projection contract that maps world points to viewport coordinates and viewport coordinates to observer rays, including depth/visibility and seam handling. Cartesian perspective/orthographic views remain first-class. Angular frames and an explicit observer are separate from world coordinates and the editing plane.

The bounded [direction experiment](baselines/2026-12-03-p00-final/experiments.json) compares ideal equirectangular round trips with nearest-texel cubemap direction quantization at 256/512 pixels per face, including axes, poles, seams and a face corner. It records direction error and memory, not renderer performance. A 512-face RGBA16F color cubemap alone takes 12 MiB. Multiple observers, depth, transmittance and refinement multiply that cost.

Start with direct projection for points, symbols, labels, grids and picking. Evaluate cached cubemap reprojection for diffuse galaxy media when repeated orientation changes justify it; do not rasterize chart symbols/labels into that low-resolution cache. Observer translation or field/transport changes invalidate the appropriate cubemap; rotation about the same observer can reuse suitable directional content. Direct ray integration remains an alternative for nonlinear views. P09 must compare actual visual seams, adaptive curve subdivision, precision, picking round trips and rendering cost before choosing a default; this numeric probe does not settle those implementation questions.

## First persistence and architecture contracts — decision for P01

| Concern | Chosen boundary |
| --- | --- |
| Persistence | Add an explicit project `atlas` domain with its own `version: 1` only when P01 introduces persisted fields; then advance the world project version and migrate supported older versions |
| Initial records | `atlas.styles` with stable IDs/names, an `atlas.activeStyleId`, ordered `atlas.rules`, and ID-targeted `atlas.entityOverrides`; persist only implemented/validated fields |
| Compatibility | Migrate existing projects to an explicit compatibility style. Missing atlas data in older projects must not change their existing look |
| Shared assets | Style/material records are referenced by stable IDs; later material/observer/composition collections live in the atlas domain with explicit validators |
| Resolution | Built-in defaults, chosen style, ordered matching rules, entity overrides, composition overrides; editing overlays are applied separately |
| Expressions | Typed, bounded expression vocabulary. No arbitrary JS or YAML executable code |
| Units | Distinguish CSS pixels, world lengths, angular sizes and calibrated brightness; unknown measurements remain unknown |
| Mutations | Validated shared transactions and domain revisions; YAML/forms edit the same records and preserve comments/source identity |
| Library extraction | Pure style validation/resolution and candidate placement can become atlas libraries. Workspace integration stays in the host; editing gestures reuse `libraries/interaction` |
| Quality/capabilities | Session/device policy, not a persisted reduction of project feature semantics. No universal hardware/fidelity guarantee from one laptop run |

The exact supported style property set and migration code are P01 work. These decisions define ownership and extension boundaries without adding speculative fields to today's project validator.

## Remaining questions, owners and stopping points

| Question | Owner/stage | Next bounded check |
| --- | --- | --- |
| Label index crossover, shaping and pin interaction | P03/P04 label subsystem | Larger fixtures and real glyph metrics; compare retained policies with the same filters |
| Channel ranges, calibration and packing accuracy | P05 field/material subsystem | Evaluate material-required channels at representative extrema; compare reduced precision to float32 |
| Interior dynamic range, multiple scattering and artistic transfer | P06 material subsystem | Exterior/interior side-by-side modes; ordered analytic oracles for the physical mode |
| Depth-resolved object attenuation | P07 visibility subsystem | Compare depth transmittance storage with bounded object queries, including navigation reveal |
| Nonlinear volume projection and editing | P09 projection subsystem | Actual direct/cubemap rendering, seam/pole picking and translation invalidation |
| Low-capability fallback fidelity | P12 compatibility subsystem | Worker coarse/refining field evaluator with explicit fidelity reporting; validate on additional hardware |

P00 is a bounded decision stage. These owned downstream experiments remain implementation work, rather than reasons to leave P00 indefinitely open.
