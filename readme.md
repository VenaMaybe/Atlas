# Star-map editor prototype

Run `npm install` once, then `python -m http.server 8000` from `map2` and open
http://localhost:8000/. The browser uses the locally installed Three.js modules,
so there is no build step or CDN dependency. Run checks with `npm test`.

## Current interaction

The default **Build** workspace shows the views and editing buttons, with the mouse/keyboard
reference on the left and the selected-system inspector on the right below the views.
Expand **Project — files and world settings** for open/new, project details and labeled coordinate
conventions. Expand **Import star data — optional** only when bringing in a catalog. All the
technical information remains available, grouped by the task it belongs to. Save stays in the
Build toolbar so normal editing does not require opening a panel.

- Hold right mouse on either view to anchor a footprint.
- While holding, scroll to adjust height; Shift gives finer adjustment.
- Release right mouse to commit a **star system**. Escape cancels.
- Left-click a footprint to select one system. A small red dot marks each selected footprint.
- Double-click a footprint in either view to select and focus that system.
- Shift-left-drag on either view draws a world-aligned box on the current grid plane.
  It selects any footprints overlapping the rectangle, regardless of system height.
- The light gray selection box and selected dots persist after release. Shift-drag replaces
  the selection; Escape, an empty click, clicking outside, or starting placement clears it.
  Orbiting, panning, zooming, and resetting cameras preserve selection and its box.
  A newly placed system automatically becomes the sole selected system.
- Enter focuses the grid and both cameras on the selected system when exactly one is selected.
  Focusing keeps the selection and removes the old floor's box; Enter does nothing for multiple selections.
- Left-drag orbits the perspective view; middle-drag pans; wheel zooms outside placement.
- Space restores the cameras' initial states. The demonstration cube is retained.
- Shift + Space returns the grid and both cameras' focus to the green cube at the galactic origin.
- Delete removes the selected systems from the store and both views, then clears the selection box.
- Firefox may force its context menu when Shift is held during right-click release.
- Save JSON downloads the current project; Open JSON loads one. New project starts an empty world.
- Ctrl/Cmd + S saves. Ctrl/Cmd + Z undoes; Ctrl/Cmd + Shift + Z or Ctrl + Y redoes.
  Text inputs retain their native text undo. Apply form edits before saving.
- Select one system to edit its name, notes and coordinates in the inspector. Clicking the controls
  preserves selection. Apply commits the entire form as one action; selecting another system discards unapplied system edits.
- The unsaved indicator tracks committed world changes, including undo/redo relative to the last save.
  Navigation and selection do not dirty a project. Opening a file clears history; saving does not.
- Files are local downloads, not writes back to the opened file. There is no backend or autosave;
  reopening/reloading requires a saved JSON file. The browser warns before leaving with unsaved edits.

## JSON projects and undo

Version 2 files use two-space indentation, with `project`, `spaces`, `systems`, and `sources`
collections. Coordinates are ordinary JSON numbers, not rounded display strings. IDs are strings.
Each space declares a distance unit, origin, axes, frame and reference epoch (a Julian year,
or null for unknown). Each system stores name, notes, editable position, space ID, and optional
catalog provenance. Original imported coordinates, units, epoch, distance uncertainty and CSV
fields are retained separately from editable positions. Moving/renaming a system never rewrites those observations.

Opening validates the complete file before changing the world: version, unique IDs, finite
numbers, units, references and containment cycles. Invalid files preserve the current project.
Legacy version 1 snapshots are migrated as fictional coordinates; they are never silently relabeled
as Sun-centered observations. Unsupported future versions are rejected.

The history controller stores at most 50 complete transactions. Placement, a batch deletion,
one submitted inspector form and an entire catalog import each count as one action. Undo/redo
restores IDs, source data and selection; selection rectangles and camera movement are transient.
Failed transactions restore the previous world. Systems owning internal coordinate spaces are
still protected against deletion until an explicit contents-deletion policy exists.
Snapshot history is appropriate for modest local projects; it is not intended for an entire Gaia catalog.

## Importing star-system catalogs

Use the plain CSV controls to select a catalog file, enter its name/release, and preview it.
Nothing is added until you confirm that each row represents a system and click Import preview.
The sample in `examples/catalog-template.csv` contains **synthetic test positions**, not real stars.
For a real-data test, open `examples/nearby-systems.json` or import `examples/nearby-systems.csv`.
This is the Sun plus 12 selected neighboring systems from HYG v4.1 at epoch 2000.0.
See [the source, transformations, grouping decisions and dataset license](examples/nearby-systems.md).
This first adapter accepts precomputed Cartesian coordinates; it does not derive distances from
parallax, transform equatorial RA/Dec, propagate proper motion, or group multiple stars into systems.
A catalog-specific adapter can later perform those operations before this common import boundary.

Required CSV headers: `name,source_id,x,y,z,unit,frame,epoch`.
Optional: `notes,distance_uncertainty`; extra fields are preserved in provenance. Quoted commas,
escaped quotes, multiline fields, UTF-8 BOMs and CRLF are supported. Source IDs remain strings,
including values larger than JavaScript's safe integer range. Importing the same catalog/release
and source ID twice is rejected. A preview becomes invalid when the world, file or catalog details change.

- `unit`: `ly`, `pc`, `au`, or `km`, explicitly supplied on every row. Positions are converted
  into the destination space's unit. Distance uncertainty remains in the original source unit;
  it is not interpreted as a full three-dimensional covariance.
- `frame=project`: coordinates already use the current project's axes and origin.
- `frame=galactic-sun`: Sun-centered Galactic Cartesian input, with X toward the Galactic center,
  Y toward Galactic rotation, and Z toward the north Galactic pole. The scene uses `(X, Z, -Y)`
  to keep a right-handed frame with Y up. The green cube marks the Sun in this kind of project.
- `epoch`: decimal Julian year, or an empty field for unknown. Rows must agree, and subsequent
  imports must match the project's epoch. No silent epoch propagation is attempted.

A first Galactic import into an empty world establishes its Sun-centered convention. Importing
those observations into a populated fictional world is rejected; start a new project first.
Original measurements are retained even if the working positions are later altered for worldbuilding.
These are static positions at a declared epoch, not a motion/orbit simulation.

Conversion uses the exact AU in meters, the parsec definition `648000 / pi` AU, and a light-year
based on a Julian year. Calculations use JavaScript double-precision numbers. Input/save operations
do not truncate digits; extra digits are not a claim of observational accuracy. Rendering keeps
geometry local to its object (stems use height differences), with Three.js computing view transforms
on the CPU before GPU upload. Galaxy maps and future AU-scale contents remain separate spaces;
arbitrary zoom from galaxies to individual planets in one scene is not implemented.

## Refactor plan and resulting structure

1. Name galactic markers **star systems**, reserving planets for later system contents.
2. Separate the generic position-placement interaction from the entity it creates.
3. Give tools an explicit editing origin, coordinate-space ID, and distance unit.
4. Keep world records independent from Three.js, and synchronize visuals through store events.
5. Keep view setup, styling, screen sizing, and application wiring separate.

| File | Responsibility |
| --- | --- |
| `scripts/map.js` | Application wiring, scene/cameras, animation order, cleanup |
| `scripts/views.js` | View type, renderer/controls setup, resize and teardown |
| `scripts/worldStore.js` | Plain `StarSystem`/`CoordinateSpace` records, edits, subscriptions, snapshots |
| `scripts/projectData.js` | Project types, versioned format, validation, legacy migration and JSON serialization |
| `scripts/units.js` | Explicit distance units and conversion constants |
| `scripts/history.js` | Bounded atomic undo/redo transactions and selection restoration |
| `scripts/catalogImport.js` | Pure CSV parser, import preview, axis/unit conversion and provenance |
| `scripts/editorUI.js` | Connect panels and toolbar; shared status/error feedback |
| `scripts/editorCommands.js` | Named actions used by tools, buttons and shortcuts; one history transaction per edit |
| `scripts/systemInspector.js` | Selected system's form, draft fields and source measurements |
| `scripts/projectControls.js` | Open/save/new, project form, coordinate labels and unsaved-state tracking |
| `scripts/catalogControls.js` | Optional CSV file selection, preview and import controls |
| `scripts/editorShortcuts.js` | Translate key presses into the same commands used by buttons |
| `scripts/uiElements.js` | Checked HTML element lookups for the panels |
| `scripts/mapNavigation.js` | Move camera focus/editing origin and reset views |
| `scripts/editingContext.js` | Current space/unit, movable editing origin, floor plane and coordinate conversion |
| `scripts/cursor.js` | Current floor hit and shared cursor marker; returns null for invalid hits |
| `scripts/positionPlacement.js` | Temporary position preview, input, confirmation callback and cancellation |
| `scripts/selectionState.js` | Shared transient selection IDs and subscriptions, independent of world records |
| `scripts/selectionTool.js` | Footprint picking, persistent ground box, input ownership and Enter-to-focus |
| `scripts/spatialMarker.js` | Reusable marker + footprint + stem, positioning and per-instance resource cleanup |
| `scripts/systemVisual.js` | Attach a saved system ID and record to a spatial marker |
| `scripts/systemLayer.js` | Subscribe to store edits and create/update/remove system visuals |
| `scripts/visualAssets.js` | Shared geometry/materials, visual factories and appearance constants |
| `scripts/screenSize.js` | Per-camera size conversion for screen-sized markers |

`planetPlacement.js` is replaced by `positionPlacement.js`; `planetVisual.js` by
`systemVisual.js`. The root type is `StarSystem`, with `addSystem`/`getSystems` store methods.
JSDoc type imports reference the module owning each type, rather than depending on `map.js`.
`jsconfig.json` enables type checking across the scripts.

## Coordinates, focus, and future scales

The initial coordinate space is `galaxy`. One scene unit means one light-year (`ly`),
X/Z form the editing floor, and Y is height. A system stores a position and `spaceId`.
Its placement footprint is a display aid, not another saved astronomical object.

An editing origin is **not a parent relationship**. Calling `context.setOrigin(position)`
moves the grid and cursor's floor, cancels an active placement, and updates displayed stems.
It never changes stored system positions. `context.toWorld(localOffset)` and
`context.toLocal(position)` convert between the editing origin and the space's coordinates.
The current frame is translated, not rotated; both views share the same context.

For example, focusing around a system at (100, 20, 50), then placing at local
(3, 2, -2), means a saved position of (103, 22, 48). These systems remain neighbors.
`map.js` exports `worldStore`, `editingContext`, `selectionState`, `history`, and `focusOnSystem(systemId)` as integration
points. The focus hook also moves both cameras and updates their Space-key reset states.
Selection now supplies the focus UI through Enter; no global variables are added.

Selection is editor state, not a stored astronomical fact. The system layer subscribes to it
and toggles visual indicators. Selection-box fill/border geometry and red-dot geometry,
colors, sizes, and offsets all live in `visualAssets.js`. Shift-drag captures input before
OrbitControls so it cannot also pan the camera. Ordinary left-drag still orbits.

Opening a system's **contents** is a different operation. `store.addSpace(name, unit, parentSystemId)`
can describe an internal space (for example in AU); create a context and entity layer for that
space when implementing that editor. Do not scale a galaxy and planetary orbits into one
giant coordinate range. Individual stars, planets and stations will need their own records
and layers; this refactor does not pretend they are already implemented.

## Data flow and extension points

To follow the code, start at `scripts/map.js`: it constructs the store, views, tools and UI,
then connects them. The flat file layout is intentional; module names describe their responsibility.

A complete example is **placing a system**:

1. `positionPlacement.js` handles the right-drag preview and confirms a position.
2. Its callback is `commands.placeSystem`, connected in `map.js`.
3. `editorCommands.js` wraps `store.addSystem` and selection in one history transaction.
4. `worldStore.js` stores the plain record and emits `system-added`.
5. `systemLayer.js` creates a `systemVisual.js` instance using `visualAssets.js` shapes.
6. The inspector reacts to selection and shows the same stored record.

Editing a name takes a parallel path: `systemInspector.js` reads the form, calls
`commands.editSystem`, and the store emits `system-updated`. Buttons and keyboard shortcuts
call named commands; panels do not manipulate meshes or implement their own history behavior.
Saving is separate: `projectControls.js` serializes the committed store through `projectData.js`.

`updateSystem` and `removeSystem` follow the same path, so tools do not maintain duplicate data.
Only the active space's systems are drawn. Returned data, snapshots, and event payloads are copies.

- New placement tools can reuse the position tool and supply a different `onConfirm` callback.
- The JSON adapter validates and serializes `store.getSnapshot()`. Opening a different project
  replaces the world. History restoration and imports publish only changed system records;
  unaffected meshes keep their identity. Project-detail edits update metadata without a scene rebuild.
  A future backend can reuse this plain-data boundary;
  authentication, autosaving and storage synchronization are not implemented.
- Political claims, factions and routes should be separate records linked by IDs, not marker colors.
- Keep physical coordinates in records and camera focus, footprint appearance and pixel size in views.
- Controllers expose `dispose()` to remove listeners/subscriptions. Per-instance stems are disposed;
  shared materials/geometries belong to `visualAssets.js` and last for the page lifetime.

The grid is a 20-unit visual guide with a circular fade from radius 6 to radius 10,
configured in `visualAssets.js`. Like the previous prototype, placement can extend
beyond its edges on the mathematical floor. Marker size is fixed in scene units; the cursor
is compensated per view to remain approximately six CSS pixels across.
