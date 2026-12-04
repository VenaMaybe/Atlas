# Atlas style assets and documents ? P01?P03

Pure validation, typed expressions and style resolution. No Three.js, DOM, workspace, world-store or controller dependency; no build step or additional packages. The main-map adapters live in `scripts/atlasPresentation.js`, the existing visual factories and celestial layer. Editing gestures continue to use `libraries/interaction`.

P01 implements paper/grid/ruler/chart-text palette colors and ordinary object name-tag visibility/colors. P03 adds the renderer-independent nine-shape vocabulary and seven sizing policies in `symbols.js`, bounded numeric expressions in `expressions.js`, typography/designation content in `typography.js` and shared key records in `legend.js`. Style/category inheritance and object overrides use the same document/preview/history contracts. See [P03 usage, schemas and rendering boundaries](../../atlas-development/p03-delivery.md). Stable multi-anchor label placement, richer volume materials, nonlinear projections and page layout remain later stages.

## Using it in the editor

P04 adds **Atlas Style → Label filters and placement** and **Object presentation → Label placement override**. Pure `labels.js` and `labelLayout.js` supply policies and retained candidate placement; the host owns per-view projection, fades, leaders and diagnostics. See [P04 usage, precedence and measured comparison](../../atlas-development/p04-delivery.md).

**Atlas Style → Visibility** includes independent stems, footprints and reference-cube switches. **Stems and footprints** sets guide color/opacity and footprint diameter. `guides.js` validates/inherits these per-variant values, which share live YAML, history and persistence with the style. Missing values retain legacy art. See [guide controls and interaction behavior](../../atlas-development/guide-controls.md).

For the reference-inspired starting look, open **Atlas Style → Create Leuven preset**. `presets.js` builds an ordinary editable light/dark style and coordinated blue-band material through the shared asset registry; the host publishes one history transaction. Previous assets remain available. See [initial art direction and limits](../../atlas-development/art-direction.md). This opt-in pair is separate from the older palette-only built-in Atlas style.

Change a window's editor type to **Theme**, then choose **Atlas style → Atlas**. Compatibility retains the pre-atlas palettes. Both presets support the existing independent Light atlas switch; Light UI still controls the surrounding application. The chosen style is saved in the project and is undoable. Light/dark remains the existing session preference; future compositions can persist a per-composition variant. Device rendering quality remains independent.

Custom styles have synchronized **Atlas Style** forms, YAML targets and a resolved-value inspector. **Galaxy appearance** edits one watercolor wash with independent pigment, wash opacity, quantization, band count, contours, grain and exposure controls. YAML can also follow the selected object's name presentation. Scene YAML remains the scene outline. See the [P02 usage, schemas and transaction/recovery contract](../../atlas-development/p02-delivery.md). Ordered global rules remain available through project JSON or `commands.editAtlas(atlas)` until P04's policy editor.

## Persistence

World project version **5** introduces this required domain:

```json
{
  "atlas": {
    "version": 1,
    "activeStyleId": "builtin:compatibility",
    "styles": [],
    "rules": [],
    "entityOverrides": []
  }
}
```

Versions 1–4 migrate to the explicit compatibility preset without changing entity IDs, coordinate conventions, nullable physical measurements, provenance, recipes, scene source text or bindings. Version 5 requires valid atlas data; an absent or invalid domain is rejected. Saves now use version 5, so older map2 code that only accepts version 4 cannot open the new format. GPU resources, evaluator caches and device budgets never enter this domain.

`builtin:compatibility` and `builtin:atlas` are immutable library presets, shared by stable reference. Reserved IDs cannot be redefined in a project. Custom style IDs/names are stable text records; `extends` references a custom/built-in ID or is explicitly `null`. Missing references, duplicate identities and inheritance cycles are rejected before replacing live state.

```js
const atlas = app.worldStore.getSnapshot().atlas;
atlas.styles.push({
    id: 'my-atlas', name: 'My atlas', extends: 'builtin:atlas',
    variants: {
        dark: {
            palette: { grid: '#4b6870' },
            names: { text: ['case', ['get', 'selected'], '#ffffff', '#d9c8a4'] }
        }
    }
});
atlas.activeStyleId = 'my-atlas';
atlas.rules.push({
    id: 'hide-survey-names', match: { tags: ['Survey'] },
    names: { visible: false }
});
app.commands.editAtlas(atlas);
```

All supported fields are validated; unknown fields/operators are rejected rather than stored as nonfunctional settings. Later geometry/material/observer/composition assets extend the atlas schema with explicit validators and migrations. This first version deliberately does not include speculative asset records.

## Values and resolution

Each style has optional `variants.dark` and `variants.light` values:

| Value | Supported properties |
| --- | --- |
| `palette` | `background`, `grid`, `axis`, `ruler`, `rulerText`, `nameBackground`, `nameText`, `label` |
| `names` | `visible` (boolean expression), `text` and `background` (color expressions) |

Colors use six-digit hex, or eight-digit hex for canvas text/background colors. Paper and geometry ink require opaque six-digit values because Three.js `Color` does not represent alpha. Missing means inherit; `null` at an individual value means reset to the **compatibility** value for that palette variant. A missing variant inherits its parent variant; it does not copy the other variant.

Order is compatibility defaults, parent style chain, active style, ordered matching rules, then entity override. Palette name colors supply the default name-tag colors; explicit `names` values override those. Later matching rules win without specificity. A rule has `{id, match, names}`. `match` supports `kind`, `type`, all-of `tags`, and optional `selected`; absent filters match all entities. Membership is not implicitly recursive. An override has `{entityId, names}` and must reference an existing entity. Deleting entities through map commands or the scene outline removes their overrides; undo restores them.

`compileAtlas(atlas, variant)` compiles asset expressions once; `resolve(context)` returns `palette`, `names`, and per-property `origins`. Context contains `entity`, optional `selected`, and optional camera lens `zoom` (not physical map extent or apparent brightness). The normal host avoids per-entity resolution work for palette-only presets. A selected object does not bypass an explicit hidden name policy. Ordinary name tags are distinct from the primary text of authored `label` objects; label-class/content controls and placement arrive in P04.

## Expression vocabulary

Expressions are JSON scalar literals or operator arrays; executable strings/functions are never accepted. Each expression has at most 128 nodes and depth 16.

| Operator | Inputs/result |
| --- | --- |
| `['get', field]` | `type`/`kind`: string; `selected`: boolean; `zoom`: number; `radiusKm`/`luminosityW`/`temperatureK`: nullable number |
| `['coalesce', measurement, fallback]` | Nullable measurement and numeric fallback → number |
| `['==', a, b]`, `['!=', a, b]` | Same scalar types → boolean |
| `['>', a, b]`, `['>=', a, b]`, `['<', a, b]`, `['<=', a, b]` | Numbers → boolean; unknown measurements must first be coalesced |
| `['all', ...conditions]`, `['any', ...conditions]`, `['!', condition]` | Booleans → boolean |
| `['case', condition, yes, no]` | Boolean condition and equally typed branches → branch type |

Only boolean results can set name visibility, and only color results can set name colors. Collection limits are 128 styles, 256 rules, 64 tags/filter and 100,000 entity overrides; these are validation bounds, not performance promises. Per-property font/size expressions and physically calibrated brightness are future extensions.

## Transactions, notifications and ownership

`commands.editAtlas` uses shared history and domain-aware document guards. An incomplete Scene draft still protects scene mutations; separate atlas edits preserve it. Invalid atlas drafts protect their own targets. `worldStore.updateAtlas` validates before publication. Save/open, shared-session history and undo carry the atlas alongside scene data. Monotonic session revisions distinguish `world` and `atlas`; a style-only edit publishes `atlas-updated`, without entity/project-content events. Snapshot restore and project replacement apply the same reference validation. Revision counters are transient and are not undone or serialized.

The presentation host refreshes on atlas updates or project replacement. Palette switching recolors existing resources; name policy colors redraw existing textures only when values change. The galaxy adapter ignores `atlas-updated`; palette-only edits do not change density definitions, pages or device quality. World edits still use the existing galaxy invalidation path. More granular material/metrics/projection revision domains belong to their later implementations.

Checks: `npm test`, `node tests/atlasStyles.browser.mjs`, `node tests/theme.browser.mjs`, and TypeScript 5.9.3 against `test/atlas-baseline/jsconfig.json` and this directory's `jsconfig.json`. Browser profiles are disposable and cleaned on exit. No new screenshot archive is created for this stage.

P02 adds pure `documents.js` (bounded YAML parsing, comment-preserving AST patching, deterministic three-way value merge) and `materials.js` (validation of the existing renderer's artistic coefficients). Optional atlas `materials`, `activeMaterialId` and `sources` round-trip through the existing version 5 project/atlas v1 validation. `scripts/atlasDocuments.js` owns target sessions and guards; workspace forms and Ace views only bind to those sessions. Run `node tests/atlasDocuments.browser.mjs` for the cross-window acceptance checks.

The pre-P03 follow-up uses `renderer: watercolor-wash` with `color`, `washOpacity`, `quantization` (0–1) and `bandCount` (2–256) alongside pigment, contours, grain and exposure. There is no interpretation selector. Contours at 1 match the old Density contours mode at maximum intensity; wash opacity/quantization are independent. Former `compatibility-watercolor` assets migrate with equivalent coefficients, and their removed selector's YAML comments move to quantization. Style variant values accept `visibility: {grid?: boolean | null, names?: boolean | null}`: missing inherits, null resets to true. The name layer gates final name visibility after rules/entity overrides. Grid visibility includes axes and all ruler labels. These settings use the existing shared documents, preview and history. `node tests/atlasFollowup.browser.mjs` checks framebuffer colors/quantization, exact legacy contour calibration, composite cache reuse, real visibility and persistence. See [usage and migration](../../atlas-development/p02-delivery.md#watercolor-and-visibility-follow-up).

## Shared asset lifecycle

`assets.js` owns the style/material storage adapters and shared creation, activation, import, delete-button policy and removal plan. The host documents hub patches dependent source ASTs, recovers affected drafts/previews and commits the complete operation once. Active custom assets fall back to their built-in default. Inherited styles are made independent before their parent is deleted, preserving appearance in both variants and contextual name expressions. Undo restores the saved graph and sources; unfinished source remains recoverable. Built-ins cannot be deleted.

## Live editing

All style/material/object settings forms use the shared `atlasDocuments` session through `scripts/liveDocumentForm.js`. Form edits commit immediately and patch authored YAML; valid YAML typing updates the same project and forms after validation. There is no ordinary form preview owner or Apply/Cancel step. Invalid YAML remains intact and blocks conflicting edits until corrected or explicitly reloaded. See [live-document behavior and verification](../../atlas-development/live-documents.md).
