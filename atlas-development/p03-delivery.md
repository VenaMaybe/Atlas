# P03 delivery: symbols, sizing, designations, typography and keys

P03a, P03b and P03c are implemented (December 4, 2026). [P04 label policies and stable layout](p04-delivery.md) are now delivered; P05 is next. The earlier [P03a delivery](p03a-delivery.md) records the initial implementation; this document describes the completed P03 contract.

Current editing behavior: [Live YAML and settings](live-documents.md). Settings now commit live, with no separate Apply/Cancel step.

Pre-P04 refinement: [Initial atlas art direction](art-direction.md) adds **Atlas Style → Create Leuven preset**, producing an editable coordinated light/dark style and blue-band galaxy material in one undo step. P11 remains planned.

## Where the controls are

- **Atlas Style → Object symbols**: category presets, nine shapes, sizing, color, outline, halo, opacity, aspect and orientation. Common controls appear first; **Size policy inputs and limits** contains scientific inputs, transfer/clamp/fallback settings and authored expressions. Make an editable copy to change a built-in style. **Name typography and content** chooses the font class, size, text halo and content descriptors for the current light/dark variant.
- **Object presentation**: follows the selected object, with independent symbol and typography overrides, authored designations and photometry. **Inherit** restores the atlas/category style; **Legacy marker** explicitly chooses the original marker. The window shares the object's existing `entity:<id>` YAML document and includes **Edit YAML** and **Selection and picking metrics**.
- **Atlas key**: generated type swatches, a selected-object override swatch, a size-policy reference scale, a Greek-letter reference and a separate index of actual authored designations. It follows style previews, palette changes, object edits and selection. Type swatches are normalized/fitted shape previews; size rows state their actual computed diameter and assumptions.

Options windows use the existing shared-document **Preview → Apply / Cancel** workflow. Apply commits one history action. Save/open, undo/redo and comment-preserving YAML all use the P02 contracts. Selecting another object cancels this window's uncommitted preview before following the new selection. Drafts owned by another window retain their protection.

## Symbols and sizing

The shared vocabulary now contains **circle, ring, triangle, diamond, cross, star, ellipse, variable and multiple**. The last two provide a ring-with-center and paired-star convention. Outline width, halo width and size metrics use CSS pixels, independent of DPR. Ellipse aspect is authored; orientation may be camera-facing or a world XY/XZ/YZ plane, with rotation about its normal. Opacity is independent of ink. Authored size never changes physical radius or coordinates.

| Policy | Declared input and mapping |
| --- | --- |
| `screen` | Uniform authored CSS-pixel diameter. |
| `world` | Authored diameter in the project root coordinate unit. |
| `physical` | Twice `radiusKm`, converted to root units and projected for this camera. |
| `blend` | Geometric interpolation between projected physical diameter and screen diameter; blend 0 is physical, blend 1 is schematic. |
| `luminosity` | `sizePixels × (luminosity / referenceLuminosityW)^exponent`. |
| `apparent` | Declared luminosity divided by `4π distance²`, multiplied by authored extinction transmission `10^(-0.4 extinctionMag)`, then mapped relative to `referenceFluxWm2` using the same exponent. |
| `authored` | A bounded numeric expression in CSS pixels, using the typed expression vocabulary and numeric `+`, `-`, `*`, `/`. No executable source. |

Every policy exposes minimum/maximum CSS diameter and a missing-data policy: `screen` fallback or `hidden`. A known zero radius/luminosity remains zero before the size clamp; it is distinct from an unknown measurement. Nonfinite/negative expression results follow the declared fallback. Tiny or hidden symbols keep the existing editing handles. Physical diameter and luminosity remain nullable when unknown.

`band: bolometric` explicitly uses existing `luminosityW`. A named band such as `V` requires matching `metadata.band` and `metadata.bandLuminosityW`; bolometric watts never silently become visual-band watts or visual magnitude. Reference luminosity/flux and exponent are authored transfer settings. They do not create a physical magnitude calibration.

Apparent size requires an explicit observer policy: `fixed` root-space coordinates (the default), `entity` with a stable object ID, or `camera`. The camera moves independently unless its policy is selected. Missing/unplaced observer objects and zero observer distance use the fallback. Extinction is currently an authored scalar in magnitudes, not an evaluation of the future dust transport model. P07 will supply depth-aware attenuation.

## Designations and typography

An object's presentation metadata may contain `properName`, `bayer`, `flamsteed`, `catalogIds`, `notation` and `provenance`. These are explicit authored content; the program does not manufacture Bayer assignments or reorder stars into designations. `notation` can describe a fictional region/observer convention. `provenance` records the author's source or explanation. Imported entity catalog provenance and physical properties remain untouched.

Label content descriptors are `name`, `properName`, `bayer`, `flamsteed` and `catalogIds`. Their order is explicit. Missing fields are omitted; choosing no available content produces no name tag. Catalog IDs may fall back to the entity's original source object ID. Multiple descriptors form one measured label separated by a middle dot. Separate independently placed labels, priorities and multi-anchor placement are P04.

The shared typography vocabulary provides `sans`, `serif` and `mono` font classes with Greek-capable system fallback stacks, CSS text size and halo controls. It uses the existing canvas texture path behind `scripts/atlasText.js`. Actual glyph measurements, including ink overhangs, padding and halo, determine both label geometry and collision rectangles. Truncation preserves Unicode code points and fits the measured ellipsis. The bounded metrics cache clears on font readiness/loading revisions, which invalidate the map and recreate affected text textures. DPR changes recreate textures without changing CSS text size.

Authored free-text scene labels also use the shared measurement and font-readiness path, retaining their original 16 px default. The new typography controls govern object name/designation tags. Larger page typography and composition layout remain P11; alternate text classes and placement remain P04. There are no font downloads or glyph-atlas dependencies in this phase.

The **Greek reference** explains the 24 letter names. The **designation index** lists objects with actual authored Bayer/Flamsteed/catalog identifiers. They are deliberately separate: the notation reference is not a fabricated catalog of designated objects.

## Persistence examples

Style document additions remain optional under project v5 / atlas v1:

```yaml
variants:
  dark:
    typography:
      font: serif
      sizePixels: 14
      haloPixels: 1
      haloColor: '#18232b'
      content: [name, bayer]
    symbols:
      star:
        shape: variable
        sizing: luminosity
        band: bolometric
        referenceLuminosityW: 3.828e26
        sizePixels: 12
        exponent: 0.25
        minPixels: 2
        maxPixels: 32
        missing: screen
```

The object YAML target supports independent optional fields:

```yaml
schemaVersion: 1
entityId: existing-object-id
names: {}
metadata:
  properName: Authored name
  bayer: α Test
  catalogIds: [CAT-42]
  notation: Fictional Test region convention
  provenance: Assigned by the author
  band: V
  bandLuminosityW: 2.0e25
  extinctionMag: 0.2
symbol:
  sizing: apparent
  observer: fixed
  observerX: 0
  observerY: 0
  observerZ: 0
  band: V
  referenceFluxWm2: 1.0e-8
  exponent: 0.25
  minPixels: 2
  maxPixels: 40
typography:
  content: [properName, bayer]
```

Numeric expression example: `sizeExpression: ['*', ['get', zoom], 3]`. Optional measurements must use an explicit `coalesce` before numeric arithmetic. A missing leaf inherits; null resets a leaf to the light/dark shared default. Null symbol category/object override restores legacy rendering. Null typography leaves reset to the current variant's shared default. Object overrides apply after category styles and share their entity's lifetime; deleting the object prunes its presentation as before.

## Architecture and rendering

Pure modules under `libraries/atlas` own expressions, symbol/size definitions, typography/content descriptors and legend records. The host converts coordinate units and supplies observer/measurement inputs. Range validation checks all inherited style graphs before publication and checks object ranges against the object's actual type. Per-object symbol results are cached by type rather than copying assets into each world record.

Map symbols and key thumbnails use `atlasSymbolVisual.js` and the same analytical shader, including the application's logarithmic depth convention. Legacy samples use the original marker factories, including legacy size-key samples. Key rendering reuses the map GPU owner through a disposable render target, restoring target/viewport/scissor/clear state. Swatches are drawn only on relevant changes; oversized samples fit their swatch while the numeric diameter remains visible. There is no persistent screenshot or extra WebGL renderer.

Name offsets, collision obstacles and side-view pick extents share symbol bounds. Ground-view picking retains the visible footprint handles. The selected-object metrics show projected position, computed policy/diameter, missing-data status, name text bounds, actual pick radii, owner ID and DPR per visible view. This is conservative footprint/body selection, not a glyph-level raycast or the P04 layout solver.

P03 does not add instancing: common geometry/shader layouts provide the batching path recorded in P03a. Temperature/population color transfer functions, custom vector asset import, authored line keys and volume attenuation are follow-on presentation extensions; manual ink and the planned P03 size policies are complete. Routes/line semantics remain P08, and broader legend/page layout remains P11.

## Verification

- **303 unit tests pass** through the full test command (259 application tests and 44 workspace-library tests), including transfer functions, explicit band/observer adapters, zero versus unknown data, bounded expressions, range validation, override/reset behavior, metadata/typography/content validation, document comments/undo/JSON and generated key agreement.
- `tests/atlasP03.browser.mjs`: actual rendered Greek designations, measured proportional glyph bounds, font readiness and DPR texture replacement, all policy form choices, object overrides, metadata and designation index, real GPU key swatches, undo/JSON, both palettes and unchanged world records.
- `tests/atlasSymbols.browser.mjs`: all nine GPU shapes, ring transparency, screen/world zoom behavior, perspective/orientation, form persistence and shared resource disposal.
- Existing atlas style and YAML/editor layout browser regressions pass. Strict TypeScript checks cover the application import graph and pure atlas library.
- Browser profiles, compiler caches and any inspection screenshot are temporary and removed after verification. No new packages or generated asset collections are retained.
