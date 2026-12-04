# Atlas guide controls — December 4, 2026

Open **Atlas Style** and select an editable style. For a built-in, click **Make an editable copy** first.

- **Visibility**: Show stems, Show footprints (the ground “footers”), and Show reference cube.
- **Stems and footprints**: stem color/opacity, footprint color/opacity and footprint diameter in CSS pixels (1–256).
- **Inherit** removes a local override; **Reset** restores the legacy default for that property. Visibility resets to on. Controls apply to the current light/dark variant.

The cube has no appearance settings. These are atlas-wide style properties, independent of the galaxy wash material. Forms and YAML update the same document live; changes save with the project and use normal undo/redo.

Example inside a style's `variants`:

```yaml
dark:
  visibility:
    stems: false
    footprints: false
    referenceCube: false
  guides:
    stemColor: '#647681'
    stemOpacity: 0.3
    footprintColor: '#91a8b0'
    footprintOpacity: 0.5
    footprintSizePixels: 12
```

Older projects retain the previous appearance: visible guides/cube, yellow stems at 0.65 opacity, turquoise 24px footprints. Stem width remains one pixel. Visibility hides guide art without disabling selection/movement; existing ground pick handles and selection indicators remain available. Enlarging a footprint enlarges its pick area so its visible extent remains selectable; the existing minimum click tolerance is preserved. No world position, physical property, density recipe or galaxy material changes.

The pure `libraries/atlas/guides.js` contract handles validation/defaults and per-field inheritance/reset. Style flattening during deletion includes guide values. Celestial visuals own their guide material clones and dispose them with the visual, keeping placement-preview resources independent.

Verification: 310 unit tests pass, including validation, per-variant inheritance/reset and preservation when deleting a parent style. `node tests/atlasGuides.browser.mjs` checks the actual map objects, independent toggles, appearance changes, pick extents, form/YAML synchronization, undo/redo and project round-trip. TypeScript 5.9.3 passes for both application and atlas-library import graphs. Browser profiles remain disposable.
