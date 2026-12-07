# Celestial worldbuilding editor

From `map2`, run `npm install` once, then `python -m http.server 8000` and open
http://localhost:8000/. Three.js is loaded from the installed local modules; no build step.
Run checks with `npm test`. See [dictionary.md](dictionary.md) for brief descriptions of each JS file.

## Choosing tests

During development, run the suite for the feature or library being changed. These
commands include related app integration checks where available; some suites overlap
deliberately. All existing unit tests remain available.

| Command | Coverage |
| --- | --- |
| `npm run test:interaction` | Controllers, map movement/placement/selection, tools, cameras and projection |
| `npm run test:workspace` | Workspace layout, tabs, floating windows, gestures and shared state |
| `npm run test:galaxy` | Galaxy fields, construction, caches, backend, diagnostics and render settings |
| `npm run test:atlas` | Atlas documents, styles, symbols, fixtures and measurement helpers |
| `npm run test:scene` | Scene hierarchy, persistence, commands, history and YAML-to-scene updates |
| `npm run test:yaml` | YAML formatting, scene updates and document persistence |
| `npm test` or `npm run test:all` | Every app and blender-workspace unit test |

For a narrow edit, an individual file also works, for example
`node --test tests/movement.test.js`. Before finishing, check both the changed library
and the app features that use it. Shared coordinate math, project persistence, schema
migrations and broadly used scene state warrant the complete unit suite. Run the complete
suite before merging or releasing; focused suites do not replace that check. The full
suite discovers new `*.test.js` files in `tests/` and `libraries/blender-workspace/tests/`;
add tests in other library directories to `test:all` when introducing them.

Browser acceptance tests (`tests/*.browser.mjs`) are separate: run the relevant scripts
for UI or integration changes. Run GPU measurement scripts sequentially, and only when
rendering or performance changes need measurement. Unit-suite commands do not launch
browsers or GPU benchmarks.

Startup restores editors and preferences synchronously, then yields for a browser paint
before drawing the initial maps one view per frame. Galaxy GPU initialization follows
those base views and runs outside placement handlers and statistics updates. Inspecting
a saved galaxy from YAML or settings alone does not initialize its density backend.
The field shader shares sampling code between integration and peak searches, and
precompiles against its floating-point destination to avoid compiling again on the
first draw. Cold driver compilation can still take seconds. Run
`node tests/startup.browser.mjs` to check restoration and completed galaxy rendering.
Performance marks `map-startup-ui-ready`, `map-startup-render-start` and
`map-startup-base-ready` separate restored panels, the post-paint render start and base
map rendering; none means density streaming is done.

Density workers start one at a time, waiting for each module's import-ready
handshake before starting the next. Once started, they produce density in parallel.
This avoids the concurrent module-start failure observed in Firefox diagnostics.
A startup failure triggers one delayed replacement of the failed worker; healthy
workers keep running and can take over interrupted jobs. Numerical producer errors
remain stopped until their recipe changes.
`node tests/galaxyWorkers.browser.mjs --firefox --single --fail-startup` checks
recovery from a failed first worker, actual density rendering, and saved-project reload.
Worker startup traces retain the first error, import-ready handshake and recovery
events. After reproducing an error in the main app, open
`test/worker-diagnostics/` to copy its persisted trace alongside script-download,
sequential-worker, concurrent-worker and staggered-pool probes. The trace is local diagnostic
storage and does not join or modify the saved project.

The separate [galaxy atlas material study](test/galaxy-atlas/README.md) is available at
<http://localhost:8000/test/galaxy-atlas/>.
It tests volumetric pigment, density painting and different map scales in our workspace
library. Its model and saves are independent of the main project. The experiment now
uses automatic hybrid rendering with GPU-generated overview/local caches and direct
procedural components, with editable 3D curves and a component inspector; see its
[construction and measurement report](test/galaxy-atlas/PHASE3.md).
The [consolidation review](test/galaxy-atlas/PHASE3_5.md) includes a reproducible multiscale
study and an [integration plan](test/galaxy-atlas/INTEGRATION.md) for the main map.

The reusable [interaction controller library](libraries/interaction/README.md) powers
map placement/movement and the lab's curve editing. Its [standalone controller demo](libraries/interaction/demo/index.html)
shows spatial handles, rings, curves, scalar channels and a separate 2D profile editor.

## Map workspace

Use **Area options ? Duplicate into new window**, or Shift-drag an area's corner,
to open its complete tab group in a linked browser window. Map objects, YAML (including
unfinished text), selection, placement choices, undo/redo, themes and render preferences
stay shared. Cameras, projection, editing frame, tabs and layouts stay independent after
the initial copy. Hidden map tabs stop participating in rendering until shown again. Each browser window
owns its renderer and density caches; GPU resources are not shared across browser windows.
Reloading retains the live project; closing the original window does not disconnect popouts.
Opening another project updates all windows in that session. Save project JSON for a portable file.

The connection uses same-origin browser storage and reports blocked popups or unavailable
storage. It keeps a validated project, compact undo changes and YAML draft together;
known stale edits are rejected with a retry message. Truly simultaneous writes use the last
stored value; this is not collaborative text merging. Native dragging/docking between browser
windows is not supported. The bridge is [liveMapSession.js](scripts/liveMapSession.js).
Run `node tests/mapPopout.browser.mjs` for the real two-window acceptance check.

The main page now uses [our workspace library](libraries/blender-workspace/README.md).
**Scene Outliner** provides a simple indented hierarchy of scene groups, objects and
density recipe children. Click a row to share selection with maps and inspectors; Up/Down
and Home/End navigate the list. Multiple outliner windows follow the same selection.
The **Properties** window follows the selected object or density child and shows relevant
collapsible sections: identity/position/physical data, density parameters and appearance
overrides. Pin a target to keep inspecting it while selecting something else; each window
remembers its target, follow/pin state and expanded sections. Choose shared atlas styles or
density materials in the same target menu, or follow the links under **Shared styles and
materials**. Scope text distinguishes object overrides from shared asset edits; **Inherit**
restores shared appearance settings. Shared assets stay pinned while scene selection changes.
Object movement uses the same physical translation as the map tools, including descendants;
positions show their coordinate-space units. Catalog provenance is read only.
The former Galaxy editor, Object presentation, Atlas Style and Galaxy appearance window
types migrate to Properties, including tiled/floating tabs and their saved asset targets.
Their existing forms remain reusable inspectors over the same YAML documents and history.
New density shapes, curves and operations are independent scene objects. At the scene
root, **Add** places them directly at the root. Enter
an ordinary celestial group to place objects inside it; selecting a group alone does
not enter it. Groups may contain shapes, stars and nested groups in any combination.
Grouping is organizational and does not create an extra density field or change the sum.
Existing galaxy presets/recipes retain their compatible authoring data and evaluation.

Choose a shape and hold the right mouse button for an immediate wire preview. Its editing outline
starts about 160 screen pixels across, converted to physical size at the placement point.
The preview uses the same editing outline shown after placement; conservative cache bounds and faint tails can extend beyond it. Drag right/left to enlarge/shrink it; Shift gives fine control. Wheel adjusts height as
before. Release commits one undoable object; Escape cancels without creating records.
Palette drag/drop also uses screen-relative sizing. Moving or zooming the camera afterward
does not resize existing objects. **Field unit (ly)** in Properties exposes their saved scale.

Operations and Void shapes have an explicit **Operation target**: a shape, celestial group
or the whole scene. Scope is independent of the operation object's hierarchy parent.
Group operations apply to the combined contribution once, including nested groups; child
scopes run before ancestor scopes. Within one scope, scene object order defines operation
order, including brush stamps. Earlier/Later changes that order. Independent channel-unit
cohorts remain separate. A group targeted by an operation must be retargeted before it can
be ungrouped; deleting a target deletes its dependent operations rather than broadening
those operations to the whole scene. Ordinary groups without targeted operations can be
freely grouped and ungrouped while preserving their shapes and physical positions.

Project JSON is version **7**; versions 1-6 remain readable. Each native density object is
an ordinary celestial object with one equation in `density`, optional `densityTarget`, and
the usual ID, position and membership. It has no fabricated physical measurements. The
backend compiles transient expression scopes only where operations need them; those are
not authored groups or saved voxel data. Existing group `density`/`galaxy` recipes keep
one authoritative payload and their original clamp/seed/channel semantics. The historical
`galaxy:`/`galaxyPart:` document addresses remain compatible. New objects use their actual
scene ID for selection, Properties, controller gestures and history.
Run `node tests/galaxyOwnership.browser.mjs` for native placement, trusted sizing/precision/
cancel gestures and actual GPU composition; `node --test tests/galaxyOwnership.test.js`
checks nesting, scoped operations, movement, persistence and compatibility.
Run `node tests/sceneOutliner.browser.mjs` to check hierarchy, selection, editing and undo.
Run `node tests/properties.browser.mjs` for inspector follow/pin, scoped edits, inheritance,
physical movement, undo and workspace restoration; migration unit tests are in `tests/atlasProperties.test.js`.
Windows offer **Map view**, **Add**, **Place**, **Scene Outliner**, **Properties**, **YAML editor**,
**Atlas key**, **Theme**, **Render Settings**, and **Render Debug** in the editor-type dropdown.
The **Theme** window has independent **UI** and **Atlas** Dark/Light switches, remembered
locally. UI controls the window chrome, menus, placement shelf and YAML editor. Atlas
controls the map background, grid and text, using the lab's warm paper and muted teal
palette in Light. Cursor, body, stem, footprint and selection colors stay the same in both
atlas themes. Theme preferences are separate from scene data and undo history.
Scene Label text uses the same display-resolution, pixel-aligned rendering as object
names; flat grid text uses high-DPI textures and anisotropic filtering for angled views.
Choose **Add** for a compact placement shelf: **Celestial group / system**, **Galaxy**, **Star**,
**Planet / rogue planet**, **Moon**, **Brown dwarf**, **Small body**, **Label**, and **Other object**.
Drag an item onto a map to place it on that view's editing plane, or click it and use the normal
right-hold/scroll/release placement tool in any map to set depth. The item stays chosen for repeated
placement across all map windows. Both methods create scene entities with shared selection
and undo/redo. Switching window types preserves the map camera; the chosen window type is
remembered with the layout. The default four-map layout is unchanged.

Choose **Place** to position existing unplaced YAML entries. Named tiles show their parent
path and wait until their parent is placed; Main and attached information inherit location
and have no tile. Clicking a tile enters and frames its parent before preparing right-click
placement. Dragging it onto a map keeps the camera framing. Placement preserves the record's
ID and hierarchy, removes its tile, and supports undo. Escape or Cancel stops preparation.
The YAML status becomes the underlined **There are unplaced items.** link while valid entries
still need placement. Clicking it opens or reuses a floating Place window through the workspace
API. YAML errors and incomplete edits keep their own status instead.

The floating toolbar in the focused map chooses one shared tool. **Select/place** is
the default interaction (**V**); **M** switches to Move. **Move** lets you drag an object or its footprint: Top moves along
X/Z, Front along X/Y, and Right along Z/Y. In Free orbit, drag the object up/down to change
only its height, or drag its footprint to move along X/Z. Plane drags keep the grab point under
the mouse. Scroll during the drag to change the perpendicular coordinate; Shift-scroll is ten
times finer. Release to commit one undoable move; Escape or right-click cancels and keeps
selection. Selected objects move together, and a moved group carries its contents without
moving selected descendants twice. Main and attached entries must move with their parent.
Picking treats containers spanning at most 32 screen pixels as one group, independently in
each map and regardless of group display mode. Zoom in to resolve individual members, or
enter a container to edit its contents directly. Main markers move their movable parent;
nearly overlapping body/footprint handles favor moving across the ground rather than height.
Empty-space dragging still navigates the camera, and Shift-drag still selects a box.
Shift-click adds an object to the selection or removes an already selected object;
Shift-clicking empty space preserves the selection. A plain click selects only its target.
Below Frame, the folder-arrow buttons enter the selected celestial group (**C**) or exit
to its parent (**X**). Select one placed group or one of its visible bodies to enter;
selecting a star or planet with children enters its own local group; selecting a leaf body
enters its nearest containing group. X follows each parent, including stars and planets,
back to the root. Exit is disabled at the root.
These shortcuts work from a map canvas and do not intercept typing in YAML or other panels.
In Move mode, right-drag pulls the camera across the X/Z ground at a fixed height and
viewing angle. Only that map's camera moves; Escape cancels the camera pan.
Choosing an item in Add returns to Select/place. Previews appear across all maps without
changing saved records; invalid YAML prevents committing a move.

**YAML editor** mounts the existing Ace editor with its Sample, history, open/save, copy,
format, validation, placement-data export and font-size tools. Its fullscreen button maximizes
the workspace area. Split it or open it in several windows to edit the same shared document;
map edits and YAML edits use one scene and undo history. Invalid drafts preserve the last valid
scene and block map edits until corrected or undone. Switching or closing editor windows does
not discard the document. Layout preferences remember the window type; save project JSON to
preserve the scene across reloads. The main workspace contains just the editor panel, without
the legacy unplaced-object list or inspector.

The Map view header contains direction and projection
dropdowns: Top (X/Z), Front (X/Y), Right (Z/Y), or Free orbit; Orthographic or Perspective.
The reverse button switches to Bottom, Back or Left. The onscreen X/Y/Z gizmo also changes
direction; clicking the current axis again reverses it. All six axes support keyboard activation.
The default four-window layout shows Top, Front, Right and a free perspective camera.
The visible ground grid and footprints always lie on X/Z at the editing focus's Y height;
stems connect vertically along Y. Viewed edge-on, the surface grid crossfades into a thin
ground ruler with fading ends, zoom-adaptive distance ticks and labels. It stays at the same
world position when panning; Front/Back measure X and Right/Left measure Z. Body selection
and placement still use invisible X/Y or Z/Y interaction planes.
Resize borders, split/join corners, adjust camera settings in a header, or use Ctrl-Space
to maximize the view under the mouse. Layout and camera preferences are remembered locally.

All windows share one world, selection, history and editing origin. Left/middle drag pans
named orthographic views; left drag orbits perspective views and Free orbit views with either
projection. Orbiting away from a named perspective angle changes its direction label to Free orbit. Wheel zooms,
right hold/release places an object, and wheel while placing changes the perpendicular
coordinate (Y in Top/Free, Z in Front, X in Right).
Shift-wheel gives finer placement. Shift-left drag selects a box; Enter or double-click
focuses a selected object. Delete removes selected objects, Ctrl-Z/Shift-Ctrl-Z undo/redo
world edits. Space restores the focused view's default angle and remembered framing span around
its remembered frame center, keeping its direction and projection mode. Shift-Space returns the invoked view to the active editing origin and default scale while preserving rotation, and Ctrl-S downloads project JSON.
Workspace layout undo is available in the area menu and remains separate from world undo.

The previous interface is preserved at [legacy.html](legacy.html), with its YAML editor,
inspector, project controls and help. The inspector, project controls and help are not mounted
in the new workspace yet.
Workspace preferences do not save world data: project JSON remains the world save format.
The single-editor layout uses a new preferences key (`starmap.map-workspace.v2`); previous
three-editor preferences remain untouched under the older key.
The sections below also describe features currently available through that legacy interface.

For browser integration checks run `node tests/mapWorkspace.browser.mjs` (Chrome required;
set `CHROME_BIN` if needed). This checks real cameras, placement, resizing, switching,
shared state and workspace persistence.
`node tests/markerVisibility.browser.mjs` replays a saved two-group scene and checks rendered
marker/footprint pixels at the shallow camera angle that previously made them disappear.
`node tests/moveTool.browser.mjs` checks real dragging, depth scrolling, cancellation,
multi-selection, tool switching and shared undo across the map views.

### Shared Map View renderer

`scripts/mapRendering.js` owns one Three.js WebGL renderer/context for the map session.
Each Map View keeps its own camera, controls and display/input canvas. After preparing the
scene for that camera, the shared renderer draws a complete frame offscreen and copies it
immediately to the window's canvas. Tools use `getViewCanvas(view)` for input, projection
and screen sizes; `view.renderer.domElement` is the detached GPU canvas.

Antialiasing, logarithmic depth, full window resolution and the existing maximum 2× device
pixel ratio are retained. World, camera, tool, theme and pointer changes invalidate display
images. The CPU animation/tool loop remains; unchanged views skip GPU draws and copies
unless the rotating origin marker is visible. Hidden editors do not render, and retain
their camera/surface as before. Closing a window releases its surface without disposing
the shared GPU. Context restoration redraws the windows from the existing scene.

The legacy page also uses this owner, retaining its continuous render loop. Phase 1 changed
GPU ownership while preserving the existing scene. Galaxy integration below builds on that
owner. Canvas copies and resizing the shared buffer still have costs; the Phase 1 checks
are not galaxy-performance benchmarks.

`node tests/mapRendering.browser.mjs` checks one actual context across eight split views,
pixel equality with direct WebGL at 1×/2× DPR, idle redraws, context recovery and disposal.
`node tests/theme.browser.mjs` checks independent UI/Atlas themes and high-DPI label behavior;
`node tests/orthographicRuler.browser.mjs` checks 24 side-view/zoom/viewport combinations.

## Template galaxies in the shared map

Choose **Galaxy** in Add, then drag it onto a Map View or use right-hold/scroll/release.
The center is a selectable Celestial Group containing a deterministic bulge/disk/spiral
recipe. Press **F** or use **Frame selection** in the map tools to fit its physical extent.
Framing changes only visible cameras, leaving the editing origin and grid spacing intact.
Space restores the invoked view's default angle and remembered framing scale around its
remembered frame center. Shift-Space returns that view to the active editing origin and default
scale while preserving rotation. Ctrl-Space maximizes or restores the window without resetting its camera. Galaxies are about
100,000 ly across by default, so framing matters when placing them in the initial small-scale map.

Multiple galaxies and authored stars occupy the same world. Density contributions are
summed and clamped before one cartographic pigment integration. Move a center with the
existing **M** tool; its density follows the preview, cancellation and shared undo. No
fictional star cloud or separate galaxy scene is created. Inspect and edit the recipe's
contributors through Properties and the Scene Outliner.

**Ctrl/Cmd-S** downloads the normal project JSON; **Ctrl/Cmd-O** opens it from Map View.
The clean YAML outline recognizes `[Galaxy]` and preserves matched procedural definitions
when names or hierarchy change. Reclassifying a galaxy as an ordinary group preserves
its density; deleting the group removes its field, and undo restores it. Definitions
are saved in project JSON, not embedded in YAML notes.

Density owners use the shared sparse density backend. Render Settings controls the
density block budget, image pixel budget and sampling quality; Render Debug exposes
cache and LOD diagnostics. Project capacity is separate from the amount of detail that
can be resident at once. The fixed-volume limits in the original integration study
below describe that earlier experiment.

See [the implementation contracts and limits](test/galaxy-atlas/INTEGRATION.md).
Run `node tests/mapGalaxy.browser.mjs` for placement, GPU overlap, movement, saving,
YAML, camera/window lifecycle and restoration checks. It also writes a measured drag
report to `test/galaxy-atlas/benchmarks/main-map-phase2.json`.

## Current structure

The world contains two kinds of records:

- **celestialGroups** are named collections: galaxies, stellar systems, planetary systems, associations,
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

Names appear beside bodies and groups at a consistent screen size. They avoid nearby markers
and other names, with selected names taking priority. Label appearance is in `visualAssets.js`.

- Choose what to place: a stellar-system celestialGroup or an individual body type.
- Hold right mouse to anchor the footprint, scroll to adjust height, then release to commit.
  Height adjustment follows the camera's world-units-per-pixel conversion, so zooming in
  gives finer movement. Shift makes it ten times finer again; Escape cancels.
- Left-click a footprint to select; double-click or Enter focuses around that entity.
- Shift-left-drag selects footprints using a rectangle on the editing floor. The rectangle
  persists through orbit, pan and zoom. Empty clicks, Escape or a new selection clear it.
- Left-drag orbits the perspective view, middle-drag pans, and wheel zooms outside placement.
  The circular editing grid follows the focused position and height. Its spacing adapts
  to zoom at each camera's orbit target, so panning and orbiting around an offset target
  preserve its fade radius and subdivision scale while the grid stays anchored to the focus.
  Finer subdivisions fade in between existing lines.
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
only the invoked view to the active editing origin at its default scale, preserving rotation and without leaving
the active group. Space restores that view around its remembered frame center at the remembered
framing scale.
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

The YAML panel defines the same world as the map and forms. Start with `Locations: []`, paste a
Locations outline, open a YAML file with the folder icon, or click Sample. Opening YAML replaces
the outline as an undoable edit; it does not merge two worlds. Each location has a
`name`, `type` list, optional `info`, and optional nested `contains`. A planet with moons remains a
body, not a group marker. `[City, Planet]` means one planet with descriptive tags; it creates no city map.
`[Label]` creates atlas-style text, with an editing footprint only while selected.

`[Star, Main]` (or another spatial type with `Main`) automatically sits at its parent's local
origin, or the scene origin at the root. Only one Main is allowed per parent. It follows the
parent without appearing in the unplaced list. Main overrides an explicit position; coordinates
are removed from its YAML because the tag defines the position. Remove Main to place it manually.

A standalone `[City]` nested under a planet is attached information: it inherits the planet's
location, has no independent marker, and is not offered for placement. Its name, info and other
YAML fields remain editable and saved. `[City, Planet]` is still one physical planet with a city;
it needs placement unless it is also Main. A standalone City must have a parent. Use `[Label, Surface]` for coasts, islands, regions and
other text belonging to a planet's surface map. These are attached information too, retained in
YAML without star-map markers or placement prompts. `[Label]` remains a placeable star-map label.

Other locations without a saved position appear in **Unplaced objects**. Place the parent first, then choose
**Place** beside an entry. The existing right-click/scroll/release tool positions that entry, rather
than creating a duplicate. Escape cancels the pending placement. **Place / move selected** reuses the
tool for an existing object. Choosing Place/Move changes the editing frame while preserving
the camera position, target and zoom. Enter a body or group to work in its local frame. Moving a parent
moves all placed descendants; an unplaced descendant stays unplaced. No layout or orbit is invented.

In a portable YAML export, a position looks like `position: {x: 2, y: 0, z: -1, unit: au}` and is relative to its parent
(or the shared origin for a root entry). Units are explicit once placed: ly/pc/au/km. Without an
explicit unit, root entries and generic groups use the project's root unit, stellar-system contents
use AU, and children of planets/moons use km. The existing adaptive ruler remains display-only.
Local coordinates are preserved directly when writing YAML, avoiding subtraction of large world
positions for tiny offsets. Political and physical nesting share the same hierarchy for now.

The editor shows a clean worldbuilding outline. IDs, coordinates, primary-body IDs and group display
settings live in the project, not in hidden or folded editor lines. Ordinary typing, selection,
copying and the YAML disk download contain only the visible outline. Optional `physical` measurements
remain readable world data, using massKg, luminosityW, temperatureK, radiusKm and ageYears.

Project `sceneBindings` links outline entry paths to stable object IDs. While typing, source offsets
track entries through name edits. Cut/paste and reordering can also match uniquely named objects.
Ambiguous replacements pause updates and ask which existing object to retain, or whether to create a
new unplaced object. They never silently guess using list position. Selecting an existing match shows
it in the inspector; undo includes the identity links, map records and authored text together.
Comments, custom fields and quotes are retained. Placement alone does not change outline text; form
edits can update its names or physical properties. Changes that rewrite the document may normalize
indentation to the standard outline layout. Scene-generated entries automatically use block lists,
inline type tags and double-quoted info. Use **Format** to apply this layout to existing text; this
is undoable and keeps object identities and placement intact. Ordinary typing is left alone. Older JSON projects with metadata in YAML are converted automatically.

Valid YAML applies after a 350ms pause or when leaving the editor. Invalid syntax or scene data
keeps the last valid scene visible and explains why updates paused. Map edits are blocked while
an invalid draft remains, protecting it from accidental overwrite. Fix it or use Ctrl+Z in the
editor to discard the incomplete draft. Valid text edits, form edits and map actions share the
same undo/redo history; comments-only edits count too. A short typing burst forms one undo step.

**Save project (.json)** preserves the complete workspace: the clean outline, identity links,
positions, unplaced entries, project metadata and original catalog data. Open this file to resume.
The YAML disk icon downloads only the clean outline, so opening it in an empty project starts with
unplaced objects (except Main and attached information). **Export YAML with placement data** explicitly
includes IDs, positions and group settings for a self-contained scene that can be opened with the
YAML folder icon. Neither download automatically overwrites files or provides a backend.
The history icon restores this browser's previous nonempty outline as an undoable edit.

Ace's YAML worker still supplies gutter errors, and the checkmark opens syntax-validation output
below the input. The scene status separately reports outline/coordinate errors. Fullscreen remains
an in-page overlay with Escape to return. All dependencies, fonts and workers are served locally;
third-party assets and licenses are in `assets/vendor`.

Entity edits apply automatically as valid values are entered. Project details retain their own Apply button.
**Save project** downloads a readable JSON file.
It does not overwrite the opened file. There is no autosave/backend; open the latest download
to continue later. The unsaved indicator compares the world to the last saved/opened state.
Undoing back to that state clears the indicator. Camera movement and selection do not dirty the world.

Version 4 project files contain `project`, `spaces`, `celestialGroups`, `celestialObjects` and `sources`.
Versions 1-3 are migrated on open without adding galaxies. Version 1/2 systems become
stellarSystem celestialGroups with their
IDs, positions, notes and provenance preserved. Their contents remain unknown until entered as body records.
Nothing infers a star count or invents a central star. Source records and original measurements
remain separate from editable worldbuilding positions.

The history controller keeps up to 50 before/after world snapshots, along with selection IDs.
One placement, grouping, ungrouping, deletion batch, field-editing session or YAML typing burst is one action.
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

## Atlas styles (P01)

Choose **Theme** in a window's editor selector, then choose **Atlas style → Atlas** for the coordinated atlas palette. Compatibility retains the previous look. The atlas light/dark switch stays independent of the UI theme and device quality. The selected style saves with the project and supports undo; existing project versions 1–4 migrate to version 5 with an explicit compatibility style.

The renderer-independent style validator/resolver is in [libraries/atlas](libraries/atlas/README.md). It supports custom style inheritance, ordered ordinary-name rules, entity overrides and bounded expressions. The shared style YAML/options editors are the next development stage; [the plan](atlas-development/plan.md) records implementation status.

## Parked CSV work

CSV input remains commented out in HTML. Its UI import/setup/disposal are commented in
`editorUI.js`; the files live in `test csv data in/` and are not loaded by the editor.
Offline tests still exercise the parser, conversions and sample builder against the current model.
`node "test csv data in/build-nearby-example.mjs"` rebuilds the nearby example from its source subset;
`--refresh` fetches upstream data. No catalog is fetched during normal editor use.

The parked adapter accepts already-derived Cartesian positions and retains catalog IDs as strings.
It converts explicit units/frames and rejects incompatible epochs, duplicates and invalid values.
It does not infer membership, convert raw parallax to distance, or propagate proper motion.
