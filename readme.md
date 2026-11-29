# Celestial worldbuilding editor

From `map2`, run `npm install` once, then `python -m http.server 8000` and open
http://localhost:8000/. Three.js is loaded from the installed local modules; no build step.
Run checks with `npm test`. See [dictionary.md](dictionary.md) for brief descriptions of each JS file.

## Current structure

The world contains two kinds of records:

- **celestialGroups** are named collections: stellar systems, planetary systems, associations,
  or custom groups. They may contain objects or other celestialGroups.
- **celestialObjects** are individual bodies: stars, planets, moons, brown dwarfs, small bodies,
  or other objects. A rogue planet is a planet without stellar-system membership.

Both kinds have an ID, name, notes, coordinate-space ID, position and optional catalog provenance.
`parentGroupId` on an entity is its single membership link; child lists are derived from that.
Bodies additionally store mass (kg), luminosity (W), temperature (K), radius (km) and age (years),
with null for unknown measurements. For a star, temperature means effective temperature;
for other bodies, document the chosen temperature definition in notes. Groups have no fabricated
aggregate radius or surface temperature.

Membership is independent of coordinates and does not assert an orbit or gravitational binding.
Grouping neighboring systems does not make them move together. A coordinate space may separately
be anchored to a celestialGroup; positions stored in that space move if its anchor moves.

The implementation plan is in [celestial-plan.md](celestial-plan.md).

## Building and selecting

- Choose what to place: a stellar-system celestialGroup or an individual body type.
- Hold right mouse to anchor the footprint, scroll to adjust height, then release to commit.
  Height adjustment follows the camera's world-units-per-pixel conversion, so zooming in
  gives finer movement. Shift makes it ten times finer again; Escape cancels.
- Left-click a footprint to select; double-click or Enter focuses around that entity.
- Shift-left-drag selects footprints using a rectangle on the editing floor. The rectangle
  persists through orbit, pan and zoom. Empty clicks, Escape or a new selection clear it.
- Left-drag orbits the perspective view, middle-drag pans, and wheel zooms outside placement.
  The circular editing grid follows the focused position and height. Its spacing adapts
  independently to each view's zoom: finer subdivisions fade in between existing lines.
  Flat X/Z ruler labels show signed distances from the focus. Display units adapt between
  light-years, AU and km with zoom, independently per view. They switch down when an
  80-pixel interval falls below 0.01 of the larger unit, and back up at 0.015 to avoid flicker.
  Grid lines and labels crossfade to round intervals in the new display unit (for example,
  5000 AU or 10000 km). Saved coordinates and editing units remain unchanged.
  Native middle-button autoscroll is disabled on the canvases.
- The hierarchy list can select individual bodies whose footprints overlap at a distant scale.
  Ctrl/Cmd-click selects several entries in the native list.
- **Group selected** creates a celestialGroup around the outermost selected entities.
  Selected descendants of another selected group are not grouped twice.
- **Ungroup** dissolves the selected containers and preserves their contents, IDs and physical positions.
  Local positions anchored to a dissolved group are rebased into its containing coordinate space.
- **Delete** removes the selected entities; selected celestialGroups include their descendants.
  Other entities using a deleted group's local space are rebased rather than lost. Undo restores everything.
- The inspector edits the selected entity. A membership dropdown also allows moving a body or
  group into an existing celestialGroup. Cycles, missing references and invalid measurements are rejected.

Grouping, ungrouping, deletion and inspector edits are complete undoable transactions.
The default workspace retains the mouse/keyboard paragraphs on the left and inspector on the right.
Project files and coordinate details remain in the Project dropdown. CSV importing remains disabled.

## Focus and coordinates

There is one shared celestial scene. Rendering never filters objects by the current focus or space.
In expanded mode, all body records and empty-group markers are drawn wherever they physically are.
Normal camera clipping, occlusion and subpixel overlap still apply: several planetary imprints can
coincide at a neighborhood scale. No artificial separation or spacing inflation is applied.

**Focus** moves the editing floor and camera target. **Enter celestialGroup** switches the grid's
editing units/scale to that group's local coordinate space. A stellarSystem defaults to AU;
a planetarySystem defaults to km; custom groups and associations default to the root distance unit.
The grid picks a power-of-ten cell spacing large enough to frame the group's recorded contents.
Each cell's distance is shown explicitly. A newly needed coordinate space is an undoable world edit.

**Leave celestialGroup** enters its containing group, or returns to the root. Shift + Space returns
to the root origin (green cube); Space restores camera states around the current focus.
Changing focus never alters saved membership or positions. Placement converts a root-scene hit
into the active space's units and adds the entity to the entered celestialGroup.

Each coordinate space declares its distance unit (`ly`, `pc`, `au`, `km`), anchor group, frame,
axis convention and reference epoch. Local axes are aligned with the shared scene; this editor
does not yet support rotated local frames or dynamic orbital mechanics. All quantities use finite
JavaScript double-precision numbers. Transforming between distant absolute and tiny local coordinates
is subject to floating-point precision; this is not arbitrary-precision astronomy software.

## Representation and size modes

Group representation is independent of the editing focus:

- **Expanded contents** traverses members, including nested celestialGroups.
- **Primary objects** represents a group by one or several chosen descendant bodies.
  These can be planets even if the group also contains a star.
- The inspector stores each group's primary IDs and optional expanded/primary override.
  Collapsed groups with no chosen primaries use their triangle marker, even when they contain bodies.
  Expanded groups continue to show their members. Old catalog systems are not assigned invented stars.

The body-size slider applies separately before rendering each camera:

- The right endpoint uses **uniform screen markers** for bodies. Group symbols retain their own presets.
- The left endpoint uses **physical radii** stored in km, converted into the root scene unit. Known bodies
  receive no minimum sphere size; distant planets can become subpixel. Unknown radii use a schematic marker.
- Intermediate values geometrically blend physical and uniform sizes, retaining relative size differences.

Footprint rings remain schematic/pickable in every mode, so tiny planets retain imprints.
Changing size mode never changes position, orbital separation, saved radius or camera projection.
Orthographic/perspective cameras are separate from these size choices. Viewport clipping adapts
to all rendered geometry, including the full zoom-scaled grid, after each view's marker sizes are
applied. Near/far planes cover close bodies and remote systems together; logarithmic depth is enabled.
Large datasets still need future culling/instancing.

Global view settings are session preferences; group primary choices and overrides are saved.
These are static records, not simulated motion, orbital solutions or automatic scale-dependent labels.

## Projects, saving and undo

The YAML panel above the views is a separate scratch editor and starts empty. It uses the reference
site's Ace 1.36.2 settings, Material Icons, and YAMLJS 0.3.0 validation. Ace's YAML worker supplies
gutter errors; the checkmark opens validation output below using the reference's error format.
Fullscreen is an in-page overlay, with Escape to return. The history icon restores the last nonempty
text saved in this browser; ordinary undo/redo uses Ace's keyboard shortcuts. The disk icon downloads
a local YAML file instead of publishing online. Text and undo are independent of the map and project JSON.
All dependencies, fonts, and workers are served locally; third-party assets and licenses are in `assets/vendor`.

Entity edits apply automatically as valid values are entered. Project details retain their own Apply button.
**Save project** downloads a readable JSON file.
It does not overwrite the opened file. There is no autosave/backend; open the latest download
to continue later. The unsaved indicator compares the world to the last saved/opened state.
Undoing back to that state clears the indicator. Camera movement and selection do not dirty the world.

Version 3 project files contain `project`, `spaces`, `celestialGroups`, `celestialObjects` and `sources`.
Version 1/2 files are migrated on open: old systems become stellarSystem celestialGroups with their
IDs, positions, notes and provenance preserved. Their contents remain unknown until entered as body records.
Nothing infers a star count or invents a central star. Source records and original measurements
remain separate from editable worldbuilding positions.

The history controller keeps up to 50 before/after world snapshots, along with selection IDs.
One placement, grouping, ungrouping, deletion batch or field-editing session is one action.
Failures roll back the entire edit. Undo/redo restore changed records without recreating unaffected
visuals. Saving leaves history intact; opening/new project clears it. History, selection and camera
state are not written to the project JSON.

Ctrl/Cmd + Z undoes, Ctrl/Cmd + Shift + Z or Ctrl + Y redoes, and Ctrl/Cmd + S saves.
Text inputs retain native text undo. Correct any incomplete entity fields and apply pending project details before saving.

## Examples

- [celestial-groups.json](examples/celestial-groups.json): fictional stellar group containing a star
  and a nested planet–moon group, plus a rogue planet and neighboring empty stellar group.
  Open it, select the stellar group in the hierarchy and Enter; then Enter the planetary group.
  Physical values are illustrative, not catalog measurements.
- [nearby-systems.json](examples/nearby-systems.json): a legacy-format real-data sample with the
  Sun and 12 nearby systems from HYG v4.1, epoch 2000.0. It migrates to celestialGroups on open.
  [Dataset notes, grouping decisions and license](examples/nearby-systems.md).

## Finding your way through the code

Start with `scripts/map.js`, which connects the store, tools, rendering and controls.

1. `positionPlacement.js` confirms a scene position.
2. `editorCommands.js` converts that position and wraps a store edit in history.
3. `worldStore.js` validates and stores the celestial entity, then announces the change.
4. `celestialScene.js` resolves nested coordinates and representation choices.
5. `celestialLayer.js` synchronizes visuals; `celestialVisual.js` sizes each marker for each camera.
6. `celestialInspector.js` reacts to selection and edits that same stored record.

`sceneControls.js` owns the hierarchy/group/view controls. `renderSettings.js` owns temporary view
preferences. `visualAssets.js` owns all geometric shapes and materials. `projectData.js` owns
types, JSON validation and migration. `projectControls.js` owns file downloads/opening.
The small flat modules are listed in [dictionary.md](dictionary.md).

## Parked CSV work

CSV input remains commented out in HTML. Its UI import/setup/disposal are commented in
`editorUI.js`; the files live in `test csv data in/` and are not loaded by the editor.
Offline tests still exercise the parser, conversions and sample builder against the current model.
`node "test csv data in/build-nearby-example.mjs"` rebuilds the nearby example from its source subset;
`--refresh` fetches upstream data. No catalog is fetched during normal editor use.

The parked adapter accepts already-derived Cartesian positions and retains catalog IDs as strings.
It converts explicit units/frames and rejects incompatible epochs, duplicates and invalid values.
It does not infer membership, convert raw parallax to distance, or propagate proper motion.
