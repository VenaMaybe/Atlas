# Map2 atlas development plan

Status: P00-P05 complete. P06, material renderers with interior views, is the next implementation entry point. P06-P12 remain planned. See [P05c delivery and usage](p05c-delivery.md).

Renderer follow-up: [December 4 investigation](renderer-investigation.md) reproduces the reported artifacts and records fractional-arm seams, contour/sampling instability, LOD planning limits and motion-preview behavior. Seam-free fractional arm profiles and sampling improvements are implemented; residual tilted-camera contour ripple remains open. The investigation did not rewrite the live scene or advance P06.

Scene authoring follow-up (December 7): new density shapes and operations are independent scene objects, placed at scene root or in the currently entered celestial group. Explicit operation targets are separate from membership. Ordinary groups remain composable with stars and nested groups; old group-owned recipes remain readable for compatibility. Placement now previews screen-relative editing outlines and allows right/left drag sizing, Shift precision and wheel height. See the main [README](../readme.md#map-workspace) and `tests/galaxyOwnership.*` for behavior and acceptance. The wash interpretation is unchanged; this does not implement P06 or procedural individual stars.

Created: December 3, 2026. Planning baseline: the current `map2` source, its existing galaxy backend documentation, the Leuven Star Atlas article, and the user's reference images and annotations.

Build a live, editable 3D atlas for artmaking and worldbuilding. Its working viewport should have the same considered symbols, typography, washes, contours, paths, and legends as its finished compositions. Light and dark are coordinated presentations of the same atlas. Exterior galaxy views and views from an observer inside a galaxy are equally important.

This file is the continuing implementation reference. Features below are planned unless explicitly identified as existing. User requirements are settled direction; proposed schemas, module names, algorithms, and phase boundaries can be refined through the specified experiments. Implementation was authorized on December 3, 2026.

Controller interaction requirement (December 4, 2026): every editable controller parameter must have an accessible visual handle. Geometric dimensions drag along their displayed spatial guides, including component rotation and scale. Ring width and thickness extend from its radius/orientation point; axes viewed end-on stay at their true projected endpoints, without automatic relocation. Orbit or switch views to edit a collapsed axis. Nonspatial values (density strength, weights, arm count, winding, operation amount) use attached channel rails and drag along those rails. Arbitrary right/up diagonal scalar mapping is rejected and must not be introduced. Demo and atlas share the same guide-based drag implementation; perpendicular motion contributes zero.

The delivery sequence is summarized here; detailed substeps and completion criteria are in section 14.

| Stage | Result |
| --- | --- |
| P00 | Reproducible visual/performance fixtures and bounded architecture experiments |
| P01 | Shared atlas schema, styles, rules and persistence |
| P02 | Synchronized YAML targets and options windows |
| P03 | Symbols, sizing choices, typography and initial legend keys |
| P04 | Label filters, importance, stable placement and manual control |
| P05 | Editable galaxy phenomena, richer channels and local authoring tools |
| P06 | Configurable galaxy materials with exterior and interior acceptance |
| P07 | Depth, attenuation, ordering and navigation/reveal settings |
| P08 | Shared curve tools and authored styled paths |
| P09 | Observers, coordinate frames, sky projections and grids |
| P10 | Planar, spherical and volumetric regions |
| P11 | Saved compositions, indexes, legends and export |
| P12 | Hardware capability coverage, compatibility rendering and hardening |

## Visual references

All six user-provided images are saved in their original chat order in the [reference gallery](references/README.md). The gallery embeds each image and records its role in development. All references work offline; file dimensions and SHA-256 hashes are recorded in [manifest.json](references/manifest.json).

| Reference | Visual guidance | File status |
| --- | --- | --- |
| [R01 Star chart key](references/README.md#r01-star-chart-key) | Light palette, semantic icons, coordinate lines and pale Milky Way wash | User-provided image saved |
| [R02 Overview and finder charts](references/README.md#r02-overview-and-finder-charts) | Overview/detail hierarchy, circular fields, compact labels and legends | User-provided image saved |
| [R03 Field of view rings](references/README.md#r03-field-of-view-rings) | Angular scale, field overlays, crisp star sizing and fine grid strokes | User-provided image saved |
| [R04 Millennium atlas scan](references/README.md#r04-millennium-atlas-scan) | Monochrome typography, symbol detail, technical annotations and page composition | User-provided image saved |
| [R05 Leuven page 272](references/README.md#r05-leuven-page-272) | Projected contour bands, nebula outlines, restrained fills and object keys | User-provided image saved |
| [R06 Northern hemisphere dark mode](references/README.md#r06-northern-hemisphere-dark-mode) | Dark palette, Bayer reference key, star/object icons and angular grid | User-provided image saved at received chat resolution |

## 1. Requirements from the annotations

| Requirement | Development consequence | Primary stages |
| --- | --- | --- |
| Render hand-built galaxies using the contour approach. :codex-annotation{index="1"} | Project the authored 3D fields into camera-dependent scalar images and derive contour artwork from them. No photograph becomes the authoritative galaxy. | P05, P06 |
| Treat the dark reference as dark mode; study its Bayer key and icons. :codex-annotation{index="2"} | Share symbol semantics between light and dark palettes. Include designation typography, symbol keys, and configurable explanatory legends. Decorative styling is optional. | P03, P11 |
| Use presentations over the same scene. :codex-annotation{index="3"} | Reference reusable style presets from views and compositions; switching style does not duplicate or reposition objects. | P01, P02 |
| Consolidate scattered appearance controls. :codex-annotation{index="4"} | Add a typed style resolver and resource registry, then migrate existing factories and uniforms behind adapters. | P01, P03, P06 |
| Support scientific and artistic size choices. :codex-annotation{index="5"} | Offer uniform, physical, luminosity, observer brightness, authored, and blended symbol policies, with explicit unknown-data behavior. | P03 |
| Research label algorithms. :codex-annotation{index="6"} | Compare candidate placement, retained placement, local optimization, and force-based alternatives using the same moving-camera fixtures. | P00, P04 |
| Choose label types and importance. :codex-annotation{index="7"} | Separate label content, filtering, importance, placement, and visibility. Allow class rules and per-object overrides. | P01, P04 |
| Consider adapting MapLibre as with the workspace library. :codex-annotation{index="8"} | Audit reusable algorithms and dependencies, prototype an adapter, and decide between extracted code and an independent implementation using measured results. | P00, P04 |
| Expose artistic effects as atlas style settings. :codex-annotation{index="9"} | Put wash, band, boundary, pigment, and paper controls in named material assets, editable through YAML and forms. | P02, P06 |
| Support alternative contour methods and prioritize looking outward from inside a galaxy. :codex-annotation{index="10"} | Implement distinct rendering interpretations over shared fields. Interior perspective fixtures are required from the first galaxy material milestone. | P00, P05, P06, P09 |
| Define a galaxy using editable local parametric phenomena. :codex-annotation{index="11"} | Extend the existing field recipe with explicit phenomena, channel meanings, local transforms, operators, and authoring tools. Renderers consume these definitions. | P05, P06 |
| Edit object style, material, and render configuration in YAML and options windows. :codex-annotation{index="12"} | Add document targets to the YAML editor and form editors over the same validated transactions. Retain the existing scene outline. | P02 |
| Support planar, spherical, and volumetric regions. :codex-annotation{index="13"} | Model these as different geometry variants with appropriate frames and edit tools; provide style options for each. | P08, P09, P10 |
| Expand coordinate grids and sky projections. :codex-annotation{index="14"} | Add observer records, coordinate frames, projection adapters, and separately styled Cartesian/angular grids. | P09 |
| Configure drawing order, obscuration, and navigational clarity. :codex-annotation{index="15"} | Separate opaque depth, volume attenuation, cartographic ordering, label visibility, and editing overlays. Save navigation and composition configurations. | P07 |
| Use render options to support diverse hardware without restricting the authored feature model. :codex-annotation{index="16"} | Keep project semantics independent of backend capability. Provide quality budgets, explicit substitutes, cached refinement, and a compatibility path. | All stages, P12 |

## 2. Existing foundation and gaps

The main map and the galaxy lab have different rendering paths. Extend the current main-map sparse backend; use the lab as a reference and comparison environment. Some older paragraphs in `readme.md` describe superseded fixed-volume limits; consult the current implementation and [BACKEND.md](../libraries/galaxy/BACKEND.md) before choosing contracts.

| Area | Existing implementation | Required extension |
| --- | --- | --- |
| Workspace | Independent cameras and editor lifecycles over shared application state; generic area library. | New editor registrations and view configuration. No workspace rewrite. |
| GPU ownership | One renderer, offscreen draw/copy to view canvases, invalidation and context recovery in [mapRendering.js](../scripts/mapRendering.js). | Explicit pass dependencies, projection adapters, composition-aware caches, capability selection. |
| Scene | Version 5 projects with an atlas v1 style domain, stable entity IDs, typed bodies/groups, tags, coordinate spaces, provenance. | Additional materials, observers, annotations, paths, regions, and compositions. |
| History | Bounded project snapshots and transactional commands. | Include authored presentation records; measure snapshot costs as recipes/documents grow. |
| YAML | Shared scene-outline document, source-aware identity tracking, invalid-draft protection. | Multiple typed document targets with comment-preserving updates and conflict handling. |
| Symbols | Per-object geometry/materials, screen-size adjustment, several marker shapes. | Resolved style rules, richer glyphs, size policies, batching, common render/pick metrics. |
| Names | Textures and per-camera projection; one right-side candidate, approximate collision width, selected-first rejection pass. | Accurate metrics, filters, priorities, multiple anchors, retained placement, pins, line/region labels. |
| Galaxies | Sparse multiscale caches, shared world contributions, operators, field groups, editable curves, seeded detail. | Richer authored phenomena and channel semantics, authoring interface, material families, richer per-view integration. |
| Field channels | `stellar`, `emission`, and `dust` already exist in [operators.js](../libraries/galaxy/operators.js). | Independent phenomenon sources, optional population/color information, explicit normalization/units, transport interpretation. |
| Material | Accumulated scalar channels, contours based on ray peak density, one main-map ink color, image-coordinate grain. | Configurable contour sources and palettes, stable pigment structure, paper controls, ordered transport when requested. |
| Interior rendering | Perspective rays can start inside volume support; existing inside-navigation checks. | Purposeful interior appearance and meaningful obscuration; interior sky navigation and angular charts. |
| Quality | Shared pixel/cache/sample budgets, presets and timings. | Separate artistic intent, capability, and numerical quality; active-view scheduling, compatibility backend, measured profiles. |

Current project validation reconstructs a whitelist of fields. Adding an arbitrary JSON/YAML property does not make it persistent. Every new record needs validation, serialization, migration, notifications, and history integration. `worldStore.restoreSnapshot` also explicitly compares project metadata; atlas-only changes need their own revision notifications.

Preserve user comments in code and documents. Do not edit `readme2useful.md`, whose instructions explicitly prohibit changes. Preserve the scene outline's current meaning and existing coordinate/membership distinctions.

## 3. Architecture boundaries

### 3.1 Separate authored data from derived display

| Domain | Examples | Ownership and persistence |
| --- | --- | --- |
| World | Bodies, group membership, positions, measurements, provenance | Project records, saved and undoable |
| Galaxy definitions | Components, local frames, operators, channel sources, seeds | Owning celestial group's recipe, saved and undoable |
| Atlas assets | Symbol definitions, palettes, style rules, materials, label policies | Project asset library, saved and undoable |
| Atlas annotations | Paths, regions, designations, standalone text, pins | Project records with stable references, saved and undoable |
| Observation | Observer position/anchor, orientation frame, optional epoch and photometric assumptions | Reusable project observer records |
| Composition | Camera/projection, observer, atlas preset, filters, legend layout, local overrides | Named project composition, saved and undoable |
| Workspace | Open editors, unsaved camera navigation, selected document target | Local layout/session; explicitly capture into a composition when wanted |
| Device quality | Sampling, cache sizes, backend, concurrency, target latency | Session/device preference; export can record its chosen quality recipe |
| Caches | GPU pages, projected channel images, glyph atlases, collision indexes, final view images | Disposable, revisioned, never authoritative project geometry |

Authored render intent includes the rendering method, contour source, transfer functions, exposure/tone mapping, and visibility conventions. Device quality determines how accurately and quickly that intent is evaluated. A lower hardware preset must not silently change the chosen palette, object importance, artistic exposure, or size meaning.

### 3.2 Proposed data flow

```mermaid
flowchart TD
    W[World and galaxy recipes] --> E[Spatial and field evaluation]
    A[Atlas assets and rules] --> S[Style resolution]
    O[Observer and composition] --> P[Projection and ray generation]
    E --> V[Per view features and volume integration]
    S --> V
    P --> V
    Q[Capability and quality budgets] --> V
    V --> I[Wash and contour artwork]
    V --> G[Symbols paths regions and depth]
    V --> L[Label content and layout]
    G --> L
    I --> C[Compositor]
    G --> C
    L --> C
    C --> D[Display or export]
    U[Editing overlays and picking] --> D
```

The volume integration contract must allow different renderers to request different outputs. A plain integrated column image is sufficient for some contour styles. Depth-aware obscuration requires more information and cannot be reconstructed from one final alpha image.

### 3.3 Proposed modules

Names are provisional; add modules as stages need them rather than generating empty scaffolding.

| Module family | Responsibility |
| --- | --- |
| `libraries/atlas/schema`, `styles`, `rules`, `assets` | Renderer-independent validation, presets, deterministic resolution, symbol/material registries |
| `libraries/atlas/labels` | Content descriptors, text metrics, candidate placement, retained state, obstacle index |
| `libraries/atlas/projection` | World/screen/direction transforms, rays, clipping and seams for each projection |
| `libraries/atlas/geometry` | Shared curve, region-boundary, tessellation and hit-test utilities |
| `libraries/galaxy/*` | Extend existing recipe evaluation, operators, support bounds, producers, LOD and field caches |
| `scripts/atlasScene`, `atlasRendering` | Host scene/style/observer adapters and pass scheduling using the existing GPU owner |
| `scripts/atlasCommands`, `atlasDocuments` | Undoable application edits and typed YAML document sessions |
| `scripts/atlasStyleEditor`, `labelEditor`, `galaxyEditor`, `observerEditor` | Workspace forms and tools; no independent copies of project state |

Keep the existing no-build ES module and strict JS/JSDoc approach initially. A new dependency or build pipeline should solve a demonstrated problem. The workspace library stays application-agnostic; atlas behavior belongs to the host or atlas library.

### 3.4 Revisions and invalidation

Track revisions for world transforms, field content, material interpretation, text content/metrics, style rules, projection/observer, label layout, and device quality.

- A palette change updates compositing and appropriate ink resources, without rebaking intrinsic density.
- A camera change updates projection/integration/layout but reuses suitable intrinsic pages.
- A material coefficient change may require transport integration even when raw density is unchanged.
- A local field edit invalidates old and new support and affected ancestor summaries; it must not leave stale fine pages authoritative.
- A font change invalidates metrics, glyph resources, collision layout and legends together.
- A selection change updates highlights and any explicitly selection-dependent label policy.
- Each asynchronous request carries the relevant revision tuple; canceled or superseded work cannot publish into a newer state.

Reuse unchanged final images and stop fade/refinement work at completion. The current CPU loop also calls scene preparation while GPU draws may be idle; add revision checks around expensive future layout work.

## 4. Style assets and resolution

Visual targets: [R01 light atlas](references/01-star-chart-key.png) and [R06 dark atlas](references/06-northern-hemisphere-dark.png). Preserve shared meaning while coordinating paper, ink and label colors.

### 4.1 Asset types

Use stable IDs for palettes, typography sets, symbol definitions, stroke definitions, volume materials, label policies, layer definitions, legend templates, and named atlas presets. Share assets by reference; editing a shared asset deliberately updates its users. Provide an explicit duplicate/local override action.

Support readable light and dark palette variants of one preset. Shape, meaning, label content, and importance stay consistent unless explicitly overridden. Atlas palette switching remains independent of UI chrome.

### 4.2 Rule precedence

Resolve each property in a documented order:

1. Built-in compatibility defaults.
2. Selected atlas preset and palette variant.
3. Ordered rules matching kind, type, tags, layer, or an explicit named collection.
4. Entity/component assigned style and authored property overrides.
5. Composition-local overrides and filters.
6. Temporary editing overlays, applied separately from the saved artwork.

Later matching rules override earlier matching rules. Avoid hidden CSS-like specificity. A rule can explicitly include descendants; group membership must not automatically imply coordinate movement or recursive style inheritance. Missing means inherit; `null` is allowed only where the schema defines a meaningful reset. Rule arrays use stable IDs; arrays replace by default unless a field explicitly supports an ordered patch.

A Style Inspector explains the resolved value and its origin. Expressions use a bounded typed expression vocabulary, never arbitrary JavaScript evaluation. Separate static rule matching from camera-dependent evaluation. Validate field names, units, references, cycles, ranges and resource limits before publication.

### 4.3 Independent controls

Keep these axes separate:

- Geometry and world scale.
- Symbol size and orientation policy.
- Physical color versus cartographic color.
- Label content, importance, density policy, and placement.
- Volume interpretation, contour source, and wash/paper effects.
- Depth/attenuation and cartographic draw order.
- Numerical quality and hardware backend.

This permits, for example, a physically sized body with an always-readable name, or a schematic galaxy symbol plus a real spatial wash.

## 5. YAML and form editing

Extend the YAML window with document targets: Scene outline, Atlas preset, Palette, Material, Selected object presentation, Label policy, Galaxy definition/component, Path/Region, Observer, and Composition. A window can follow selection or stay pinned to a target. Split windows editing the same target share its document session.

Use one validated model and the same command path for YAML and forms. Form changes patch the YAML syntax tree so comments and unaffected formatting survive. Reuse the existing `yaml` package's document facilities and Ace integration; do not replace the `Locations` outline with a mixed-purpose schema.

Document sessions need target ID, schema version, base revision, source text/AST, validation diagnostics and dirty state. Parse and validate atomically. Keep the last valid result visible. For a stale draft, merge nonconflicting paths or show a focused conflict; never let a form control silently overwrite an uncommitted draft.

The existing scene document installs a global history hook that blocks edits while its draft is incomplete. Introduce domain-aware transaction checks deliberately: preserve protection for scene mutations, while a separate invalid style draft need only block edits that would overwrite that target. Test this interaction before relaxing any existing guard. Project switching, deletion, undo and saving must explicitly resolve or preserve drafts; invalid drafts must not silently disappear or enter the validated project as valid configuration.

Illustrative future syntax, not supported by today's parser:

```yaml
schemaVersion: 1
id: atlas-main
palette: paper-light
rules:
  - id: stars
    match:
      kind: celestialObject
      type: star
    symbol:
      asset: star-disk
      size:
        mode: authored
        diameterPx: 4
        minPx: 1
        maxPx: 14
    labels:
      content: [properName, bayerDesignation]
      priority: 50
      placement: around-object
      visibility: declutter
materials:
  galaxyWash:
    renderer: projected-contours
    contourSource: stellar-column
    levels: [0.08, 0.18, 0.36, 0.64]
    palette: galaxy-blue
    washOpacity: 0.35
    edgeDarkening: 0.12
```

Values in an illustrative normalized contour scale are artistic choices, not physical calibration. Final units and schema names are decided in P01/P05. Separate quality documents specify sample/cache/pixel budgets; an object may request a quality priority, but cannot independently allocate unlimited resources.

Forms expose presets and common settings first, with advanced fields and the YAML target accessible. Shader code, GPU addresses and cache machinery stay out of ordinary authoring controls.

## 6. Stars symbols typography and legends

Visual targets: [R01 semantic key](references/01-star-chart-key.png), [R03 star size hierarchy](references/03-field-of-view-rings.png), and [R06 icons and Bayer key](references/06-northern-hemisphere-dark.png). [R04 Millennium chart 200](references/04-millennium-atlas-scan.png) supplies the monochrome symbol, designation and technical annotation reference.

### 6.1 Symbol representation

Support disks, outlined disks, rings, ellipses, crosses, diamonds, triangles, variable/multiple-star conventions, and optional decorative star glyphs. Implement simple shapes analytically or with shared geometry; use vector-authored assets and distance-field/texture atlases where appropriate. Keep an inspectable source definition for future export and legends.

Symbol style includes fill, outline, halo, rotation basis, physical/screen sizing, anchor, opacity, and overlap policy. A galaxy ellipse can follow its projected spatial orientation. Small shapes need antialiasing and minimum readable stroke control. Batch symbols without losing entity IDs, selection mappings or individual style overrides. Derive visible bounds, collision obstacles, and pick tolerances from common metrics; tiny physical objects retain explicit selection aids.

### 6.2 Size and color policies

Provide uniform screen size, physical diameter, logarithmic blend, intrinsic luminosity, apparent brightness from a chosen observer, and authored size/expression. Include clamps, transfer curves and missing-data behavior. Offer physical temperature/population color and arbitrary palette-based color independently.

An astronomical brightness mode requires explicit band/calibration and optional extinction assumptions. Existing bolometric `luminosityW` alone does not define visual magnitude. Unknown values remain unknown and receive a declared schematic fallback. The navigation camera can follow an observer or move independently; choose this behavior explicitly.

### 6.3 Text and keys

Keep display name, proper name, Bayer/Flamsteed designation, catalog IDs, coordinate/distance measurements, region text and free annotations as distinct content sources. Add structured metadata only where needed, preserving original catalog provenance. Do not fabricate Bayer assignments from a generic importance ordering. Provide optional authored designation systems for fictional worlds, scoped to a defined region/observer convention.

Use a shared font registry with reliable Greek glyphs, symbols, fallback behavior and accurate shaping/measurement. Start with the present canvas text path behind a metrics interface; evaluate a shared glyph atlas/MSDF path when scale or curved text warrants it. Font readiness is an explicit revision event.

Generate keys and legends from the same symbol, size and stroke definitions as the map. Include magnitude/size scales, object-type keys, line keys, and an optional Bayer Greek-letter/reference panel. A designation reference panel explains a notation system; it is distinct from an index of actual designated objects. A dark palette must preserve legibility and semantic distinctions.

## 7. Label content filtering and placement

Visual targets: [R02 overview and circular finder charts](references/02-overview-and-finder-charts.png), [R05 dense labels](references/05-leuven-page-272.png), [R04 technical annotations](references/04-millennium-atlas-scan.png), and [R06 designation hierarchy](references/06-northern-hemisphere-dark.png). Compare moving-camera readability as well as static placement.

### 7.1 Author controls

Offer filters by label content type, object type, tags, layer/collection, projected size, distance/scale interval, selected/focused status, and authored importance. Support alternate display text, multiple lines, maximum length, font class, halo, and leader-line style.

Maintain separate policies for object visibility, symbol visibility and label visibility. For labels, support auto/declutter, prefer-visible, force-visible, hidden, selected-only and authored pins. Hard hidden stays hidden when selected unless the user explicitly enables an editing reveal mode. Force-visible may overlap; the interface must make that consequence clear. Importance helps allocation but does not silently bypass hard filters.

Store object-level placement preferences, world-anchored free text, and composition-specific screen placement separately. Pins constrain the solver and need a declared collision policy. Resolve collisions across all participating label classes and legends, not independently per class unless an explicit collision group requests it.

### 7.2 Algorithm research and proposed first implementation

MapLibre demonstrates variable anchor placement and retains placement/opacity state. Its implementation also depends on geographic tile, bucket, projection and style infrastructure. Adaptation is plausible, but it requires an explicit boundary around projected features rather than importing its geographic assumptions. [Variable anchors](https://maplibre.org/maplibre-gl-js/docs/examples/variable-label-placement/), [placement source](https://github.com/maplibre/maplibre-gl-js/blob/main/src/symbol/placement.ts)

| Candidate | What to evaluate | Intended role |
| --- | --- | --- |
| Priority-ordered discrete candidates with a screen spatial index | Coverage, conflict count, stable IDs, CPU cost, candidate switching | Initial baseline |
| Extracted/adapted MapLibre placement utilities | Dependency closure, arbitrary projected coordinates, retained state, maintenance cost | Reuse candidate; compare against baseline |
| Bounded local search or conflict-graph optimization | Additional useful labels per millisecond and movement stability | Optional refinement |
| Force-based placement with leader lines | Label drift, convergence, crossing leaders, stability during camera motion | Optional callout layout |
| More expensive static optimization | Quality at a fixed composition and repeatability | Explicit compose/refine command |

The dynamic force-based thesis is relevant evidence for an alternative, not a performance guarantee for map2. [Ekman, Force-Based Label Placement for Dynamic Data](https://publications.lib.chalmers.se/records/fulltext/256043/256043.pdf)

Proposed baseline pipeline:

1. Produce stable label descriptors and apply hard content filters.
2. Project anchors with the view's projection adapter; determine depth/attenuation eligibility.
3. Measure actual text and symbol bounds; reserve important symbols, paths, pins and legend panels as obstacles.
4. Order by explicit priority, temporary selection preference, and stable ID tie-break.
5. Try retained placement, then ordered alternative anchors. Score overlap, anchor distance, leader crossings and changes from prior placement.
6. Hide or explicitly overlap when policy requires it; do not move the world anchor.
7. Apply hysteresis and bounded transitions. Keep transitioning labels in collision accounting until safe to release them.
8. Publish layout only for its view/content revision. Stop updating once stable.

Metrics: visible priority-weighted coverage, unwanted overlaps, leader crossings, anchor switches per second, motion relative to projected anchors, CPU median/p95, allocation rate and input-to-image latency. Record a chosen objective and comparison results before selecting a more complicated algorithm.

For line labels, compare projected arc length, curvature, repeat spacing and upright orientation. For region labels, find usable interior space in the projected visible region. Do not jump directly from point labels to a universal solver.

If reusing MapLibre code, pin the exact revision, retain required notices and document modifications. The upstream license permits modification subject to its conditions; extracted dependencies need their own audit. [MapLibre license](https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/LICENSE.txt)

## 8. Galaxy definitions and authoring

### 8.0 Existing-shape exposure: investigation and scope (December 4, 2026)

The immediate authoring task is to expose the existing galaxy internals, not introduce
new ways of constructing galaxies. This subsection records the investigation and the
required implementation contract; the child-object/Add/controller integration described
here is not implemented yet. The richer phenomena in 8.1 and P05 remain separate work.
No field equation, composition rule, or rendering change is needed for this exposure.

Current sources of truth:

| Existing record | Actual definition | Exposure requirement |
| --- | --- | --- |
| Gaussian | `libraries/galaxy/field.js`: three sigma dimensions, density and transform | Independently selectable concentration/bulge child; bars and subtractive concentrations are existing Gaussian presets, not new shape kinds |
| Disk | Exponential radial profile and Gaussian vertical profile | Disk child with radial scale, thickness, density and transform |
| Spiral | One analytical equation with arm count, winding, width and thickness | One spiral child with its existing parameters; its arms are not currently independent curves |
| Ring | Gaussian radial band and vertical thickness | Ring child with radius, width, thickness, density and transform |
| Density curve | `libraries/galaxy/curve.js`: open/closed uniform Catmull–Rom, per-point position/width/thickness/strength | Curve child and its editable control points; retain the canonical six-chord definition and within-curve maximum |
| Field groups/operators | `libraries/galaxy/operators.js`: nested transforms and existing add/carve/noise/warp records, with group/component/curve ownership | Expose existing groups and operations with their current owner and ordered evaluation, rather than replacing them with new generators |
| Legacy painting | Ordered root-level `field.edits` stamps | Preserve order, clamping and root-space attachment; an editable paint collection may expose existing stamps without inventing curve attachment or per-stroke identity absent from the saved data |

`templateGalaxy()` currently creates **Bulge + Disk + Arms**. Arms is a single
three-arm analytical spiral; the default template contains no density curves.
The lab's explicit spiral-to-curves conversion is approximate and must not run as
part of exposure, project loading, or selecting a spiral. Existing curve recipes
must remain curves. Seeds, modulation, enabled flags, envelope variants, negative
strengths and transforms must survive unchanged.

Today these are identified recipe records under `celestialGroup.galaxy`, not
independent scene children. Component IDs are unique only within a galaxy. Main
map `worldStore.getEntity/getChildren`, scene selection, movement, hierarchy/YAML
and the nine-item Add palette currently address celestial groups/bodies, not these
records. Main-map editing of the recipe is currently through Render Debug's JSON
input. The lab has component construction/inspectors and some library controllers,
but retains its own plane-drag and editing orchestration. Simply copying that UI
would not complete the main-map integration or the shared-controller requirement.

Required implementation:

1. Give each shape a stable scene-child identity under its owning Galaxy group,
   including existing imported/template shapes. Keep one authoritative definition
   per shape; do not maintain independently editable copies in scene children and
   `galaxy.field.components`. Resolve recipe-local IDs with their galaxy owner;
   equal names such as `Bulge` in two galaxies must not collide. Curve points are
   currently index-addressed, so topology edits must remap selection/handles safely.
2. Connect those child targets to shared selection, hierarchy, inspector/YAML,
   placement, transforms, duplication/deletion, save/open and undo. Derive the
   existing evaluation recipe from the authored object model or provide explicit
   reference-backed child targets; the representation must not leave the shapes
   hidden behind a separate, disconnected component list. Decide and document the
   persistence/migration contract before changing project validation.
3. Add the **existing** shape types/presets to the main Add panel with an explicit
   galaxy/group owner. Adding within that owner creates a child contribution in
   the shared scene, not another galaxy/world. A Galaxy template instantiates its
   existing children; it does not remain an opaque alternate construction system.
4. Route all interactive value edits through `libraries/interaction`: point/plane
   and stem dragging, curve/channel controllers, ring rim controller, scalar and
   composite transactions. Add reusable ellipsoid-dimension, disk-profile and
   analytical-spiral parameter controllers as needed; they expose the current
   equations. Galaxy bindings own units, local transforms, validation and history,
   while the library owns gesture/controller behavior. Preserve Ctrl direct drag,
   Ctrl-scroll viewing depth, Shift fine control and existing cancellation behavior.
5. Preserve galaxy rotation/physical scale and nested field-group transforms
   exactly once. Organizational membership is not itself another mathematical
   transform. Moving the galaxy moves its shapes together without moving unrelated
   authored stars; editing one child changes only its intended contribution.

Acceptance is unchanged canonical density/channel probes before and after exposure,
including transformed/nested components, subtractive fields, within-curve maximum,
ordered sculpt operations and existing attachment frames. Also check two galaxies
with equal local component IDs, Add ownership, cross-view selection, controller
preview/cancel/undo, topology selection, save/reload and legacy project migration.
These authoring checks do not require a rendering redesign or new galaxy generators.

### 8.1 Extend the current recipe

The current version 2 recipe already contains field groups, transformed components, local/curve operators, stellar/emission/dust channels, and a global emissivity multiplier. Build on these. A richer galaxy definition should describe where different phenomena exist, how they are generated, and what their parameters mean; material assets decide how to depict them.

| Phenomenon | Initial authored representation | Possible interpretation |
| --- | --- | --- |
| Stellar distribution | Bulge, disk, halo, arms, rings, clusters and custom curves | Density contours, unresolved light, population-dependent color |
| Emitting gas/nebula | Independent shaped sources and operators | Emission wash, contour regions, optional spectral/color bands |
| Dust | Independent lanes, clouds and carving/modulation operators | Dark cartographic features or extinction along the observer ray |
| Stellar populations | Optional mixtures attached to components or spatial fields | Warm/cool distributions, luminosity proxies, later age/metallicity metadata |
| Authored structure | Local masks, painted adjustments, warps, exclusions and boundaries | Directed art control with persistent spatial ownership |
| Placed individual objects | Existing world bodies/groups and explicitly generated instances | Symbols, physical bodies, labels and photometric points |

Cold/hot gas, molecular clouds, star-formation indicators and further worldbuilding fields belong in an extensible channel/attribute vocabulary. Add evaluators when they have a concrete authoring or rendering use, rather than allocating a GPU channel for every possible measurement.

Keep density, emissivity, extinction coefficient and population/color proxies semantically distinct. Legacy normalized density remains a valid artistic field. A calibrated mode needs explicit units and conversion coefficients; migration must not relabel arbitrary legacy density as measured mass density. Temperature, age and metallicity are optional facts or authored parameters, not facts inferred from the chosen ink color.

### 8.2 Component model and transforms

Evolve toward components with stable identity, phenomenon/channel bindings, geometry/generator, local transform, seed, profile, enable state, material reference and ordered operators. A nebula must be authorable independently of the stellar-density field; the existing emission multiplier alone cannot express that.

Use group/component/curve coordinate ownership already present in the library. Expose shape objects under their scene Galaxy group as specified in 8.0; represent evaluation scopes and organizational membership explicitly so their transforms are not applied twice. A curve may carry width, thickness, strength and population profiles. Clearly distinguish physical local lengths from normalized curve coordinates.

Provide hierarchy, add/duplicate/reorder, transforms, editable control points, parameter controls, channel preview, and scoped painting. Use the interaction library controllers and shared movement/selection transactions, with child/component targets identified by owner galaxy plus stable component identity. A drag previews the evaluated result and commits one undoable edit. Cancellation restores the same recipe and selections.

Preserve bounded old/new support for edits. Warps need conservative support expansion. Curve topology changes can invalidate normalized attachments; show the affected binding policy and provide a deliberate rebind/bake operation rather than silently relocating authored features.

### 8.3 Composition semantics

Specify evaluation order: generator/profile, local modulation, scoped operators, parent composition, root operations. Expose add/subtract/mask/max only with defined order and channel-specific behavior. Preserve existing recipe semantics through a compatibility evaluator.

Resolve a critical distinction before implementing the new model:

- Legacy cartographic stellar density currently uses clamped composition. Keep that result for old definitions.
- Physically interpreted emission and extinction normally add as coefficients; arbitrary saturation changes the phenomenon.
- Artistic masks, clamping and color overrides remain available but are explicit operations, not accidental consequences of texture packing.

Phenomena may share spatial acceleration and cached samples without being collapsed into one meaningless scalar. Channel layouts are versioned, and material/channel dependencies determine which data are produced. Evaluate the memory and producer cost before adding packed textures or separate atlases. Do not force every camera to request every channel at the finest level.

### 8.4 Generation and individual stars

Optional scatter/generation tools must be deterministic in local space, with saved seed, generator version and spatial settings. Stable generated IDs must survive camera changes and LOD. Provide a way to promote an instance to an editable object while preserving its provenance and exclusions.

Do not automatically create a fictitious star cloud as a side effect of rendering a density field. Keep placed objects and unresolved field light separate. If a physical mode includes both, specify how represented stellar energy is partitioned to avoid double counting. This can begin as an explicit authoring convention before implementing statistical population synthesis.

## 9. Galaxy rendering outside and inside

Primary visual target: [R05 Leuven page 272](references/05-leuven-page-272.png), especially pale Milky Way bands under sharp symbols and separate nebula outlines. [R01](references/01-star-chart-key.png) provides a second wash/grid comparison. These sky charts depict a view outward from an observer; the authored 3D field must produce equivalent directional structure from an interior observer.

### 9.1 Contours from authored fields

For a hand-built galaxy, replace the article's processed image input with a projected image evaluated from the recipe. Derive contour bands from that image and composite them with wash and ink. The galaxy stays three dimensional; moving the observer recomputes the projection. A two dimensional outline or sky photograph cannot recover an arbitrary three dimensional field. The article provides a visual precedent for contour artwork, not the missing 3D data. [Leuven Star Atlas](https://papics.eu/2017/06/the-leuven-star-atlas-making-a-publication-quality-stellar-atlas-from-scratch/)

Offer material methods over the same definitions:

| Method | Configurable input | Intended use |
| --- | --- | --- |
| Continuous wash | Integrated channel or transported radiance | Soft galaxy/nebula presence |
| Projected contour bands | Column density, integrated emission, transported radiance, or another declared scalar | Atlas-like broad color levels |
| Projected contour lines | The same scalar choices and explicit thresholds | Crisp boundaries, with optional wash beneath |
| Peak-density contours | Maximum along the ray | Structural/density emphasis; retained as an option |
| Spatial isosurfaces/slices | Local field value and threshold | 3D boundaries, cross-sections and technical views |
| Emission and absorption | Emission/extinction interpreted in ray order | Interior sky structure and depth-aware obscuration |
| Hybrid | Explicit combination of selected outputs | Styled radiance with atlas contours and independent ink symbols |

An isosurface is a surface of local density; a projected column contour is a boundary of a view-dependent integral. Keep their names and settings distinct. Substantial isosurface extraction is a later P06 increment, using the same authoritative fields.

### 9.2 Material controls

Expose renderer method, channel mappings, transfer curves, fixed contour levels, outline width, band fill, blend/opacity, palette, exposure, contrast and optional tone mapping. Add separate controls for pigment variation, edge darkening, boundary irregularity, pooling approximation, paper grain, and physical versus artistic dust behavior.

Anchor spatial pigment variation in the appropriate object/field coordinates. Treat paper texture as a separate image/composition-space effect with deliberate scale. Avoid reseeding on camera movement, cache replacement, or resolution changes. Use footprint-filtered detail to prevent unresolved noise from becoming flicker.

The watercolor research distinguishes interactive abstraction/effects from more elaborate glaze/fluid approaches. Use this as a choice of technique, with a controlled low-cost approximation first. Temporal coherence must be evaluated during movement, not inferred from a still image. [Bousseau publication listing](https://www-sop.inria.fr/members/Adrien.Bousseau/), [Computer-Generated Watercolor](https://grail.cs.washington.edu/wp-content/uploads/2015/08/curtis-1997-cgw.pdf)

Retain the current material as a compatibility preset. New methods use named material assets; the current main-map settings do not yet expose every historical lab style. Add explicit supported options rather than assuming lab controls already drive the main map.

### 9.3 Interior observer requirements

Interior rendering is a core use case. The initial P06 result must show an observer within the disk looking toward the center, away from the center, along an arm, across a dust lane and toward a pole. Also test an observer near the volume boundary and within overlapping phenomena.

Inside a galaxy, the result should be a surrounding angular distribution: a broad galactic band, brighter central directions, irregular luminous structures and optional dark lanes. The whole galaxy need not appear as a small external silhouette. The same features must align with placed stars and annotations from that observer.

Implement these invariants:

- Perspective rays integrate only support in front of the eye; starting inside a field is valid.
- Empty gaps do not consume samples needed for occupied regions.
- Diffuse emission is accumulated over physical path length, with coefficients converted consistently from local recipe units.
- A resolved emitting volume uses line-of-sight integration; do not apply point-source inverse-square dimming to every volume sample. Discrete stellar flux has a separate distance law and calibration.
- Extinction depends on the ordered path from the observer to the emitting sample or object, not all dust on the line indefinitely behind it.
- Camera translation, physical source scaling, and source-unit changes must not accidentally change material meaning.
- Exposure is explicit and stable by default. Optional auto exposure uses declared metering/adaptation; it must not normalize away meaningful directional differences.
- Dense surroundings must not simply saturate every direction into the same ink value. Test transfer curves, dynamic range and sampling before compensating with arbitrary distance cutoffs.

For an emission/absorption integrator, use front-to-back transmittance with segment-length-corrected opacity, or an equivalent ordered formulation. A piecewise-constant test medium has `T(d) = exp(-sigmaT * d)` and emitted contribution proportional to `j * (1 - T(d)) / sigmaT`, with the `sigmaT -> 0` limit `j * d`. These analytic fixtures provide an implementation oracle. The standard emission/absorption and transfer-function framework is described in [GPU Gems chapter 39](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques).

Do not reuse existing distant scalar moments as if they encoded ordered attenuation. Far-source summaries may need channel/color/transport-aware extensions or an explicitly reported approximation. New material families must retain the current useful distant contribution rather than silently dropping unresolved galaxies.

### 9.4 Multiple galaxies and materials

All contributing physical media participate in the common world integration: emission and extinction from overlapping sources combine at spatial samples before transport. They are not individually rendered opacity pictures stacked in entity order.

Cartographic material layers may intentionally composite separate projected fields. Declare that convention and its order. Per-object material assignment must not accidentally break physical overlap. Separate supported integration families or material cohorts, use a common coefficient representation where possible, and retain a bounded per-view pass count rather than one full-resolution pass per object.

Material changes should generally reuse raw field caches; newly required channels or different field semantics can require cache work. A measured prototype in P05 determines the channel layout, source metadata and batching strategy before committing to the new GPU contract.

## 10. Depth visibility and editing clarity

Provide independent settings for opaque-body depth, volume attenuation, cartographic layer order, label visibility, hidden-object reveal, and editing aids. Offer named starting configurations such as Atlas, Spatial, and Navigation, with editable values rather than a single irreversible mode switch.

| Concern | Planned options |
| --- | --- |
| Opaque geometry | Depth-tested; explicit schematic overlay where requested |
| Diffuse volume | Background wash; depth-aware transported medium; channel-specific artistic layers |
| Point symbols | Always-readable ink; depth-tested marker; volume-attenuated brightness |
| Labels | Overlay, object-linked visibility, attenuated, selected reveal, hidden |
| Hidden objects | Omit, faint/x-ray symbol, dashed indicator, selected-only reveal |
| Editing aids | Stems, footprints, handles, cursor, depth cues and selection; independently enabled |

Selection and picking remain usable when artwork hides an object: use explicit x-ray/reveal tools, outline selection, cycle overlapping targets and common screen-space hit data. Hidden does not mean deleted or physically relocated. Reveal styles should communicate obscuration and not look like normal foreground objects.

Support all current aids as styleable editing overlays. A composition can hide them, and navigation can reveal them. Optional automatic behavior while interacting must be explicit and preserve the selected artistic method; do not silently replace the galaxy material or disable its contours during a drag.

The current background pass cannot attenuate a star according to dust only in front of that star. Investigate a shared transmittance representation over depth, such as cumulative depth layers/froxels, versus bounded GPU field queries for visible points. For opaque bodies, integrate to the appropriate depth and composite against their emitted/reflected color. One final volume alpha texture is insufficient. Avoid CPU synchronous readback per point or per pointer event.

A proposed pass sequence is opaque depth/color, required volume and transmittance outputs, physical composition, cartographic ink, label layout/drawing, and editing overlays. Some atlas presets can skip physical passes. Preserve render targets, viewport, scissor, clear state and context-restoration behavior at every boundary.

## 11. Paths regions observers and projections

Visual targets: [R03 angular field overlays](references/03-field-of-view-rings.png), [R01 boundaries and coordinate lines](references/01-star-chart-key.png), and [R06 polar grid and line hierarchy](references/06-northern-hemisphere-dark.png).

### 11.1 Shared curve tools and paths

Add stable path records with name/tags, coordinate space, control points or endpoint references, curve kind, directedness, semantic metadata, and style reference. Support straight segments, polylines and Bezier-style curves, with spline choices added explicitly. Attach endpoints to entities or component anchors; preserve attachment behavior under movement and unit conversion.

Share curve editing mechanics and numeric utilities with galaxy authoring where useful, but do not force a travel path and a volumetric arm to share the same saved record. Their semantics and profiles differ.

Styles include line width units, dash/gap units, dash phase, joins/caps, color, opacity, arrows, markers, labels and depth policy. Distinguish world-length dashes from projected screen-length dashes. Adaptive subdivision follows projected curvature. Three.js supplies a useful initial wide-line implementation. [LineMaterial](https://threejs.org/docs/pages/LineMaterial.html)

Deleting an attached target must follow a documented policy: preserve a last-resolved world endpoint and mark the reference broken, or deliberately detach/cascade through the command. Never silently reattach by name. Copy/paste and duplication remap references explicitly.

### 11.2 Observers and coordinate frames

An observer declares a free position or entity attachment, local offset, orientation frame, and optional epoch/photometric assumptions. Choosing an observer does not change world coordinates. A view can follow its observer, inspect it externally, or preview its sky in another window.

Support project Cartesian frames, galaxy-local angular frames, and real equatorial/galactic frames when an explicit transform to the project exists. Existing coordinate spaces resolve local positions with aligned axes; generalized rotated frames require a schema/resolver extension. Do not label an arbitrary fictional orientation as ICRS/J2000 without defining the relationship. Epoch metadata alone does not implement proper motion or orbital mechanics.

### 11.3 Projection contract

Introduce a view projection interface with world-point projection, direction projection, pixel-to-ray/direction, clipping/domain tests, local scale/Jacobian, path subdivision and seam handling. Include depth/distance metadata for ordering and picking. Both labels and volume rays must use the same contract.

Keep current orthographic/perspective adapters first. Add observer-centered perspective sky view, stereographic chart, and an all-sky equirectangular view; evaluate an equal-area all-sky alternative afterward. Stereographic views need an explicit supported field/domain near the antipode. Handle poles, wrap seams, mirrored astronomical handedness, and upside-down text deliberately.

Nonlinear sky projections cannot be obtained just by swapping a Three.js perspective camera. Prototype direct projection shaders against a cached cubemap/reprojection path. A cubemap needs observer/content/material revisions, seam filtering, exposure consistency and a quality budget; movement invalidates its position-dependent contents. Editing needs the matching inverse transform and an explicit placement plane or distance constraint.

### 11.4 Grids and regions

Style Cartesian grids, angular graticules, equators, poles, ticks, units and edge labels independently. Use adaptive spacing with hysteresis. Allow frame overlays without conflating them with the editing plane. Grid labels participate in a declared collision/priority policy.

Region records use tagged geometry variants:

- Planar: plane/frame plus rings and holes; optional extrusion is explicit.
- Spherical sky: directional boundary rings in an observer/frame convention, with wrap/pole-aware topology.
- Volumetric: analytic primitives, implicit-field boundaries or authored closed geometry, with transforms and optional boolean composition.

Their styles may show fill, boundary, hatch/stipple, silhouette, section, label, handles or volume. A sky region may be visualized on a chosen shell for editing, but that display shell is not its physical distance. Define inclusion tests, boundary picking, containment semantics and conversions separately; unsupported/lossy conversions must be deliberate.

Use regions for physical/worldbuilding areas and authored overlays without assuming political meaning. Full faction administration, travel simulation, dynamics and automatic astronomical catalog ingestion remain separate feature projects that can use these primitives.

## 12. Hardware quality and feature coverage

Keep the complete authored model available across devices. Quality settings vary fidelity and response time; explicit backend alternatives cover unsupported graphics capabilities. No finite hardware can guarantee arbitrary detail, scene size and frame rate simultaneously. The product goal is reliable authoring and preserved intent across a declared support matrix, with visible approximations and a path to refinement.

| Execution path | Planned role | Required behavior |
| --- | --- | --- |
| WebGL2 sparse volume | Extend today's main-map backend | Multiple material methods, bounded residency, shared cameras, capability checks |
| Reduced-cost GPU profile | Integrated/mobile-class devices | Lower image/sample/detail budgets, full-resolution ink where possible, same saved model |
| Cached/refining display | Heavy compositions or weak hardware | Coarse current results followed by refinement, cancellation and clear revision state |
| Worker/CPU compatibility path | Missing required float targets/filtering or unavailable GPU | Shared numerical evaluator with coarse/refining projection and Canvas-style ink; interactive scope measured explicitly |
| Future WebGPU path | Optional later acceleration | Same project/material contracts and conformance fixtures; no mandatory migration |
| High-quality export | Finished compositions | Explicit quality recipe, bounded tiled output, reproducible intent |

The CPU path is planned work; it is not a current fallback. Keep editing/data access available if a renderer fails. Display the chosen substitute and allow the requested renderer to remain saved for another device. An unsupported shader effect must not silently disappear from the project or be falsely reported as fully evaluated.

Budget pixels, samples, channel pages, producer work, uploads, glyph memory, label work, and frames in flight separately. Prioritize the active view while preventing starvation of other visible views. Release hidden/closed view resources. Use nonblocking completion and cancel stale refinement.

Optional automatic quality adaptation changes numerical budgets within user limits and reports effective settings. It must not change artistic thresholds, selected label classes or exposure to meet a frame target. Contours may still move under numerical refinement; measure convergence and communicate unresolved quality. Target specific device/workload profiles before publishing performance claims.

## 13. Compositions legends and export

Visual targets: [R05 complete chart and object key](references/05-leuven-page-272.png), [R06 Bayer/icon panels and orientation diagram](references/06-northern-hemisphere-dark.png), and [R02 overview and circular finder charts](references/02-overview-and-finder-charts.png). [R04 monochrome page layout](references/04-millennium-atlas-scan.png) is the technical chart comparison. Use the same asset definitions for the live view and its legend.

Named compositions capture observer/camera/projection, atlas and palette references, layer/content filters, label overrides, visibility policy, legend layout and optional page framing. They reference the shared world. Several live windows may inspect the same composition; an explicit local preview can diverge without overwriting it until saved.

Add legend editing, object/designation indexes, scale bars, orientation/frame annotations and optional inset views. Use the exact same symbol/material definitions for map and key. A legend should distinguish screen symbol size, physical scale and magnitude policies rather than imply they are interchangeable.

Start export with faithful high-resolution raster output. Add hybrid PDF/SVG output for vector ink and text with raster volumetric layers. Fully vector volumetric appearance is a separate representation problem: projected contour polygons can be vectorized at a selected resolution, while continuous wash and pigment textures generally remain raster.

Tiled export needs shared composition coordinates for paper grain, global text/layout decisions, overlap padding for image effects, and consistent thresholds/exposure. Do not independently auto-expose each tile. Record output dimensions, fonts/assets, renderer/model versions and the quality settings needed to reproduce the result.

## 14. Development stages

Implement in increments that remain usable in the main workspace. Each stage starts by checking the current source and the preceding stage's recorded decisions. Research produces a comparison and a decision, followed by a concrete implementation increment; it must not become an open-ended prerequisite.

The sequence is P00 -> P01 -> P02 -> P03 -> P04 -> P05 -> P06 -> P07 -> P08 -> P09 -> P10 -> P11 -> P12. Some dependencies below permit reordered work if the user chooses. Quality, migrations, tests and resource cleanup are part of every stage; P12 completes cross-device coverage rather than introducing performance work for the first time.

Relative sizes indicate engineering uncertainty, not calendar commitments: S is focused, M spans several connected modules, L changes a subsystem, XL combines model/rendering/tool research and should be split into its listed increments.

### P00. Baseline fixtures and bounded technical decisions

Dependencies: none. Size: M. Status: complete — P00a/P00b/P00c finished December 3, 2026.

P00a implementation: [fixture launcher and contracts](../test/atlas-baseline/README.md), [deterministic scene factory](../test/atlas-baseline/fixture.js), and [camera poses/paths](../test/atlas-baseline/cameras.js). The isolated launcher imports the real main map and reuses its interaction library, shared renderer, document and history. It includes 281 objects, two overlapping galaxies, existing dust/emission operators, separate future label/path/region metadata, seven camera poses and three reproducible paths. It does not introduce a second controller or a new project schema. Five new unit tests and a real Chrome smoke check pass; strict JS/JSDoc checking passes with TypeScript 5.9.3. Camera staging reloads editors and is explicitly excluded from motion performance measurements. See the fixture notes for limitations and repeatable commands.

1. P00a (complete): Deterministic main-map atlas fixture and named camera paths. Includes sparse/dense stars, mixed label classes/priorities, varied names/Greek characters, overlapping galaxies, a dust/emission recipe, exterior/edge/interior views, and the four-window layout. Uses current supported features, with separate metadata for future paths/regions.
2. P00b (complete): [Recorded baseline, images and methodology](baselines/2026-12-03-p00-final/README.md). Hardware/browser, budgets, source hashes, cold/warm and quality state are recorded. Trusted controller events and scripted live camera paths measure matching canvas/volume updates; CPU submission, GPU timing and completion proxies stay distinct. Celestial preparation includes current label work; prototype collision costs are measured separately. Compressed raw evidence and compact WebP images are retained.
3. P00c (complete): [Technical decisions and remaining owned questions](p00-decisions.md). A pinned MapLibre grid adapter is tested against independent placement on 153 actual projected frames; its runtime dependency closure, licensing and larger-module boundaries are audited. Analytic transport, precision/storage and direction-projection probes establish first P01/P04/P05 contracts. Nothing replaces the production renderer or controllers in this stage.

Completion: reproducible fixture/measurement commands, recorded baseline, explicit decisions for P01/P04/P05, and a short unresolved-question list with owners/stages. Do not use current screenshots as evidence that future transport or projections already work.

### P01. Atlas schema style resolution and persistence

Dependencies: P00. Size: L. Status: complete — P01a/P01b/P01c finished December 3, 2026.

Implementation: [atlas library and schema contract](../libraries/atlas/README.md), [pure validator/resolver](../libraries/atlas/styles.js), and [presentation adapter](../scripts/atlasPresentation.js). Project version 5 migrates versions 1–4 to an explicit compatibility style, preserving world/recipe/source data. Atlas v1 persists styles, inheritance, ordered name rules and entity overrides with bounded typed expressions and reset semantics. World/atlas revisions and a dedicated atlas notification keep style changes out of density invalidation. The Theme editor offers Compatibility/Atlas presets; each has coordinated light/dark palettes independent of UI theme and render quality. Background/grid/ruler/chart text and ordinary name visibility/colors use the resolver; advanced symbols, label algorithms, materials and projections remain their later stages. Detailed style YAML/forms and the origin inspector remain P02. All 235 unit tests, the new real-map atlas style suite, existing theme regression suite and strict TypeScript 5.9.3 checks pass. Browser tests verify actual name-texture recoloring, selected-name hiding, save/open/undo, invalid-draft protection, and unchanged density revisions/uploads under style edits.

1. P01a: Define the first atlas asset schema and supported extension points. Add the next project schema version only when persisted fields are introduced, with migrations from all currently supported project versions. Preserve IDs, comments/source text, unknown measurements, provenance and old recipe behavior.
2. P01b: Implement pure validation, deterministic ordered rule resolution, typed expression evaluation, references, explicit inheritance/reset semantics, revision domains and relevant store notifications.
3. P01c: Add a compatibility preset plus coordinated light/dark presets and host adapters. Move background/grid/name defaults behind the resolver without yet rewriting every visual factory. Separate atlas palette selection from UI theme and device quality.

Completion: save/open/undo round trips preserve atlas edits; missing references/cycles fail atomically; style-only edits notify the correct consumers and do not rebuild density; old projects retain their prior representation through compatibility defaults. Add meaningful schema/resolver/migration tests.

### P02. Shared YAML targets and style options windows

Dependencies: P01. Size: L.

Status: **Complete (December 4, 2026).** [Delivered features, usage, schemas and document/recovery contracts](p02-delivery.md). Shared Scene/style/material/object-presentation routing, comment-preserving forms, resolved origins, draft conflicts, transient preview/apply/cancel, asset import/duplicate/reference actions and recovery are connected to the actual workspace and history. Materials expose the existing watercolor renderer; richer methods and per-galaxy material assignment remain P06. Global label-rule editing remains P04. All 242 unit tests, document/style/theme/placement browser acceptance checks and TypeScript 5.9.3 strict JS/JSDoc checks pass. No new image/benchmark archive is retained.

1. P02a: Generalize document session routing while preserving the Scene outline. Implement target identity/revisions, schema diagnostics, AST patches, conflicts and domain-aware transaction guards.
2. P02b: Add Atlas Style and Material options windows, a resolved-value inspector, and YAML target/follow-selection controls. Start with a complete small subset of editable style properties rather than a large collection of nonfunctional controls.
3. P02c: Connect form preview/commit/cancel to shared history and documents. Add create/duplicate/reference asset actions, target deletion handling, import/export, draft recovery and project-switch behavior.

Completion: editing the same style in two YAML windows and a form stays synchronized, preserves comments, and undoes together. Invalid/conflicting drafts cannot overwrite newer state. Scene placement and existing invalid-scene protection still work. Split/close/reopen windows retain the correct target without copying project data into layout state.

Requested follow-up (December 4, 2026; **implemented**): the watercolor material now exposes pigment color, independent wash opacity, quantization amount (0-1), band count (2-256), and contour strength through forms and YAML, with preview/cancel, persistence and undo. The Interpretation selector has been removed: these effects combine within one wash. Contour strength 1 matches the former Density contours mode at maximum intensity, verified pixel-for-pixel. Saved modes migrate to equivalent independent controls while retaining YAML comments. Atlas Style has grid/ruler and ordinary-name layer switches, with per-variant inheritance/reset and resolved origins. The name layer gate applies after entity rules; hiding names does not hide authored text objects. Pigment color belongs to the galaxy material; paper/background belongs to the atlas palette. Existing files without these fields preserve the blue continuous-wash and visible-layer defaults. Follow selection still targets the selected object's presentation document; Scene outline remains a separate target. See [P02 controls and verification](p02-delivery.md#watercolor-and-visibility-follow-up). New rendering methods remain P06; P04/P07/P09 extend label categories, visibility and grid/overlay policies. This follow-up preceded P03; the current entry point is recorded in execution status below.

Live-document refinement (December 4, 2026; **implemented**): all YAML targets and settings forms synchronize through shared document sessions. Form edits commit immediately; valid YAML typing updates after validation. Apply/Cancel preview ownership has been removed from normal windows. Invalid drafts remain recoverable and pause conflicting edits until corrected. See [live YAML and settings](live-documents.md).

### P03. Atlas symbols size policies typography and initial keys

Dependencies: P01/P02. Size: L.

1. P03a: Add shared symbol definitions and screen/world sizing policies, with color/halo/outline/orientation controls and a path to batched rendering. Keep physical radius and authored symbol size independent.
2. P03b: Add designation metadata/content descriptors, measured text bounds, font readiness/fallback, and coherent light/dark typography. Implement physical/luminosity/apparent-brightness policies only with declared inputs and missing-data handling.
3. P03c: Add a symbol/size/Greek-reference key generated from those assets; expose selection/picking metrics and per-object presentation overrides. Broader page layout comes in P11.

P03 **complete December 4, 2026**. P03a introduced shared symbol categories, screen/world diameters and appearance controls. P03b/P03c add physical/blended/luminosity/apparent/authored policies with declared band/observer inputs and fallback, nine shapes, structured designation/photometry metadata, content descriptors, measured text bounds, font readiness/fallback, per-object overrides and selection/picking metrics. **Object presentation** and **Atlas key** are workspace editors; the key uses the map's symbol assets and includes type/size samples, a Greek reference and actual designation index. Forms and YAML sync live, retaining comments, undo and project round-trip. Existing markers remain the default without an authored patch. Shared geometry has explicit disposal and a path to instance attributes; batching itself remains a measured follow-on. See [P03 delivery and usage](p03-delivery.md), and the historical [P03a delivery](p03a-delivery.md). P04 delivery is recorded below.

Completion: the same 3D scene produces legible light and dark atlas views; all supported size policies are selectable and round-trip; symbol/legend samples agree; Greek glyphs, halos and picking remain correct at different DPRs and view sizes. No unintended change to physical positions or measurements.

### P04. Label filters importance and stable layout

Additional pre-P04 follow-up **implemented December 4, 2026**: [atlas guide controls](guide-controls.md), with independent stem/footprint/reference-cube visibility and editable stem/footprint appearance, per variant, through the shared live style document. No P04 solver or P11 work is included.

Pre-P04 art-direction follow-up **implemented December 4, 2026**: [Leuven-inspired light/dark preset and blue-band material](art-direction.md). **Atlas Style → Create Leuven preset** installs an editable coordinated pair using P03 controls in one undo step. Existing projects retain Compatibility unless explicitly changed. This is a limited presentation pass; P04 and P11 have not started.

Dependencies: P00/P03. Size: L. Can be implemented before richer galaxy fields because it uses projected obstacles.

1. P04a: Add label content/type filters, explicit importance, visibility modes, alternate text and per-object overrides. Use measured bounds and a common obstacle model. Make selection/reveal precedence explicit.
2. P04b: Implement the chosen first placement solver, retained per-view state, spatial indexing, hysteresis and bounded transitions. Compare the adaptation/baseline alternatives from P00; record why the selected implementation wins on the representative fixture.
3. P04c: Add manual object preferences, composition-ready pins, leader lines, collision debugging and viewport clipping. Actual path/region labels follow their geometry stages.

Completion: dense camera orbit/pan/zoom paths have measured coverage, unwanted-overlap and anchor-switch results; filters and priorities have predictable outcomes; two cameras do not share screen placements; an idle view stops layout work. Selected/forced labels obey the documented policy. Preserve labels' world anchors throughout.

P04 **complete December 4, 2026**: [delivery, controls and comparison](p04-delivery.md). Implemented optional per-variant/entity policies, hard class/content gates, importance, modes and alternate text; an independent retained eight-candidate solver with bounded spatial indexing, measured obstacles, per-view memoization and fade-ins; manual preferred anchors/pinned offsets, leaders, rejection metrics and collision overlays. Across 36 fixture frames, retained placement accepted 1,188 label-frames versus 581 for right-only, reduced switches from 232 to 107 versus unretained eight-anchor placement, and produced zero unwanted overlaps. Flat, independent-grid and MapLibre-grid retained outputs match; the default independent grid has a slightly better median but worse p95 than flat in this small run. No universal performance crossover is claimed. 316 unit tests, P04 live acceptance, P03/live-document/guide regressions and strict JS/JSDoc checks pass. Next entry point: P05.

### P05. Galaxy phenomena channels and authoring tools

Dependencies: P01/P02; use P00 decisions. Size: XL.

1. P05a (**complete December 4, 2026**): [Versioned channel semantics and CPU reference](p05a-delivery.md). Explicit legacy/normalized/calibrated contracts, complete component bindings, additive new-mode sources, calibrated units, world-space composition and material requirements are implemented and tested. Production project/GPU semantics remain legacy until P05b wires persistence and storage together. All 330 unit tests, strict galaxy/application checks and the real-backend resize regression pass.
2. P05b (**complete December 4, 2026**): [Persisted phenomena and sparse GPU fields](p05b-delivery.md). Recipe v3 bindings, population/color metadata, scoped masks, unit-separated world cohorts, additive scalar pages, raw GPU/CPU probes and source-strength preview are connected to project history/save/open. Numeric keys exclude color metadata; local edits preserve clean pages and include interpolation borders. Float32 overflow reports a recoverable generation error. Storage/evaluation costs and GPU sampling tolerances are measured; all 342 tests and strict checks pass. P05c authoring and P06 physical materials remain separate.
3. P05c (**complete December 4, 2026**): [Galaxy editor, shared children and controller authoring](p05c-delivery.md). Implemented a Galaxy editor with component hierarchy, add/duplicate/delete, transforms, curve editing, channel preview and scoped parametric/root paint-stamp edits. Connected recipe-backed children to shared selection, Add ownership, YAML/forms, commands, interaction-library handles, undo and save/open. Existing template/import paths and equations are retained.

Completion: a galaxy can contain independently placed emitting gas and dust without inventing stellar density there; edits follow their intended owner frame; legacy projects match the compatibility evaluator; CPU and GPU agree within stated sampling tolerance; preview/cancel/undo/save/open work in the actual map. A field edit invalidates affected old/new support without rebaking unrelated intrinsic data.

### P06. Material renderers with interior views

Dependencies: P05, with P03/P04 overlays. Size: XL. Interior acceptance is mandatory in P06a/P06b, not deferred to projections.

1. P06a: Add projected continuous wash and configurable contour lines/bands from integrated stellar/emission channels, plus peak-density mode. Reuse raw field images where valid. Provide named material presets and complete YAML/form controls.
2. P06b: Add ordered emission/absorption integration and tone mapping, with source-independent interior cameras, explicit units and analytic medium tests. Validate dust lanes, near/far emission, field boundaries and overlapping sources. Preserve and evaluate distant contributions under the new interpretation.
3. P06c: Add stable pigment/paper effects and hybrid presets. Implement the spatial surface/slice method as a separate material option, starting with bounded analytic/sampled boundaries and measuring extraction/refinement behavior. Complete material-cohort composition and cache reuse.

Completion: exterior and interior views of the same authored galaxy work without a second sky scene or painted backdrop. Switching contour source/method changes presentation only. A fixed field/observer gives convergent results as sample quality increases. Moving objects retain coherent local texture, and light/dark variants remain readable. Analytic transport and resource lifecycle tests pass.

### P07. Depth volume attenuation and navigation visibility

Dependencies: P03/P06. Size: L to XL depending on the selected transmittance representation.

1. P07a: Introduce explicit pass scheduling and independent depth/layer/label/editing-aid policies. Provide editable Atlas, Spatial and Navigation configurations while preserving the existing simple background path where suitable.
2. P07b: Implement point-symbol attenuation to each object's distance and depth-aware interaction with opaque geometry. Compare cumulative depth data against bounded GPU queries, using the P00/P06 fixtures. Keep lookup/conversion conventions common to all cameras.
3. P07c: Add hidden-object reveal, overlap cycling and selection clarity. Integrate label visibility with object visibility without letting physical obscuration make authoring impossible.

Completion: a dust cloud dims a star behind it while leaving an otherwise equivalent foreground star unaffected; dust behind both does not dim them. A selected hidden object can be located and manipulated through an explicit reveal policy. Opaque depth and always-readable cartographic labels coexist as configured. No per-object synchronous GPU readback is introduced.

### P08. Shared curve controls and authored paths

Dependencies: P02/P03/P04; coordinate/curve primitives can reuse P05 work. Size: L. May move earlier if route authoring becomes the user's priority.

1. P08a: Define path records, endpoint attachment, curve data, units, transforms and broken-reference behavior. Extract reusable numeric/editing utilities where established galaxy tools and path tools genuinely share behavior.
2. P08b: Add add/move/delete control-point interactions, endpoint snapping, preview/cancel/undo, and straight/polyline/Bezier rendering. Add screen/world strokes, dashes, arrows and markers.
3. P08c: Add line labels, orientation/curvature constraints, repetitions, obstacles, layer/depth policies and YAML/forms.

Completion: an attached route follows its endpoints, free points remain in their specified frame, and unit conversion/save/open preserve geometry. Line widths and dash semantics behave predictably across zoom and projection. Path editing does not corrupt galaxy curves or alter scene membership.

### P09. Observers coordinate frames sky projections and grids

Dependencies: P06; P07 provides full visibility behavior; extend labels and paths from P04/P08. Size: XL.

1. P09a: Add observer records and editor, frame transforms, follow/inspect controls, shared projection interfaces and a current-camera adapter. Preserve existing Cartesian navigation and precision behavior.
2. P09b: Add observer-centered sky navigation and stereographic charts, followed by all-sky equirectangular view. Choose direct versus cubemap projection from measured fidelity/cost and implement matching picking/inverse mapping.
3. P09c: Add angular grids, coordinate labels, equators/poles, seam/pole-aware lines, per-frame settings and legend annotations. Extend placement tools with explicit depth/plane constraints in sky views.

Completion: symbols, galaxy structures, grids and labels align for the same observer in perspective and chart projections. Inverse projection/ray tests pass; seam crossings do not draw spurious lines across the chart; poles/antipodes remain finite or are explicitly clipped. Observer movement changes the view, not world coordinates. Fictional and real coordinate frames are labeled honestly.

### P10. Planar spherical and volumetric regions

Dependencies: P08/P09 and P07 visibility. Size: XL; implement one complete variant at a time.

1. P10a: Add region schema, stable IDs, shared style bindings, planar rings/holes and editing tools, labels, containment and boundary picking.
2. P10b: Add spherical directional regions with observer/frame semantics, seam/pole topology and optional shell visualization. Implement sky-chart fill/boundary/label behavior.
3. P10c: Add 3D analytic/implicit/mesh region definitions, volume/surface/section treatments, bounded boolean operations and controls. Define supported validity checks and deliberate conversions.

Completion: every variant can be created, edited, styled, selected, saved and undone. Planar holes remain holes, spherical seams preserve inclusion, and volumetric membership uses the intended world transform. Rendering choices do not silently convert geometry or change physical dimensions.

### P11. Named compositions indexes legends and export

Dependencies: P03/P04/P06; include P08/P09/P10 capabilities as they land. Size: L.

1. P11a: Add capture/open/update composition commands, composition-local label overrides, observer/projection/style references and explicit live-versus-preview state.
2. P11b: Add legend/inset layout, designation/object indexes, orientation/scale keys and consistent reference-panel typography. Extend the P03 legend definitions rather than building a separate symbol renderer.
3. P11c: Add faithful raster export, then hybrid vector/raster export with fixed global layout and tiled-effect handling. Package external fonts/assets or report missing resources explicitly.

Completion: reopening a saved composition reproduces intended content/style/label placement; changing it does not duplicate world objects. Export matches the selected live appearance within declared resolution differences, including contours, projection, paper texture and legend samples. Project, composition and export settings round-trip.

### P12. Capability coverage compatibility and release hardening

Dependencies: cross-cutting work starts in P00; full capability coverage follows P06/P11. Size: L to XL.

1. P12a: Complete capability detection, lower-cost GPU profiles, bounded scheduling/refinement, active-view allocation and effective-quality reporting. Measure heavy inside/outside scenes and multiple windows on the declared device matrix.
2. P12b: Implement the worker/CPU compatibility renderer in useful increments: core projections/ink, integrated fields/contours, then coarse ordered transport. Keep unsupported effects saved and explicitly identified while this path grows. Add cancellation and recovery UI.
3. P12c: Audit context loss, shader failure, missing assets, interrupted producers, memory cleanup, migration chains, precision, export reproducibility and dependency notices. Consolidate transitional test controls into maintained user/debug editors.

Completion: each declared execution path has an explicit feature/fidelity matrix and measured fixtures; all supported authored records remain editable and serializable on weaker devices. There are no silent feature drops, unbounded resource leaks, stale publications or unsupported universal FPS claims.

## 15. Verification and acceptance matrix

Use small pure tests for contracts and real browser checks for rendering, pointer input and resource behavior. Add tests that distinguish correct behavior from plausible implementation mistakes. Screenshot inspection complements numerical checks; it does not prove transport, density conservation or unit conversion.

| Area | Required acceptance evidence |
| --- | --- |
| Persistence | Old-project migrations; new-record round trips; stable references; valid/invalid assets; undo/redo and project switching |
| Documents | Two windows plus forms; AST comment preservation; invalid/stale drafts; same-target conflicts; target deletion; scene guard compatibility |
| Styles | Rule order and resets; explanation of origin; palette/material updates without unintended field rebakes |
| Symbols | Common draw/pick bounds; physical and schematic modes; missing photometric data; DPR/font changes; many-object batching |
| Labels | Content filters; hard hidden versus reveal; priority; point/line/region constraints; motion stability; idle layout cost; independent cameras |
| Fields | Legacy equivalence; channel isolation; owner transforms; ordered operations; support bounds; deterministic seeds; stable generation/promotions |
| Volume | Analytic slab/sphere cases; segment-length invariance; camera inside/outside; dust ordering; overlap; far signal; channel packing precision |
| Projection | Point/ray round trips; handedness; pole/seam/antipode behavior; observer independence; grid alignment; sky placement constraints |
| Paths and regions | Attachments and deletion; units; holes/topology; planar/spherical/3D inclusion; preview cancellation |
| Integration | Multiple Map Views; split/maximize/close; shared selection/history; main-map/lab boundaries; render state and context recovery |
| Performance | Actual current-image rate, latency distributions, CPU/GPU separation, label preparation cost, bounded residency, uploads and producer queues |
| Compatibility | Missing WebGL2/float support, shader failure, coarse worker rendering, preserved project semantics and clear substitutions |
| Export | Consistent live/output appearance; global labels/exposure/grain across tiles; correct keys; font/asset handling |

Run the existing appropriate checks as touched areas change, including `npm test`, workspace pure/browser checks, and targeted main-map/galaxy browser suites. Apply the repository's strict JS/JSDoc configurations to new modules. Do not run every expensive historical benchmark for an unrelated style edit. Some existing browser scripts write benchmark artifacts; keep intentional new runs identifiable and avoid overwriting historical evidence casually.

Performance targets are workload-specific. P00 records an Intel UHD 620 four-view working profile at 120k shared volume pixels, 32 steps, 128 blocks and max LOD 4. Its continuous test produced about 9.7 distinct active-view volume updates/second; the proposed 30-image target is not met. Retain 30 as an optimization target, with p95 latency and superseded updates tracked separately, rather than a delivered guarantee. Higher-quality compositions can use explicit progressive refinement. Never report requestAnimationFrame frequency as useful volume-image rate. See the [baseline limitations and exact settings](baselines/2026-12-03-p00-final/README.md).

Every stage's visual fixture should include: light/dark, top/side/oblique, inside/outside, sparse/dense, selected/unselected, multiple DPRs, small/large viewports, and at least one cancellation/undo interaction. Later stages add their specialized seam, opacity, region and export cases.

## 16. Decisions to resolve during implementation

These are research tasks with default directions, not questions blocking this plan.

| Decision | Proposed starting point | Resolution stage |
| --- | --- | --- |
| Exact asset schema/version fields | P01 implements project v5/atlas v1 with stable styles, active reference, ordered rules and entity overrides; P02 adds optional material assets/active reference and authored sources without changing existing defaults | [P00 decision](p00-decisions.md#first-persistence-and-architecture-contracts--decision-for-p01), [P02 delivery](p02-delivery.md) |
| Shared document ownership | One target session per identity; AST patches retain comments, stale drafts merge by path or report conflicts, preview stays transient, live checkpoints retain drafts; layout stores identities only | [P02 delivery](p02-delivery.md) |
| Asset lifecycle | Shared style/material adapters and lifecycle commands; deletion selects a default, preserves dependent style appearance/comments, recovers affected drafts and undoes as one transaction | `libraries/atlas/assets.js`, [P02 delivery](p02-delivery.md) |
| Symbol vocabulary and sizing | P03 implements nine analytical shapes, seven declared sizing policies, category/variant inheritance and object overrides; generated keys use the same art and transfer functions. Legacy markers remain the default. Shared geometry/uniform layout allows later measured batching | [P03 delivery](p03-delivery.md) |
| Label engine reuse | P04 ships an independent retained-candidate solver and bounded spatial index; flat and MapLibre-grid replay produce identical retained placements. No vendor runtime dependency | [P04 delivery](p04-delivery.md), [P00 decision](p00-decisions.md#label-adaptation--decision-for-p04) |
| Text drawing | P03 implements measured canvas text, bounded metrics cache, Greek-capable fallback classes, font-readiness invalidation and DPR texture replacement; a shared glyph atlas remains optional if measured scale/curvature needs it | [P03 delivery](p03-delivery.md), P04 |
| Rich channel storage | P00 chose material-required semantics with float32 reference/legacy compatibility; tested transport order, half-float range and bounded packing costs; P05 validates real material layouts | [P00 decision](p00-decisions.md#channels-and-ordered-transport--decisions-for-p05p06p07), P05 |
| Legacy versus calibrated composition | Separate explicit evaluator/material semantics with tested conversion, not silent reinterpretation | P05 |
| Default new galaxy material | Choose through side-by-side interior/exterior fixtures; keep all methods selectable | P06 |
| Point attenuation representation | Shared depth-dependent transmittance versus bounded GPU queries | P07 |
| Nonlinear sky rendering | Compare direct projection against cached cubemap reprojection, including picking and seams | P09 |
| General volumetric region representation | Analytic primitives first; implicit/mesh additions guided by real editing needs | P10 |
| Compatibility renderer scope and targets | Worker-based coarse/refining numeric evaluator with explicit fidelity reporting | P00/P12 |
| Historical snapshot memory | Retain bounded snapshots initially; measure before adopting structural sharing/command deltas | P01/P05 |

No calendar deadline is assumed. The largest uncertainty lies in P05/P06, dense stable labels, depth-dependent obscuration, nonlinear projection/editing, and compatibility rendering. Re-estimate after each prototype with actual scope and device results. Finishing a visual preset does not by itself finish those systems.

## 17. Source and repository references

The [local visual reference gallery](references/README.md) contains all six user-provided images, with exact received bytes preserved. Use the reference links throughout this plan when evaluating light/dark palettes, symbols, typography, contours, grids and compositions. Reference 6 retains the resolution supplied to the assistant after chat resizing.

- [Leuven Star Atlas article](https://papics.eu/2017/06/the-leuven-star-atlas-making-a-publication-quality-stellar-atlas-from-scratch/): contour artwork, symbols, typography, composition and manual-labeling experience. Its Python publication pipeline is inspiration for the new renderer's design, not a drop-in 3D implementation.
- [MapLibre variable placement](https://maplibre.org/maplibre-gl-js/docs/examples/variable-label-placement/), [placement implementation](https://github.com/maplibre/maplibre-gl-js/blob/main/src/symbol/placement.ts), and [license](https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/LICENSE.txt): candidate anchors, retained state and reuse audit.
- [Force-Based Label Placement for Dynamic Data](https://publications.lib.chalmers.se/records/fulltext/256043/256043.pdf): alternative dynamic callout placement research.
- [GPU Gems volume rendering](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-39-volume-rendering-techniques): emission/absorption, transfer functions and sampling-dependent integration.
- [Bousseau publication listing](https://www-sop.inria.fr/members/Adrien.Bousseau/) and [Computer-Generated Watercolor](https://grail.cs.washington.edu/wp-content/uploads/2015/08/curtis-1997-cgw.pdf): stylization and watercolor technique families. Exact effect choices remain experiments.
- [Three.js wide-line material](https://threejs.org/docs/pages/LineMaterial.html): screen/world widths and line styling.
- [Main-map rendering](../scripts/mapRendering.js), [celestial visuals](../scripts/celestialVisual.js), [label preparation](../scripts/celestialLayer.js), [visual assets](../scripts/visualAssets.js), [map themes](../scripts/mapTheme.js): present rendering integration points.
- [Project data](../scripts/projectData.js), [world store](../scripts/worldStore.js), [history](../scripts/history.js), [YAML documents](../scripts/yamlDocument.js), [scene outline](../scripts/sceneOutline.js): persistence and authoring contracts.
- [Galaxy architecture](../libraries/galaxy/ARCHITECTURE.md), [current backend](../libraries/galaxy/BACKEND.md), [definitions](../libraries/galaxy/definition.js), [operators](../libraries/galaxy/operators.js), [material](../libraries/galaxy/material.js), [sparse integration shader](../libraries/galaxy/sparseShader.js): existing field/rendering contracts.
- [Backend acceptance](../test/galaxy-atlas/benchmarks/SPARSE_BACKEND.md), [camera-aware LOD review](../test/galaxy-atlas/benchmarks/LOD_REVIEW.md), [quality presets](../scripts/renderPresets.js): performance context. Historical measurements are not new guarantees for proposed features.
- [Workspace library](../libraries/blender-workspace/README.md): editor lifecycle and shared/local state boundaries.

## 18. Continuing work from this plan

When the user requests a stage:

1. Read this file, its relevant source contracts and any newly applicable repository instructions.
2. Confirm the stage's dependencies in the actual code. Use the listed substeps to bound the implementation.
3. Implement in the real shared map, preserving comments and existing scene workflows. Use isolated fixtures for experiments.
4. Complete the appropriate acceptance checks and record concrete results with their hardware/settings where relevant.
5. Update this file's status and the decision table to reflect what actually shipped. Mark an incomplete stage partial and identify remaining substeps; do not call the whole stage complete based on a demonstration image.

Current execution status: P00-P05 are complete. Next entry point: P06, material renderers with interior views. P06-P12 remain planned. See [P05c delivery, controls and persistence](p05c-delivery.md) and [P05b delivery and verification](p05b-delivery.md). See [P04 delivery and measurements](p04-delivery.md). Use the [implemented atlas contract](../libraries/atlas/README.md), [P03 delivery](p03-delivery.md), [P02 document/editor delivery](p02-delivery.md) and [P00 decisions](p00-decisions.md). The unit checks pass 352 tests (308 application and 44 workspace-library); strict galaxy/interaction/application JS/JSDoc checks, actual Galaxy editor/controller/placement acceptance, worker/GPU phenomena acceptance, resize, P04 label and live-YAML regressions pass. Prior P03/P04 acceptance is recorded in their delivery notes. Continue to reuse `libraries/interaction` for controllers; keep pure atlas machinery in `libraries/atlas`, with workspace/document integration in the host. Keep generated profiles disposable and evidence compact.

Renderer correctness follow-up (December 4, 2026): repaired the reproduced tilted-camera fine contour ripple with bracketed local-maximum searches, cubic contour reconstruction and sparse-neighbor fallback blending. Optical/emission/dust quadrature stays unchanged. The two-voxel halo raises stored brick dimensions to 20 cubed while retaining 16-cubed interiors; temporary diagnostic artifacts were removed. See [cause, verification and runtime-memory costs](renderer-investigation.md#final-repair-separate-quadrature-from-contour-reconstruction). P06 remains the next planned phase.

Dimension correctness follow-up (December 5, 2026): removed fixed unit-radius cropping and arbitrary artistic size ceilings from editable galaxy profiles, bounds, validation and spatial handles. Spiral outer radius is authored through the form, YAML and a spatial handle; disk/ring/Gaussian support follows profile dimensions. Existing shapes may expand where the former crop hid them. See [support semantics, compatibility and checks](size-support.md). P06 remains the next planned phase.

Procedural reference follow-up (December 5, 2026): Render Settings exposes a direct-density renderer and dense-sampling preset, backed by the canonical CPU sampler in a cancellable worker and the existing material composite. It supports authored groups, curves, paint/operators and channel bindings without voxel/LOD approximation; cached presets restore interactive rendering. See [usage, architecture and verification](procedural-reference.md). P06 remains the next planned phase.
