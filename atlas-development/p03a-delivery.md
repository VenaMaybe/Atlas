# P03a: shared symbols and screen/world sizing

Implemented December 4, 2026. This records the initial P03a delivery. P03b and P03c are now also complete; see the [full P03 delivery](p03-delivery.md) for the expanded policies, nine-shape vocabulary, typography, designations, overrides and keys.

## Using it

Open **Atlas Style**, make an editable copy of a built-in if needed, and find **Object symbols**. Choose **All object types** or a category such as **Star**, then choose **Customize**. Select circle, ring, triangle, diamond, cross or star and adjust its appearance. Changes preview in all map views; **Apply** saves one undoable edit and **Cancel** restores the saved style. Light and dark variants are independent.

- **Screen** sizing keeps the chosen diameter in CSS pixels while navigating. Display scaling does not change its CSS size.
- **World** sizing uses the project root coordinate unit, independent of the editing group's local unit. Its diameter grows on screen when zooming in. This is an authored symbol diameter; physical `radiusKm`, positions and measurements are unchanged.
- Ink, outline and halo colors use opaque hex colors. Outline and halo widths stay in CSS pixels under either sizing policy.
- **Billboard** faces each camera. **xy**, **xz** and **yz** keep the symbol in a world plane; rotation is in degrees about the symbol's normal. A world-plane symbol can become edge-on.
- **Inherit** removes this category's patch. **Legacy marker** explicitly restores the existing marker for this category. Existing projects without symbol settings retain their original spheres, group triangles and question marks, including Render Settings' compression behavior. Custom screen/world symbols take their size from Atlas Style instead of those legacy preferences.

The reference vocabulary is motivated by the [light atlas symbol key](references/01-star-chart-key.png) and [dark atlas icons](references/06-northern-hemisphere-dark.png). See the [reference index](references/README.md) for source images and attribution. This phase provides the drawing foundation; reproduction of their full keys/designation systems belongs to P03b/P03c.

## Persisted contract

No project-format bump is necessary: the atlas v1 validator accepts optional `variants.<light|dark>.symbols` maps. Source comments, shared YAML targets, undo, project JSON and window previews use the existing P02 document contract.

```yaml
variants:
  dark:
    symbols:
      default:
        sizing: screen
        sizePixels: 16
        haloPixels: 1
        haloColor: '#18232b'
      star:
        shape: star
        color: '#e0d1b1'
        outlinePixels: 1
        outlineColor: '#18232b'
        orientation: billboard
        rotation: 0
      planet:
        sizing: world
        worldDiameter: 0.01
      other: null # retain the legacy question mark
```

Supported categories: `default`, `celestialGroup`, `star`, `planet`, `moon`, `brownDwarf`, `smallBody`, `other`. Authored text objects remain text. Unknown keys, colors, shapes and nonfinite/out-of-range values are rejected atomically. Missing leaves inherit; a null leaf resets to the shared light/dark symbol default; a null category restores its legacy marker. Parent layers apply first, and each layer applies its default category before its type-specific category. An empty category patch opts into shared defaults if no custom symbol was inherited.

## Architecture and limits

`libraries/atlas/symbols.js` owns the validated vocabulary, inheritance, defaults and CSS/world metrics without DOM or Three.js dependencies. The atlas resolver compiles category results once per style revision. `scripts/atlasSymbolControls.js` is the form adapter; `scripts/atlasSymbolVisual.js` draws the vocabulary with analytical antialiasing on one shared, reference-counted quad geometry. Each marker owns and disposes its uniform material. Unchanged frames do not recreate symbols. Removing the final custom symbol frees the shared geometry. There are no generated glyph images, texture downloads or persistent test profiles.

The current implementation uses one quad/draw per custom marker. Geometry and shader layout are common; shape, size, rotation and inks can become instance attributes in a later measured batching change. This phase does not claim instanced rendering.

Conservative circular bounds include outline and halo widths. The same CSS metrics drive name offsets, name collision obstacles and side-view body pick radii. Ground views retain their existing visible footprint selection handles. World-plane bounds remain conservative when tilted. This is not the P04 multi-anchor layout solver or P03c's picking inspector.

Physical/luminosity/apparent-brightness sizing, designation content, measured typography, symbol keys and per-object symbol overrides remain P03b/P03c. The authored screen/world policies are implemented now; no scientific value is inferred from missing measurements.

## Verification

- Unit suite: **252 tests pass**, including category inheritance/reset, strict validation, variant separation, project round-trip and sizing bounds.
- `node tests/atlasSymbols.browser.mjs`: real form preview/cancel/apply, map symbol creation, YAML comments, undo/redo, save/open, unchanged world records; actual GPU pixels for all six shapes, ring transparency, ink, CSS size at DPR 1/2, screen/world zoom behavior, perspective and world-plane orientation; shared resource disposal. No browser errors.
- `node tests/atlasEditorLayout.browser.mjs`: existing YAML visibility, split/header layout, onboarding and material deletion continue to pass.
- TypeScript 5.9.3 strict checks pass for the application import graph and atlas library. The compiler cache and browser profiles are temporary and removed after verification.
