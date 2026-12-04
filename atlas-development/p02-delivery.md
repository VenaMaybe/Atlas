# P02 — shared documents and options windows

Implemented December 4, 2026. [Development plan](plan.md#p02-shared-yaml-targets-and-style-options-windows).

Current editing behavior: [Live YAML and settings](live-documents.md). All forms now edit their shared YAML document live; the earlier preview ownership API remains only for programmatic compatibility.

## Using the windows

Choose **Atlas Style**, **Galaxy appearance**, or **YAML editor** from any workspace window's editor selector.

- **Atlas Style:** Use Make an editable copy to start with a built-in preset. New inherits the current style; Duplicate copies the selected asset. These actions create a new identity and make it active. Select an existing asset and choose Use in atlas to reference it without copying. Edit asset name, base style, dark/light palette and ordinary name visibility/colors. Inherit removes a property; Reset explicitly uses Compatibility. Choose None in Base style to remove inheritance. The window starts in the current map's light/dark mode; changing the variant also shows that mode in the map. Inherited colors appear as faded input placeholders.
- **Galaxy appearance:** Create or duplicate the existing watercolor interpretation using Make an editable copy. Pigment, contours, grain and exposure drive the actual main-map renderer. Materials are project assets, with one active material shared across galaxies. Add a Galaxy through the Add window to see these effects. Additional material families and individual galaxy assignments remain P06. Render Settings continues to own numerical/device quality.
- Form edits update the project, map and every YAML view immediately. Use Undo to revert. Closing a form or changing its target retains edits. Editing an inactive asset does not activate it; use Use in atlas to see it on the map.
- **Resolved values and origins** explains the chosen style using the selected object, chosen dark/light variant and an explicit inspection zoom. This zoom is an inspection input; it does not move any map camera. Expression-valued properties remain editable in YAML.
- The **YAML document target** and **Follow selection** controls live in the workspace window header. A target can be Scene outline, a style, a material, or an object's name presentation. Follow selection switches to that object's presentation; manually selecting a target pins it. Splitting a YAML window preserves its target. Scene keeps its existing outline, matching, placement export and Place link. The original YAML panel remains direct window content, without a sizing wrapper.
- Style/material/object documents validate against their schema and the complete project asset graph. Valid typing applies automatically after a short debounce. Invalid text keeps the last valid map visible. Reload committed explicitly discards that target's draft. The download tool exports the current text, including a draft when needed for recovery.
- **Import as new asset** in either options window reads YAML, gives it a fresh identity, preserves comments and validates references. It never overwrites an unrelated asset by ID. Opening a YAML file in a targeted YAML window instead edits that target's draft; its ID must match. Export through Edit YAML → Download YAML.
- Style and material assets share the lifecycle in `libraries/atlas/assets.js`: creation, activation, import, delete eligibility, fallback and removal planning. **Delete and use default** removes an active custom asset and selects its built-in default in one undoable transaction. Inactive deletion keeps the current assignment. Both kinds remain deletable during previews or unfinished YAML edits; affected drafts move to recovery. Deleting an inherited style converts its direct dependents into independent styles with the same effective appearance and contextual name expressions, preserving their YAML comments; descendants keep their references. Built-ins remain protected. The options window switches to the surviving active asset. JSON save/open round-trips typed assets and authored source comments.

## Model, documents and transactions

Pure code lives in [`libraries/atlas/documents.js`](../libraries/atlas/documents.js) and [`materials.js`](../libraries/atlas/materials.js). The document host is [`scripts/atlasDocuments.js`](../scripts/atlasDocuments.js). It owns one session per stable target key (`style:<id>`, `material:<id>`, `entity:<id>`), independent of editor lifetime. A session exposes schema version, base revision, source, diagnostics, dirty/preview state and last committed values. The source's YAML syntax tree is parsed on demand. Common form patches retain existing scalar nodes, quotes and comments; lists merge atomically rather than guessing element identity.

Atlas v1 gains optional `materials`, `activeMaterialId`, and `sources` fields. Existing version 5 projects remain valid without these fields, and older world migrations retain Compatibility defaults. Authored sources are bounded strings indexed by target. Typed records remain authoritative: a stale imported source cannot override its model. Project validation still rejects invalid references, duplicate identities, unknown material properties and out-of-range values. Invalid drafts and transient previews never enter validated project data or history snapshots.

Asset envelopes use `schemaVersion: 1` with the existing style/material fields, or `entityId` and `names` for object presentation. For example:

```yaml
schemaVersion: 1
id: my-night-style
name: Night chart
extends: builtin:atlas
variants:
  dark:
    palette:
      background: "#18232b" # paper
    names:
      visible: true
```

```yaml
schemaVersion: 1
id: my-wash
name: Pale watercolor
renderer: watercolor-wash
pigment: 0.35
washOpacity: 1
quantization: 0.5
bandCount: 7
contours: 0.3
grain: 0.15
exposure: 1
color: "#7fa9b5"
```

`commands.editAtlas` uses the existing project history with an explicit atlas domain. The Scene hook checks the actual non-atlas content before allowing an atlas transaction past an incomplete Scene draft. Scene mutations remain protected. An invalid atlas draft blocks transactions that would change its target or authored source; unrelated object/material edits may continue. Undo/redo requires atlas drafts/previews to be applied or explicitly reloaded, avoiding silent replacement.

Application of a stale draft uses a three-way merge by property path. Overlapping value changes report the conflicting path. Nonoverlapping changes merge; simultaneous comment/format changes on both sides require review rather than silently losing either source. The existing popout protocol remains local last-writer synchronization, not collaborative character-level editing.

Forms use a validated transient atlas through the presentation adapter. Preview does not mutate the project or add history. Pigment/contours/grain update the final composite using the existing integrated image. Exposure invalidates integration while keeping resident density pages. Palette and name-only edits leave volume resources unchanged.

## Persistence and recovery

Workspace state holds only target/follow-selection/variant identifiers, never copies of world data or YAML. Shared live-session checkpoints include unfinished atlas text plus its base values/source. A reload restores that text for review; it is not auto-applied. A preview recovered after a crash becomes an unapplied draft.

The normal Open/Save actions first flush documents and stop if a draft cannot apply or a preview needs a decision. Deliberate project replacement through the command API preserves unfinished atlas work in a recovery bank before resetting mounted sessions. YAML windows show **Recover draft (N)** when retained work is available. Recovery is explicit; the current project's schema/reference validation still applies. Linked windows preserve differing local drafts rather than silently replacing them with received text. Session storage availability/quota remains governed by the existing live-session feedback.

## Delivered scope and checks

P02 delivers Scene, style, existing-watercolor material and object-name-presentation targets. It does not invent placeholder editors for future paths, observers, richer labels, phenomena or compositions. Those targets extend this routing model in their respective stages. Ordered global rules retain the P01 project/API representation; a dedicated label policy editor belongs to P04.

Acceptance checks:

- `npm.cmd test`: **242 tests pass**, including AST preservation, three-way conflicts/merges, invalid-target protection, Scene-domain protection, preview cancellation, atomic history, import/duplicate identity, deletion, recovery and JSON round-trip.
- `node tests/atlasDocuments.browser.mjs`: two real Ace YAML windows and a form, synchronized source, rendered preview/apply/cancel/undo, draft guards, actual page reload recovery, split/reopen identity, follow selection, live material controls, composite reuse and project-switch recovery; no browser/WebGL errors.
- `node tests/atlasStyles.browser.mjs` and `node tests/theme.browser.mjs`: existing real-map style/theme behavior, source preservation, independent UI/atlas light/dark and updated domain protection; no browser/WebGL errors.
- `node tests/placeWindow.browser.mjs`: existing Scene YAML placement, hierarchy/navigation, undo, shared Place windows, reload and invalid-Scene interaction notices; no browser/WebGL errors.
- TypeScript **5.9.3** strict JS/JSDoc checks for `test/atlas-baseline/jsconfig.json` (main application graph) and `libraries/atlas/jsconfig.json`.

Follow-up after user review: the original acceptance suite checked Ace source values but missed a zero-height viewport introduced by a content wrapper. The wrapper has been removed and target controls moved to the workspace's header API. `node tests/atlasEditorLayout.browser.mjs` now checks rendered lines, actual viewport height, footer bounds and split panes at a 420 × 380 window size, plus Light-mode editing, the built-in copy action, named base styles, galaxy guidance and a working bundled icon glyph. The unsupported `water_drop` ligature has been replaced with bundled `tune`; the window is labeled Galaxy appearance.

No new screenshots or benchmark archive are retained. Development browser profiles and the temporary compiler cache are disposable.

## Watercolor and visibility follow-up

Implemented December 4, 2026, before P03, then refined into one configurable watercolor wash at the user's request. In **Galaxy appearance**, make an editable copy of a built-in preset. There is no Interpretation selector. Pigment color (hex or picker), pigment density, wash opacity, quantization, band count, contour strength, grain and exposure are independent controls. Wash/quantization/contour controls and color are final composite settings and reuse the integrated image and density pages. Exposure still requires integration. New material families remain P06.

Current material YAML uses `renderer: watercolor-wash` and the fields shown above. `washOpacity` and `quantization` range from 0 to 1; `bandCount` is an integer from 2 to 256. Quantization mixes the continuous wash opacity with `floor(opacity * bandCount) / bandCount`: 0 is smooth, 1 is stepped, and intermediate values retain progressively less continuous shading. Grain and contours can be set to 0 for clean flat bands. Wash opacity affects the fill independently of contours, so 0 permits contour-only ink.

**Contour strength 1 equals the former Density contours mode at maximum contour intensity**, with exactly the same `line * 0.85` contribution. It is independent of wash opacity and quantization. Existing `compatibility-watercolor` records migrate automatically: Wash uses wash opacity 1, quantization 0 and rescales old contour intensity by `0.28 / 0.85`; Density contours uses wash opacity 0.12, quantization 0 and leaves its contour intensity unchanged; Tonal bands uses wash opacity 1, quantization 1, seven bands and rescales contour intensity by `0.3 / 0.85`. Color, grain, exposure and pigment density are retained. Records predating color/modes keep their original blue wash. The removed selector's YAML comments are attached to quantization, preserving the user's annotations. Canonical records contain no competing interpretation field. The old lab shader stays as the compatibility reference; the main renderer uses the unified shader. Project version and outer YAML `schemaVersion` remain unchanged because the renderer identifier distinguishes the migrated material contract.

In **Atlas Style → Visibility**, **Show grid** controls the Cartesian plane, axes, ground labels and edge ruler. **Show object names** controls ordinary marker name tags, including selected entities; authored text objects remain visible. Both switches edit `variants.dark.visibility` or `variants.light.visibility` alongside that variant's colors:

```yaml
visibility:
  grid: false
  names: false
```

Missing keys inherit from the base style. Inherit removes the key; Reset writes `null` and uses the Compatibility default (`true`). Hidden names remain hidden even if an entity/rule asks to show them. The resolved inspector includes these values and origins. Forms and YAML share validation, preview/cancel/apply, undo and JSON persistence. Device quality preferences cannot override project artistic controls when a linked session is restored.

Verification adds pure validation/migration/visibility/transaction checks plus `node tests/atlasFollowup.browser.mjs`. The browser test reads actual RGB framebuffer output for pigment, continuous/partial/full quantization and different band counts; compares contour strength 1 pixel-for-pixel against the original Density contours shader at intensity 1; verifies unchanged integration revision/density uploads; checks real grid/name objects; and exercises preview/cancel, undo/redo, JSON reopen and comment-preserving YAML/form synchronization. `node tests/atlasEditorLayout.browser.mjs` retains the small-window visible-text/header regression check. No screenshots are archived.

The unified-wash refinement passes all **246 unit tests**, both browser suites above and TypeScript 5.9.3 strict checks for the application graph and atlas library. P03 has not started.

The material-deletion follow-up passes **247 unit tests** and the editor-layout browser regression, including active-material fallback, protected built-ins and exact undo restoration.

The shared-asset lifecycle refinement passes **308 unit tests**, the editor-layout browser regression for both style and material deletion during previews, and strict application JS/JSDoc checks. Dependency preservation, invalid drafts, exact undo and failed-transaction recovery are covered.
