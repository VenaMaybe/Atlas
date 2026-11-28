# Star-map editor prototype

Run `npm install` once, then `python -m http.server 8000` from `map2` and open
http://localhost:8000/. The browser uses the locally installed Three.js modules,
so there is no build step or CDN dependency. Run checks with `npm test`.

## Current interaction

- Hold right mouse on either view to anchor a footprint.
- While holding, scroll to adjust height; Shift gives finer adjustment.
- Release right mouse to commit a **star system**. Escape cancels.
- Left-drag orbits the perspective view; middle-drag pans; wheel zooms outside placement.
- Space restores the cameras' initial states. The demonstration cube is retained.
- Firefox may force its context menu when Shift is held during right-click release.
- Records are in memory and reset on reload. There is no backend or automatic persistence yet.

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
| `scripts/editingContext.js` | Current space/unit, movable editing origin, floor plane and coordinate conversion |
| `scripts/cursor.js` | Current floor hit and shared cursor marker; returns null for invalid hits |
| `scripts/positionPlacement.js` | Temporary position preview, input, confirmation callback and cancellation |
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
`map.js` exports `worldStore`, `editingContext`, and `focusOnSystem(systemId)` as integration
points. The focus hook also moves both cameras and updates their Space-key reset states.
Selection and a UI for changing the editing origin are future work; no global variables are added.

Opening a system's **contents** is a different operation. `store.addSpace(name, unit, parentSystemId)`
can describe an internal space (for example in AU); create a context and entity layer for that
space when implementing that editor. Do not scale a galaxy and planetary orbits into one
giant coordinate range. Individual stars, planets and stations will need their own records
and layers; this refactor does not pretend they are already implemented.

## Data flow and extension points

Confirmation callback -> `store.addSystem(...)` -> store event -> system layer -> visual.
`updateSystem` and `removeSystem` follow the same path, so tools do not maintain duplicate data.
Only the active space's systems are drawn. Returned data, snapshots, and event payloads are copies.

- New placement tools can reuse the position tool and supply a different `onConfirm` callback.
- A persistence adapter can subscribe to edits and serialize `store.getSnapshot()`.
  Loading/migration, storage failures, authentication and autosaving are not implemented.
- Political claims, factions and routes should be separate records linked by IDs, not marker colors.
- Keep physical coordinates in records and camera focus, footprint appearance and pixel size in views.
- Controllers expose `dispose()` to remove listeners/subscriptions. Per-instance stems are disposed;
  shared materials/geometries belong to `visualAssets.js` and last for the page lifetime.

The grid remains a 20-unit visual guide. Like the previous prototype, placement can extend
beyond its edges on the mathematical floor. Marker size is fixed in scene units; the cursor
is compensated per view to remain approximately six CSS pixels across.
