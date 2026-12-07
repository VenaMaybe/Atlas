# Interaction controllers

Reusable editing machinery for 2D graphs and 3D scenes. It depends on Three.js for
camera geometry, but has no dependency on map2's world store, celestial entities,
YAML, workspace library, galaxy field, or renderer. No build step or new packages.

Open [the standalone demo](demo/index.html) through the usual map2 server:
<http://localhost:8000/libraries/interaction/demo/>.

The demo provides point and ring controllers, a 3D Catmull–Rom curve, cross-section
width/thickness handles, independent density/gas handles, transformed components,
and an editable 2D density profile. Select a curve anchor to expose its channels.
The default spatial point uses map2's body/stem/ground-footprint presentation and
interaction. In perspective, drag the body to change height or its footer to move
across X/Z. In Top/Front/Right, drag in the corresponding plane. Scroll during the
same gesture to change height/depth. Hold Ctrl when starting a point/body or footer
drag to use direct plane dragging instead: perspective Free views use a camera-facing
plane; aligned views use their editing plane. The mode stays fixed until release,
and its wheel pushes/pulls along the viewing ray instead of changing height.
Scroll up pulls toward you; scroll down pushes away. Ctrl+wheel during a normal
point drag also uses viewing depth. Shift gives one-tenth depth steps. Right-drag pans across the ground; middle-drag
pans the view. Escape/blur/capture loss cancel. One completed gesture is one demo undo step.
Density and gas handles display a capped 0–1 rail while pressed. The two square
side handles edit width; the labelled upper square edits thickness. A visible
cross-section responds to both, rather than leaving thickness invisible in a flat
outline. Drag the ring rim point directly through a 3D plane to change radius and orientation.
Aligned views use their component editing plane; perspective uses a fixed camera-facing
plane through the grabbed rim point. Shift gives fine motion; no wheel is needed.
A controller inventory appears beneath the demo.

All handle/graph drags and wheel-height changes support one-tenth Shift control.
Shift fine control applies to editing handles and values, not camera navigation.
`createPrecisionMotion` integrates raw changes, so changing Shift mid-drag does not
jump the authored value. The lab retains Shift-drag for whole-component movement
at fine speed; press Shift after starting a point drag for point precision.

The envelope is a diagnostic illustration, not the galaxy material or density evaluator.

## Boundaries

| Layer | Owns |
| --- | --- |
| Controller | Read, preview, validate, begin, commit and cancel a typed value |
| Shape controller | Point/channel access for a curve; center/radius access for a ring |
| Pointer adapter | Capture, pointer identity, cancellation and camera-control locking |
| Spatial helpers | Stable camera-relative projection, picking, plane intersections and pixel scale |
| Optional SVG adapter | Crisp handle presentation and accessible labels |
| Application adapter | Model identity, units, hierarchy, selection policy, history, networking and domain limits |

The library owns the Select/Place and Move gesture implementations, the Frame and
Enter/Leave workflows, tool-mode state, camera controls, focus and camera fitting.
Map2 owns the toolbar, shortcuts and adapters that resolve selection IDs, coordinate
spaces, model changes, bounds, history and application visuals. Library tools do not
import map2 scripts. Existing script entry points are thin compatibility adapters.

SVG is optional. Controllers require no DOM and can also drive WebGL handles or a
numeric inspector. Shape controllers live here; astronomical shape equations do not.
`sampleCatmullRom` is a dimension-independent drawing utility. It does not replace
the galaxy library's canonical tessellation, transported frames, or density kernels.

## Transaction contract

```js
import {createPointController} from './index.js';

const position = createPointController({
    read: () => object.position,            // number[2], number[3], etc.
    begin: () => editor.beginEdit('Move'),
    preview: value => editor.previewPosition(object.id, value),
    commit: (value, before) => editor.commitPosition(object.id, value, before),
    cancel: before => editor.cancelPosition(object.id, before)
});

position.begin();
position.update([1, 2, 3]);                  // zero or many previews
position.commit();                         // one completed operation
// Or position.cancel();                   // restore the baseline
position.dispose();
```

Values crossing a controller boundary are copied. Update requires an active edit;
invalid values and failed previews/commits cancel back to the baseline. The controller
becomes inactive before commit/cancel callbacks, allowing store notifications to
invalidate a tool without double-committing it. Supply `cancel` when previews are
separate overlays, or when the application owns a larger transaction. Otherwise
cancellation calls `preview(before)`. The library never creates its own undo stack.

`createValueController` / `createCompositeController` support aggregate typed values.
`createPointController` validates a fixed finite coordinate dimension.
`createScalarController` validates a finite scalar and optional `min`/`max`.
`createCurveController` exposes `point(index)` and `channel(index, name, range)`;
only one handle on a curve-controller instance can own its edit at once.
`createRingController` exposes `center` and nonnegative `radius` controllers.
An optional `rim` binding exposes a 3D point in component-local space, sharing
one transaction and exclusive ownership with the other ring handles. The demo
derives radius from distance to the center and applies the shortest rotation from
the initial radial direction to the dragged direction, retaining the initial roll.
A single rim point does not independently control twist around its radial axis.
Dispose short-lived controllers, or retain them with the owning editor/component.

## Position and channels

An attributed point is `{position: [x, y, z], channels: {density, gas, width, ...}}`.
Density is not a fourth Euclidean coordinate. Spatial picking and drag constraints
use only position; units, bounds and handle mappings for each scalar are explicit.

`createChannelPointController` composes this data into one atomic edit:

```js
const point = createChannelPointController(binding);
point.begin();
point.setPosition([1, 2, 3]);
point.setChannel('density', 0.8);
point.setChannel('gas', 0.3);
point.commit(); // one application transaction for all these changes
```

Use a curve controller with two-coordinate points for a separate graph editor.
`sampleScalarProfile(points, x)` evaluates an ordered graph by its horizontal
coordinate using bounded smoothstep intervals. Moving graph points changes a
parameter function; it does not relocate spatial anchors. The application decides
whether a profile multiplies point channels, replaces them, or drives another operator.

Local/world transforms belong to the spatial adapter. Intersect a plane in world
space with `createFloorPointer().intersectNormal`, then transform the hit into the
component's local coordinates. Transform plane normals with an inverse-transpose
normal matrix when scales are nonuniform. Perspective tools must choose an explicit
depth constraint; the library does not silently guess a surface or depth.

At astronomical coordinates, edit deltas or nearby local coordinates rather than
adding/subtracting an absolute world position. The main-map adapter deliberately
uses a zero-origin displacement controller to preserve small local moves.

## Pointer integration

`bindPointerDrag(surface, {start, captureElement, onError})` calls `start(event)`.
Return null to leave camera/other tools untouched, or return an edit containing
`move(event)`, `end(event)`, `cancel()`, optional `wheel(event)` and `controls` to lock.
The adapter owns the button and pointer ID accepted by `start`, and cancels on Escape, blur, lost capture,
pointer cancellation or right-button chording, and restores prior camera states.
Call `cancel()` when external model changes, view removal, or tool changes invalidate
the gesture. Call `dispose()` when removing the surface. An empty-space click is not
automatically an edit. `createSpatialPointDrag` owns the default plane/body/footprint
and wheel-depth math; `createPlanePointDrag` provides direct plane-based point dragging without body/footer
semantics or wheel depth. `createGroundPanDrag` owns ground navigation. These policies
are shared by map2 and the demo. Coordinate conversions and shape-specific modifier behavior
remain explicit in `start`/`move` callbacks.

`createControlLock` is available separately for existing tools with specialized event
routing. It preserves disabled controls and supports adding/removing views mid-drag.

## Scene tools and camera navigation

| API | Library responsibility | Host responsibility |
| --- | --- | --- |
| `createSelectionTool` | Click, Shift-toggle, floor rectangle, focus gesture, capture/cancellation | Footprints, selected IDs, selection-box appearance, focus action, UI event exclusions |
| `createPositionPlacementTool` | Right-hold, wheel depth, release/cancel, shared preview and control ownership | Cursor, preview marker, enable policy and creation callback |
| `createMoveTool` | Body/footprint picking, constrained drag, height wheel, ground pan, preview/commit lifecycle | `createEdit(id)` delta transaction, hierarchy/units, invalidation subscriptions and focus action |
| `createFrameTool` | Idle guard and explicit bounds framing | Bounds of the selected content and any validation message |
| `createGroupNavigationTool` | Resolve selected container, Enter/Leave workflow, availability and idle guard | Parent/container/placement queries, entering a coordinate space and returning home |
| `createViewNavigation` | Focus, scale-preserving camera relocation, bounds fitting and camera reset | Current grid scale, editing origin and live views |
| `createToolState` | Shared active mode, cancel-before-switch and subscriptions | Mode names and which operations to cancel |
| `createCameraControls` / `bindCameraSurface` | Orbit/pan bindings, zoom speed, pointer-centered orthographic zoom and autoscroll prevention | Camera, canvas and lifetime |

`tools/types.js` describes the structural host contracts. Tool instances expose
`addView`, `removeView`, cancellation and disposal where applicable. Bind the cursor
before Move, Place and Select, as map2 does: capture ordering lets the cursor observe
the pointer before an owning tool stops camera handling. Keep the live view array
updated; dispose tools before disposing their views. `getSurface(view)` supplies the
actual input canvas, independent of the rendering backend.

Move's `createEdit(id)` returns an unstarted point transaction for relative displacement
`[0, 0, 0]`. Resolve selected ancestors and affected objects there. Invalidate through
`subscribeInvalidation` on model, context and selection changes. The library handles
Escape, blur, capture loss, view removal and right-button cancellation without adding
application history itself. Empty-space movement remains camera navigation.

Camera controls use map2's existing settings: zoom speed 2, left orbit in Free views
or pan in aligned orthographic views, middle pan, and unchanged OrbitControls defaults
for other speeds/limits/modifier mappings. Shift does not scale camera speed. The main
map and standalone controller demo use the same factory and surface binding. The
surface binding reads the current camera/controls so replacing a lens cannot leave a
listener addressing disposed controls. Ground panning in Move uses the same shared
`createGroundPanDrag` as the demo. Frame and reset retain map2's per-view remembered
framing; Enter/Leave retains the current group/body-container rules and unit changes.

## Existing integrations

- Main map `selectionTool.js`, `positionPlacement.js` and `moveTool.js` supply adapters
  to the library tools. Selection, marker assets and commands stay project-specific;
  gesture implementations live in `tools/`.
- `editorCommands.js` connects the Frame and Enter/Leave tools to world bounds,
  placed/container queries and coordinate-space entry. Visible bodies resolve to
  their nearest container, including planets with moons; Leave follows each parent.
- `mapNavigation.js` delegates camera math to `createViewNavigation`, while retaining
  coordinate-space/unit changes. `views.js` delegates controls and surface gestures.
- Main map floor-pointer, plane, screen projection and pixel-scale modules delegate
  to the library. Selection/cursor/grid consumers retain their existing imports.
- Galaxy lab `curveOverlay.js`: shared curve/point controllers, pointer lifecycle,
  arbitrary-plane constraints, projection and SVG surface. Construction selection,
  drawing, component transforms, field validation and study history remain adapters.
- Galaxy lab `constructionPanel.js`: bounded scalar controllers for numeric inputs,
  including ring dimensions and point channels, retaining the existing commit behavior.

No project or study schema changed. Existing density recipes and Catmull–Rom
definitions remain unchanged. Main-map galaxy-building UI was added subsequently in P05c (see below).

## Extension points

Freehand curve fitting, proportional reshaping and symmetry/linking from the supplied
references are future tools, not additional gestures silently enabled in map2.
They can preview an aggregate through `createCompositeController`, then commit one
application operation. Stable component/point identity, sparse invalidation and linked
operator semantics belong to model adapters. No general ECS or fixed four-channel
schema is imposed. Bézier tangent handles can use the same point bindings if added.

## Verification

From map2:

```text
node --test tests/interaction.test.js tests/parameterDrag.test.js tests/movement.test.js tests/selection.test.js tests/commands.test.js
node tests/interaction.browser.mjs
node tests/moveTool.browser.mjs
node tests/mapWorkspace.browser.mjs
node tests/galaxyConstruction.browser.mjs
```

The browser suites exercise real pointer gestures. New interaction tests cover
transactions, failed/cancelled gestures, transformed constraints, scalar channels,
2D graph evaluation, control restoration and precision. Existing movement and lab
tests retain their assertions. `jsconfig.json` checks this library and its demo strictly.

## Main-map galaxy authoring (P05c)

`profiles.js` adds `createProfileController`, `createEllipsoidController`,
`createDiskProfileController` and `createSpiralProfileController`. They bind named,
range-checked scalar handles to one parameter vector and enforce exclusive gesture
ownership. The host still supplies equations, units, validation and history.

The main-map Galaxy editor now uses these alongside the existing point, scalar,
composite, curve, ring and shared pointer/plane tools. Placement releases capture
and camera locks before calling the host commit callback, allowing that callback
to use normal idle-guarded commands. See
[Galaxy editor usage and ownership contract](../../atlas-development/p05c-delivery.md).

## Galaxy controller refinement gallery

Open [the standalone demo](demo/index.html), served at
`/libraries/interaction/demo/`. The Controller menu includes Gaussian ellipsoid,
bar, void, disk, spiral, field-group movement, operation support, paint stamps,
and stellar/emission/dust channel weights, alongside points, rings and curves.
These are abstract geometry guides using the production interaction controllers;
they do not evaluate or render a galaxy. Operation and paint examples share scalar
and position controls; individual operation equations remain in the galaxy library.
Group children illustrate movement together, not hierarchy navigation.

Choose top/front/right/perspective and optionally Transform component. Drag a
body or footer for spatial movement. Ring width/thickness extend from its rim
and drag along their projected local axes; handles stay at their actual projected positions throughout camera orbit.
For an axis pointing into the camera, orbit slightly or switch views to edit. Density strength uses the same attached vertical
channel rail as point density/gas, with a signed range of -4 to 4. All dimension
handles follow their displayed axes, including component rotation and scale.
Density, weights, spiral arm count/winding and operation amounts use attached
vertical channel rails. Horizontal motion on these rails contributes zero.
Shift gives 1/10 speed, Escape cancels, and Undo/Redo replays whole gestures.
There is one curve example; the rejected diagonal mapping has been removed.
The separate graph edits a 2D profile.
Spiral guides show up to 64 arms; width/thickness appear as a center cross-section.

For refinement feedback, include the example, view, transform state and handle
name. Expand Live authored data to inspect the changed values. The demo's history
is local and never changes a map2 project.

Verify the new gallery with `node tests/interactionGallery.browser.mjs` and the
existing gestures with `node tests/interaction.browser.mjs`. Both use the installed
browser and remove their disposable profiles afterward; no browser download is needed.

Channel point `.channel(name, range)` handles delegate to `createScalarController`
and own the point's atomic transaction. Linked channels can still be previewed
inside that transaction. Point density/gas and ring density strength share this
parameter adapter and `createSvgOverlay.channel` presentation; the latter accepts
an explicit range and rail length rather than assuming every channel is 0?1.

Interaction rule: every editable parameter needs an accessible visual handle.
Projected axes must not jump to screen-space substitutes when viewed end-on; a value hidden
in data or a form alone does not satisfy the spatial controller presentation.

`parameterDrag.js` supplies `projectParameterAxis`, `createParameterDrag` and
`parameterDragFromHandle`. The main atlas and demo share these plus
`createSvgOverlay.parameter`/`.channel`. Guide metadata determines both display
and dragging, so hosts cannot accidentally show a spatial axis while interpreting
the drag diagonally. Perpendicular motion contributes zero; end-on dimensions
keep their actual projected positions. Orbit or switch views to edit a collapsed axis. Do not implement arbitrary right/up scalar
mapping for any controller. Keep geometric dimensions on geometric guides and
nonspatial parameters on explicit channel rails.

The demo menu separates fundamental controllers (point, curve, ring, ellipsoid,
disk, spiral and group movement), shape presets (bar and void, both using the
ellipsoid controller), and parameter examples (operation support, paint stamp,
channel weights). These categories describe reuse rather than separate engines.
Spiral arm count starts at 1 in the shared profile controller, demo/atlas rails,
inspector and validated galaxy recipe; use a disk profile for an unarmed base.

### Optional sized placement

`createPositionPlacementTool` accepts `sizing()` to enable diameter adjustment for a
particular placement gesture. It begins at 160 screen pixels using the camera's local
world-units-per-pixel conversion. Right/left dragging adjusts diameter exponentially;
Shift applies the same fine-control factor as other object controllers. Wheel still
changes height. `onSizePreview(position, view, diameter)` lets the host draw its own
immediate preview without saving data. `onPreviewEnd()` clears it on release/cancel;
`onConfirm(position, {view, diameter})` receives the final physical diameter after tool
locks/capture are released. Without `sizing`, existing point placement is unchanged.
