# JavaScript file dictionary

Start with `map.js` for the wiring, `editorCommands.js` for actions, and `worldStore.js`
for the actual world data. Read `history.js` and `projectControls.js` for undo and saving.
Third-party files in `node_modules` are not listed here.

## Application and data — `scripts/`

| File | Purpose |
| --- | --- |
| [map.js](scripts/map.js) | Connects the map session to the workspace and remembers window/camera preferences. |
| [mapScene.js](scripts/mapScene.js) | One shared world, tools and render loop; views can join or leave the session. |
| [mapRendering.js](scripts/mapRendering.js) | Owns the session's single WebGL renderer; copies complete frames to independent window surfaces, tracks redraws and handles GPU recovery/disposal. |
| [galaxyField.js](scripts/galaxyField.js) | Resolves placed galaxy groups into shared-world density contributors and canonical CPU queries. |
| [galaxyLayer.js](scripts/galaxyLayer.js) | Shares intrinsic GPU density caches, follows center previews and connects combined pigment to the map renderer. |
| [mapEditors.js](scripts/mapEditors.js) | One map editor adapter; owns its camera, header controls, gizmo and saved settings. |
| [addEditor.js](scripts/addEditor.js) | Add window with celestial group and object tiles for shared placement or drag onto a map. |
| [placeEditor.js](scripts/placeEditor.js) | Place window for existing unplaced YAML records, with parent breadcrumbs and placement/drag actions. |
| [unplacedItems.js](scripts/unplacedItems.js) | Parent-first manual placement list and blocked-ancestor hints, excluding automatic and attached records. |
| [scenePauseNotice.js](scripts/scenePauseNotice.js) | Brief streaming-style map notice when interacting with a paused YAML scene. |
| [mapTheme.js](scripts/mapTheme.js) | Atlas paper/grid/text palette and independent, locally remembered UI and Atlas theme preferences. |
| [themeEditor.js](scripts/themeEditor.js) | Theme window with synchronized, independent UI and Atlas Light/Dark switches. |
| [mapCamera.js](scripts/mapCamera.js) | Named/free camera directions and lens changes that preserve apparent scale. |
| [mapViewControls.js](scripts/mapViewControls.js) | Direction/projection dropdowns, reverse button and axis-gizmo input. |
| [mapViewToolbar.js](scripts/mapViewToolbar.js) | Floating map toolbar with shared Select/place and Move actions. |
| [mapToolState.js](scripts/mapToolState.js) | Keeps the active tool synchronized across map windows. |
| [moveTool.js](scripts/moveTool.js) | Picks and drags objects, previews destinations, handles depth scrolling and cancellation. |
| [entityMovement.js](scripts/entityMovement.js) | Plans group and multi-object translations without moving anchored contents twice. |
| [viewPlane.js](scripts/viewPlane.js) | Maps grid and tool coordinates onto X/Z, X/Y or Z/Y editing planes. |
| [legacyMap.js](scripts/legacyMap.js) | Starts the previous two-view interface at legacy.html while its panels are migrated. |
| [editorCommands.js](scripts/editorCommands.js) | Shared actions: place, edit, delete, undo, redo, open and focus. |
| [worldStore.js](scripts/worldStore.js) | Holds world records and notifies listeners when they change. |
| [history.js](scripts/history.js) | Keeps before/after copies of edits for undo and redo. |
| [projectData.js](scripts/projectData.js) | Defines project records; validates, reads and writes project JSON. |
| [units.js](scripts/units.js) | Converts distances between light-years, parsecs, AU and kilometers. |
| [celestialScene.js](scripts/celestialScene.js) | Resolves nested coordinates, group descendants and primary-object representations. |
| [renderSettings.js](scripts/renderSettings.js) | Holds view preferences and calculates schematic/physical/blended marker sizes. |

## Interface — `scripts/`

| File | Purpose |
| --- | --- |
| [editorUI.js](scripts/editorUI.js) | Connects the panels, toolbar buttons, status messages and shortcuts. |
| [yamlSceneController.js](scripts/yamlSceneController.js) | Connects live YAML, unplaced entries, placement and shared undo. |
| [yamlDocument.js](scripts/yamlDocument.js) | Shared YAML draft, identity tracking, scene synchronization and undo transactions. |
| [yamlDocumentView.js](scripts/yamlDocumentView.js) | Connects each existing Ace panel and its tools to the shared YAML document. |
| [yamlWorkspaceEditor.js](scripts/yamlWorkspaceEditor.js) | Mounts the existing YAML panel as a resizable workspace window with unique element IDs. |
| [entityPlacement.js](scripts/entityPlacement.js) | Defines manual, Main-at-origin and attached City placement behavior. |
| [sceneOutline.js](scripts/sceneOutline.js) | Keeps editor YAML clean, tracks object identity through text edits, and exports portable scenes. |
| [yamlFormat.js](scripts/yamlFormat.js) | Formats scene YAML as readable blocks with inline type tags and quoted descriptions. |
| [yamlScene.js](scripts/yamlScene.js) | Translates the Locations outline to world records and patches YAML without discarding comments. |
| [yamlEditor.js](scripts/yamlEditor.js) | Runs Ace, YAML file tools, syntax validation, text status. |
| [celestialInspector.js](scripts/celestialInspector.js) | Edits a body's physical data or a celestialGroup's membership/display choices. |
| [sceneControls.js](scripts/sceneControls.js) | Connects the hierarchy, grouping, local focus, placement types and view modes. |
| [projectControls.js](scripts/projectControls.js) | Handles project files, project details and unsaved-change tracking. |
| [editorShortcuts.js](scripts/editorShortcuts.js) | Connects keyboard shortcuts to commands and saving. |
| [uiElements.js](scripts/uiElements.js) | Finds HTML controls and checks their element types. |

## Interaction and views — `scripts/`

| File | Purpose |
| --- | --- |
| [orthographicZoom.js](scripts/orthographicZoom.js) | Anchors orthographic zoom at the pointer without depending on clipping distances. |
| [views.js](scripts/views.js) | Creates/resizes the canvases and sets up mouse camera controls. |
| [viewSurface.js](scripts/viewSurface.js) | Returns the window-local canvas for picking, input and pixel measurements independently of the GPU renderer. |
| [cameraClipping.js](scripts/cameraClipping.js) | Fits near/far planes to the full rendered scene, including the zoom-scaled grid. |
| [mapNavigation.js](scripts/mapNavigation.js) | Focuses the cameras and editing grid; resets camera views. |
| [editingContext.js](scripts/editingContext.js) | Tracks the current coordinate space, editing origin and ground plane. |
| [cursor.js](scripts/cursor.js) | Projects the pointer onto the floor and moves the world cursor. |
| [floorPointer.js](scripts/floorPointer.js) | Raycasts relative to the editing origin to preserve mouse precision inside small groups. |
| [positionPlacement.js](scripts/positionPlacement.js) | Previews placement, adjusts height, and confirms or cancels a position. |
| [selectionTool.js](scripts/selectionTool.js) | Handles footprint clicks, selection rectangles and focus gestures. |
| [selectionState.js](scripts/selectionState.js) | Holds selected celestial entity IDs and announces selection changes. |

## Drawing — `scripts/`

| File | Purpose |
| --- | --- |
| [visualAssets.js](scripts/visualAssets.js) | Defines shared shapes, colors and materials, including the fading grid. |
| [spatialMarker.js](scripts/spatialMarker.js) | Assembles a marker, footprint and height line. |
| [celestialVisual.js](scripts/celestialVisual.js) | Positions one celestial marker and sizes it separately for each camera. |
| [celestialLayer.js](scripts/celestialLayer.js) | Draws the shared celestial scene without filtering by editing focus. |
| [screenProjection.js](scripts/screenProjection.js) | Projects names into each camera view for label overlap checks. |
| [screenSize.js](scripts/screenSize.js) | Scales objects to a desired size in screen pixels. |
| [gridController.js](scripts/gridController.js) | Blends grid subdivisions with zoom and updates flat X/Z rulers in the active units. |

## Parked CSV work — `test csv data in/`

These files are not loaded by the editor. Their tests remain available.

| File | Purpose |
| --- | --- |
| [catalogControls.js](<test csv data in/catalogControls.js>) | Connects the disabled CSV form, preview and import button. |
| [catalogImport.js](<test csv data in/catalogImport.js>) | Parses CSV, checks catalog data, converts coordinates and prepares imports. |
| [build-nearby-example.mjs](<test csv data in/build-nearby-example.mjs>) | Builds nearby-system example files from the HYG catalog subset. |

## Galaxy material experiment — `test/galaxy-atlas/`

| File | Purpose |
| --- | --- |
| `density.js` | Defines a seeded 3D galaxy and density brush edits. |
| `field.js` | Defines composable density components, local transforms, detail and mathematical brush kernels. |
| `fieldShader.js` | Evaluates the same density functions on the GPU. |
| `fieldResources.js` | Builds field uniforms, brush index textures and an explicit CPU reference cache. |
| `volume.js` | Shares ray integration and pigment between direct and sampled density backends. |
| `appearance.js` | Holds presentation defaults without GPU dependencies. |
| `study.js` | Holds the shared model, component edits and stroke undo. |
| `studyData.js` | Validates study JSON and migrates older studies. |
| `viewports.js` | Connects independent cameras and brush gestures to one shared renderer. |
| `panel.js` | Builds the material and structure controls. |
| `densityProbe.js` | Reads GPU density values for numerical comparison with the CPU. |
| `benchmark.js` | Compares GPU cache, direct, Auto and CPU reference timings and completed edit latency. |
| `gpuCache.js` | Generates GPU density caches with revision-aware scheduling and atomic publication. |
| `cachePolicy.js` | Defines cache identities, stable regional bounds and zoom hysteresis. |
| `curve.js` | Defines deterministic density-curve segments, variable profiles and transported cross sections. |
| `curveResources.js` | Builds GPU segment textures and a conservative spatial index. |
| `construction.js` | Provides component factories, templates, editor selection and curve operations. |
| `constructionPanel.js` | Builds the component collection and contextual properties. |
| `curveOverlay.js` | Draws sharp control handles and edits curves in linked orthographic views. |
| `performance.js` | Records bounded interaction/GPU traces and adapts the draft budget. |
| `main.js` | Assembles the experiment workspace and persistence. |

## Checks — `tests/`

| File | Purpose |
| --- | --- |
| [editor.test.js](tests/editor.test.js) | Checks world records, editing origins and placement behavior. |
| [selection.test.js](tests/selection.test.js) | Checks selection, selection rectangles and focusing. |
| [project.test.js](tests/project.test.js) | Checks JSON, validation, history, units and CSV parsing. |
| [commands.test.js](tests/commands.test.js) | Checks shared actions and preservation of unchanged visuals. |
| [nearby.test.js](tests/nearby.test.js) | Checks the real nearby-star sample, conversions and history. |
| [celestial.test.js](tests/celestial.test.js) | Checks nested groups, invariant positions, primaries and physical-size modes. |

## Shared galaxy library - `libraries/galaxy/`

The lab's compatibility entry points re-export the same implementations used by Map View.
`definition.js` validates persistent galaxy definitions and provides the deterministic template.
`field.js`, `curve.js` and `density.js` define the canonical equations; `fieldResources.js`,
`curveResources.js`, `fieldShader.js`, `gpuCache.js` and `cachePolicy.js` manage derived GPU
resources. `worldVolume.js` integrates combined cached contributions; `material.js` holds
the pigment formula shared with the lab; `renderState.js` scopes GPU state changes.
