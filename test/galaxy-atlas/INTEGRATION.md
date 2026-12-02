# Integration into map2 — proposal, not implemented

Keep the galaxy lab as the tool-development environment for now. The first integration
should display one saved galaxy in an existing map window alongside authored stars. It
should not import the lab's workspace, six example systems, storage key or second undo stack.
The next useful milestone is a small read-only rendering adapter, followed by project
persistence, then editing. This review changes no main-map runtime or project schema.

## What already matches

- `scripts/map.js` owns one world/session and supplies editors to our workspace library.
  A window owns its camera and preferences; astronomical data already lives outside it.
- Both applications use the same Three.js version, camera helpers, X/Z floor and +Y height.
  `mapViewControls.js` supplies the existing projection/direction controls.
- `field.js`, `curve.js` and validated recipe data are independent of any workspace or DOM.
  GPU caches are derived, revisioned and disposable. They need not become world objects.
- Map selection, commands and history are already session-level. Galaxy edits should enter
  those same command transactions rather than run a separate lab history in a map panel.

## Boundaries that need explicit work

| Existing code | Integration consequence |
| --- | --- |
| `projectData.js`: version 3, explicit object/group type lists and normalized serialization | Adding `galaxy` to YAML or attaching arbitrary JSON will not persist a recipe. Introduce validated project data and a migration deliberately. |
| `worldStore.js`: snapshots and entity-specific change events | Galaxy recipe edits, removal and restoration need notifications and history coverage. `restoreSnapshot` must observe the new collection. |
| `celestialScene.js`: units/positions resolved through coordinate-space anchors | Obtain anchor world positions here; organizational `parentGroupId` alone does not define a spatial transform. |
| `views.js`: one WebGL renderer/context per window | The lab's single shared GPU cache cannot simply be shared across these contexts. GPU ownership is a real integration cost. |
| `mapScene.js`: continuous animation and a rotating demonstration cube | Do not ray-march unchanged pigment every animation frame. Cache each view's pigment result and invalidate it on relevant changes. |
| `volume.js`: hard-coded field-to-lab scale and appearance tilt | Supply a complete map-to-field transform and physical camera span instead of reusing lab constants against map coordinates. |
| Current volume: fullscreen alpha composite, no scene-depth integration | Define pass order explicitly. Initially treat pigment as a cartographic background behind authored markers, labels and tools. Physical cloud occlusion is later work. |
| YAML binding/placement and current spatial types | Keep authored stars separate from unresolved density. Do not synthesize star entities from density or hide a large recipe inside ordinary YAML `info` text. |

## Proposed data ownership

Use a project-level collection of galaxy density records, associated with placed anchor
groups through stable IDs. A record owns an authoritative field recipe, a physical field
unit size in light-years, a local orientation/scale and its pigment presentation. Components
retain their own identities and local transforms. The anchor supplies position and scene
selection/group movement; recipe components remain internal editing objects initially.

This is a proposed version-4 schema extension, not a schema added by this iteration. Decide
whether duplicate groups deep-copy the recipe or reference an explicit asset before exposing
duplication. For the first single-galaxy slice, one record per anchor avoids accidental shared
editing. Do not implement an asset manager or multiple-galaxy browser just to establish this.

Migration must load existing version-3 projects with an empty galaxy collection. Validation
must reject invalid recipes/anchors atomically and preserve supported fields through save,
open, undo and redo. Removing an anchor must remove or explicitly detach its density record
in the same command. Copy/paste must remap both IDs. Never persist GPU textures or caches.

The lab's version-3 *study* JSON is not version-3 *project* JSON. Provide a deliberate
"Import galaxy study" command later; copying its top-level fields into a project would lose
data under the current validator. Import the recipe/material and convert tilt into the
instance orientation once. Camera/layout state and diagnostic presets remain preferences.

## Coordinate contract

The lab uses 1 scene unit = 1,000 ly and 1 field unit = 50,000 ly. Main map scene positions
use the loaded root coordinate-space unit, which may be ly, pc, AU or km. The active editing
space can differ again. `editingContext.gridScale` is a ruler preference, not a galaxy scale.

For an instance with field-unit length L ly, obtain its anchor in root coordinates through
`createCoordinateResolver`. Build `fieldToRoot = T(anchor) × R(instance) × S(L in root units)`
and use its inverse for density rays, brush picking and handle projection. Component-local
transforms stay inside the field. Derive cache footprint and semantic thresholds in physical
ly; do not feed a camera span measured in AU into the lab's kly thresholds.

Moving/rotating an entire galaxy should change this instance matrix without rebaking density.
Editing a component changes the recipe revision. Camera/material changes invalidate the
appropriate pigment image, not the density cache. At extreme root magnitudes, use a CPU
camera-relative transform before float32 shader uniforms. Test this rather than promising
unlimited astronomical precision; the present lab does not solve hierarchical scale transitions.

The existing coordinate resolver translates anchors and converts units; it does not implement
rotated coordinate spaces. An initial instance rotation therefore rotates density only. If
authored systems should follow a galaxy's rotation, establish that coordinate-frame behavior
explicitly before adding a whole-galaxy rotation command. Organizational containment alone
must not silently rotate or relocate star records.

## Rendering ownership: the first decision to measure

Choose the map canvas/pigment palette deliberately: the lab assumes light paper while the
main scene has a dark background. Paper belongs to the map presentation, not to each galaxy
clearing the framebuffer. The initial pass should alpha-composite pigment behind markers,
preserving the map's chosen background and existing UI theme.

Retain the existing map windows for the first adapter. Each renderer owns its GPU cache and
pigment targets, with a shared canonical recipe and CPU acceleration data. This duplicates
density payload and baking across contexts; the current lab's two-front/one-back bound would
apply per owner, not once to the whole map. Stagger generation, prioritize the active view,
and measure four-view total memory and edit latency before enabling editing in all windows.

A later shared-renderer/scissor or offscreen-copy arrangement could restore one cache owner.
That affects existing view lifetimes, pixel ratios, picking, log-depth rendering and export;
it should be a separate measured change, not hidden inside "add a galaxy". Do not assume a
WebGL texture baked in one context is a reusable cache in another, or create the lab's whole
second renderer/window system beside the map's existing one.

Extract reusable modules into a galaxy library only when this adapter has established their
contract: canonical model/evaluator; disposable per-renderer resources; cache policy;
pigment pass with explicit transform/appearance; optional editing overlays. Keep `main.js`,
fixture controls, file downloads, localStorage and example landmarks in the lab. The generic
workspace library should receive no galaxy-specific code.

## Small integration sequence and acceptance gates

1. **Read-only map spike:** one checked-in recipe, one existing map view, explicit physical
   transform, cache-only volume and normal authored star markers. Test Top/Front/Right/3D,
   projection changes, resize and group focus. No new project format yet.
2. **Four views:** establish per-context ownership and dirty pigment reuse. Measure the
   original map plus galaxy, including the continuously animated cube. Check context loss,
   split/join/dispose, root-unit conversions and retained camera navigation. Decide whether
   sharing renderers is justified by those measurements.
3. **Persistent import:** schema migration, import validation, stable anchor/recipe IDs,
   serialization, deletion/duplication rules and one unified history transaction. Add explicit
   save/open and undo tests before trusting new project records.
4. **One editing workflow:** connect the refined curve tool to selected galaxy data and
   `commands.requireIdle`/tool cancellation. Use map selection and history, preserve authored
   stars and YAML bindings, and cancel drafts before replacement or anchor deletion.

Each slice should be independently reviewable and reversible. Refine curve creation in the
lab first; the integration work described here remains a plan for later iterations.
