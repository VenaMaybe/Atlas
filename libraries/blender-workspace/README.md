# Blender-style workspace library

From `map2`, run `python -m http.server 8000`, then open
<http://localhost:8000/libraries/blender-workspace/>. No build step or extra npm dependencies.
The existing star-map application and its data are not connected to this test page.
The default Visual Studio theme translates Dockview's actual CSS; use Theme → Blender
to compare with the original presentation. See [THEMES.md](THEMES.md) for CSS sources,
measured values, local font licenses and the theme API.

## Try it

- Choose **Tabs + overflow** in the demo's Layout menu (the `/window-lib-demo/` entry
  opens this preset by default). It includes several independent viewport tabs and
  shared timeline instances. The original **Default** preset still exercises single-editor areas.
- Use **New editor tab** in Area options to add a tab, then click its title to choose its editor type.
  Each tab is an editor instance with its own settings. Tabs can contain different editor
  types or several instances of the same type; shared content still follows its content keys.
- Drag a tab onto another tab to reorder, onto another area's header to group, or onto
  a content edge to detach into a split. The header grip moves the complete area/tab group
  and dims its source contents until the move finishes or is canceled.
- Tab drags initially snap horizontally to their source header. Neighboring tabs slide into
  place while editor contents remain clear. Moving more than 32 pixels outside the header
  releases the tab for docking and dims its source contents. Returning within 6 pixels of
  the source header snaps it back. Layout changes are committed on drop and remain undoable.
- The **»** button beside Area options lists overflow tabs. Click to activate one or drag its row
  directly into a header or content edge. The active tab always stays visible.
- Click a tab's **×**, middle-click it, or press Delete while it is focused to close it.
  Press F2 to rename a tab; arrow keys switch tabs. Enter accepts a name,
  Escape cancels. The last tab closes its area when another area can fill the space;
  the workspace always retains at least one editor.
- Area options remains the far-right header action. Its menu also
  offers **Duplicate active tab**. Tab operations participate in layout undo/redo and Save/Load.
- Drag a striped area corner inward to split; drag just across a neighboring edge to join.
  Moving deeper into the neighbor offers docking instead.
  The starting editor is retained once. Neighbors fill unmatched parts of its old area;
  unmatched parts of the other editor remain available.
- Ctrl-drag a corner to swap editor contents without changing the areas' bounds.
  Shift-drag duplicates the editor into a browser window sharing the demo project content.
- Drag a shared border to resize. Ctrl snaps to fractional positions and neighboring edges.
  Shift also moves disconnected aligned borders.
- Drag the dotted header handle onto another editor: near an edge docks there, center swaps.
  Docking follows the pointer rather than always taking half; Ctrl snaps to eighths.
- Right-click a border/header, or use the header's three-dot button, for area operations.
  Menu splits follow the mouse; middle click changes direction; click confirms.
- Escape cancels a gesture and restores its initial layout. Ctrl-Space over an editor maximizes
  it; repeat to restore. Border handles also accept arrow keys.
- Choose a different editor in any area. Inactive editors retain their contents and camera state.
- Ctrl-Z / Ctrl-Shift-Z undo and redo workspace changes outside editable fields. The toolbar
  buttons work while a text field is focused. Text editing retains its own undo behavior.
- Layout and editor contents are remembered in this demo's own localStorage key.
  Save/Load downloads or opens human-readable JSON; Reset is itself undoable.

## Files and integration

| File | Responsibility |
| --- | --- |
| `layout.js` | Pure layout data, shared vertex/edge graph, split/join/resize/close/dock, validation. |
| `gestures.js` | Pointer-based docking targets and split snapping, without DOM dependencies. |
| `dropdown.js` | Keyboard-accessible themed select popups, keeping native values/change events. |
| `workspace.js` | Reusable HTML workspace: pointer gestures, menus, previews, editor lifecycle, history. |
| `tabs.js`, `tabHeader.js` | Editor instance identities, tab operations, inline header and draggable overflow menu. |
| `workspace.css` | Reusable styling for the area system, independent of the demo page. |
| `themes/visual-studio.css` | Optional compact Visual Studio theme and locally hosted icon/font declarations. |
| `THEMES.md`, `assets/` | Theme reference, fonts, icon subset and third-party licenses. |
| `types.d.ts` | Recursive JSON state type used by the JavaScript JSDoc hints. No runtime code. |
| `editors.js` | Demo 3D viewport, text editor, outliner, properties and timeline implementations. |
| `demo.js`, `demo.css`, `index.html` | Test-page assembly, local persistence, import/export and help. |
| `tests/layout.test.js` | Geometry, state transfer, rejection of invalid input and mixed operation sequences. |
| `tests/browser-check.mjs` | Headless Chrome checks using real pointer/keyboard gestures and editor persistence. |

All JavaScript uses `// @ts-check` and JSDoc types. The local `jsconfig.json` extends the
project's strict checking configuration. The application-level configuration is unchanged.

An integrating application supplies an element, an initial layout, and an editor registry
to `createWorkspace`. Each editor factory receives its host element, saved JSON state and
a `changed` callback and a dedicated `header` element. An editor can append its own controls
to that header slot; they appear alongside the editor-type dropdown. The library hides the
slot when switching editors and removes it when disposing the area. Editor-owned listeners
and dropdowns should be released in `dispose`. It returns optional `save`, `resize`,
`visibility`, and `dispose` methods.
The returned workspace exposes `getLayout`, `load`, `split`, `maximize`, `setTheme`, `undo`, `redo`, and `dispose`.
Set `historyShortcuts: false` when the embedding application's document history owns
Ctrl-Z/Ctrl-Y. Layout undo/redo remains available through the area menu and API.
Keep world data outside these editor instances: several map editors can share the same world store
while each saves its own camera state. Supply an `onChange` callback to choose how layouts persist.

From a script in `map2/scripts`, import the library directly:

```js
import { createWorkspace } from '../libraries/blender-workspace/workspace.js';
import { singleArea } from '../libraries/blender-workspace/layout.js';
```

Load `libraries/blender-workspace/workspace.css` in the application HTML, followed by
`libraries/blender-workspace/themes/visual-studio.css` if using that theme. The host element
needs an explicit height or a sized grid/flex container. Register application editors with
`createWorkspace`; do not import `demo.js` or `editors.js` into the star-map application.
The workspace runtime has no Three.js dependency; Three.js is used only by the demo editors.
The fonts and their licenses travel with the library in `assets/`.

## Tab integration

Each area may contain `tabs: [{ id, editor, states, title? }]` and an `activeTab` ID.
IDs are unique within an area. Each tab retains its own remembered states for every editor type.
Legacy version 1 layouts without tabs are upgraded to one tab per area when loaded by
`createWorkspace`. `area.editor` and `area.states` remain aliases of the active tab for existing
readers. To change a tabbed layout, update the tab model or use the workspace methods below.

The workspace exposes `addTab(areaId, editor, states?, title?)` (returns the new tab ID),
`activateTab(areaId, tabId)`, `closeTab(areaId, tabId)`, `renameTab(areaId, tabId, title)`, and
`moveTab(sourceAreaId, tabId, targetAreaId, { beforeTab?, side? })`. An omitted `side` groups
or reorders tabs; a side creates a new split for the moved tab. The DOM-independent operations
are exported separately from `tabs.js` for applications managing their own UI.

The header keeps draggable tab titles on the left and the active editor's settings to their right.
Click an inactive tab title to activate it. Click the already-active title to open its editor-type
dropdown; dragging the same title moves the tab without opening the menu. The overflow button
sits beside the far-right Area options action.
Header actions occupy a non-shrinking group pinned to the right edge, including in narrow areas.
There is no separate type selector or add-tab button on the right. A sole tab stays visible and
draggable: dropping it into another area groups it there and removes the empty source area.
Single-tab areas use the compact title/dropdown styling without a tab close button; adding a
second tab reveals the full tab-strip styling, which collapses again when one tab remains.
Settings such as view direction stay inside the active editor's header slot. They never become
tabs automatically. Press F2 on a focused tab to rename it.

Inactive mounted editors receive `visibility(false)` and retain their instances when switching
tabs. Editors are disposed when their tab closes. Transfers between areas, layout undo and load
restore editors from saved state. Splitting an area copies the active tab into the new area;
the original retains its complete group. Area docking and swapping transfer complete groups.
Native tab dragging is scoped to one workspace; cross-browser-window tab dragging is not supported.

Areas are normalized rectangles, not nodes in a split tree. Shared vertices and atomic edge segments
are rebuilt from their boundaries, including T-junctions. This keeps the model easy to serialize and
allows joining areas independently of which previous split created them. All operations produce
validated copies: non-overlapping rectangles must cover the entire workspace.

The demo shares one offscreen WebGL renderer among its viewport canvases to avoid exhausting browser
GPU-context limits during repeated splits. That rendering choice belongs to the demo, not the library.

## Shared content and local views

`createWorkspace` passes `context.sharedState` to every editor factory. This is a generic,
opt-in key/value store: the library does not assign synchronization behavior by editor type.
An editor chooses keys from the content it displays, for example
`project/123/scene/main/frame` or `project/123/object/456/color`. Different editor types can
observe the same key; identical editor types can use different document keys. Keep each
independently editable setting under its own key.

Use `get(key, fallback)` to read or seed a value, `set(key, value)` to publish an edit, and
`subscribe(key => ...)` to update the UI when the relevant key changes. Subscribe updates
must render shared values, not republish local UI state. Dispose the subscription with the
editor. Values are JSON and are copied on reads/writes; unchanged writes do not notify.
The store survives area splits, closures, editor switching and layout undo. Layout undo does
not undo project edits; application document history should own that behavior.

Cameras, projection, scroll, cursor and other local view choices continue through the editor's
`save()` result. Shared content belongs to the application store; saved editor state can seed
missing values but must never overwrite existing shared content when splitting or switching.
The demo shares frame, document text, cube properties and scene selection. Its viewport cameras
and text cursors/scroll remain independent. This is demonstration policy, not a built-in rule.

By default each workspace gets an in-memory store. To share content between workspace instances,
create a store with `createSharedState()` from `sharedState.js` and pass it as the `sharedState`
workspace option. An application with an existing world/document store can keep using that store
through its editor factories, as map2 already does, instead of duplicating world data here.

For same-origin browser windows, `createBrowserSharedState(projectNamespace)` from
`browserSharedState.js` persists each content key separately and receives other windows' changes.
Use the same namespace only for windows opening the same project. Reloads and newly opened
popouts read the latest saved values; closing the opener does not disconnect other windows.
Call its `dispose()` when the page is finished. This adapter requires browser storage access.
The demo uses a dedicated namespace shared by its demo pages, separate from the main map project.
Demo Save/Load includes shared content explicitly; loading a saved demo updates its other windows.

## Blender source studied

This is a new browser implementation of the area interaction model, not a C++ translation or an
embedded Blender build. The behavioral and structural references are:

- [DNA_screen_types.h](https://github.com/blender/blender/blob/main/source/blender/makesdna/DNA_screen_types.h):
  screen, area, shared vertices/edges and remembered editor state.
- [screen_geometry.cc](https://github.com/blender/blender/blob/main/source/blender/editors/screen/screen_geometry.cc):
  connected boundary selection, split limits and geometry updates.
- [screen_edit.cc](https://github.com/blender/blender/blob/main/source/blender/editors/screen/screen_edit.cc):
  splitting and copying area contents.
- [screen_ops.cc](https://github.com/blender/blender/blob/main/source/blender/editors/screen/screen_ops.cc):
  modal resize/split/join gestures, snapping, confirmation/cancellation and docking.
- [area.cc](https://github.com/blender/blender/blob/main/source/blender/editors/screen/area.cc):
  switching editors while retaining their previous state.
- [screen_draw.cc](https://github.com/blender/blender/blob/main/source/blender/editors/screen/screen_draw.cc):
  neutral, rounded area borders and resize highlights.
- [blender_default.py](https://github.com/blender/blender/blob/main/scripts/presets/keyconfig/keymap_data/blender_default.py):
  Ctrl-corner swap, Shift-corner duplication and workspace shortcuts.

The browser uses top-left coordinates and Pointer Events. Blender's native event routing, GPU UI
drawing, file serialization and operating-system window layer are not carried over.

## Prototype limits

- This tests the workspace interaction, not Blender's complete UI or its editor features.
- Popouts share opted-in content through the browser shared-state adapter. Cameras, layout,
  cursor and scroll positions remain local. Native windows and cross-window docking are not implemented.
  The browser adapter uses same-origin localStorage events; concurrent writes to the same key use
  the last stored value. It is not collaborative text merging or a multi-user server protocol.
- Corner splitting is previewed and applied on release. It does not continuously instantiate a
  second editor during the drag.
- Unequal joins fill the retained editor's leftover strips with neighboring editors instead of
  duplicating it. Unmatched parts of the removed editor remain. Blender also has pixel-dependent
  cleanup of small remainders that this prototype does not implement.
  Closing extends a complete neighboring side, preferring the side that creates the fewest
  extra panels, then matching edge lengths. It does not use Blender's recursive remainder closing.
- Splits and border drags respect pixel-based minimum sizes. A highly fragmented layout loaded
  on a much smaller screen scales proportionally; it does not automatically collapse editors.
- Workspaces are capped at 100 areas; layout undo retains the most recent 60 changes.
- Demo text uses a textarea; plugging in the existing Ace editor is a separate integration step.

## Interaction review (2026-11-30)

Compared the geometry, modal gestures, editor switching and drawing paths above with the browser
implementation. Docking now splits its target before closing the source. Closing compares complete
sides and prefers avoiding extra panels before matching edge lengths; ties favor leaving the docking
target alone. This prevents a wide bottom editor from duplicating Properties when the upper editors
can extend downward together. It also prevents the earlier screenshot case from
stretching the destination and leaving an unexpected viewport strip. The preview uses the same
layout calculation as the committed operation.

Resizing uses mouse displacement from the original grab point, keeps the highlight on the selected
connected edges during pointer capture, and cancels on Escape, right click, lost capture or window
blur. Visible separators are neutral rounded strokes; their invisible grab zones remain 7px wide.
Split/dock snapping and corner modifiers were checked against Blender's current source. Keyboard
shortcuts are scoped so separate workspace instances do not all react to one keypress.
The initial ResizeObserver notification does not cancel a drag unless the workspace actually changed size.

Regression checks cover the screenshot arrangement, all four docking sides, adjacent and distant
targets, editor identity/state, snapping, minimum sizes, pointer cancellation, history, reload and
popouts. These checks establish the tested behavior; this remains a browser prototype with the
differences listed above, rather than a claim of complete Blender parity or absence of every bug.

## Checks

`node --test libraries/blender-workspace/tests/*.test.js` from `map2` runs the geometry checks.

`node libraries/blender-workspace/tests/browser-check.mjs` runs the browser checks with a temporary
local server and Chrome profile. On Windows it defaults to the normal Chrome installation;
set `CHROME_BIN` for another installation. Screenshots are saved to the printed temporary path.

`node libraries/blender-workspace/tests/tabs.browser.mjs` checks the tabbed demo preset,
inline and overflow dragging, separate viewport settings, shared content, history, keyboard
access, persistence and narrow headers in both themes. Open the library demo with `?layout=tabs`
to start that preset directly; the standalone `map2/window-lib-demo/` entry starts it as well.
