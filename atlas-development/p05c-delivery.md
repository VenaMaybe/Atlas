# P05c — Galaxy authoring in the live atlas



Completed December 4, 2026. P05 is complete; P06 is the next phase.



## Try it



1. Add or select a Galaxy. Change a workspace window to **Galaxy editor**, then choose its owner in the window header.

2. The hierarchy includes the existing **Bulge, Disk and Arms**. Select one to see its form and map handles. The form edits the recipe immediately; **Edit YAML** opens that same document. YAML's **Follow selection** follows selected galaxy children as well as ordinary object presentation.

3. **Add child** creates a shape at its owner's local origin. Alternatively, in **Add ? Galaxy children**, choose an owning Galaxy, choose a shape, then hold/release the right mouse button over a map to place it. Scrolling adjusts depth. Dragging an Add item onto a map also works. A selected field group supplies the local group; a selected component supplies the attachment for a new operator.

4. Edit transforms and shape parameters in the form, or use the map guides. Drag the raised center/body or ground footprint to move a shape. The interaction library preserves Ctrl direct-plane drag, Ctrl-wheel viewing depth and Shift precision. Parameter dots use horizontal-minus-vertical mouse motion; orange dots edit density/source strength or operation amount. A ring's radius dot is a spatial rim handle that changes radius and orientation together.

5. For a density curve, drag its control points. Select a point to expose width, thickness and strength handles and numeric controls. **Insert point**, **Remove point** and **Closed curve** change topology. Curve-attached operations must first be detached explicitly; **Detach curve operations** preserves their centers, but their support shapes can change. Undo restores the original attachment.

6. Use **Duplicate**, **Delete**, **Earlier/Later** and **Frame** for the selected child. Earlier/Later changes order in its recipe collection; evaluation still uses the canonical ownership and channel rules. Parent deletion includes owned descendants and bindings. A field group can be assigned through the component's **Field group** control. Operators have an explicit **Attachment** selector. Changing attachment preserves authored local coordinates, so the result can move; it is undoable.

7. Select the Galaxy root to explicitly enable normalized or calibrated channels. Existing projects stay in legacy mode until you choose this conversion. Components then expose independent stellar/emission/dust weights and optional population/color metadata. Gas or dust can have stellar weight zero. Calibration fields appear for calibrated mode.

8. The channel preview menu shows **all**, **stellar**, **emission**, or **dust** using the current atlas wash. It is a transient authoring view shared by map windows. Return to **all** for the normal presentation. It does not change the recipe or rebake scalar density pages.



Escape cancels a gesture or pending placement. Completed gestures create one history action. Form edits to the same control are batched by the existing live-document policy. Undo/redo and project save/open retain recipes and child identities. Invalid YAML remains recoverable and protects overlapping edits; correct it or use the YAML editor's Reload saved action.



## Architecture and persistence



- `libraries/galaxy/authoring.js` supplies pure construction, reference enumeration, validated replacement, subtree duplication/remapping and cascading removal.

- `scripts/galaxyTargets.js` resolves owner-qualified child references and converts through component, nested field-group and physical galaxy frames exactly once. `scripts/entityMovement.js` extends the existing movement command to these references, removing children whose selected ancestor already moves them.

- `scripts/galaxyAuthoring.js` binds recipes to reusable interaction controllers. `scripts/galaxyHandles.js` provides disposable SVG editing overlays for each existing map view. There is no second camera controller or renderer.

- `libraries/interaction/profiles.js` adds reusable ellipsoid dimensions, disk profile and analytical-spiral parameter transactions. Existing point, plane/stem, precision, scalar/composite, curve and ring controllers remain the gesture machinery. Placement releases its capture/control locks before invoking the host's creation command.

- `scripts/galaxyEditor.js` is a workspace editor and hierarchy over shared selection. It uses `createLiveDocumentForm` and the existing document service. Native workspace header controls use the shared dropdown adapter.

- `scripts/galaxyDocumentData.js` adds `galaxy:<ownerId>` and `galaxyPart:<referenceId>` targets to the existing shared YAML sessions. Source comments use advisory `atlas.sources`, the same source registry already used by the other targets. Whole-galaxy and child edits reconcile through the authoritative recipe and existing history/conflict guards.



The persisted shape is still `celestialGroup.galaxy`; there are no independently editable scene-body copies and no new project version. Reference IDs have the form `galaxy-child/<encoded owner>/<record kind>/<encoded local ID>`. Existing component/group/operator IDs survive save/open, selection and undo. Equal local IDs in different galaxies are distinct. The reference adapter complements `worldStore`'s ordinary entity registry; these children are recipe contributions, not new celestial bodies.



Legacy paint stamps have no stored identity. They remain ordered, root-level index-addressed records. Reordering selects the resulting index, and deletion clears selection. Curve points likewise remain index-addressed; topology changes clear the selected point/handles. This deliberately avoids inventing a migration or changing the evaluator's paint/curve semantics.



The existing Bulge + Disk + Arms template remains unchanged. Analytical arms are not converted into curves. Gaussian bars and voids are presets of the existing Gaussian evaluator. Shape guide curves are editing aids, rather than density contours. Field groups do not move unrelated authored stars. A selected galaxy plus one of its children moves the child only once.



Gesture previews use transient validated recipe snapshots in the existing galaxy layer. The world store, save data and document source change only on commit. Preview pages may stream asynchronously; cancellation restores the authoritative source and old cache generation. Large-scene gesture allocation/latency is not benchmarked here; the existing history limit and cache budgets remain in force.



## Scope



This completes authoring of the existing equations, scoped add/carve/noise/warp/mask operations and root paint stamps. It does not introduce new galaxy generators or freehand stroke fitting. Population/color metadata is editable and persisted, but does not yet imply a separate spectral or physical material. Channel previews remain source-strength views. P06 implements richer material interpretation and interior transport; P07/P09/P11 retain their planned overlay/projection/composition work.



## Verification



- **350 unit tests pass**, including eight P05c tests covering owner-qualified references, transformed nested-coordinate roundtrips, mixed parent/child movement, isolated preview/cancel, undo/redo/save/open, subtree duplication/deletion, ring/curve editing, topology guards, shared YAML comments/conflicts and controller ownership.

- Strict JS/JSDoc checking passes for the application, galaxy and interaction libraries using TypeScript 5.9.3.

- `node tests/galaxyAuthoring.browser.mjs`: actual workspace editor and Ace synchronization, comment preservation, trusted parameter/curve/ring pointer gestures, cancellation/undo, invalid-draft recovery, source binding fields, two-view selection, Add right-button placement, drop placement and project reopen.

- `node tests/galaxyPhenomena.browser.mjs`: actual worker/GPU channel probes, normalized/calibrated/masked fields, mixed semantic cohorts and distant summaries still pass. Source color metadata does not rebake density.

- `node tests/atlasLiveSync.browser.mjs`, `node tests/atlasLabels.browser.mjs` and `node tests/galaxyResize.browser.mjs` pass.



Browser checks used disposable Chrome profiles on Windows, Chrome 158 / Intel UHD 620. These are correctness checks, not a claim about maximum interactive scene size. No new baseline image archive or retained browser profile is required.



## Undo/redo follow-up

Fixed focused-input keyboard history and editing-context preservation after user testing:

- Live document forms use shared project Undo/Redo while inputs retain focus. Replayed values refresh focused controls, YAML and the renderer; ordinary rendering still leaves unfinished input text alone. Galaxy, Atlas Style, Galaxy appearance and Object presentation use the same helper, including nested controls.
- Undo/Redo cancels transient tools without clearing selection first. A blocked history action also keeps selection. Curve topology tracking follows selection immediately, so returning from a galaxy to a curve does not discard the selected point on the next parameter commit. Actual topology changes still clear indexed handles safely.
- With the whole Galaxy selected in Move mode, coincident child guides pass gestures through to the normal Move tool. Selected children still expose their own controllers. Editing overlays no longer cause the selection tool to clear selection on press.
- Linked-window selection accepts galaxy-child references. Receiving a project/history checkpoint cancels gestures while retaining selection. Cancelling an absent pending placement emits no redundant palette event, avoiding unnecessary linked-window tool changes.

`tests/galaxyHistory.browser.mjs` reproduces focused form Ctrl+Z / Ctrl+Shift+Z,
trusted curve and whole-galaxy drags, repeated Undo/Redo with persistent Move mode,
and shared child selection/history across actual linked browser windows.
`tests/atlasLiveSync.browser.mjs` also checks replay into focused style, material
and object-presentation fields. Two additional unit regressions cover non-clearing
command cleanup and returning to a curve point editor. All 352 unit tests pass;
strict application/interaction checks and these browser regressions pass.


A further star-placement regression exposed the former global draft guard: any
unfinished asset/galaxy draft could prevent all Undo/Redo. The guard now compares
the prospective history target and its source, allowing unrelated star edits
while preserving the draft and protecting overlapping changes. See
`tests/starHistory.browser.mjs` and the shared-document unit coverage.


Firefox verification: `tests/starHistory.firefox.mjs` uses the installed Firefox
and an isolated, automatically deleted profile. Firefox 161.0.1 passes actual
star placement, Control+Z/Y, capture routing before canvas consumers, and visible
handling for blocked/empty history. The temporary dismissible notification was
removed at user request; feedback uses the existing quiet accessibility status.
No browser download or retained profile is required. The small BiDi launcher is
`test/atlas-baseline/firefox.mjs` (connection protocol: [MDN](https://developer.mozilla.org/en-US/docs/Web/WebDriver/How_to/Create_BiDi_connection)).


## Controller refinement gallery

The [interaction demo](../libraries/interaction/demo/index.html) now includes all
Galaxy editor controller families as standalone examples: ellipsoid/bar/void,
disk, spiral, ring parameters, curves, field-group movement, operation support,
paint stamps and channel weights. Production shared controllers bind independent
demo records; no world store, galaxy evaluator or project changes are involved.
The gallery has one curve example with spatial dimension handles and attached
channel rails. View/transform controls, live values, gesture undo/redo and cancellation
support iterative input feedback. See the [interaction guide](../libraries/interaction/README.md#galaxy-controller-refinement-gallery).

Verification: `node tests/interactionGallery.browser.mjs` and
`node tests/interaction.browser.mjs` pass using an installed Chrome with temporary
profiles removed after the run. No browser or dependency downloads were added.


Ring refinement in the standalone gallery: width/thickness handles now extend
from the radius/orientation point along the ring's radial and normal axes. End-on
axes retain their real projected endpoints; orbit or switch views to edit. Density strength is a rim-attached signed channel
(-4 to 4), sharing point density/gas rendering and scalar-parameter bindings.
`createChannelPointController.channel` delegates to `createScalarController`,
retains exclusive atomic history and supports linked updates. The main-map handles now share the same guide-based drag implementation. Verified with 104 interaction unit tests and
both standalone browser suites, including transformed rings, parameter isolation,
Shift precision, cancellation and undo. Temporary visual-check image removed.


The rejected diagonal scalar mapping has been removed from all demo and main-map
galaxy handles. `libraries/interaction/parameterDrag.js` projects pointer motion
onto the very axis shown by its handle. Gaussian/bar/void axes, disk dimensions,
spiral width/thickness, ring dimensions and curve profiles use geometric guides;
density, weights, spiral arm count/winding and operation/paint amounts use attached
channel rails. The duplicate curve mode is removed. Component transforms, bounds,
continuous endpoint projection, Shift precision and transactional undo/cancel remain supported.

Verification for the guide-based mapping: all 356 unit tests and strict JS/JSDoc
checks pass. The original gesture suite, expanded gallery (every parameter follows
its guide, ignores perpendicular movement and undoes), main authoring/Ace suite
and galaxy history suite pass. Checks use the installed Chrome and VS Code's
bundled TypeScript; no dependencies or browsers were downloaded.


The gallery menu now separates fundamental controllers, shape presets, and
parameter examples. Bar and void explicitly identify their shared ellipsoid
controller; operation/paint examples identify their shared radius/amount controls.
Spiral arm count has a minimum of one in the shared controller, demo and atlas
rails, inspector and recipe validation. Winding and other dimensions keep their
own independent limits. All 358 unit tests and the expanded gallery browser check
pass, including the one-arm clamp and undo.


Camera-orbit refinement: dimension handles now remain at their true projected
endpoints, with no 24px minimum extension, 8px screen-rail switch, or view-aligned
label. Exactly collapsed axes do not accept scalar drags or intercept the center
handle underneath; orbit or switch views to edit that dimension. A continuous
orbit regression test covers both sides of the former threshold and exact
alignment. The shared adapter applies to both atlas and demo handles.
