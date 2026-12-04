# Initial atlas art direction — December 4, 2026

This is a bounded follow-up to P03, before P04. P11 composition/export work has not started. The preset supplies a coherent starting look using existing symbol, typography, palette and watercolor controls.

## Use it

1. Open **Atlas Style** from a workspace window's editor menu.
2. Click **Create Leuven preset**. This creates and activates an editable **Leuven-inspired atlas** style and **Leuven blue bands** material together. One Undo restores the previous pair. Previous assets, object overrides and rules are retained; repeating the action deliberately creates another editable pair.
3. Use **Theme → Atlas light/dark**, or the style's variant selector, to switch modes. The UI theme is independent.
4. Edit category symbols, sizes, palette and typography in **Atlas Style**, or its live YAML document. Adjust **Leuven blue bands** in **Galaxy appearance**. Use **Atlas key** to inspect the actual symbol vocabulary and authored designations.

The material remains an independent project asset. Switching light/dark changes the style variant, not the assigned material. Both variants use the same subdued blue wash. Deleting either custom asset uses the existing shared deletion/fallback policy; Undo restores it. Existing per-object overrides and name rules still take precedence, so an overridden object can look different from the preset.

## References and choices

The [Leuven article](https://papics.eu/2017/06/the-leuven-star-atlas-making-a-publication-quality-stellar-atlas-from-scratch/) describes blue brightness contours, black stars with paper-colored separation edges, consistent sans-serif typography and a hierarchy of fine gray map lines. It uses Open Sans and magnitude-based stellar radii. Its label work ultimately relied on manual adjustment after automatic placement proved difficult (§§3.3.2, 3.4.2–3.4.7).

| Reference | Adopted in this pass |
| --- | --- |
| [R01: chart key](references/01-star-chart-key.png) | Off-white paper, small dark discs, restrained ink hierarchy and blue wash |
| [R02: overview/finders](references/02-overview-and-finder-charts.png) | Compact labels and legible symbols at small viewport sizes |
| [R03: field rings](references/03-field-of-view-rings.png) | Stronger stars remain distinguishable from fine grid and quiet labels |
| [R04: Millennium](references/04-millennium-atlas-scan.png) | Minimal label background and a predominantly monochrome star layer |
| [R05: Leuven](references/05-leuven-page-272.png) | Fully stepped, seven-band blue wash with no grain or contour-line overlay |
| [R06: dark mode](references/06-northern-hemisphere-dark.png) | Blue-charcoal paper, cream/gold ink and muted blue grid; functional dark mode |

The light palette uses charcoal ink on `#faf9f5`; dark uses cream ink on `#18232b`. Labels are 10 CSS pixels, sans-serif with a small paper-colored halo and transparent background. No font download is required; the existing font fallback system remains in use.

Stellar discs use the existing **bolometric luminosity** policy: 3px at the declared solar reference, exponent 0.12, clamped to 1.5–9px. Unknown luminosity falls back to a 3px disc. This is an artistic hierarchy, not a reproduction of Leuven's apparent visual-magnitude scale. No magnitudes or Bayer designations are invented. Paper-colored 0.6px symbol halos help separate nearby stars. Groups use a generic blue ring; planet/moon/body categories retain distinct editable sizes. Specialized cluster/nebula meanings must await corresponding data, rather than assigning false scientific classifications.

The wash uses pigment 0.4, opacity 0.42, quantization 1, seven bands, zero contour strength and zero grain. Exposure remains 1. These are ordinary controls of the existing watercolor renderer, evaluated from the hand-authored 3D field for the current camera, including interior views. This is an adaptation of the contour aesthetic, not the article's processed photographic brightness map or a new renderer.

## Scope and implementation

`libraries/atlas/presets.js` builds the pair as ordinary editable assets using the shared asset registry. The host document service publishes them in one validated history transaction. Existing projects still load the Compatibility style; this action is explicitly opt-in. No schema change, new renderer, image texture, font bundle or separate preview owner was introduced.

Follow-up: **Atlas Style → Visibility** now toggles stems, ground footprints and the reference cube independently. **Stems and footprints** customizes their color/opacity and footprint diameter. Existing assets inherit the legacy appearance; each light/dark variant can override or reset it. Selection aids and navigation remain available. See [guide controls](guide-controls.md).

The current label solver still suppresses/overlaps some dense labels. This pass does not claim a finished reproduction of the references. P04 addresses label importance/layout; P06/P07 cover richer fields, visibility and depth conventions; P09 covers sky grids/projections; P11 covers compositions. Those phases remain planned.

## Verification

- `npm.cmd test`: 309 unit tests pass, including paired creation/undo/redo, preservation of existing assets/world data, editable documents and project round-trip.
- `node tests/atlasReferencePreset.browser.mjs`: real workspace action, paired undo/redo, unchanged authored world/galaxy definitions and exposure, actual symbol rendering, both palette variants, and ready interior galaxy views; no browser errors.
- Visually reviewed temporary dense and interior captures in both modes. No screenshot archive is added; Chrome profiles and review captures are disposable.
- TypeScript 5.9.3 checks pass for the application import graph and the pure atlas library.
